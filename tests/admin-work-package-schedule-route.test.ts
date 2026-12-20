import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  projectFindOne: vi.fn(),
  projectUpdateOne: vi.fn(),
  workPackageFindOne: vi.fn(),
  workPackageFind: vi.fn(),
  workPackageFindOneAndUpdate: vi.fn(),
  userProfileFind: vi.fn(),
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

vi.mock("../src/lib/models/project", () => ({
  Project: {
    findOne: mocks.projectFindOne,
    updateOne: mocks.projectUpdateOne,
  },
}));

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: {
    find: mocks.workPackageFind,
    findOne: mocks.workPackageFindOne,
    findOneAndUpdate: mocks.workPackageFindOneAndUpdate,
  },
}));

vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: { find: mocks.userProfileFind },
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

import { PATCH } from "../src/app/api/admin/projects/[id]/work-packages/[packageId]/route";

const workerId = "dddddddddddddddddddddddd";
const packageId = "cccccccccccccccccccccccc";
const expectedUpdatedAt = "2026-03-08T12:00:00.000Z";
const existingPackage = {
  _id: packageId,
  projectId: "project_1",
  name: "Foundation",
  unit: "CY",
  plannedQuantity: 100,
  targetHours: 20,
  primaryWorkerType: "general_laborer",
  activityWindowStart: new Date("2026-03-01T00:00:00.000Z"),
  activityWindowEnd: new Date("2026-03-31T00:00:00.000Z"),
  laborSchedule: [],
  updatedAt: new Date(expectedUpdatedAt),
};
const otherPackage = {
  _id: "eeeeeeeeeeeeeeeeeeeeeeee",
  projectId: "project_1",
  name: "Site cleanup",
  targetHours: 4,
  primaryWorkerType: "general_laborer",
  laborSchedule: [
    {
      workerId,
      workDate: "2026-03-12",
      plannedHours: 4,
    },
  ],
};

function sessionQuery(value: unknown) {
  return {
    session: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
}

function scheduleRequest(laborSchedule: unknown): Request {
  return new Request(
    `http://localhost/api/admin/projects/project_1/work-packages/${packageId}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Foundation",
        unit: "CY",
        plannedQuantity: 100,
        targetHours: 20,
        primaryWorkerType: "general_laborer",
        activityWindowStart: "2026-03-01",
        activityWindowEnd: "2026-03-31",
        laborSchedule,
        expectedUpdatedAt,
      }),
    },
  );
}

describe("admin work-package labor schedule route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_admin_1",
      companyId: "company_1",
      projectId: "project_1",
      role: "admin",
    });
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.withTransaction.mockImplementation((callback) => callback());
    mocks.startSession.mockResolvedValue({
      withTransaction: mocks.withTransaction,
      endSession: mocks.endSession,
    });
    mocks.projectFindOne.mockReturnValue(
      sessionQuery({
        _id: "project_1",
        companyId: "company_1",
        assignedWorkerIds: [workerId],
        maxDailyHoursPerWorker: 8,
      }),
    );
    mocks.projectUpdateOne.mockResolvedValue({ modifiedCount: 1 });
    mocks.workPackageFindOne.mockReturnValue(sessionQuery(existingPackage));
    mocks.workPackageFind.mockReturnValue(
      sessionQuery([existingPackage, otherPackage]),
    );
    mocks.workPackageFindOneAndUpdate.mockReturnValue(
      sessionQuery({ ...existingPackage }),
    );
    mocks.userProfileFind.mockReturnValue(
      sessionQuery([
        {
          _id: workerId,
          role: "worker",
          trade: "general_laborer",
        },
      ]),
    );
  });

  it("rejects a schedule that exceeds the worker's daily capacity across packages", async () => {
    const response = await PATCH(
      scheduleRequest([
        {
          workerId,
          workDate: "2026-03-12",
          plannedHours: 5,
        },
      ]),
      {
        params: Promise.resolve({
          id: "project_1",
          packageId,
        }),
      },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        error: expect.stringMatching(/daily capacity/i),
      }),
    );
    expect(mocks.workPackageFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects fractional hours that exceed daily capacity", async () => {
    const response = await PATCH(
      scheduleRequest([
        {
          workerId,
          workDate: "2026-03-12",
          plannedHours: 4.004,
        },
      ]),
      {
        params: Promise.resolve({
          id: "project_1",
          packageId,
        }),
      },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        error: expect.stringMatching(/daily capacity/i),
      }),
    );
    expect(mocks.workPackageFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("persists an explicit daily schedule when the shared capacity is not exceeded", async () => {
    const laborSchedule = [
      {
        workerId,
        workDate: "2026-03-12",
        plannedHours: 4,
      },
    ];

    const response = await PATCH(
      scheduleRequest(laborSchedule),
      {
        params: Promise.resolve({
          id: "project_1",
          packageId,
        }),
      },
    );

    expect(response.status).toBe(200);
    const [, update] = mocks.workPackageFindOneAndUpdate.mock.calls[0];
    expect(update.$set.laborSchedule).toEqual(laborSchedule);
    expect(mocks.projectUpdateOne).toHaveBeenCalled();
  });
});
