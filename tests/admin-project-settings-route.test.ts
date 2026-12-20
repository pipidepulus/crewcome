import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  resolveProjectTimeZone: vi.fn(),
  projectFindOne: vi.fn(),
  projectFindOneAndUpdate: vi.fn(),
  workPackageFind: vi.fn(),
  userProfileFindOne: vi.fn(),
  userProfileFind: vi.fn(),
  userProfileUpdateMany: vi.fn(),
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

vi.mock("../src/services/jobsite-geocoding", () => ({
  resolveProjectTimeZone: mocks.resolveProjectTimeZone,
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

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { find: mocks.workPackageFind },
}));

vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: {
    findOne: mocks.userProfileFindOne,
    find: mocks.userProfileFind,
    updateMany: mocks.userProfileUpdateMany,
  },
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

import { PATCH } from "../src/app/api/admin/projects/[id]/route";

const supervisorId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const workerId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const expectedUpdatedAt = "2026-03-07T12:00:00.000Z";

function currentProject() {
  return {
    _id: "project_1",
    companyId: "company_1",
    name: "Warehouse",
    code: "WH-01",
    address: "123 Jobsite Avenue",
    usZipCode: "60601",
    usStateCode: "IL",
    timeZone: "America/Chicago",
    timeZoneHistory: [],
    supervisorId,
    assignedWorkerIds: [workerId],
    geofence: {
      type: "Polygon",
      coordinates: [
        [
          [-87.63, 41.88],
          [-87.62, 41.88],
          [-87.62, 41.89],
          [-87.63, 41.88],
        ],
      ],
    },
    gpsAccuracyThresholdMeters: 50,
    maxDailyHoursPerWorker: 8,
    subZones: [],
    laborRatesUsd: { general_laborer: 24 },
    laborRateHistory: [
      {
        workerType: "general_laborer",
        rateUsd: 24,
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
        confirmedByAdminId: "clerk_admin_1",
      },
    ],
    createdByAdminId: "clerk_admin_1",
    updatedAt: new Date(expectedUpdatedAt),
  };
}

function settingsInput(overrides: Record<string, unknown> = {}) {
  return {
    name: "Warehouse Expansion",
    code: "WH-02",
    address: "123 Jobsite Avenue",
    usZipCode: "60601",
    usStateCode: "IL",
    timeZone: "Pacific/Honolulu",
    supervisorId,
    assignedWorkerIds: [workerId],
    geofence: currentProject().geofence,
    gpsAccuracyThresholdMeters: 50,
    subZones: [],
    laborRatesUsd: {
      general_laborer: 28,
      concrete_finisher: 35,
    },
    expectedUpdatedAt,
    ...overrides,
  };
}

