import { z } from "zod";
import type { WorkerType } from "../lib/worker-types";

const userSchema = z.object({
  id: z.string().min(1),
  banned: z.boolean(),
  locked: z.boolean(),
  deprovisioned: z.boolean(),
  primaryEmailAddressId: z.string().min(1).nullable(),
  firstName: z.string().nullable().optional(),
  lastName: z.string().nullable().optional(),
  emailAddresses: z.array(z.object({
    id: z.string().min(1),
    emailAddress: z.string().email(),
    verification: z.object({ status: z.string() }).nullable(),
  })),
});

interface RegistrationUser {
  id: string;
  banned: boolean;
  locked: boolean;
  deprovisioned: boolean;
  primaryEmailAddressId: string | null;
  firstName?: string | null;
  lastName?: string | null;
  emailAddresses: readonly {
    id: string;
    emailAddress: string;
    verification: { status: string } | null;
  }[];
}

export interface PreRegisteredProfile {
  id: string;
  companyId: string;
  email: string;
  clerkUserId?: string | null;
  role: "supervisor" | "worker";
  isActive?: boolean;
  trade?: WorkerType;
  workerType?: WorkerType;
}

export class RegistrationDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistrationDeniedError";
  }
}

export interface RegistrationServices {
  getUser(userId: string): Promise<RegistrationUser>;
  findPreRegisteredProfile(
    companyId: string,
    normalizedEmail: string,
  ): Promise<PreRegisteredProfile | null>;
  claimFirstAdmin(companyId: string, userId: string): Promise<boolean>;
  ensureEligible(userId: string): Promise<void>;
  claim(userId: string): Promise<"new" | "attempted" | "completed" | "revoked" | "missing">;
  retryAttempted(userId: string): Promise<"eligible" | "completed" | "revoked">;
  createUserProfile(
    clerkUserId: string,
    role: "admin" | "supervisor" | "worker",
    companyId: string,
    identity: { email: string; name: string },
  ): Promise<{ id: string }>;
  linkPreRegisteredProfile(
    profile: PreRegisteredProfile,
    clerkUserId: string,
  ): Promise<{ id: string }>;
  complete(userId: string, profileId: string): Promise<void>;
  receiptAllows(userId: string, profileId: string): Promise<boolean>;
  getReceiptState(userId: string): Promise<"eligible" | "attempted" | "completed" | "revoked" | "missing">;
  removeUserProfile(clerkUserId: string): Promise<void>;
}

export async function revokeRegistration(
  userId: string,
  services: {
    revoke(userId: string): Promise<void>;
    removeUserProfile(clerkUserId: string): Promise<void>;
  },
): Promise<"review_required"> {
  if (!userId) {
    throw new Error("Registration identity is required");
  }
  await services.revoke(userId);
  await services.removeUserProfile(userId);
  return "review_required";
}

async function requireEligibleUser(
  userId: string,
  services: RegistrationServices,
): Promise<{ email: string; name: string }> {
  const parsedUser = userSchema.safeParse(await services.getUser(userId));
  if (!parsedUser.success) {
    throw new RegistrationDeniedError("Clerk returned an invalid registration user");
  }
  const user = parsedUser.data;
  const primaryEmail = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId,
  );
  if (
    user.id !== userId ||
    user.banned !== false ||
    user.locked !== false ||
    user.deprovisioned !== false ||
    !user.primaryEmailAddressId ||
    !primaryEmail ||
    primaryEmail.verification?.status !== "verified"
  ) {
    throw new RegistrationDeniedError(
      "Registration requires an eligible user with a verified primary email",
    );
  }
  const email = primaryEmail.emailAddress.trim().toLowerCase();
  const name = [user.firstName?.trim(), user.lastName?.trim()]
    .filter((part): part is string => Boolean(part))
    .join(" ") || email;
  return { email, name };
}

async function finishRegistration(
  userId: string,
  profileId: string,
  services: RegistrationServices,
): Promise<void> {
  try {
    await services.complete(userId, profileId);
  } catch (cause) {
    try {
      if (await services.receiptAllows(userId, profileId)) return;
    } catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], "Registration failed and cleanup requires review");
    }
    throw cause;
  }
}

async function recoverFailedProvisioning(
  userId: string,
  isFirstAdmin: boolean,
  services: RegistrationServices,
): Promise<void> {
  const state = await services.getReceiptState(userId);
  if (state === "revoked") {
    await services.removeUserProfile(userId);
    return;
  }
  if (isFirstAdmin && state === "attempted") {
    const retryState = await services.retryAttempted(userId);
    if (retryState === "revoked") {
      await services.removeUserProfile(userId);
    }
  }
}

export async function recoverRegistration(
  userId: string,
  services: Pick<RegistrationServices, "getReceiptState" | "removeUserProfile">,
): Promise<"review_required"> {
  if (!userId) {
    throw new Error("Registration identity is required");
  }
  const state = await services.getReceiptState(userId);
  if (state === "revoked") {
    await services.removeUserProfile(userId);
    return "review_required";
  }
  throw new Error("Registration requires administrator review");
}

export async function provisionRegistration(
  userId: string,
  companyId: string,
  services: RegistrationServices,
): Promise<void> {
  if (!userId || !companyId) {
    throw new Error("Registration identity and company are required");
  }
  const identity = await requireEligibleUser(userId, services);
  const preRegisteredProfile = await services.findPreRegisteredProfile(
    companyId,
    identity.email,
  );
  const isFirstAdmin = preRegisteredProfile === null;

  if (preRegisteredProfile) {
    if (
      preRegisteredProfile.companyId !== companyId ||
      preRegisteredProfile.email.trim().toLowerCase() !== identity.email
    ) {
      throw new RegistrationDeniedError("The crew profile does not match this company email.");
    }
    if (preRegisteredProfile.isActive === false) {
      throw new RegistrationDeniedError(
        "This crew profile is inactive. Contact an administrator.",
      );
    }
    if (
      preRegisteredProfile.clerkUserId &&
      preRegisteredProfile.clerkUserId !== userId
    ) {
      throw new RegistrationDeniedError(
        "This crew profile is already linked to another account.",
      );
    }
    if (
      preRegisteredProfile.role === "worker" &&
      !preRegisteredProfile.trade &&
      !preRegisteredProfile.workerType
    ) {
      throw new RegistrationDeniedError(
        "This worker profile is missing its trade. Contact an administrator.",
      );
    }
  } else if (!(await services.claimFirstAdmin(companyId, userId))) {
    throw new RegistrationDeniedError(
      "An administrator must register your email before you can access this company.",
    );
  }

  await services.ensureEligible(userId);
  const claim = await services.claim(userId);
  if (claim === "completed") return;
  if (claim !== "new") {
    throw new Error("Registration requires administrator review");
  }

  let profile: { id: string };
  try {
    profile = preRegisteredProfile
      ? await services.linkPreRegisteredProfile(preRegisteredProfile, userId)
      : await services.createUserProfile(userId, "admin", companyId, identity);
    if (typeof profile?.id !== "string" || !profile.id) {
      throw new Error("MongoDB did not return a user profile identifier");
    }
  } catch (cause) {
    try {
      await recoverFailedProvisioning(userId, isFirstAdmin, services);
    } catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], "Registration failed and cleanup requires review");
    }
    throw cause;
  }
  try {
    await finishRegistration(userId, profile.id, services);
  } catch (cause) {
    try {
      await recoverFailedProvisioning(userId, isFirstAdmin, services);
    } catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], "Registration failed and cleanup requires review");
    }
    throw cause;
  }
}
