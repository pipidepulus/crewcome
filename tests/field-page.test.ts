import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  requireProjectProfileId: vi.fn(),
  connectMongo: vi.fn(),
  userProfileFindOne: vi.fn(),
  projectFind: vi.fn(),
  workPackageFind: vi.fn(),
  fieldWorkspace: vi.fn(),
  supervisorProjectList: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("../src/lib/auth", () => ({
  requireCompanyRole: mocks.requireCompanyRole,
  AuthorizationError: class AuthorizationError extends Error {},
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/lib/production-report-api", () => ({
  requireProjectProfileId: mocks.requireProjectProfileId,
}));

vi.mock("next/navigation", () => ({
  redirect: (destination: string) => {
    mocks.redirect(destination);
    throw new Error(`NEXT_REDIRECT:${destination}`);
  },
}));

vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: { findOne: mocks.userProfileFindOne },
}));

vi.mock("../src/lib/models/project", () => ({
  Project: { find: mocks.projectFind },
}));

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { find: mocks.workPackageFind },
}));

vi.mock("../src/components/field/field-workspace", () => ({
  FieldWorkspace: mocks.fieldWorkspace,
}));

vi.mock("../src/components/supervisor/supervisor-project-list", () => ({
  SupervisorProjectList: mocks.supervisorProjectList,
}));

import FieldPage from "../src/app/field/page";

function query(value: unknown) {
  return {
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
}

describe("Field page data scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCompanyRole.mockResolvedValue({
      userId: "clerk_worker",
      companyId: "company_1",
      role: "worker",
    });
    mocks.requireProjectProfileId.mockResolvedValue("supervisor_profile");
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.userProfileFindOne.mockReturnValue(
      query({
        _id: { toString: () => "worker_profile" },
        name: "Riley Worker",
        email: "worker@example.com",
        trade: "general_laborer",
      }),
    );
    mocks.projectFind.mockReturnValue(
      query([
        {
          _id: "project_1",
          name: "Warehouse",
          code: "WH-01",
          timeZone: "America/Chicago",
          gpsAccuracyThresholdMeters: 50,
          geofence: {
            type: "Polygon",
            coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
          },
        },
      ]),
    );
    mocks.workPackageFind.mockReturnValue(
      query([
        {
          _id: { toString: () => "package_1" },
          projectId: "project_1",
          name: "Concrete placement",
          unit: "CY",
        },
      ]),
    );
  });

  it("loads only active projects assigned to the verified worker profile", async () => {
    const element = await FieldPage();

    expect(mocks.requireCompanyRole).toHaveBeenCalledWith([
      "admin",
      "supervisor",
      "worker",
    ]);
    expect(mocks.userProfileFindOne).toHaveBeenCalledWith({
      clerkUserId: "clerk_worker",
      companyId: "company_1",
      role: "worker",
      isActive: { $ne: false },
    });
    expect(mocks.projectFind).toHaveBeenCalledWith({
      companyId: "company_1",
      assignedWorkerIds: "worker_profile",
      status: "active",
    });
    expect(mocks.workPackageFind).toHaveBeenCalledWith({
      projectId: { $in: ["project_1"] },
    });
    expect(element.type).toBe(mocks.fieldWorkspace);
    expect(element.props.identity).toEqual({
      name: "Riley Worker",
      email: "worker@example.com",
      role: "Worker",
      trade: "general_laborer",
    });
    expect(element.props.projects).toHaveLength(1);
    expect(element.props.packages).toEqual([
      expect.objectContaining({
        id: "package_1",
        projectId: "project_1",
        unit: "CY",
      }),
    ]);
  });

  it("renders the supervisor's assigned jobsite list inside the field workspace", async () => {
    mocks.requireCompanyRole.mockResolvedValue({
      userId: "clerk_supervisor",
      companyId: "company_1",
      role: "supervisor",
    });
    const project = {
      _id: { toString: () => "project_1" },
      name: "Warehouse",
      code: "WH-01",
      status: "active",
      usStateCode: "TX",
    };
    mocks.userProfileFindOne.mockReturnValue(
      query({
        name: "Sam Supervisor",
        email: "sam@example.com",
      }),
    );
    mocks.projectFind.mockReturnValue(query([project]));

    const element = await FieldPage();

    expect(mocks.requireCompanyRole).toHaveBeenCalledWith([
      "admin",
      "supervisor",
      "worker",
    ]);
    expect(mocks.requireProjectProfileId).toHaveBeenCalledWith(
      "clerk_supervisor",
      "company_1",
    );
    expect(mocks.userProfileFindOne).toHaveBeenCalledWith({
      _id: "supervisor_profile",
      clerkUserId: "clerk_supervisor",
      companyId: "company_1",
      role: "supervisor",
      isActive: { $ne: false },
    });
    expect(mocks.projectFind).toHaveBeenCalledWith({
      companyId: "company_1",
      supervisorId: "supervisor_profile",
      status: { $ne: "archived" },
    });
    expect(element.type).toBe(mocks.supervisorProjectList);
    expect(element.props.identity).toEqual({
      name: "Sam Supervisor",
      email: "sam@example.com",
      role: "Supervisor",
    });
    expect(element.props.projects).toEqual([
      {
        id: "project_1",
        name: "Warehouse",
        code: "WH-01",
        status: "active",
        usStateCode: "TX",
      },
    ]);
  });

  it("redirects administrators to the admin workspace", async () => {
    mocks.requireCompanyRole.mockResolvedValue({
      userId: "clerk_admin",
      companyId: "company_1",
      role: "admin",
    });

    await expect(FieldPage()).rejects.toThrow("NEXT_REDIRECT:/admin");

    expect(mocks.redirect).toHaveBeenCalledWith("/admin");
    expect(mocks.userProfileFindOne).not.toHaveBeenCalled();
  });
});
