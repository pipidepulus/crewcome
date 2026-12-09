import { z } from "zod";
import type { createMembershipJournal } from "../lib/membership-journal";
import { provisionRegistration, revokeRegistration } from "./registration-provisioning";
import type { RegistrationServices } from "./registration-provisioning";

const requestSchema = z.object({
  userId: z.string().min(1),
  organizationId: z.string().min(1),
  actorId: z.string().min(1),
}).strict();

type Request = z.infer<typeof requestSchema>;
type Journal = Pick<ReturnType<typeof createMembershipJournal>, "append">;
type RevocationServices = Pick<RegistrationServices, "removeMembership"> & {
  revoke(userId: string): Promise<void>;
};

async function runJournaled<T>(
  request: Request,
  journal: Journal,
  action: "registration" | "revocation",
  operation: (request: Request, noteMembership: (id: string) => void) =>
    Promise<{ value: T; phase: "succeeded" | "review_required"; membershipId?: string }>,
): Promise<T> {
  const parsedRequest = requestSchema.parse(request);
  const { userId, organizationId, actorId } = parsedRequest;
  const operationId = JSON.stringify([action, userId]);
  const event = { operationId, userId, organizationId, actorId, action };
  await journal.append({
    ...event,
    id: JSON.stringify([action, userId, "attempt"]),
    phase: "attempt",
    occurredAt: new Date(),
  });

  let outcome: Awaited<ReturnType<typeof operation>>;
  let knownMembershipId: string | undefined;
  try {
    outcome = await operation(parsedRequest, (id) => { knownMembershipId = id; });
  } catch (cause) {
    try {
      await journal.append({
        ...event,
        id: JSON.stringify([action, userId, "outcome"]),
        phase: "review_required",
        ...(knownMembershipId === undefined ? {} : { membershipId: knownMembershipId }),
        occurredAt: new Date(),
      });
    } catch (journalError) {
      throw new AggregateError([cause, journalError], "Membership operation and journal update failed");
    }
    throw cause;
  }

  await journal.append({
    ...event,
    id: JSON.stringify([action, userId, "outcome"]),
    phase: outcome.phase,
    ...(outcome.membershipId === undefined ? {} : { membershipId: outcome.membershipId }),
    occurredAt: new Date(),
  });
  return outcome.value;
}

export async function registerWithJournal(
  request: Request,
  journal: Journal,
  services: RegistrationServices,
): Promise<void> {
  return runJournaled(request, journal, "registration", async ({ userId, organizationId }, noteMembership) => {
    let membershipId: string | undefined;
    await provisionRegistration(userId, organizationId, {
      ...services,
      async createMembership(userId, organizationId, role) {
        const membership = await services.createMembership(userId, organizationId, role);
        membershipId = membership?.id;
        if (typeof membershipId === "string" && membershipId) noteMembership(membershipId);
        return membership;
      },
    });
    if (!membershipId) throw new Error("Completed registration requires administrator review");
    return { value: undefined, phase: "succeeded", membershipId };
  });
}

export async function revokeWithJournal(
  request: Request,
  journal: Journal,
  services: RevocationServices,
): Promise<"review_required"> {
  return runJournaled(request, journal, "revocation", async ({ userId, organizationId }) => {
    const value = await revokeRegistration(userId, organizationId, services);
    return { value, phase: "review_required" };
  });
}
