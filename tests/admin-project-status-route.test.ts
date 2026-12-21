import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "../src/lib/auth";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  projectFindOne: vi.fn(),
  projectFindOneAndUpdate: vi.fn(),
  workPackageFind: vi.fn(),
  userProfileFind: vi.fn(),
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
    findOneAndUpdate: mocks.projectFindOneAndUpdate,
  },
}));

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { find: mocks.workPackageFind },
}));

vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: { find: mocks.userProfileFind },
}));

import { PATCH } from "../src/app/api/admin/projects/[id]/status/route";

const updatedAt = new Date("2026-03-07T12:00:00.000Z");

function currentProject(overrides: Record<string, unknown> = {}) {
  return {
    _id: "project_1",
    companyId: "company_1",
    status: "active",
    updatedAt,
    assignedWorkerIds: ["worker_1"],
    maxDailyHoursPerWorker: 8,
    workPackageScheduleRevision: 4,
    ...overrides,
  };
}

function projectQuery(value: unknown) {
  return {
    select: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
}

function updateQuery(value: unknown) {
  return {
    lean: vi.fn().mockResolvedValue(value),
  };
}

function statusRequest(value: unknown): Request {
  return new Request("http://localhost/api/admin/projects/project_1/status", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  });
}

function configurePlanningSchedule(targetHours = 8): void {
  mocks.projectFindOne.mockReturnValue(
    projectQuery(currentProject({ status: "planning" })),
  );
  mocks.workPackageFind.mockReturnValue(
    projectQuery([
      {
        _id: "package_1",
        name: "Concrete slab",
        targetHours,
        primaryWorkerType: "general_laborer",
        laborSchedule: [
          {
            workerId: "worker_1",
            workDate: "2026-03-07",
            plannedHours: 8,
          },
        ],
      },
    ]),
  );
  mocks.userProfileFind.mockReturnValue(
    projectQuery([{ _id: "worker_1", trade: "general_laborer" }]),
  );
}

