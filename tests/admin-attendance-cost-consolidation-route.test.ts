import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  attendanceFindOne: vi.fn(),
  attendanceFindOneAndUpdate: vi.fn(),
  workPackageFind: vi.fn(),
  startSession: vi.fn(),
  withTransaction: vi.fn(),
  endSession: vi.fn(),
  repository: {},
}));

vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: mocks.requireProjectAccess,
}));

vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: mocks.repository,
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/lib/models/attendance-record", () => ({
  AttendanceRecord: {
    findOne: mocks.attendanceFindOne,
    findOneAndUpdate: mocks.attendanceFindOneAndUpdate,
  },
}));

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { find: mocks.workPackageFind },
}));

vi.mock("mongoose", async (importOriginal) => {
  const actual = await importOriginal<typeof import("mongoose")>();
  return {
    ...actual,
    default: {
      ...actual.default,
      startSession: mocks.startSession,
    },
  };
});

import { AuthorizationError } from "../src/lib/auth";
import { PATCH } from "../src/app/api/admin/projects/[id]/attendance/[recordId]/cost-consolidation/route";

const recordId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const packageId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const expectedUpdatedAt = "2026-03-08T12:00:00.000Z";
const requestInput = {
  expectedUpdatedAt,
  reason: "Confirmed the daily package cost split.",
  packageCosts: [{ workPackageId: packageId, costUsd: 18 }],
  unallocatedCostUsd: 6,
};

function requestWithJson(value: unknown): Request {
  return new Request(
    "http://localhost/api/admin/projects/project_1/attendance/record_1/cost-consolidation",
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(value),
    },
  );
}

function callRoute(value: unknown = requestInput) {
  return PATCH(requestWithJson(value), {
    params: Promise.resolve({ id: "project_1", recordId }),
  });
}

describe("admin attendance cost consolidation route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_admin_1",
      companyId: "company_1",
      projectId: "project_1",
      role: "admin",
    });
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.withTransaction.mockImplementation(
      async (callback: () => Promise<void>) => callback(),
    );
    mocks.startSession.mockResolvedValue({
      withTransaction: mocks.withTransaction,
      endSession: mocks.endSession,
    });
    mocks.attendanceFindOne.mockReturnValue({
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        _id: recordId,
        projectId: "project_1",
        workerId: "worker_1",
        workDate: "2026-03-07",
        approvedHours: 3_600_000,
        allocatedPackageHours: [
          { workPackageId: packageId, durationMs: 2_700_000 },
        ],
        unallocatedHours: 900_000,
        shiftLaborAttributions: [
          {
            shiftId: "shift_1",
            approvedHoursMs: 3_600_000,
            workerType: "general_laborer",
            rateUsd: 24,
            rateEffectiveAt: new Date("2026-03-01T00:00:00.000Z"),
            shiftStartedAt: new Date("2026-03-07T08:00:00.000Z"),
          },
        ],
        updatedAt: new Date(expectedUpdatedAt),
        laborCostConsolidation: {
          status: "needs_review",
          current: {
            totalCostUsd: 24,
            packageCosts: [],
            unallocatedCostUsd: 24,
          },
          auditTrail: [],
        },
      }),
    });
    mocks.workPackageFind.mockReturnValue({
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([{ _id: packageId }]),
    });
    mocks.attendanceFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue({ _id: recordId }),
    });
  });

  it("confirms project-scoped cost allocations in a transaction with an audit reason", async () => {
    const response = await callRoute();
    const [, update, options] =
      mocks.attendanceFindOneAndUpdate.mock.calls[0];

    expect(response.status).toBe(200);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      "project_1",
      ["admin"],
      mocks.repository,
    );
    expect(mocks.attendanceFindOne).toHaveBeenCalledWith({
      _id: recordId,
      projectId: "project_1",
    });
    expect(mocks.workPackageFind).toHaveBeenCalledWith({
      _id: { $in: [packageId] },
      projectId: "project_1",
    });
    expect(update.$set.updatedAt.getTime()).toBeGreaterThan(
      new Date(requestInput.expectedUpdatedAt).getTime(),
    );
    expect(options.timestamps).toBe(false);
    expect(options.session).toBeTruthy();
    expect(update.$set.laborCostConsolidation).toMatchObject({
      status: "confirmed",
      current: {
        totalCostUsd: 24,
        packageCosts: [{ workPackageId: packageId, costUsd: 18 }],
        unallocatedCostUsd: 6,
      },
      auditTrail: [
        {
          byAdminId: "clerk_admin_1",
          reason: "Confirmed the daily package cost split.",
        },
      ],
    });
    expect(mocks.withTransaction).toHaveBeenCalledOnce();
    expect(mocks.endSession).toHaveBeenCalledOnce();
  });

  it("rejects cost allocations that do not sum to shift-derived daily cost", async () => {
    const response = await callRoute({
      ...requestInput,
      unallocatedCostUsd: 5,
    });

    expect(response.status).toBe(400);
    expect(mocks.attendanceFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("does not confirm legacy hours without complete shift rate attribution", async () => {
    mocks.attendanceFindOne.mockReturnValue({
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        projectId: "project_1",
        approvedHours: 3_600_000,
        allocatedPackageHours: [
          { workPackageId: packageId, durationMs: 3_600_000 },
        ],
        unallocatedHours: 0,
        shiftLaborAttributions: [],
        updatedAt: new Date(expectedUpdatedAt),
      }),
    });

    const response = await callRoute({
      ...requestInput,
      packageCosts: [{ workPackageId: packageId, costUsd: 24 }],
      unallocatedCostUsd: 0,
    });

    expect(response.status).toBe(400);
    expect(mocks.attendanceFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects package costs for packages outside the project", async () => {
    mocks.workPackageFind.mockReturnValue({
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    });

    const response = await callRoute();

    expect(response.status).toBe(400);
    expect(mocks.attendanceFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("stops without database access when company admin authorization fails", async () => {
    mocks.requireProjectAccess.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "Project access is required"),
    );

    const response = await callRoute();

    expect(response.status).toBe(403);
    expect(mocks.connectMongo).not.toHaveBeenCalled();
    expect(mocks.attendanceFindOne).not.toHaveBeenCalled();
  });
});
