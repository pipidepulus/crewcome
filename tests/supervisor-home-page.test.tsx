import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authorization = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  requireProjectProfileId: vi.fn(),
}));
const persistence = vi.hoisted(() => ({
  connectMongo: vi.fn(),
  projectFind: vi.fn(),
  userProfileFindOne: vi.fn(),
}));
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: navigation.redirect,
}));
vi.mock("../src/lib/auth", () => ({
  requireCompanyRole: authorization.requireCompanyRole,
}));
vi.mock("../src/lib/production-report-api", () => ({
  requireProjectProfileId: authorization.requireProjectProfileId,
}));
vi.mock("../src/lib/connect-mongodb", () => ({
  default: persistence.connectMongo,
}));
vi.mock("../src/lib/models/project", () => ({
  Project: { find: persistence.projectFind },
}));
vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: { findOne: persistence.userProfileFindOne },
}));
vi.mock("@clerk/nextjs", () => ({
  useClerk: () => ({ signOut: vi.fn() }),
}));

import SupervisorPage from "../src/app/supervisor/page";

describe("supervisor project selection page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "clerk-supervisor",
      companyId: "company-1",
      role: "supervisor",
    });
    authorization.requireProjectProfileId.mockResolvedValue("profile-supervisor");
    persistence.userProfileFindOne.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        name: "Sam Supervisor",
        email: "sam@example.com",
      }),
    });
    const projectQuery = {
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([
        {
          _id: "project-1",
          name: "Warehouse",
          code: "WH-01",
          status: "active",
          usStateCode: "IL",
        },
        {
          _id: "project-2",
          name: "Roadwork",
          code: "RD-02",
          status: "planning",
          usStateCode: "TX",
        },
      ]),
    };
    persistence.projectFind.mockReturnValue(projectQuery);
  });

  it("lists projects scoped to the verified supervisor profile and company", async () => {
    const markup = renderToStaticMarkup(await SupervisorPage());

    expect(authorization.requireCompanyRole).toHaveBeenCalledWith([
      "supervisor",
    ]);
    expect(authorization.requireProjectProfileId).toHaveBeenCalledWith(
      "clerk-supervisor",
      "company-1",
    );
    expect(persistence.projectFind).toHaveBeenCalledWith({
      companyId: "company-1",
      supervisorId: "profile-supervisor",
      status: { $ne: "archived" },
    });
    expect(persistence.userProfileFindOne).toHaveBeenCalledWith({
      _id: "profile-supervisor",
      clerkUserId: "clerk-supervisor",
      companyId: "company-1",
      role: "supervisor",
      isActive: { $ne: false },
    });
    expect(markup).toContain("Warehouse");
    expect(markup).toContain("Roadwork");
    expect(markup).toContain("Sam Supervisor");
    expect(markup).toContain("Supervisor");
    expect(markup).toContain("Log out");
    expect(markup).toContain("/supervisor/jobsites/project-1");
  });

  it("redirects directly when exactly one jobsite is assigned", async () => {
    persistence.projectFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([
        {
          _id: "project-1",
          name: "Warehouse",
          code: "WH-01",
          status: "active",
          usStateCode: "IL",
        },
      ]),
    });

    await expect(SupervisorPage()).rejects.toThrow(
      "NEXT_REDIRECT:/supervisor/jobsites/project-1",
    );
  });
});