describe("admin project status route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_admin_1",
      companyId: "company_1",
      projectId: "project_1",
      role: "admin",
    });
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.projectFindOne.mockReturnValue(projectQuery(currentProject()));
    mocks.projectFindOneAndUpdate.mockReturnValue(
      updateQuery(
        currentProject({
          status: "archived",
          statusBeforeArchive: "active",
        }),
      ),
    );
    mocks.workPackageFind.mockReturnValue(projectQuery([]));
    mocks.userProfileFind.mockReturnValue(projectQuery([]));
  });

  it("archives the project and records its previous status without touching linked records", async () => {
    const response = await PATCH(
      statusRequest({ action: "archive" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      project: {
        id: "project_1",
        status: "archived",
        statusBeforeArchive: "active",
      },
    });
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      "project_1",
      ["admin"],
      mocks.repository,
    );
    expect(mocks.projectFindOne).toHaveBeenCalledWith({
      _id: "project_1",
      companyId: "company_1",
    });
    expect(mocks.projectFindOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: "project_1",
        companyId: "company_1",
        status: "active",
        updatedAt,
      },
      {
        $set: {
          status: "archived",
          statusBeforeArchive: "active",
        },
      },
      { new: true, runValidators: true },
    );
  });

  it("restores a newly archived project to its saved status and clears that status", async () => {
    mocks.projectFindOne.mockReturnValue(
      projectQuery(
        currentProject({
          status: "archived",
          statusBeforeArchive: "completed",
        }),
      ),
    );
    mocks.projectFindOneAndUpdate.mockReturnValue(
      updateQuery(currentProject({ status: "completed" })),
    );

    const response = await PATCH(
      statusRequest({ action: "restore" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      project: { id: "project_1", status: "completed" },
    });
    expect(mocks.projectFindOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: "project_1",
        companyId: "company_1",
        status: "archived",
        updatedAt,
      },
      {
        $set: { status: "completed" },
        $unset: { statusBeforeArchive: 1 },
      },
      { new: true, runValidators: true },
    );
  });

  it("requires an admin-selected status when a legacy archive has none saved", async () => {
    mocks.projectFindOne.mockReturnValue(
      projectQuery(currentProject({ status: "archived" })),
    );

    const response = await PATCH(
      statusRequest({ action: "restore" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "Choose a project status before restoring this archived project.",
    });
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("uses the chosen status to restore a legacy archived project", async () => {
    mocks.projectFindOne.mockReturnValue(
      projectQuery(currentProject({ status: "archived" })),
    );
    mocks.projectFindOneAndUpdate.mockReturnValue(
      updateQuery(currentProject({ status: "planning" })),
    );

    const response = await PATCH(
      statusRequest({ action: "restore", restoreStatus: "planning" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.projectFindOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: "project_1",
        companyId: "company_1",
        status: "archived",
        updatedAt,
      },
      {
        $set: { status: "planning" },
        $unset: { statusBeforeArchive: 1 },
      },
      { new: true, runValidators: true },
    );
  });

  it("rejects a stale status update instead of overwriting concurrent changes", async () => {
    mocks.projectFindOneAndUpdate.mockReturnValue(updateQuery(null));

    const response = await PATCH(
      statusRequest({ action: "archive" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: "Project status changed while you were saving. Reload and try again.",
    });
  });

  it("activates a planning project after validating its saved labor plan", async () => {
    configurePlanningSchedule();
    mocks.projectFindOneAndUpdate.mockReturnValue(
      updateQuery(currentProject({ status: "active" })),
    );

    const response = await PATCH(
      statusRequest({ action: "finishSetup" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      project: { id: "project_1", status: "active" },
    });
    expect(mocks.workPackageFind).toHaveBeenCalledWith({
      projectId: "project_1",
    });
    expect(mocks.userProfileFind).toHaveBeenCalledWith({
      companyId: "company_1",
      role: "worker",
      $or: [
        { isActive: { $ne: false } },
        { _id: { $in: ["worker_1"] } },
      ],
    });
    expect(mocks.projectFindOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: "project_1",
        companyId: "company_1",
        status: "planning",
        updatedAt,
        assignedWorkerIds: ["worker_1"],
        maxDailyHoursPerWorker: 8,
        workPackageScheduleRevision: 4,
      },
      { $set: { status: "active" } },
      { returnDocument: "after", runValidators: true },
    );
  });

  it("rejects an incomplete saved labor plan without activating the project", async () => {
    configurePlanningSchedule(16);

    const response = await PATCH(
      statusRequest({ action: "finishSetup" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error:
        "The saved work-package schedule is incomplete or invalid. Review it before finishing setup.",
    });
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it.each(["active", "completed", "archived"] as const)(
    "does not change a %s project when setup is finished",
    async (status) => {
      mocks.projectFindOne.mockReturnValue(
        projectQuery(currentProject({ status })),
      );

      const response = await PATCH(
        statusRequest({ action: "finishSetup" }),
        { params: Promise.resolve({ id: "project_1" }) },
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        project: { id: "project_1", status },
      });
      expect(mocks.workPackageFind).not.toHaveBeenCalled();
      expect(mocks.userProfileFind).not.toHaveBeenCalled();
      expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it("requires the validated project plan to remain current before activating", async () => {
    configurePlanningSchedule();
    mocks.projectFindOneAndUpdate.mockReturnValue(updateQuery(null));

    const response = await PATCH(
      statusRequest({ action: "finishSetup" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error:
        "Project setup changed while you were finishing it. Reload and review setup again.",
    });
    expect(mocks.projectFindOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        assignedWorkerIds: ["worker_1"],
        maxDailyHoursPerWorker: 8,
        workPackageScheduleRevision: 4,
      }),
      { $set: { status: "active" } },
      { returnDocument: "after", runValidators: true },
    );
  });

  it("surfaces denied Admin access without reading or updating the project", async () => {
    mocks.requireProjectAccess.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "Project access is required"),
    );

    const response = await PATCH(
      statusRequest({ action: "archive" }),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: "Project access is required",
    });
    expect(mocks.projectFindOne).not.toHaveBeenCalled();
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });
});
