import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  connectMongo: vi.fn(),
  userProfileFindOne: vi.fn(),
  projectFind: vi.fn(),
  workPackageFind: vi.fn(),
  fieldWorkspace: vi.fn(),
}));

vi.mock("../src/lib/auth", () => ({
  requireCompanyRole: mocks.requireCompanyRole,
  AuthorizationError: class AuthorizationError extends Error {},
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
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
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.userProfileFindOne.mockReturnValue(
      query({
        _id: { toString: () => "worker_profile" },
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

    expect(mocks.requireCompanyRole).toHaveBeenCalledWith(["worker"]);
    expect(mocks.userProfileFindOne).toHaveBeenCalledWith({
      clerkUserId: "clerk_worker",
      companyId: "company_1",
      role: "worker",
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
    expect(element.props.projects).toHaveLength(1);
    expect(element.props.packages).toEqual([
      expect.objectContaining({
        id: "package_1",
        projectId: "project_1",
        unit: "CY",
      }),
    ]);
  });
});
