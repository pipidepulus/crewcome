import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  connectMongo: vi.fn(),
  projectFind: vi.fn(),
  projectCreate: vi.fn(),
  userProfileFindOne: vi.fn(),
  userProfileFind: vi.fn(),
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
  },
}));

import { GET, POST } from "../src/app/api/admin/projects/route";

const principal = {
  userId: "clerk_admin_1",
  companyId: "company_1",
  role: "admin" as const,
};

const projectInput = {
  name: "Warehouse",
  code: "WH-01",
  usZipCode: "60601",
  usStateCode: "IL",
  timeZone: "America/Chicago",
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

describe("admin project collection route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCompanyRole.mockResolvedValue(principal);
    mocks.connectMongo.mockResolvedValue(undefined);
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

  it("creates a project with server-derived company and audit fields", async () => {
    const supervisor = { _id: projectInput.supervisorId };
    const worker = { _id: projectInput.assignedWorkerIds[0] };
    const findOneLean = vi.fn().mockResolvedValue(supervisor);
    const findLean = vi.fn().mockResolvedValue([worker]);
    mocks.userProfileFindOne.mockReturnValue({ lean: findOneLean });
    mocks.userProfileFind.mockReturnValue({ lean: findLean });
    mocks.projectCreate.mockResolvedValue({
      _id: "project_1",
      companyId: "company_1",
    });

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
    expect(mocks.projectCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "company_1",
        createdByAdminId: "clerk_admin_1",
        isDemoSeed: false,
        status: "planning",
        supervisorId: projectInput.supervisorId,
        assignedWorkerIds: projectInput.assignedWorkerIds,
      }),
    );
  });

  it("persists the optional site address on project creation", async () => {
    const supervisor = { _id: projectInput.supervisorId };
    const findOneLean = vi.fn().mockResolvedValue(supervisor);
    const findLean = vi.fn().mockResolvedValue([]);
    mocks.userProfileFindOne.mockReturnValue({ lean: findOneLean });
    mocks.userProfileFind.mockReturnValue({ lean: findLean });
    mocks.projectCreate.mockResolvedValue({
      _id: "project_1",
      companyId: "company_1",
    });

    const response = await POST(
      requestWithJson("POST", {
        ...projectInput,
        assignedWorkerIds: [],
        address: "123 Jobsite Avenue",
      }),
    );

    expect(response.status).toBe(201);
    expect(mocks.projectCreate).toHaveBeenCalledWith(
      expect.objectContaining({ address: "123 Jobsite Avenue" }),
    );
  });

  it("rejects a supervisor outside the current company", async () => {
    mocks.userProfileFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });

    const response = await POST(requestWithJson("POST", projectInput));

    expect(response.status).toBe(400);
    expect(mocks.projectCreate).not.toHaveBeenCalled();
  });

  it("does not create projects with inactive crew members", async () => {
    mocks.userProfileFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue({ _id: projectInput.supervisorId }),
    });
    mocks.userProfileFind.mockReturnValue({
      lean: vi.fn().mockResolvedValue([]),
    });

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
});
