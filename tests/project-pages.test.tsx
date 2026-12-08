import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authorization = vi.hoisted(() => ({ requireProjectAccess: vi.fn(), repository: {} }));
vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: authorization.requireProjectAccess,
}));
vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: authorization.repository,
}));

import AdminProjectPage from "../src/app/admin/projects/[id]/page";
import SupervisorJobsitePage from "../src/app/supervisor/jobsites/[id]/page";

describe("project entry pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["admin", AdminProjectPage],
    ["supervisor", SupervisorJobsitePage],
  ] as const)("checks the current project assignment for %s", async (role, Page) => {
    authorization.requireProjectAccess.mockResolvedValue({ role });
    const params = Promise.resolve({ id: "project_1" });
    const markup = renderToStaticMarkup(await Page({ params }));
    expect(markup).toContain("workspace is being prepared");
    expect(authorization.requireProjectAccess).toHaveBeenCalledWith(
      "project_1", [role], authorization.repository,
    );

    authorization.requireProjectAccess.mockRejectedValue(new Error("Project access is required"));
    await expect(Page({ params })).rejects.toThrow("Project access is required");
  });
});
