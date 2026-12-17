import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authorization = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  requireProjectAccess: vi.fn(),
  repository: {},
}));
const navigation = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const persistence = vi.hoisted(() => ({
  connectToDatabase: vi.fn(),
  projectFindOne: vi.fn(),
  workPackageFind: vi.fn(),
  attendanceFind: vi.fn(),
  userProfileFind: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  useRouter: () => navigation,
}));
vi.mock("@clerk/nextjs", () => ({
  useClerk: () => ({ signOut: vi.fn() }),
}));
vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return {
    ...actual,
    requireCompanyRole: authorization.requireCompanyRole,
  };
});
vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: authorization.requireProjectAccess,
}));
vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: authorization.repository,
}));
vi.mock("../src/lib/connect-mongodb", () => ({
  default: persistence.connectToDatabase,
}));
vi.mock("../src/lib/models/project", () => ({
  Project: { findOne: persistence.projectFindOne },
}));
vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { find: persistence.workPackageFind },
}));
vi.mock("../src/lib/models/attendance-record", () => ({
  AttendanceRecord: { find: persistence.attendanceFind },
}));
vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: { find: persistence.userProfileFind },
}));
vi.mock("../src/components/admin/project-site-map", () => ({
  ProjectSiteMap: () => <div role="region" aria-label="Project site map" />,
}));

import AdminProjectPage from "../src/app/admin/projects/[id]/page";
import AdminProjectSettingsPage from "../src/app/admin/projects/[id]/settings/page";
import NewAdminProjectPage from "../src/app/admin/projects/new/page";
import AdminCrewPage from "../src/app/admin/crew/page";
import SupervisorJobsitePage from "../src/app/supervisor/jobsites/[id]/page";

