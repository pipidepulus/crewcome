import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authorization = vi.hoisted(() => ({ requireCompanyRole: vi.fn() }));
const supervisorDependencies = vi.hoisted(() => {
  const projectQuery = {
    select: vi.fn(),
    sort: vi.fn(),
    lean: vi.fn(),
  };
  const workerProfileQuery = {
    select: vi.fn(),
    lean: vi.fn(),
  };

  return {
    requireProjectProfileId: vi.fn(),
    connectMongo: vi.fn(),
    findProjects: vi.fn(),
    projectQuery,
    findWorkerProfile: vi.fn(),
    workerProfileQuery,
  };
});

vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return { ...actual, requireCompanyRole: authorization.requireCompanyRole };
});

vi.mock("../src/lib/connect-mongodb", () => ({
  default: supervisorDependencies.connectMongo,
}));

vi.mock("../src/lib/models/project", () => ({
  Project: { find: supervisorDependencies.findProjects },
}));

vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: { findOne: supervisorDependencies.findWorkerProfile },
}));

vi.mock("../src/lib/production-report-api", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/lib/production-report-api")>();
  return {
    ...actual,
    requireProjectProfileId: supervisorDependencies.requireProjectProfileId,
  };
});

vi.mock("../src/components/auth/session-controls", () => ({
  SessionControls: () => null,
}));

import { AuthorizationError } from "../src/lib/auth";
import { GET } from "../src/app/access/route";
import AdminPage from "../src/app/admin/page";
import SupervisorPage from "../src/app/supervisor/page";
import FieldPage from "../src/app/field/page";

describe("role-based entry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supervisorDependencies.requireProjectProfileId.mockResolvedValue(
      "profile_1",
    );
    supervisorDependencies.connectMongo.mockResolvedValue(undefined);
    supervisorDependencies.findProjects.mockReturnValue(
      supervisorDependencies.projectQuery,
    );
    supervisorDependencies.findWorkerProfile.mockReturnValue(
      supervisorDependencies.workerProfileQuery,
    );
    supervisorDependencies.workerProfileQuery.select.mockReturnValue(
      supervisorDependencies.workerProfileQuery,
    );
    supervisorDependencies.workerProfileQuery.lean.mockResolvedValue({
      _id: "profile_1",
      companyId: "company_1",
      name: "Field Worker",
      email: "worker@example.com",
      role: "worker",
      isActive: true,
      trade: "general_laborer",
      workerType: "general_laborer",
    });
    supervisorDependencies.projectQuery.select.mockReturnValue(
      supervisorDependencies.projectQuery,
    );
    supervisorDependencies.projectQuery.sort.mockReturnValue(
      supervisorDependencies.projectQuery,
    );
    supervisorDependencies.projectQuery.lean.mockResolvedValue([]);
  });

  it.each([
    ["admin", "/admin"],
    ["supervisor", "/field"],
    ["worker", "/field"],
  ] as const)("routes a verified %s to %s", async (role, destination) => {
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "user_1",
      organizationId: "org_company",
      companyId: "company_1",
      role,
      name: "Test User",
      email: "user@example.com",
    });

    const response = await GET();
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(destination);
    expect(authorization.requireCompanyRole).toHaveBeenCalledWith([
      "admin",
      "supervisor",
      "worker",
    ]);
  });

  it.each([
    ["UNAUTHENTICATED", 401],
    ["UNAVAILABLE", 503],
  ] as const)("surfaces %s without redirecting", async (code, status) => {
    authorization.requireCompanyRole.mockRejectedValue(
      new AuthorizationError(code, "Authorization failed"),
    );
    const response = await GET();
    expect(response.status).toBe(status);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).toContain("Authorization failed");
  });

  it("sends users without an authorized profile to registration completion", async () => {
    authorization.requireCompanyRole.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "User profile is required"),
    );

    const response = await GET();

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/sign-up?complete=1");
  });

  it("propagates unexpected errors", async () => {
    authorization.requireCompanyRole.mockRejectedValue(new Error("Unexpected"));
    await expect(GET()).rejects.toThrow("Unexpected");
  });

  it.each([
    ["admin", AdminPage],
    ["supervisor", SupervisorPage],
    ["worker", FieldPage],
  ] as const)("checks the %s role before showing its workspace", async (role, Page) => {
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "user_1",
      organizationId: "org_company",
      companyId: "company_1",
      role,
      name: "Test User",
      email: "user@example.com",
    });
    const workspaceLabel =
      role === "supervisor"
        ? "Assigned jobsites"
        : role === "admin"
          ? "Company workspace"
          : "No active jobsite assigned";
    expect(renderToStaticMarkup(await Page())).toContain(workspaceLabel);
    expect(authorization.requireCompanyRole).toHaveBeenCalledWith(
      role === "worker" ? ["admin", "supervisor", "worker"] : [role],
    );

    authorization.requireCompanyRole.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "Company role is not authorized"),
    );
    await expect(Page()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
