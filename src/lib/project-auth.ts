import { AuthorizationError, requireCompanyRole } from "./auth";
import type { CompanyRole, AuthorizationPrincipal } from "./auth";
import type { ProjectStatus } from "./models/project";

export interface ProjectAccessRepository {
  findCompany(companyId: string): Promise<{ id: string } | null>;
  findProject(projectId: string): Promise<{
    id: string;
    companyId: string;
    supervisorId: string;
    assignedWorkerIds: string[];
    status: ProjectStatus;
  } | null>;
  findProfile(clerkUserId: string, companyId: string): Promise<{
    id: string;
    companyId: string;
    clerkUserId: string;
  } | null>;
}

export async function requireProjectAccess(
  projectId: string,
  allowedRoles: readonly CompanyRole[],
  repository: ProjectAccessRepository,
): Promise<AuthorizationPrincipal & { projectId: string; companyId: string }> {
  const principal = await requireCompanyRole(allowedRoles);

  try {
    const company = await repository.findCompany(principal.companyId);
    if (!company?.id) {
      throw new AuthorizationError("FORBIDDEN", "Company access is required");
    }

    const project = await repository.findProject(projectId);
    if (
      !projectId ||
      !project ||
      project.id !== projectId ||
      project.companyId !== company.id
    ) {
      throw new AuthorizationError("FORBIDDEN", "Project access is required");
    }

    if (principal.role !== "admin") {
      const profile = await repository.findProfile(principal.userId, company.id);
      if (
        !profile?.id ||
        profile.clerkUserId !== principal.userId ||
        profile.companyId !== company.id
      ) {
        throw new AuthorizationError("FORBIDDEN", "Project assignment is required");
      }

      const assigned = principal.role === "supervisor"
        ? project.supervisorId === profile.id
        : Array.isArray(project.assignedWorkerIds) &&
          project.assignedWorkerIds.includes(profile.id);
      if (!assigned) {
        throw new AuthorizationError("FORBIDDEN", "Project assignment is required");
      }
      if (project.status === "archived") {
        throw new AuthorizationError(
          "FORBIDDEN",
          "Archived projects are not available in the Field workspace.",
        );
      }
    }

    return { ...principal, projectId: project.id, companyId: company.id };
  } catch (cause) {
    if (cause instanceof AuthorizationError) throw cause;
    throw new AuthorizationError(
      "UNAVAILABLE",
      "Unable to verify project access",
      { cause },
    );
  }
}
