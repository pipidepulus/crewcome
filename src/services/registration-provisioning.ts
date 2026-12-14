import { z } from "zod";

const userSchema = z.object({
  id: z.string().min(1),
  banned: z.boolean(),
  locked: z.boolean(),
  deprovisioned: z.boolean(),
  primaryEmailAddressId: z.string().min(1).nullable(),
  emailAddresses: z.array(z.object({
    id: z.string().min(1),
    verification: z.object({ status: z.string() }).nullable(),
  })),
});

interface RegistrationUser {
  id: string;
  banned: boolean;
  locked: boolean;
  deprovisioned: boolean;
  primaryEmailAddressId: string | null;
  emailAddresses: readonly {
    id: string;
    verification: { status: string } | null;
  }[];
}

export interface RegistrationServices {
  getUser(userId: string): Promise<RegistrationUser>;
  ensureEligible(userId: string): Promise<void>;
  claim(userId: string): Promise<"new" | "attempted" | "completed" | "revoked" | "missing">;
  createUserProfile(
    clerkUserId: string,
    role: "admin" | "supervisor" | "worker",
    companyId: string,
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

async function requireEligibleUser(userId: string, services: RegistrationServices): Promise<void> {
  const parsedUser = userSchema.safeParse(await services.getUser(userId));
  if (!parsedUser.success) throw new Error("Clerk returned an invalid registration user");
  const user = parsedUser.data;
  if (
    user.id !== userId ||
    user.banned !== false ||
    user.locked !== false ||
    user.deprovisioned !== false ||
    !user.primaryEmailAddressId ||
    !Array.isArray(user.emailAddresses) ||
    !user.emailAddresses.some(
      (email) =>
        email.id === user.primaryEmailAddressId &&
        email.verification?.status === "verified",
    )
  ) {
    throw new Error("Registration requires an eligible user with a verified primary email");
  }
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
  await requireEligibleUser(userId, services);

  await services.ensureEligible(userId);
  const claim = await services.claim(userId);
  if (claim === "completed") return;
  if (claim !== "new") {
    throw new Error("Registration requires administrator review");
  }

  let profile: { id: string };
  try {
    profile = await services.createUserProfile(userId, "admin", companyId);
    if (typeof profile?.id !== "string" || !profile.id) {
      throw new Error("MongoDB did not return a user profile identifier");
    }
  } catch (cause) {
    try {
      if (await services.getReceiptState(userId) === "revoked") {
        await services.removeUserProfile(userId);
      }
    } catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], "Registration failed and cleanup requires review");
    }
    throw cause;
  }
  try {
    await finishRegistration(userId, profile.id, services);
  } catch (cause) {
    try {
      if (await services.getReceiptState(userId) === "revoked") {
        await services.removeUserProfile(userId);
      }
    } catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], "Registration failed and cleanup requires review");
    }
    throw cause;
  }
}
