import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  redirect: vi.fn(),
  projectFind: vi.fn(),
  connectToDatabase: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireCompanyRole: mocks.requireCompanyRole,
}));

vi.mock("next/navigation", () => ({
  redirect: (destination: string) => {
    mocks.redirect(destination);
    throw new Error("NEXT_REDIRECT");
  },
}));

vi.mock("@/lib/connect-mongodb", () => ({
  default: mocks.connectToDatabase,
}));

vi.mock("@/lib/models/project", () => ({
  Project: { find: mocks.projectFind },
}));

vi.mock("@/components/admin/admin-shell", () => ({
  AdminShell: ({ children }: { children: React.ReactNode }) => children,
}));

import AdminLayout from "../src/app/admin/layout";

describe("admin role boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["supervisor", "worker"] as const)(
    "redirects %s away from the admin workspace",
    async (role) => {
      mocks.requireCompanyRole.mockResolvedValue({
        role,
        companyId: "company_1",
        userId: "user_1",
      });

      await expect(AdminLayout({ children: null })).rejects.toThrow("NEXT_REDIRECT");

      expect(mocks.requireCompanyRole).toHaveBeenCalledWith([
        "admin",
        "supervisor",
        "worker",
      ]);
      expect(mocks.redirect).toHaveBeenCalledWith("/field");
      expect(mocks.connectToDatabase).not.toHaveBeenCalled();
    },
  );

  it("uses the admin email as the workspace label instead of the Clerk user ID", async () => {
    mocks.requireCompanyRole.mockResolvedValue({
      role: "admin",
      companyId: "company_1",
      userId: "user_3NUE123456789",
      name: "user_3NUE123456789",
      email: "riley@example.com",
    });
    mocks.projectFind.mockReturnValue({
      select: () => ({
        sort: () => ({
          lean: async () => [],
        }),
      }),
    });

    const layout = await AdminLayout({ children: null });

    expect(layout).toMatchObject({
      props: {
        identity: {
          name: "riley@example.com",
          email: "riley@example.com",
          role: "Admin",
        },
      },
    });
  });

  it("uses the admin profile name as the workspace label before the role", async () => {
    mocks.requireCompanyRole.mockResolvedValue({
      role: "admin",
      companyId: "company_1",
      userId: "clerk_user_1",
      name: "Riley Admin",
      email: "riley@example.com",
    });
    mocks.projectFind.mockReturnValue({
      select: () => ({
        sort: () => ({
          lean: async () => [],
        }),
      }),
    });

    const layout = await AdminLayout({ children: null });

    expect(layout).toMatchObject({
      props: {
        identity: {
          name: "Riley Admin",
          email: "riley@example.com",
          role: "Admin",
        },
      },
    });
  });

  it("uses the admin email when the profile name only repeats the role", async () => {
    mocks.requireCompanyRole.mockResolvedValue({
      role: "admin",
      companyId: "company_1",
      userId: "clerk_user_1",
      name: "Admin",
      email: "riley@example.com",
    });
    mocks.projectFind.mockReturnValue({
      select: () => ({
        sort: () => ({
          lean: async () => [],
        }),
      }),
    });

    const layout = await AdminLayout({ children: null });

    expect(layout).toMatchObject({
      props: {
        identity: {
          name: "riley@example.com",
          email: "riley@example.com",
          role: "Admin",
        },
      },
    });
  });
});
