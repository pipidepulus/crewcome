import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  pathname: vi.fn(),
  push: vi.fn(),
}));

const clerk = vi.hoisted(() => ({
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/navigation", () => ({
  usePathname: navigation.pathname,
  useRouter: () => ({ push: navigation.push }),
}));

vi.mock("@clerk/nextjs", () => ({
  useClerk: () => ({ signOut: clerk.signOut }),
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
        identity={{ name: "Riley Admin", email: "riley@example.com", role: "Admin" }}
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

  it("links to the company crew workspace", () => {
    navigation.pathname.mockReturnValue("/admin/crew");
    const markup = renderToStaticMarkup(
      <AdminShell
        projects={[]}
        identity={{ name: "Riley Admin", email: "riley@example.com", role: "Admin" }}
      >
        <p>Crew content</p>
      </AdminShell>,
    );

    expect(markup).toContain('href="/admin/crew"');
    expect(markup).toContain("Crew");
    expect(markup).toContain("Crew content");
  });

  it("shows admin identity and logout beside the project controls", () => {
    const markup = renderToStaticMarkup(
      <AdminShell
        projects={[]}
        identity={{
          name: "Riley Admin",
          email: "riley@example.com",
          role: "Admin",
        }}
      >
        <p>Admin content</p>
      </AdminShell>,
    );

    expect(markup).toContain("Riley Admin");
    expect(markup).toContain("riley@example.com");
    expect(markup).toContain("Admin");
    expect(markup).toContain("Log out");
    expect(markup).toContain('aria-label="Project switcher"');
  });
});
