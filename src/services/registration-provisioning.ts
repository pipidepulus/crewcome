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
  claim(userId: string): Promise<"new" | "attempted" | "completed" | "revoked" | "missing">;
  createMembership(
    userId: string,
    organizationId: string,
    role: "org:admin",
  ): Promise<{ id: string }>;
  complete(userId: string, membershipId: string): Promise<void>;
  receiptAllows(userId: string, membershipId: string): Promise<boolean>;
  getReceiptState(userId: string): Promise<"eligible" | "attempted" | "completed" | "revoked" | "missing">;
  removeMembership(userId: string, organizationId: string): Promise<void>;
}

export async function revokeRegistration(
  userId: string,
  organizationId: string,
  services: {
    revoke(userId: string): Promise<void>;
    removeMembership(userId: string, organizationId: string): Promise<void>;
  },
): Promise<"review_required"> {
  if (!userId || !organizationId) {
    throw new Error("Registration identity and organization are required");
  }
  await services.revoke(userId);
  await services.removeMembership(userId, organizationId);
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
  organizationId: string,
  membershipId: string,
  services: RegistrationServices,
): Promise<void> {
  try {
    await services.complete(userId, membershipId);
  } catch (cause) {
    try {
      if (await services.receiptAllows(userId, membershipId)) return;
      if (await services.getReceiptState(userId) === "revoked") {
        await services.removeMembership(userId, organizationId);
      }
    } catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], "Registration failed and revocation cleanup requires review");
    }
    throw cause;
  }
}

export async function recoverRegistration(
  userId: string,
  organizationId: string,
  services: Pick<RegistrationServices, "getReceiptState" | "removeMembership">,
): Promise<"review_required"> {
  if (!userId || !organizationId) {
    throw new Error("Registration identity and organization are required");
  }
  const state = await services.getReceiptState(userId);
  if (state === "revoked") {
    await services.removeMembership(userId, organizationId);
    return "review_required";
  }
  throw new Error("Registration requires administrator review");
}

export async function provisionRegistration(
  userId: string,
  organizationId: string,
  services: RegistrationServices,
): Promise<void> {
  if (!userId || !organizationId) {
    throw new Error("Registration identity and organization are required");
  }
  await requireEligibleUser(userId, services);

  const claim = await services.claim(userId);
  if (claim === "completed") return;
  if (claim !== "new") {
    throw new Error("Registration requires administrator review");
  }

  let membership: { id: string };
  try {
    membership = await services.createMembership(userId, organizationId, "org:admin");
    if (typeof membership?.id !== "string" || !membership.id) {
      throw new Error("Clerk did not return a membership identifier");
    }
  } catch (cause) {
    try {
      if (await services.getReceiptState(userId) === "revoked") {
        await services.removeMembership(userId, organizationId);
      }
    } catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], "Registration failed and revocation cleanup requires review");
    }
    throw cause;
  }
  await finishRegistration(userId, organizationId, membership.id, services);
}
