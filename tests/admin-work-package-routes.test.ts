import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  workPackageCreate: vi.fn(),
  workPackageFindOne: vi.fn(),
  workPackageFind: vi.fn(),
  workPackageFindOneAndUpdate: vi.fn(),
  projectFindOne: vi.fn(),
  projectUpdateOne: vi.fn(),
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

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: {
    create: mocks.workPackageCreate,
    find: mocks.workPackageFind,
    findOne: mocks.workPackageFindOne,
    findOneAndUpdate: mocks.workPackageFindOneAndUpdate,
  },
}));

vi.mock("../src/lib/models/project", () => ({
  Project: {
    findOne: mocks.projectFindOne,
    updateOne: mocks.projectUpdateOne,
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

import { POST } from "../src/app/api/admin/projects/[id]/work-packages/route";
import { PATCH } from "../src/app/api/admin/projects/[id]/work-packages/[packageId]/route";

const packageId = "cccccccccccccccccccccccc";
const packageInput = {
  name: "Foundation",
  unit: "CY",
  plannedQuantity: 125,
  targetHours: 40,
  primaryWorkerType: "general_laborer",
  activityWindowStart: "2026-03-01",
  activityWindowEnd: "2026-03-31",
};
const packageUpdatedAt = "2026-03-08T12:00:00.000Z";

function requestWithJson(method: string, value: unknown): Request {
  return new Request("http://localhost/api/admin/projects/project_1/work-packages", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  });
}

function sessionQuery(value: unknown) {
  return {
    session: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
}

describe("admin project work package routes", () => {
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
    mocks.workPackageCreate.mockResolvedValue([{
      _id: packageId,
      projectId: "project_1",
      ...packageInput,
    }]);
    mocks.projectFindOne.mockReturnValue(
      sessionQuery({
        _id: "project_1",
        companyId: "company_1",
        assignedWorkerIds: [],
        subZones: [],
        maxDailyHoursPerWorker: 8,
      }),
    );
    mocks.projectUpdateOne.mockResolvedValue({ matchedCount: 1 });
    mocks.workPackageFind.mockReturnValue(sessionQuery([]));
    mocks.userProfileFind.mockReturnValue(sessionQuery([]));
    mocks.workPackageFindOne.mockReturnValue(
      sessionQuery({
        _id: packageId,
        projectId: "project_1",
        primaryWorkerType: "general_laborer",
        updatedAt: new Date(packageUpdatedAt),
      }),
    );
    mocks.workPackageFindOneAndUpdate.mockReturnValue(
      sessionQuery({
        _id: packageId,
        projectId: "project_1",
        ...packageInput,
        name: "Foundation East",
      }),
    );
  });

  it("creates a project-scoped package with server-owned project identity", async () => {
    const response = await POST(
      requestWithJson("POST", {
        ...packageInput,
        projectId: "another_project",
      }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      _id: packageId,
      projectId: "project_1",
    });
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      "project_1",
      ["admin"],
      mocks.repository,
    );
    expect(mocks.workPackageCreate).toHaveBeenCalledWith(
      [
        {
          ...packageInput,
          projectId: "project_1",
          activityWindowStart: new Date("2026-03-01T00:00:00.000Z"),
          activityWindowEnd: new Date("2026-03-31T00:00:00.000Z"),
        },
      ],
      { session: expect.any(Object) },
    );
    expect(mocks.projectUpdateOne).toHaveBeenCalledWith(
      {
        _id: "project_1",
        companyId: "company_1",
      },
      { $inc: { workPackageScheduleRevision: 1 } },
      { session: expect.any(Object), timestamps: false },
    );
  });

  it("rejects a sub-zone not belonging to the authorized project", async () => {
    mocks.projectFindOne.mockReturnValue(
      sessionQuery({
        subZones: [{ zoneId: "zone_a" }],
      }),
    );

    const response = await POST(
      requestWithJson("POST", { ...packageInput, subZoneId: "zone_other" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.workPackageCreate).not.toHaveBeenCalled();
    expect(mocks.projectUpdateOne).not.toHaveBeenCalled();
  });

  it("updates only a package found within the authorized project", async () => {
    const response = await PATCH(
      requestWithJson("PATCH", {
        ...packageInput,
        name: "Foundation East",
        expectedUpdatedAt: packageUpdatedAt,
      }),
      {
        params: Promise.resolve({
          id: "project_1",
          packageId,
        }),
      },
    );

    expect(response.status).toBe(200);
    expect(mocks.workPackageFindOne).toHaveBeenCalledWith({
      _id: packageId,
      projectId: "project_1",
    });
    expect(mocks.workPackageFindOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: packageId,
        projectId: "project_1",
        updatedAt: new Date(packageUpdatedAt),
      },
      expect.objectContaining({
        $set: expect.objectContaining({
          name: "Foundation East",
          activityWindowStart: new Date("2026-03-01T00:00:00.000Z"),
          activityWindowEnd: new Date("2026-03-31T00:00:00.000Z"),
        }),
      }),
      {
        new: true,
        runValidators: true,
        session: expect.any(Object),
      },
    );
    const [, update] = mocks.workPackageFindOneAndUpdate.mock.calls[0];
    expect(update.$set).not.toHaveProperty("projectId");
  });

  it("rejects a stale package revision without overwriting newer settings", async () => {
    const response = await PATCH(
      requestWithJson("PATCH", {
        ...packageInput,
        expectedUpdatedAt: "2026-03-07T12:00:00.000Z",
      }),
      {
        params: Promise.resolve({
          id: "project_1",
          packageId,
        }),
      },
    );

    expect(response.status).toBe(409);
    expect(mocks.workPackageFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("does not mutate packages from another project", async () => {
    mocks.workPackageFindOne.mockReturnValue(sessionQuery(null));

    const response = await PATCH(
      requestWithJson("PATCH", {
        ...packageInput,
        expectedUpdatedAt: packageUpdatedAt,
      }),
      {
        params: Promise.resolve({
          id: "project_1",
          packageId,
        }),
      },
    );

    expect(response.status).toBe(404);
    expect(mocks.workPackageFindOneAndUpdate).not.toHaveBeenCalled();
  });
});