function settingsRequest(value: unknown): Request {
  return new Request("http://localhost/api/admin/projects/project_1", {
    method: "PATCH",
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

describe("admin project settings route", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-08T09:30:00.000Z"));
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_admin_1",
      companyId: "company_1",
      projectId: "project_1",
      role: "admin",
    });
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.resolveProjectTimeZone.mockResolvedValue({
      ok: true,
      timeZone: "America/Denver",
    });
    mocks.withTransaction.mockImplementation((callback) => callback());
    mocks.startSession.mockResolvedValue({
      withTransaction: mocks.withTransaction,
      endSession: mocks.endSession,
    });
    mocks.userProfileUpdateMany.mockImplementation(async (filter: {
      $or: Array<{ _id: string | { $in: string[] } }>;
    }) => ({
      modifiedCount: filter.$or.reduce(
        (count: number, condition) =>
          count +
          (typeof condition._id === "string" ? 1 : condition._id.$in.length),
        0,
      ),
    }));
    mocks.projectFindOne.mockReturnValue(sessionQuery(currentProject()));
    mocks.workPackageFind.mockReturnValue(sessionQuery([]));
    mocks.userProfileFindOne.mockReturnValue(
      sessionQuery({ _id: supervisorId }),
    );
    mocks.userProfileFind.mockReturnValue(sessionQuery([{ _id: workerId }]));
    mocks.projectFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        ...currentProject(),
        name: "Warehouse Expansion",
      }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scopes updates and appends only changed rates and time-zone history", async () => {
    const response = await PATCH(
      settingsRequest(settingsInput()),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      "project_1",
      ["admin"],
      mocks.repository,
    );
    expect(mocks.projectFindOne).toHaveBeenCalledWith({
      _id: "project_1",
      companyId: "company_1",
    });
    expect(mocks.resolveProjectTimeZone).toHaveBeenCalledWith(
      "123 Jobsite Avenue 60601 IL",
    );
    expect(mocks.userProfileFindOne).toHaveBeenCalledWith({
      _id: supervisorId,
      companyId: "company_1",
      role: "supervisor",
      $or: [
        { isActive: { $ne: false } },
        { _id: supervisorId },
      ],
    });
    expect(mocks.userProfileFind).toHaveBeenCalledWith({
      _id: { $in: [workerId] },
      companyId: "company_1",
      role: "worker",
      $or: [
        { isActive: { $ne: false } },
        { _id: { $in: [workerId] } },
      ],
    });

    const [filter, update] = mocks.projectFindOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({
      _id: "project_1",
      companyId: "company_1",
      updatedAt: new Date(expectedUpdatedAt),
    });
    expect(update.$set).toEqual(
      expect.objectContaining({
        name: "Warehouse Expansion",
        code: "WH-02",
        supervisorId,
        assignedWorkerIds: [workerId],
        maxDailyHoursPerWorker: 8,
        laborRatesUsd: {
          general_laborer: 28,
          concrete_finisher: 35,
        },
      }),
    );
    expect(update.$set).not.toHaveProperty("companyId");
    expect(update.$push.timeZoneHistory).toEqual({
      timeZone: "America/Denver",
      effectiveAt: new Date("2026-03-08T09:30:00.000Z"),
      confirmedByAdminId: "clerk_admin_1",
    });
    expect(update.$push.laborRateHistory.$each).toEqual(
      expect.arrayContaining([
        {
          workerType: "general_laborer",
          rateUsd: 28,
          effectiveAt: new Date("2026-03-08T09:30:00.000Z"),
          confirmedByAdminId: "clerk_admin_1",
        },
        {
          workerType: "concrete_finisher",
          rateUsd: 35,
          effectiveAt: new Date("2026-03-08T09:30:00.000Z"),
          confirmedByAdminId: "clerk_admin_1",
        },
      ]),
    );
    expect(update.$push.laborRateHistory.$each).toHaveLength(2);
    expect(mocks.projectFindOneAndUpdate.mock.calls[0][2]).toEqual({
      new: true,
      runValidators: true,
      session: expect.any(Object),
    });
  });

  it("rejects a daily limit that would overbook an existing package schedule", async () => {
    mocks.userProfileFind.mockReturnValue(
      sessionQuery([
        {
          _id: workerId,
          trade: "general_laborer",
        },
      ]),
    );
    mocks.workPackageFind.mockReturnValue(
      sessionQuery([
        {
          _id: "cccccccccccccccccccccccc",
          name: "Foundation",
          targetHours: 6,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId,
              workDate: "2026-03-12",
              plannedHours: 6,
            },
          ],
        },
      ]),
    );

    const response = await PATCH(
      settingsRequest(settingsInput({ maxDailyHoursPerWorker: 4 })),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        error: expect.stringMatching(/daily capacity/i),
      }),
    );
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("persists the site address when saving project settings", async () => {
    const response = await PATCH(
      settingsRequest(settingsInput({ address: "123 Jobsite Avenue" })),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(200);
    const [, update] = mocks.projectFindOneAndUpdate.mock.calls[0];
    expect(update.$set).toHaveProperty("address", "123 Jobsite Avenue");
  });

  it("rejects project settings without a site address", async () => {
    const response = await PATCH(
      settingsRequest(settingsInput({ address: "" })),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.resolveProjectTimeZone).not.toHaveBeenCalled();
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("blocks project updates when the jobsite time zone is ambiguous", async () => {
    mocks.resolveProjectTimeZone.mockResolvedValue({
      ok: false,
      status: 400,
      error: "Unable to determine a unique time zone for this jobsite.",
    });

    const response = await PATCH(
      settingsRequest(settingsInput()),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to determine a unique time zone for this jobsite.",
    });
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects team members outside the project company without updating", async () => {
    mocks.userProfileFindOne.mockReturnValue(sessionQuery(null));

    const response = await PATCH(
      settingsRequest(settingsInput()),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects adding inactive workers not already assigned to the project", async () => {
    const inactiveWorkerId = "cccccccccccccccccccccccc";
    mocks.userProfileFind.mockReturnValue(sessionQuery([]));

    const response = await PATCH(
      settingsRequest(settingsInput({ assignedWorkerIds: [inactiveWorkerId] })),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.userProfileFind).toHaveBeenCalledWith({
      _id: { $in: [inactiveWorkerId] },
      companyId: "company_1",
      role: "worker",
      $or: [
        { isActive: { $ne: false } },
        { _id: { $in: [workerId] } },
      ],
    });
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects a crew assignment if a profile changes before reservation", async () => {
    const newWorkerId = "cccccccccccccccccccccccc";
    mocks.userProfileFind.mockReturnValue(
      sessionQuery([{ _id: newWorkerId }]),
    );
    mocks.userProfileUpdateMany.mockResolvedValue({ modifiedCount: 0 });

    const response = await PATCH(
      settingsRequest(settingsInput({ assignedWorkerIds: [newWorkerId] })),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "Project crew changed while it was being assigned. Reload and try again.",
    });
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
    expect(mocks.userProfileUpdateMany).toHaveBeenCalledWith(
      {
        companyId: "company_1",
        isActive: { $ne: false },
        $or: [
          {
            _id: { $in: [newWorkerId] },
            role: "worker",
          },
        ],
      },
      { $inc: { __v: 1 } },
      { session: expect.any(Object), timestamps: false },
    );
    expect(mocks.endSession).toHaveBeenCalledOnce();
  });

  it("rejects stale project settings before validating team changes", async () => {
    const response = await PATCH(
      settingsRequest(settingsInput({ expectedUpdatedAt: "2026-03-06T12:00:00.000Z" })),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(409);
    expect(mocks.userProfileFindOne).not.toHaveBeenCalled();
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects removing a configured rate instead of losing its effective history", async () => {
    const response = await PATCH(
      settingsRequest(
        settingsInput({ laborRatesUsd: { concrete_finisher: 35 } }),
      ),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.userProfileFindOne).not.toHaveBeenCalled();
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("requires sub-zones in the update snapshot instead of clearing them by default", async () => {
    const response = await PATCH(
      settingsRequest(settingsInput({ subZones: undefined })),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.projectFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("reports concurrent updates when the compare-and-swap no longer matches", async () => {
    mocks.projectFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });

    const response = await PATCH(
      settingsRequest(settingsInput()),
      { params: Promise.resolve({ id: "project_1" }) },
    );

    expect(response.status).toBe(409);
  });
});
