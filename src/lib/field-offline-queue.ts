export interface FieldGpsPayload {
  lat: number;
  lng: number;
  accuracyMeters: number;
  deviceCapturedAt: string;
  syncedOffline?: boolean;
}

export interface FieldPunchPayload {
  action: "clock_in" | "clock_out";
  shiftId: string;
  submissionId: string;
  capturedAt: string;
  syncedOffline?: boolean;
  note?: string;
  gps: FieldGpsPayload;
}

export interface FieldProductionReportPayload {
  workPackageId: string;
  workDate: string;
  completedQuantity: number;
  clientSubmissionId: string;
  gps: FieldGpsPayload;
  photoId?: string;
  notes?: string;
  aiAssisted?: {
    model: "gpt-6-luna";
    originalPromptText: string;
    confidence: number;
  };
}

export interface CachedFieldShiftSnapshot {
  projectId: string;
  fetchedAt: string;
  openShift: {
    shiftId: string;
    capturedAt: string;
    timeZone?: string;
  } | null;
}

export type PendingFieldSubmission =
  | {
      id: string;
      projectId: string;
      kind: "punch";
      createdAt: string;
      queueSequence?: number;
      syncedOffline: boolean;
      payload: FieldPunchPayload;
    }
  | {
      id: string;
      projectId: string;
      kind: "report";
      createdAt: string;
      queueSequence?: number;
      syncedOffline: boolean;
      payload: FieldProductionReportPayload;
      photoBlob?: Blob;
      photoUploadId?: string;
    };

export interface FieldQueueStore {
  list(): Promise<PendingFieldSubmission[]>;
  put(submission: PendingFieldSubmission): Promise<void>;
  remove(id: string): Promise<void>;
  getShiftSnapshot(projectId: string): Promise<CachedFieldShiftSnapshot | null>;
  putShiftSnapshot(snapshot: CachedFieldShiftSnapshot): Promise<void>;
}

export class FieldQueueSyncError extends Error {
  constructor(
    public readonly submissionId: string,
    cause: unknown,
  ) {
    super(
      `Field submission ${submissionId} could not be synchronized.`,
      { cause },
    );
    this.name = "FieldQueueSyncError";
  }
}

const DATABASE_NAME = "crewcome-field";
const DATABASE_VERSION = 2;
const STORE_NAME = "pending-submissions";
const SHIFT_STORE_NAME = "shift-snapshots";
const QUEUE_METADATA_STORE_NAME = "queue-metadata";
const QUEUE_SEQUENCE_KEY = "last-queue-sequence";

let databasePromise: Promise<IDBDatabase> | undefined;

interface QueueMetadata {
  key: string;
  value: number;
}

function compareQueueOrder(
  left: PendingFieldSubmission,
  right: PendingFieldSubmission,
): number {
  if (
    left.queueSequence !== undefined &&
    right.queueSequence !== undefined
  ) {
    return left.queueSequence - right.queueSequence;
  }
  if (left.queueSequence !== undefined) return -1;
  if (right.queueSequence !== undefined) return 1;
  return (
    left.createdAt.localeCompare(right.createdAt) ||
    left.id.localeCompare(right.id)
  );
}

export function assignLegacyQueueSequences(
  submissions: PendingFieldSubmission[],
): PendingFieldSubmission[] {
  const nodes = [...submissions]
    .sort(compareQueueOrder)
    .map((submission, originalIndex) => ({
      submission,
      originalIndex,
      predecessors: 0,
      successors: [] as string[],
    }));
  const nodesById = new Map(nodes.map((node) => [node.submission.id, node]));
  const shifts = new Map<
    string,
    { clockIns: typeof nodes; clockOuts: typeof nodes }
  >();

  for (const node of nodes) {
    const { submission } = node;
    if (submission.kind !== "punch") continue;
    const shiftKey = `${submission.projectId}:${submission.payload.shiftId}`;
    const shift = shifts.get(shiftKey) ?? { clockIns: [], clockOuts: [] };
    if (submission.payload.action === "clock_in") {
      shift.clockIns.push(node);
    } else {
      shift.clockOuts.push(node);
    }
    shifts.set(shiftKey, shift);
  }

  for (const { clockIns, clockOuts } of shifts.values()) {
    for (const clockIn of clockIns) {
      for (const clockOut of clockOuts) {
        clockIn.successors.push(clockOut.submission.id);
        clockOut.predecessors += 1;
      }
    }
  }

  const ready = nodes
    .filter((node) => node.predecessors === 0)
    .sort((left, right) => left.originalIndex - right.originalIndex);
  const ordered = [];
  while (ready.length > 0) {
    const next = ready.shift();
    if (!next) break;
    ordered.push(next);
    for (const successorId of next.successors) {
      const successor = nodesById.get(successorId);
      if (!successor) {
        throw new Error("Unable to migrate the Field offline queue.");
      }
      successor.predecessors -= 1;
      if (successor.predecessors === 0) {
        ready.push(successor);
        ready.sort((left, right) => left.originalIndex - right.originalIndex);
      }
    }
  }

  if (ordered.length !== nodes.length) {
    throw new Error("Unable to migrate the Field offline queue.");
  }
  return ordered.map(({ submission }, index) => ({
    ...submission,
    queueSequence: index + 1,
  }));
}

function openFieldDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(
      new Error("IndexedDB is unavailable; pending Field data cannot be saved."),
    );
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = (event) => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
        if (!database.objectStoreNames.contains(SHIFT_STORE_NAME)) {
          database.createObjectStore(SHIFT_STORE_NAME, { keyPath: "projectId" });
        }
        if (!database.objectStoreNames.contains(QUEUE_METADATA_STORE_NAME)) {
          database.createObjectStore(QUEUE_METADATA_STORE_NAME, {
            keyPath: "key",
          });
        }
        if (event.oldVersion < 2) {
          const transaction = request.transaction;
          if (!transaction) {
            throw new Error("Unable to migrate the Field offline queue.");
          }
          const submissionsStore = transaction.objectStore(STORE_NAME);
          const metadataStore = transaction.objectStore(
            QUEUE_METADATA_STORE_NAME,
          );
          const submissionsRequest: IDBRequest<PendingFieldSubmission[]> =
            submissionsStore.getAll();
          submissionsRequest.onsuccess = () => {
            const submissions = assignLegacyQueueSequences(
              submissionsRequest.result,
            );
            submissions.forEach((submission) =>
              submissionsStore.put(submission),
            );
            metadataStore.put({
              key: QUEUE_SEQUENCE_KEY,
              value: submissions.length,
            } satisfies QueueMetadata);
          };
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        databasePromise = undefined;
        reject(
          request.error ?? new Error("Unable to open the Field offline queue."),
        );
      };
      request.onblocked = () => {
        databasePromise = undefined;
        reject(new Error("The Field offline queue database is blocked."));
      };
    });
  }

  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionResult(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted."));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed."));
  });
}

export function createIndexedDbFieldQueueStore(): FieldQueueStore {
  return {
    async list() {
      const database = await openFieldDatabase();
      const transaction = database.transaction(STORE_NAME, "readonly");
      const completion = transactionResult(transaction);
      const request: IDBRequest<PendingFieldSubmission[]> = transaction
        .objectStore(STORE_NAME)
        .getAll();
      const [submissions] = await Promise.all([
        requestResult(request),
        completion,
      ]);
      return submissions.sort(compareQueueOrder);
    },
    async put(submission) {
      const database = await openFieldDatabase();
      const transaction = database.transaction(
        [STORE_NAME, QUEUE_METADATA_STORE_NAME],
        "readwrite",
      );
      const completion = transactionResult(transaction);
      const submissionsStore = transaction.objectStore(STORE_NAME);
      const metadataStore = transaction.objectStore(
        QUEUE_METADATA_STORE_NAME,
      );
      const existingRequest: IDBRequest<
        PendingFieldSubmission | undefined
      > = submissionsStore.get(submission.id);
      existingRequest.onsuccess = () => {
        const existing = existingRequest.result;
        if (existing?.queueSequence !== undefined) {
          submissionsStore.put({
            ...submission,
            queueSequence: existing.queueSequence,
          });
          return;
        }

        const sequenceRequest: IDBRequest<QueueMetadata | undefined> =
          metadataStore.get(QUEUE_SEQUENCE_KEY);
        sequenceRequest.onsuccess = () => {
          const queueSequence = (sequenceRequest.result?.value ?? 0) + 1;
          metadataStore.put({
            key: QUEUE_SEQUENCE_KEY,
            value: queueSequence,
          } satisfies QueueMetadata);
          submissionsStore.put({ ...submission, queueSequence });
        };
      };
      await completion;
    },
    async remove(id) {
      const database = await openFieldDatabase();
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const completion = transactionResult(transaction);
      const request = transaction.objectStore(STORE_NAME).delete(id);
      await Promise.all([requestResult(request), completion]);
    },
    async getShiftSnapshot(projectId) {
      const database = await openFieldDatabase();
      const transaction = database.transaction(SHIFT_STORE_NAME, "readonly");
      const completion = transactionResult(transaction);
      const request: IDBRequest<CachedFieldShiftSnapshot | undefined> =
        transaction.objectStore(SHIFT_STORE_NAME).get(projectId);
      const [snapshot] = await Promise.all([
        requestResult(request),
        completion,
      ]);
      return snapshot ?? null;
    },
    async putShiftSnapshot(snapshot) {
      const database = await openFieldDatabase();
      const transaction = database.transaction(SHIFT_STORE_NAME, "readwrite");
      const completion = transactionResult(transaction);
      const request = transaction
        .objectStore(SHIFT_STORE_NAME)
        .put(snapshot);
      await Promise.all([requestResult(request), completion]);
    },
  };
}

export async function flushFieldQueue(
  store: FieldQueueStore,
  projectId: string,
  deliver: (submission: PendingFieldSubmission) => Promise<void>,
): Promise<number> {
  const submissions = (await store.list())
    .filter((submission) => submission.projectId === projectId)
    .sort(compareQueueOrder);
  let synchronizedCount = 0;

  for (const submission of submissions) {
    try {
      await deliver(submission);
      await store.remove(submission.id);
      synchronizedCount += 1;
    } catch (cause) {
      throw new FieldQueueSyncError(submission.id, cause);
    }
  }

  return synchronizedCount;
}