describe("project entry pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "clerk_admin_1",
      companyId: "company_1",
      role: "admin",
    });
    persistence.projectFindOne.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        _id: "project_1",
        companyId: "company_1",
        name: "Warehouse",
        code: "WH-01",
        status: "active",
        timeZone: "America/Chicago",
        laborRatesUsd: { general_laborer: 24 },
        isDemoSeed: false,
        usZipCode: "60601",
        usStateCode: "IL",
        supervisorId: "supervisor_1",
        assignedWorkerIds: ["worker_1", "inactive_worker_1"],
        gpsAccuracyThresholdMeters: 50,
        subZones: [],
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
        updatedAt: new Date("2026-03-07T12:00:00.000Z"),
      }),
    });
    persistence.workPackageFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    });
    persistence.attendanceFind.mockReturnValue({
      lean: vi.fn().mockResolvedValue([]),
    });
    const profileLean = vi.fn().mockResolvedValue([
      {
        _id: "supervisor_1",
        name: "Field Supervisor",
        email: "supervisor@example.com",
        role: "supervisor",
      },
      {
        _id: "worker_1",
        name: "Concrete Worker",
        email: "worker@example.com",
        role: "worker",
        trade: "general_laborer",
        workerType: "general_laborer",
      },
      {
        _id: "inactive_worker_1",
        name: "Inactive Worker",
        email: "inactive@example.com",
        role: "worker",
        trade: "general_laborer",
        workerType: "general_laborer",
        isActive: false,
      },
    ]);
    const profileSort = vi.fn().mockReturnValue({ lean: profileLean });
    persistence.userProfileFind.mockReturnValue({
      select: vi.fn().mockReturnValue({ sort: profileSort }),
    });
  });

  it.each([
    ["admin", AdminProjectPage],
    ["supervisor", SupervisorJobsitePage],
  ] as const)("checks the current project assignment for %s", async (role, Page) => {
    authorization.requireProjectAccess.mockResolvedValue({
      role,
      projectId: "project_1",
      companyId: "company_1",
    });
    const params = Promise.resolve({ id: "project_1" });
    const markup = renderToStaticMarkup(await Page({ params }));
    expect(markup).toContain("Warehouse");
    expect(authorization.requireProjectAccess).toHaveBeenCalledWith(
      "project_1", [role], authorization.repository,
    );
    if (role === "admin") {
      expect(persistence.projectFindOne).toHaveBeenCalledWith({
        _id: "project_1",
        companyId: "company_1",
      });
      expect(persistence.workPackageFind).toHaveBeenCalledWith({
        projectId: "project_1",
      });
      expect(persistence.attendanceFind).toHaveBeenCalledWith({
        projectId: "project_1",
      });
    } else {
      expect(persistence.projectFindOne).toHaveBeenCalledWith({
        _id: "project_1",
        companyId: "company_1",
      });
      expect(persistence.workPackageFind).toHaveBeenCalledWith({
        projectId: "project_1",
      });
    }

    authorization.requireProjectAccess.mockRejectedValue(new Error("Project access is required"));
    await expect(Page({ params })).rejects.toThrow("Project access is required");
  });

  it("shows verified supervisor identity and logout on a direct jobsite screen", async () => {
    authorization.requireProjectAccess.mockResolvedValue({
      userId: "clerk_supervisor_1",
      name: "Field Supervisor",
      email: "supervisor@example.com",
      role: "supervisor",
      projectId: "project_1",
      companyId: "company_1",
    });

    const markup = renderToStaticMarkup(
      await SupervisorJobsitePage({
        params: Promise.resolve({ id: "project_1" }),
      }),
    );

    expect(markup).toContain("Field Supervisor");
    expect(markup).toContain("supervisor@example.com");
    expect(markup).toContain("Log out");
    expect(markup).toContain(">Supervisor</span>");
  });

  it("loads the settings editor from the authorized project and company scope", async () => {
    authorization.requireProjectAccess.mockResolvedValue({
      role: "admin",
      projectId: "project_1",
      companyId: "company_1",
    });

    const markup = renderToStaticMarkup(
      await AdminProjectSettingsPage({
        params: Promise.resolve({ id: "project_1" }),
        searchParams: Promise.resolve({ step: "packages" }),
      }),
    );

    expect(markup).toContain("Project settings");
    expect(markup).toContain('value="Warehouse"');
    expect(markup).toContain("Work packages");
    expect(markup).toContain("Field Supervisor");
    expect(markup).toContain("supervisor@example.com");
    expect(markup).toContain("Concrete Worker");
    expect(markup).toContain("worker@example.com");
    expect(markup).toContain("Inactive Worker");
    expect(markup).toContain("Inactive - remove from this project");
    expect(markup).toContain('aria-current="step"');
    expect(markup).toContain(
      "No work packages have been added to this project.",
    );
    expect(persistence.projectFindOne).toHaveBeenCalledWith({
      _id: "project_1",
      companyId: "company_1",
    });
    expect(persistence.userProfileFind).toHaveBeenCalledWith({
      companyId: "company_1",
      $or: [
        {
          role: { $in: ["supervisor", "worker"] },
          isActive: { $ne: false },
        },
        {
          _id: {
            $in: ["supervisor_1", "worker_1", "inactive_worker_1"],
          },
        },
      ],
    });
    expect(persistence.workPackageFind).toHaveBeenCalledWith({
      projectId: "project_1",
    });
    expect(authorization.requireProjectAccess).toHaveBeenCalledWith(
      "project_1",
      ["admin"],
      authorization.repository,
    );
  });

  it("includes pending verified-email crew in the new-project selectors", async () => {
    const markup = renderToStaticMarkup(await NewAdminProjectPage());

    expect(markup).toContain("Field Supervisor");
    expect(markup).toContain("supervisor@example.com");
    expect(markup).toContain("Concrete Worker");
    expect(markup).toContain("worker@example.com");
    expect(markup).toContain("General Laborer");
    expect(authorization.requireCompanyRole).toHaveBeenCalledWith(["admin"]);
    expect(persistence.userProfileFind).toHaveBeenCalledWith({
      companyId: "company_1",
      role: { $in: ["supervisor", "worker"] },
      isActive: { $ne: false },
    });
  });

  it("keeps legacy crew profiles visible with fallback display values", async () => {
    const profileLean = vi.fn().mockResolvedValue([
      {
        _id: "legacy_worker",
        role: "worker",
        trade: "general_laborer",
        workerType: "general_laborer",
        isActive: true,
        clerkUserId: "clerk_worker_1",
      },
    ]);
    persistence.userProfileFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnValue({ lean: profileLean }),
    });

    const markup = renderToStaticMarkup(await AdminCrewPage());

    expect(markup).toContain("Legacy profile");
    expect(markup).toContain("Email unavailable");
    expect(markup).toContain("General Laborer");
  });
});
