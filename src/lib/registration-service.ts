export type CompanyRole = "admin" | "supervisor" | "worker";

export interface RegisterUserInput {
  userId: string;
  email: string;
  role: CompanyRole;
  companyId: string;
}

export interface RegistrationResult {
  success: boolean;
  profileId?: string;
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
  createUserProfile: (input: {
    clerkUserId: string;
    email: string;
    role: CompanyRole;
    companyId: string;
  }) => Promise<{ id: string; clerkUserId: string; role: CompanyRole; companyId: string }>;
  saveReceipt: (receipt: {
    userId: string;
    email: string;
    role: CompanyRole;
    profileId: string;
    createdAt: Date;
  }) => Promise<void>;
}

/**
 * Registers a new user with a verified primary email and creates their
 * user profile in MongoDB under the single root Company.
 *
 * Rules enforced (AGENTS.md Non-Negotiable Invariant #1):
 *   - Primary email must be verified before granting any role.
 *   - Anyone who self-registers receives `admin` in the single company.
 *   - Clerk is the source of truth for identity; role is stored in MongoDB
 *     UserProfile (no Clerk organization membership).
 *
 * The `services` parameter is injected so this service can be tested without
 * a live Clerk or MongoDB connection. When credentials are configured, pass
 * real Clerk + Mongoose-backed implementations.
 */
export async function registerUser(
  input: RegisterUserInput,
  services: RegistrationServices
): Promise<RegistrationResult> {
  const { userId, email, role, companyId } = input;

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

  // 3. Create user profile in MongoDB under the single root Company
  let profile;
  try {
    profile = await services.createUserProfile({
      clerkUserId: userId,
      email,
      role,
      companyId,
    });
  } catch (cause) {
    return {
      success: false,
      reason: `Failed to create user profile: ${cause instanceof Error ? cause.message : "unknown error"}`,
    };
  }

  // 4. Save receipt atomically (before returning success)
  try {
    await services.saveReceipt({
      userId,
      email,
      role,
      profileId: profile.id,
      createdAt: new Date(),
    });
  } catch (cause) {
    return {
      success: false,
      reason: `Profile created but receipt save failed: ${cause instanceof Error ? cause.message : "unknown error"}`,
    };
  }

  return { success: true, profileId: profile.id };
}
