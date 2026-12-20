"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useUser } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { ProjectStatus } from "@/lib/models/project";
import { SessionControls, type SessionIdentity } from "@/components/auth/session-controls";

export interface AdminProjectOption {
  id: string;
  name: string;
  code: string;
  status: ProjectStatus;
}

const AdminProjectsContext =
  createContext<readonly AdminProjectOption[] | null>(null);

export function useAdminProjects(): readonly AdminProjectOption[] {
  const projects = useContext(AdminProjectsContext);
  if (!projects) {
    throw new Error("Admin project context is unavailable.");
  }
  return projects;
}

export function AdminShell({
  projects,
  identity,
  children,
}: {
  projects: AdminProjectOption[];
  identity: SessionIdentity;
  children: ReactNode;
}) {
  const { user } = useUser();
  const pathname = usePathname() ?? "/admin";
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const projectId = pathname.match(/^\/admin\/projects\/([^/]+)/)?.[1];
  const currentProject = projects.find(({ id }) => id === projectId);
  const activeProjects = projects.filter(
    (project) => project.status !== "archived",
  );
  const switcherProjects =
    currentProject?.status === "archived"
      ? [currentProject, ...activeProjects]
      : activeProjects;
  const currentTitle = pathname.endsWith("/quotes")
    ? "Price research"
    : pathname.endsWith("/settings")
      ? "Project settings"
      : pathname === "/admin/crew"
        ? "Crew"
      : pathname === "/admin/exports"
        ? "Reports & exports"
        : currentProject?.name ??
          (projectId === "new" ? "New project" : "Overview");
  const profileName = identity.name.trim();
  const profileEmail = identity.email.trim();
  const clerkName = user?.fullName?.trim() ?? "";
  const clerkEmail = user?.primaryEmailAddress?.emailAddress.trim() ?? "";
  const fallbackName =
    identity.role === "Admin" &&
    (!profileName ||
        profileName === profileEmail ||
        profileName.toLowerCase() === "admin" ||
        profileName.startsWith("user_"));
  const usableClerkName =
    clerkName &&
    clerkName !== profileEmail &&
    clerkName !== clerkEmail &&
    clerkName.toLowerCase() !== "admin" &&
    !clerkName.startsWith("user_")
        ? clerkName
        : "";
  const headerEmail = profileEmail || clerkEmail;
  const headerIdentity: SessionIdentity = {
    ...identity,
    name: fallbackName
        ? usableClerkName || headerEmail || "Admin"
        : profileName || headerEmail || "Admin",
    email: headerEmail,
  };

  function navigateToProject(nextProjectId: string): void {
    setMobileOpen(false);
    router.push(
      nextProjectId
        ? `/admin/projects/${encodeURIComponent(nextProjectId)}`
        : "/admin",
    );
  }

  return (
    <AdminProjectsContext.Provider value={projects}>
      <div className="min-h-screen bg-background text-foreground">
        {mobileOpen ? (
          <button
            type="button"
            className="fixed inset-0 z-30 bg-slate-950/30 lg:hidden"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          />
        ) : null}
        <aside
          className={`fixed inset-y-0 left-0 z-40 ${
            mobileOpen ? "flex" : "hidden"
          } ${collapsed ? "lg:w-20" : "lg:w-72"} w-72 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] lg:flex`}
        >
          <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-4">
            <Link href="/admin" className="flex min-w-0 items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary text-sm font-bold text-primary-foreground">
                C
              </span>
              {collapsed ? null : (
                <span className="truncate text-sm font-semibold tracking-wide">
                  CREWCOME
                  <span className="block text-xs font-normal text-muted-foreground">
                    Operations
                  </span>
                </span>
              )}
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex"
              aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
              onClick={() => setCollapsed((value) => !value)}
            >
              {collapsed ? ">>" : "<<"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
            >
              X
            </Button>
          </div>

          <nav aria-label="Admin navigation" className="flex-1 space-y-6 overflow-y-auto p-3">
            <div className="space-y-1">
              {collapsed ? null : (
                <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Workspace
                </p>
              )}
              <Link
                href="/admin"
                aria-current={pathname === "/admin" ? "page" : undefined}
                title="Dashboard"
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  pathname === "/admin"
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              >
                <span className="grid size-5 shrink-0 place-items-center text-xs">
                  D
                </span>
                {collapsed ? null : "Dashboard"}
              </Link>
              <Link
                href="/admin/crew"
                aria-current={pathname === "/admin/crew" ? "page" : undefined}
                title="Crew"
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  pathname === "/admin/crew"
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              >
                <span className="grid size-5 shrink-0 place-items-center text-xs">
                  C
                </span>
                {collapsed ? null : "Crew"}
              </Link>
              <Link
                href="/admin/exports"
                aria-current={
                  pathname === "/admin/exports" ? "page" : undefined
                }
                title="Exports"
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  pathname === "/admin/exports"
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              >
                <span className="grid size-5 shrink-0 place-items-center text-xs">
                  R
                </span>
                {collapsed ? null : "Exports"}
              </Link>
              <Link
                href="/admin/projects/new"
                aria-current={
                  pathname === "/admin/projects/new" ? "page" : undefined
                }
                title="New project"
                className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
              >
                <span className="grid size-5 shrink-0 place-items-center text-xs">
                  +
                </span>
                {collapsed ? null : "New project"}
              </Link>
            </div>

            <div className="space-y-1">
              {collapsed ? null : (
                <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Projects
                </p>
              )}
              {activeProjects.map((project) => {
                const active = project.id === currentProject?.id;
                return (
                  <div key={project.id} className="space-y-1">
                    <Link
                      href={`/admin/projects/${encodeURIComponent(project.id)}`}
                      aria-current={active ? "page" : undefined}
                      title={`${project.name} (${project.code})`}
                      className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ${
                        active
                          ? "bg-sidebar-accent text-sidebar-accent-foreground"
                          : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                      }`}
                    >
                      <span className="grid size-5 shrink-0 place-items-center rounded border border-sidebar-border text-[10px] font-semibold">
                        {project.code.slice(0, 1)}
                      </span>
                      {collapsed ? null : (
                        <span className="min-w-0 truncate">
                          <span className="block truncate font-medium">
                            {project.name}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {project.code}
                          </span>
                        </span>
                      )}
                    </Link>
                    {!collapsed && active ? (
                      <div className="ml-11 space-y-1">
                        <Link
                          href={`/admin/projects/${encodeURIComponent(project.id)}/settings`}
                          className="block rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
                        >
                          Settings
                        </Link>
                        <Link
                          href={`/admin/projects/${encodeURIComponent(project.id)}/quotes`}
                          className="block rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
                        >
                          Price research
                        </Link>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {activeProjects.length === 0 && !collapsed ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  {projects.length === 0
                    ? "No projects configured."
                    : "No active projects."}
                </p>
              ) : null}
            </div>
          </nav>

          <div className="border-t border-sidebar-border p-4">
            {collapsed ? (
              <span className="text-xs font-semibold text-muted-foreground">
                ADMIN
              </span>
            ) : (
              <p className="text-xs text-muted-foreground">Company workspace</p>
            )}
          </div>
        </aside>

        <div className={`min-h-screen ${collapsed ? "lg:pl-20" : "lg:pl-72"}`}>
          <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-3 backdrop-blur sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="lg:hidden"
                aria-label="Open navigation"
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen(true)}
              >
                Menu
              </Button>
              <nav aria-label="Breadcrumb" className="min-w-0">
                <p className="truncate text-xs text-muted-foreground">
                  Admin / {currentTitle}
                </p>
                <h1 className="truncate text-base font-semibold">{currentTitle}</h1>
              </nav>
            </div>
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                Project
                <select
                  aria-label="Project switcher"
                  value={currentProject?.id ?? ""}
                  onChange={(event) => navigateToProject(event.target.value)}
                  className="h-10 min-w-44 rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">All projects</option>
                  {switcherProjects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name} · {project.code}
                      {project.status === "archived" ? " · Archived" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <SessionControls identity={headerIdentity} className="justify-end" />
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </AdminProjectsContext.Provider>
  );
}
