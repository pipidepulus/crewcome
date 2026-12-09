import { expect, test } from "vitest";
import {
  approveAndAllocateAttendance,
  type ApproveAttendanceInput,
  type AtomicTransactionRunner,
} from "../src/services/attendance-service";

function makeRunner(): AtomicTransactionRunner {
  return async <T>(fn: () => Promise<T>) => {
    return fn();
  };
}

function makeServices(overrides: {
  existingRecord?: { approvedHours: number; allocations: Array<{ workPackageId: string; durationMs: number }>; unallocatedHours: number } | null;
  supervisorId: string;
  saveCalls?: Array<unknown>;
} = { existingRecord: null, supervisorId: "supervisor-default", saveCalls: [] }) {
  const existingRecord = overrides.existingRecord ?? null;
  const saveCalls: Array<unknown> = overrides.saveCalls ?? [];
  return {
    getAttendanceRecord: async () => existingRecord,
    saveAttendanceRecord: async (record: unknown) => {
      saveCalls.push(record);
    },
    getProjectSupervisorId: async () => overrides.supervisorId,
  };
}

test("approveAndAllocateAttendance rejects when approver is the worker's own supervisor and approves their own hours", async () => {
  const workerId = "worker-1";
  const supervisorId = "supervisor-1";
  const input: ApproveAttendanceInput = {
    projectId: "project-1",
    workerId,
    workDate: "2026-11-05",
    approvedBy: workerId, // same as worker: self-approval not allowed
    approverRole: "supervisor",
    approvedHours: 8 * 3_600_000,
    allocatedPackageHours: [{ workPackageId: "slab", durationMs: 8 * 3_600_000 }],
  };
  const result = await approveAndAllocateAttendance(
    input,
    makeRunner(),
    makeServices({ supervisorId })
  );
  expect(result.success).toBe(false);
  expect(result.reason).toMatch(/own/);
});

test("approveAndAllocateAttendance allows supervisor to approve a different worker's hours", async () => {
  const workerId = "worker-1";
  const supervisorId = "supervisor-1";
  const input: ApproveAttendanceInput = {
    projectId: "project-1",
    workerId,
    workDate: "2026-11-05",
    approvedBy: supervisorId, // different from worker: allowed
    approverRole: "supervisor",
    approvedHours: 8 * 3_600_000,
    allocatedPackageHours: [{ workPackageId: "slab", durationMs: 8 * 3_600_000 }],
  };
  const saveCalls: Array<unknown> = [];
  const result = await approveAndAllocateAttendance(
    input,
    makeRunner(),
    makeServices({ supervisorId, saveCalls })
  );
  expect(result.success).toBe(true);
  expect(saveCalls).toHaveLength(1);
});

test("approveAndAllocateAttendance preserves reconciliation invariant approved === allocated + unallocated", async () => {
  const workerId = "worker-1";
  const supervisorId = "supervisor-1";
  const input: ApproveAttendanceInput = {
    projectId: "project-1",
    workerId,
    workDate: "2026-11-05",
    approvedBy: supervisorId,
    approverRole: "supervisor",
    approvedHours: 10 * 3_600_000,
    allocatedPackageHours: [
      { workPackageId: "slab", durationMs: 6 * 3_600_000 },
      { workPackageId: "steel", durationMs: 2 * 3_600_000 },
    ],
  };
  const saveCalls: Array<unknown> = [];
  const result = await approveAndAllocateAttendance(
    input,
    makeRunner(),
    makeServices({ supervisorId, saveCalls })
  );
  expect(result.success).toBe(true);
  const saved = saveCalls[0] as { unallocatedHours: number };
  expect(saved.unallocatedHours).toBe(2 * 3_600_000); // 10h - 6h - 2h = 2h unallocated (in ms)
});
