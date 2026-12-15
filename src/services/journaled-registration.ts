import { z } from "zod";
import type { createMembershipJournal } from "../lib/membership-journal";
import { provisionRegistration, revokeRegistration } from "./registration-provisioning";
import type { RegistrationServices } from "./registration-provisioning";

const requestSchema = z.object({
  userId: z.string().min(1),
  companyId: z.string().min(1),
  actorId: z.string().min(1),
}).strict();

type Request = z.infer<typeof requestSchema>;
type Journal = Pick<ReturnType<typeof createMembershipJournal>, "append">;
type RevocationServices = Pick<RegistrationServices, "removeUserProfile"> & {
  revoke(userId: string): Promise<void>;
};

async function runJournaled<T>(
  request: Request,
  journal: Journal,
  action: "registration" | "revocation",
  operation: (request: Request, noteProfile: (id: string) => void) =>
    Promise<{ value: T; phase: "succeeded" | "review_required"; profileId?: string }>,
): Promise<T> {
  const parsedRequest = requestSchema.parse(request);
  const { userId, companyId, actorId } = parsedRequest;
  const operationId = JSON.stringify([action, userId]);
  const event = { operationId, userId, companyId, actorId, action };
  await journal.append({
    ...event,
    id: JSON.stringify([action, userId, "attempt"]),
    phase: "attempt",
    occurredAt: new Date(),
  });

  let outcome: Awaited<ReturnType<typeof operation>>;
  let knownProfileId: string | undefined;
  try {
    outcome = await operation(parsedRequest, (id) => { knownProfileId = id; });
  } catch (cause) {
    try {
      await journal.append({
        ...event,
        id: JSON.stringify([action, userId, "outcome"]),
        phase: "review_required",
        ...(knownProfileId === undefined ? {} : { profileId: knownProfileId }),
        occurredAt: new Date(),
      });
    } catch (journalError) {
      throw new AggregateError([cause, journalError], "User profile operation and journal update failed");
    }
    throw cause;
  }

  await journal.append({
    ...event,
    id: JSON.stringify([action, userId, "outcome"]),
    phase: outcome.phase,
    ...(outcome.profileId === undefined ? {} : { profileId: outcome.profileId }),
    occurredAt: new Date(),
  });
  return outcome.value;
}

export async function registerWithJournal(
  request: Request,
  journal: Journal,
  services: RegistrationServices,
): Promise<void> {
  return runJournaled(request, journal, "registration", async ({ userId, companyId }, noteProfile) => {
    let profileId: string | undefined;
    await provisionRegistration(userId, companyId, {
      ...services,
      async createUserProfile(clerkUserId, role, companyIdParam, identity) {
        const profile = await services.createUserProfile(
          clerkUserId,
          role,
          companyIdParam,
          identity,
        );
        profileId = profile?.id;
        if (typeof profileId === "string" && profileId) noteProfile(profileId);
        return profile;
      },
      async linkPreRegisteredProfile(profile, linkedClerkUserId) {
        const linkedProfile = await services.linkPreRegisteredProfile(
          profile,
          linkedClerkUserId,
        );
        profileId = linkedProfile?.id;
        if (typeof profileId === "string" && profileId) noteProfile(profileId);
        return linkedProfile;
      },
    });
    if (!profileId) throw new Error("Completed registration requires administrator review");
    return { value: undefined, phase: "succeeded", profileId };
  });
}

export async function revokeWithJournal(
  request: Request,
  journal: Journal,
  services: RevocationServices,
): Promise<"review_required"> {
  return runJournaled(request, journal, "revocation", async ({ userId }) => {
    const value = await revokeRegistration(userId, services);
    return { value, phase: "review_required" };
  });
}
