import { describe, expect, it } from "vitest";
import {
  assignLegacyQueueSequences,
  flushFieldQueue,
  type CachedFieldShiftSnapshot,
  type FieldQueueStore,
  type PendingFieldSubmission,
} from "../src/lib/field-offline-queue";

class MemoryQueueStore implements FieldQueueStore {
  private readonly shiftSnapshots = new Map<
    string,
    CachedFieldShiftSnapshot
  >();

  constructor(private readonly submissions: PendingFieldSubmission[]) {}

  async list(): Promise<PendingFieldSubmission[]> {
    return [...this.submissions];
  }

  async put(submission: PendingFieldSubmission): Promise<void> {
    const index = this.submissions.findIndex(
      (stored) => stored.id === submission.id,
    );
    if (index === -1) this.submissions.push(submission);
    else this.submissions[index] = submission;
  }

  async remove(id: string): Promise<void> {
    const index = this.submissions.findIndex(
      (stored) => stored.id === id,
    );
    if (index !== -1) this.submissions.splice(index, 1);
  }

  async getShiftSnapshot(
    projectId: string,
  ): Promise<CachedFieldShiftSnapshot | null> {
    return this.shiftSnapshots.get(projectId) ?? null;
  }

  async putShiftSnapshot(snapshot: CachedFieldShiftSnapshot): Promise<void> {
    this.shiftSnapshots.set(snapshot.projectId, snapshot);
  }
}

function punchSubmission(
  id: string,
  createdAt: string,
  projectId = "project-a",
): Extract<PendingFieldSubmission, { kind: "punch" }> {
  return {
    id,
    projectId,
    kind: "punch",
    createdAt,
    syncedOffline: true,
    payload: {
      action: "clock_in",
      shiftId: `shift-${id}`,
      submissionId: id,
      capturedAt: createdAt,
      syncedOffline: true,
      gps: {
        lat: 29.7,
        lng: -95.1,
        accuracyMeters: 8,
        deviceCapturedAt: createdAt,
      },
    },
  };
}

describe("legacy Field queue migration", () => {
  it("keeps a clock-in ahead of its clock-out when device timestamps roll back", () => {
    const clockInBase = punchSubmission(
      "clock-in",
      "2026-12-13T10:00:00.000Z",
    );
    const clockIn = {
      ...clockInBase,
      payload: { ...clockInBase.payload, shiftId: "shift-1" },
    };
    const otherPunch = punchSubmission(
      "other-punch",
      "2026-12-13T09:59:30.000Z",
    );
    const clockOutBase = punchSubmission(
      "clock-out",
      "2026-12-13T09:59:00.000Z",
    );
    const clockOut = {
      ...clockOutBase,
      payload: {
        ...clockOutBase.payload,
        action: "clock_out" as const,
        shiftId: "shift-1",
      },
    };

    const migrated = assignLegacyQueueSequences([
      clockOut,
      otherPunch,
      clockIn,
    ]);

    expect(migrated.map(({ id }) => id)).toEqual([
      "other-punch",
      "clock-in",
      "clock-out",
    ]);
    expect(migrated.map(({ queueSequence }) => queueSequence)).toEqual([
      1, 2, 3,
    ]);
  });
});

describe("flushFieldQueue", () => {
  it("synchronizes one project's submissions in capture order", async () => {
    const oldest = {
      ...punchSubmission("oldest", "2026-12-13T10:00:00.000Z"),
      queueSequence: 1,
    };
    const newest = {
      ...punchSubmission("newest", "2026-12-13T10:02:00.000Z"),
      queueSequence: 3,
    };
    const otherProject = {
      ...punchSubmission(
        "other-project",
        "2026-12-13T10:01:00.000Z",
        "project-b",
      ),
      queueSequence: 2,
    };
    const store = new MemoryQueueStore([newest, otherProject, oldest]);
    const delivered: string[] = [];

    const count = await flushFieldQueue(
      store,
      "project-a",
      async (submission) => {
        delivered.push(submission.id);
      },
    );

    expect(count).toBe(2);
    expect(delivered).toEqual(["oldest", "newest"]);
    expect((await store.list()).map(({ id }) => id)).toEqual([
      "other-project",
    ]);
  });

  it("keeps punch order when the device clock moves backward", async () => {
    const clockInBase = punchSubmission(
      "clock-in",
      "2026-12-13T10:00:00.000Z",
    );
    const clockIn = {
      ...clockInBase,
      queueSequence: 1,
      payload: { ...clockInBase.payload, shiftId: "shift-1" },
    };
    const clockOutBase = punchSubmission(
      "clock-out",
      "2026-12-13T09:59:00.000Z",
    );
    const clockOut = {
      ...clockOutBase,
      queueSequence: 2,
      payload: {
        ...clockOutBase.payload,
        action: "clock_out" as const,
        shiftId: "shift-1",
      },
    };
    const store = new MemoryQueueStore([clockOut, clockIn]);
    const delivered: string[] = [];
    let shiftOpen = false;

    await expect(
      flushFieldQueue(store, "project-a", async (submission) => {
        if (submission.kind !== "punch") {
          throw new Error("Expected punch submission.");
        }
        if (submission.payload.action === "clock_in") {
          shiftOpen = true;
        } else if (!shiftOpen) {
          throw new Error("No shift is open.");
        } else {
          shiftOpen = false;
        }
        delivered.push(submission.payload.action);
      }),
    ).resolves.toBe(2);

    expect(delivered).toEqual(["clock_in", "clock_out"]);
  });

  it("keeps a failed submission and stops before later submissions", async () => {
    const first = punchSubmission("first", "2026-12-13T10:00:00.000Z");
    const second = punchSubmission("second", "2026-12-13T10:01:00.000Z");
    const third = punchSubmission("third", "2026-12-13T10:02:00.000Z");
    const store = new MemoryQueueStore([first, second, third]);
    const delivered: string[] = [];

    await expect(
      flushFieldQueue(store, "project-a", async (submission) => {
        delivered.push(submission.id);
        if (submission.id === "second") {
          throw new Error("Temporary sync failure.");
        }
      }),
    ).rejects.toMatchObject({ submissionId: "second" });

    expect(delivered).toEqual(["first", "second"]);
    expect((await store.list()).map(({ id }) => id)).toEqual([
      "second",
      "third",
    ]);
  });

  it("persists the last verified open shift for offline clock-out", async () => {
    const store = new MemoryQueueStore([]);
    const snapshot: CachedFieldShiftSnapshot = {
      projectId: "project-a",
      fetchedAt: "2026-12-13T10:00:00.000Z",
      openShift: {
        shiftId: "shift-1",
        capturedAt: "2026-12-13T09:00:00.000Z",
      },
    };

    await store.putShiftSnapshot(snapshot);

    await expect(store.getShiftSnapshot("project-a")).resolves.toEqual(
      snapshot,
    );
    await expect(store.getShiftSnapshot("project-b")).resolves.toBeNull();
  });
});
