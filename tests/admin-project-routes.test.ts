import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  connectMongo: vi.fn(),
  resolveProjectTimeZone: vi.fn(),
  projectFind: vi.fn(),
  projectCreate: vi.fn(),
  userProfileFindOne: vi.fn(),
  userProfileFind: vi.fn(),
  userProfileUpdateMany: vi.fn(),
  startSession: vi.fn(),
  withTransaction: vi.fn(),
  endSession: vi.fn(),
}));

vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return {
    ...actual,
    requireCompanyRole: mocks.requireCompanyRole,
  };
});

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/services/jobsite-geocoding", () => ({
  resolveProjectTimeZone: mocks.resolveProjectTimeZone,
}));

vi.mock("../src/lib/models/project", () => ({
  Project: {
    find: mocks.projectFind,
    create: mocks.projectCreate,
  },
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

import { GET, POST } from "../src/app/api/admin/projects/route";

const principal = {
  userId: "clerk_admin_1",
  companyId: "company_1",
  role: "admin" as const,
};

const projectInput = {
  name: "Warehouse",
  code: "WH-01",
  address: "123 Jobsite Avenue",
  usZipCode: "60601",
  usStateCode: "IL",
  timeZone: "Pacific/Honolulu",
  supervisorId: "aaaaaaaaaaaaaaaaaaaaaaaa",
  assignedWorkerIds: ["bbbbbbbbbbbbbbbbbbbbbbbb"],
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
  subZones: [],
  laborRatesUsd: { general_laborer: 24 },
};

function requestWithJson(method: string, value: unknown): Request {
  return new Request("http://localhost/api/admin/projects", {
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

describe("admin project collection route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCompanyRole.mockResolvedValue(principal);
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.resolveProjectTimeZone.mockResolvedValue({
      ok: true,
      timeZone: "America/Chicago",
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
  });

  it("lists only the signed-in admin's company projects", async () => {
    const projects = [{ _id: "project_1", companyId: "company_1" }];
    const lean = vi.fn().mockResolvedValue(projects);
    const sort = vi.fn().mockReturnValue({ lean });
    mocks.projectFind.mockReturnValue({ sort });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(mocks.projectFind).toHaveBeenCalledWith({
      companyId: "company_1",
    });
    await expect(response.json()).resolves.toEqual(projects);
  });

  it("creates a project with server-derived company, time zone, and audit fields", async () => {
    const supervisor = { _id: projectInput.supervisorId };
    const worker = { _id: projectInput.assignedWorkerIds[0] };
    mocks.userProfileFindOne.mockReturnValue(sessionQuery(supervisor));
    mocks.userProfileFind.mockReturnValue(sessionQuery([worker]));
    mocks.projectCreate.mockResolvedValue([{
      _id: "project_1",
      companyId: "company_1",
    }]);

    const response = await POST(
      requestWithJson("POST", { ...projectInput, companyId: "other_company" }),
    );

    expect(response.status).toBe(201);
    expect(mocks.userProfileFindOne).toHaveBeenCalledWith({
      _id: projectInput.supervisorId,
      companyId: "company_1",
      role: "supervisor",
      isActive: { $ne: false },
    });
    expect(mocks.userProfileFind).toHaveBeenCalledWith({
      _id: { $in: projectInput.assignedWorkerIds },
      companyId: "company_1",
      role: "worker",
      isActive: { $ne: false },
    });
    const [documents, options] = mocks.projectCreate.mock.calls[0];
    expect(documents).toEqual([
      expect.objectContaining({
        companyId: "company_1",
        createdByAdminId: "clerk_admin_1",
        isDemoSeed: false,
        status: "planning",
        timeZone: "America/Chicago",
        timeZoneHistory: [
          expect.objectContaining({
            timeZone: "America/Chicago",
            confirmedByAdminId: principal.userId,
          }),
        ],
        supervisorId: projectInput.supervisorId,
        assignedWorkerIds: projectInput.assignedWorkerIds,
      }),
    ]);
    expect(options).toEqual({ session: expect.any(Object) });
    expect(mocks.resolveProjectTimeZone).toHaveBeenCalledWith(
      "123 Jobsite Avenue 60601 IL",
    );
    expect(mocks.userProfileUpdateMany).toHaveBeenCalledWith(
      {
        companyId: "company_1",
        isActive: { $ne: false },
        $or: [
          { _id: projectInput.supervisorId, role: "supervisor" },
          {
            _id: { $in: projectInput.assignedWorkerIds },
            role: "worker",
          },
        ],
      },
      { $inc: { __v: 1 } },
      { session: expect.any(Object), timestamps: false },
    );
  });

  it("persists the optional site address on project creation", async () => {
    const supervisor = { _id: projectInput.supervisorId };
    mocks.userProfileFindOne.mockReturnValue(sessionQuery(supervisor));
    mocks.userProfileFind.mockReturnValue(sessionQuery([]));
    mocks.projectCreate.mockResolvedValue([{
      _id: "project_1",
      companyId: "company_1",
    }]);

    const response = await POST(
      requestWithJson("POST", {
        ...projectInput,
        assignedWorkerIds: [],
        address: "123 Jobsite Avenue",
      }),
    );

    expect(response.status).toBe(201);
    expect(mocks.projectCreate.mock.calls[0][0]).toEqual([
      expect.objectContaining({ address: "123 Jobsite Avenue" }),
    ]);
  });

  it("rejects project creation without a site address", async () => {
    const supervisor = { _id: projectInput.supervisorId };
    mocks.userProfileFindOne.mockReturnValue(sessionQuery(supervisor));
    mocks.userProfileFind.mockReturnValue(sessionQuery([]));
    mocks.projectCreate.mockResolvedValue([{ _id: "project_1" }]);

    const response = await POST(
      requestWithJson("POST", { ...projectInput, address: "" }),
    );

    expect(response.status).toBe(400);
    expect(mocks.resolveProjectTimeZone).not.toHaveBeenCalled();
    expect(mocks.projectCreate).not.toHaveBeenCalled();
  });

  it("blocks project creation when the jobsite time zone is ambiguous", async () => {
    const supervisor = { _id: projectInput.supervisorId };
    mocks.userProfileFindOne.mockReturnValue(sessionQuery(supervisor));
    mocks.userProfileFind.mockReturnValue(sessionQuery([]));
    mocks.resolveProjectTimeZone.mockResolvedValue({
      ok: false,
      status: 400,
      error: "Unable to determine a unique time zone for this jobsite.",
    });

    const response = await POST(requestWithJson("POST", projectInput));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to determine a unique time zone for this jobsite.",
    });
    expect(mocks.projectCreate).not.toHaveBeenCalled();
  });

  it("rejects a supervisor outside the current company", async () => {
    mocks.userProfileFindOne.mockReturnValue(sessionQuery(null));

    const response = await POST(requestWithJson("POST", projectInput));

    expect(response.status).toBe(400);
    expect(mocks.projectCreate).not.toHaveBeenCalled();
  });

  it("does not create projects with inactive crew members", async () => {
    mocks.userProfileFindOne.mockReturnValue(
      sessionQuery({ _id: projectInput.supervisorId }),
    );
    mocks.userProfileFind.mockReturnValue(sessionQuery([]));

    const response = await POST(
      requestWithJson("POST", projectInput),
    );

    expect(response.status).toBe(400);
    expect(mocks.userProfileFind).toHaveBeenCalledWith({
      _id: { $in: projectInput.assignedWorkerIds },
      companyId: "company_1",
      role: "worker",
      isActive: { $ne: false },
    });
    expect(mocks.projectCreate).not.toHaveBeenCalled();
  });

  it("rejects a crew assignment if a selected profile changes before reservation", async () => {
    mocks.userProfileFindOne.mockReturnValue(
      sessionQuery({ _id: projectInput.supervisorId }),
    );
    mocks.userProfileFind.mockReturnValue(
      sessionQuery([{ _id: projectInput.assignedWorkerIds[0] }]),
    );
    mocks.userProfileUpdateMany.mockResolvedValue({ modifiedCount: 1 });

    const response = await POST(requestWithJson("POST", projectInput));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "Project crew changed while it was being assigned. Reload and try again.",
    });
    expect(mocks.projectCreate).not.toHaveBeenCalled();
    expect(mocks.withTransaction).toHaveBeenCalledOnce();
    expect(mocks.endSession).toHaveBeenCalledOnce();
  });
});
