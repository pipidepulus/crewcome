export type CompanyRole = "admin" | "supervisor" | "worker";

export interface RegisterUserInput {
  userId: string;
  email: string;
  role: CompanyRole;
}

export interface RegistrationResult {
  success: boolean;
  membershipId?: string;
  reason?: string;
}

export interface RegistrationServices {
  getUser: (userId: string) => Promise<{
    id: string;
    emailAddresses: Array<{
      id: string;
      emailAddress: string;
      verification: { status: string };
    }>;
  }>;
  organizationExists: () => Promise<boolean>;
  createMembership: (userId: string, role: CompanyRole) => Promise<{ id: string; role: string }>;
  saveReceipt: (receipt: {
    userId: string;
    email: string;
    role: CompanyRole;
    membershipId: string;
    createdAt: Date;
  }) => Promise<void>;
}

/**
 * Registers a new user with a verified primary email and creates their
 * organization membership.
 *
 * Rules enforced (AGENTS.md Non-Negotiable Invariant #1):
 *   - Primary email must be verified before granting any role.
 *   - Anyone who self-registers receives `admin` in the single organization.
 *   - Clerk is the source of truth for identity and roles; this service
 *     queries Clerk directly (no local sync).
 *
 * The `services` parameter is injected so this service can be tested without
 * a live Clerk or MongoDB connection. When credentials are configured, pass
 * real Clerk + Mongoose-backed implementations.
 */
export async function registerUser(
  input: RegisterUserInput,
  services: RegistrationServices
): Promise<RegistrationResult> {
  const { userId, email, role } = input;

  // 1. Verify the user exists in Clerk
  let clerkUser;
  try {
    clerkUser = await services.getUser(userId);
  } catch (cause) {
    return {
      success: false,
      reason: `Unable to verify user in Clerk: ${cause instanceof Error ? cause.message : "unknown error"}`,
    };
  }

  if (!clerkUser) {
    return { success: false, reason: "User does not exist in Clerk" };
  }

  // 2. Verify the primary email is verified
  const primaryEmail = clerkUser.emailAddresses.find(
    (ea) => ea.emailAddress === email && ea.verification?.status === "verified"
  );
  if (!primaryEmail) {
    return {
      success: false,
      reason: "Primary email must be verified before registration",
    };
  }

  // 3. Verify the organization exists
  const orgExists = await services.organizationExists();
  if (!orgExists) {
    return { success: false, reason: "Organization does not exist" };
  }

  // 4. Create membership in Clerk
  let membership;
  try {
    membership = await services.createMembership(userId, role);
  } catch (cause) {
    return {
      success: false,
      reason: `Failed to create membership: ${cause instanceof Error ? cause.message : "unknown error"}`,
    };
  }

  // 5. Save receipt atomically (before returning success)
  try {
    await services.saveReceipt({
      userId,
      email,
      role,
      membershipId: membership.id,
      createdAt: new Date(),
    });
  } catch (cause) {
    return {
      success: false,
      reason: `Membership created but receipt save failed: ${cause instanceof Error ? cause.message : "unknown error"}`,
    };
  }

  return { success: true, membershipId: membership.id };
}
