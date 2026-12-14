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
  } | null;
}

export type PendingFieldSubmission =
  | {
      id: string;
      projectId: string;
      kind: "punch";
      createdAt: string;
      syncedOffline: boolean;
      payload: FieldPunchPayload;
    }
  | {
      id: string;
      projectId: string;
      kind: "report";
      createdAt: string;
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
const DATABASE_VERSION = 1;
const STORE_NAME = "pending-submissions";
const SHIFT_STORE_NAME = "shift-snapshots";

let databasePromise: Promise<IDBDatabase> | undefined;

function openFieldDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(
      new Error("IndexedDB is unavailable; pending Field data cannot be saved."),
    );
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
        if (!database.objectStoreNames.contains(SHIFT_STORE_NAME)) {
          database.createObjectStore(SHIFT_STORE_NAME, { keyPath: "projectId" });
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
      return submissions.sort((left, right) =>
        left.createdAt.localeCompare(right.createdAt),
      );
    },
    async put(submission) {
      const database = await openFieldDatabase();
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const completion = transactionResult(transaction);
      const request = transaction.objectStore(STORE_NAME).put(submission);
      await Promise.all([requestResult(request), completion]);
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
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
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
