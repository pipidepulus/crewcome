import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  pathname: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: navigation.pathname,
  useRouter: () => ({ push: navigation.push }),
}));

import { AdminShell } from "../src/components/admin/admin-shell";

describe("admin workspace shell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navigation.pathname.mockReturnValue("/admin/projects/project_1");
  });

  it("renders a collapsible workspace sidebar and project switcher", () => {
    const markup = renderToStaticMarkup(
      <AdminShell
        projects={[
          {
            id: "project_1",
            name: "Warehouse",
            code: "WH-01",
            status: "active",
          },
        ]}
      >
        <p>Project content</p>
      </AdminShell>,
    );

    expect(markup).toContain("Dashboard");
    expect(markup).toContain("Exports");
    expect(markup).toContain("New project");
    expect(markup).toContain("Warehouse");
    expect(markup).toContain("WH-01");
    expect(markup).toContain('aria-label="Project switcher"');
    expect(markup).toContain('aria-label="Collapse navigation"');
    expect(markup).toContain("Project content");
  });
});
