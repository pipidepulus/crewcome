import { redirect } from "next/navigation";
import { AuthorizationError, requireCompanyRole } from "./auth";
import type { AuthorizationPrincipal, CompanyRole } from "./auth";
import { requireProjectAccess } from "./project-auth";
import type { ProjectAccessRepository } from "./project-auth";

function redirectUnauthenticatedPageRequest(error: unknown): never {
  if (
    error instanceof AuthorizationError &&
    error.code === "UNAUTHENTICATED"
  ) {
    redirect("/sign-in");
  }
  throw error;
}

export async function requirePageCompanyRole(
  allowedRoles: readonly CompanyRole[],
): Promise<AuthorizationPrincipal> {
  try {
    return await requireCompanyRole(allowedRoles);
  } catch (error) {
    redirectUnauthenticatedPageRequest(error);
  }
}

export async function requirePageProjectAccess(
  projectId: string,
  allowedRoles: readonly CompanyRole[],
  repository: ProjectAccessRepository,
): Promise<AuthorizationPrincipal & { projectId: string; companyId: string }> {
  try {
    return await requireProjectAccess(projectId, allowedRoles, repository);
  } catch (error) {
    redirectUnauthenticatedPageRequest(error);
  }
}
