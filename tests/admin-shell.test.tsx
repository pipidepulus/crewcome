import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  pathname: vi.fn(),
  push: vi.fn(),
}));

const clerk = vi.hoisted(() => ({
  signOut: vi.fn().mockResolvedValue(undefined),
  user: null as
    | {
        fullName: string | null;
        primaryEmailAddress?: { emailAddress: string } | null;
      }
    | null,
}));

vi.mock("next/navigation", () => ({
  usePathname: navigation.pathname,
  useRouter: () => ({ push: navigation.push }),
}));

vi.mock("@clerk/nextjs", () => ({
  useClerk: () => ({ signOut: clerk.signOut }),
  useUser: () => ({ user: clerk.user }),
}));

import { AdminShell } from "../src/components/admin/admin-shell";

describe("admin workspace shell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clerk.user = null;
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

  it("keeps archived projects out of active navigation but shows the current archive in the switcher", () => {
    const projects = [
      {
        id: "project_1",
        name: "Warehouse",
        code: "WH-01",
        status: "active" as const,
      },
      {
        id: "project_archived",
        name: "Legacy project",
        code: "OLD-01",
        status: "archived" as const,
      },
    ];

    navigation.pathname.mockReturnValue("/admin");
    const portfolioMarkup = renderToStaticMarkup(
      <AdminShell
        projects={projects}
        identity={{ name: "Riley Admin", email: "riley@example.com", role: "Admin" }}
      >
        <p>Portfolio</p>
      </AdminShell>,
    );

    expect(portfolioMarkup).toContain('href="/admin/projects/project_1"');
    expect(portfolioMarkup).not.toContain(
      'href="/admin/projects/project_archived"',
    );
    expect(portfolioMarkup).not.toContain("Legacy project");

    navigation.pathname.mockReturnValue(
      "/admin/projects/project_archived",
    );
    const archivedMarkup = renderToStaticMarkup(
      <AdminShell
        projects={projects}
        identity={{ name: "Riley Admin", email: "riley@example.com", role: "Admin" }}
      >
        <p>Archived project</p>
      </AdminShell>,
    );

    expect(archivedMarkup).toContain(
      'value="project_archived"',
    );
    expect(archivedMarkup).toContain(
      "Legacy project · OLD-01 · Archived",
    );
    expect(archivedMarkup).not.toContain(
      'href="/admin/projects/project_archived"',
    );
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

  it.each([
    { name: "Admin", email: "" },
    { name: "riley@example.com", email: "riley@example.com" },
  ])("uses the Clerk profile name for a fallback Admin label: %o", (identity) => {
    clerk.user = { fullName: "Riley Smith" };

    const markup = renderToStaticMarkup(
      <AdminShell
        projects={[]}
        identity={{ ...identity, role: "Admin" }}
      >
        <p>Admin content</p>
      </AdminShell>,
    );

    expect(markup).toContain("Riley Smith");
    expect(markup.indexOf("Riley Smith")).toBeLessThan(
      markup.indexOf(">Admin</span>"),
    );
    if (identity.email) {
      expect(markup).toContain(identity.email);
    }
  });

  it("uses the Clerk email when no profile name or email is available", () => {
    clerk.user = {
      fullName: null,
      primaryEmailAddress: { emailAddress: "riley@example.com" },
    };

    const markup = renderToStaticMarkup(
      <AdminShell
        projects={[]}
        identity={{ name: "Admin", email: "", role: "Admin" }}
      >
        <p>Admin content</p>
      </AdminShell>,
    );

    expect(markup).toContain("riley@example.com");
    expect(markup).toContain(">Admin</span>");
  });
});
