import { auth } from "@clerk/nextjs/server";
import connectToDatabase from "./connect-mongodb";
import { UserProfile } from "./models/user-profile";
import type { CompanyRole } from "./models/user-profile";

export type { CompanyRole };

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

export interface AuthorizationPrincipal {
  userId: string;
  companyId: string;
  role: CompanyRole;
}

type FindUserProfile = (clerkUserId: string) => Promise<{
  id: string;
  companyId: string;
  clerkUserId: string;
  role: CompanyRole;
} | null>;

export async function requireCompanyRole(
  allowedRoles: readonly CompanyRole[],
  findUserProfile: FindUserProfile = async (clerkUserId) => {
    await connectToDatabase();
    const profile = await UserProfile.findOne({ clerkUserId }).lean();
    if (!profile) return null;
    return {
      id: profile._id.toString(),
      companyId: profile.companyId,
      clerkUserId: profile.clerkUserId,
      role: profile.role,
    };
  },
): Promise<AuthorizationPrincipal> {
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

  let profile;
  try {
    profile = await findUserProfile(userId);
  } catch (cause) {
    throw new AuthorizationError(
      "UNAVAILABLE",
      "Unable to verify user profile",
      { cause },
    );
  }

  if (!profile) {
    throw new AuthorizationError(
      "FORBIDDEN",
      "User profile is required",
    );
  }

  if (!allowedRoles.includes(profile.role)) {
    throw new AuthorizationError("FORBIDDEN", "Company role is not authorized");
  }

  return { userId: profile.clerkUserId, companyId: profile.companyId, role: profile.role };
}
