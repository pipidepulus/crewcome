import { auth, clerkClient } from "@clerk/nextjs/server";

export type CompanyRole = "admin" | "supervisor" | "worker";

export class AuthorizationError extends Error {
  constructor(
    public readonly code: "UNAUTHENTICATED" | "FORBIDDEN" | "UNAVAILABLE",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AuthorizationError";
  }
}

export async function requireCompanyRole(
  allowedRoles: readonly CompanyRole[],
): Promise<{ userId: string; organizationId: string; role: CompanyRole }> {
  let userId: string | null;
  try {
    ({ userId } = await auth());
  } catch (cause) {
    throw new AuthorizationError(
      "UNAVAILABLE",
      "Unable to verify the current session",
      { cause },
    );
  }
  if (!userId) {
    throw new AuthorizationError("UNAUTHENTICATED", "Sign in to continue");
  }

  const organizationId = process.env.CLERK_ORGANIZATION_ID;
  if (!organizationId) {
    throw new AuthorizationError(
      "UNAVAILABLE",
      "The company organization is not configured",
    );
  }

  let memberships;
  try {
    const client = await clerkClient();
    memberships = await client.organizations.getOrganizationMembershipList({
      organizationId,
      userId: [userId],
      limit: 1,
    });
  } catch (cause) {
    throw new AuthorizationError(
      "UNAVAILABLE",
      "Unable to verify company membership",
      { cause },
    );
  }

  if (!Array.isArray(memberships?.data)) {
    throw new AuthorizationError("UNAVAILABLE", "Invalid company membership response");
  }
  const membership = memberships.data[0];
  if (
    memberships.data.length > 0 &&
    (!membership ||
      typeof membership.organization?.id !== "string" ||
      typeof membership.publicUserData?.userId !== "string" ||
      typeof membership.role !== "string")
  ) {
    throw new AuthorizationError("UNAVAILABLE", "Invalid company membership response");
  }
  if (
    !membership ||
    membership.organization.id !== organizationId ||
    membership.publicUserData?.userId !== userId
  ) {
    throw new AuthorizationError("FORBIDDEN", "Company membership is required");
  }

  let role: CompanyRole;
  switch (membership.role) {
    case "org:admin":
      role = "admin";
      break;
    case "org:supervisor":
      role = "supervisor";
      break;
    case "org:worker":
      role = "worker";
      break;
    default:
      throw new AuthorizationError("FORBIDDEN", "Company role is not recognized");
  }
  if (!allowedRoles.includes(role)) {
    throw new AuthorizationError("FORBIDDEN", "Company role is not authorized");
  }
  return { userId, organizationId, role };
}
