import { describe, expect, it, vi } from "vitest";
import { registerWithJournal, revokeWithJournal } from "../src/services/journaled-registration";
import type { RegistrationServices } from "../src/services/registration-provisioning";
import type { createMembershipJournal } from "../src/lib/membership-journal";

type JournalEvent = Parameters<ReturnType<typeof createMembershipJournal>["append"]>[0];

function setup() {
  const events = new Map<string, JournalEvent>();
  const journal = {
    append: vi.fn(async (event: JournalEvent) => {
      if (events.has(event.id)) throw new Error("Duplicate journal event");
      events.set(event.id, event);
    }),
  };
  let state: "eligible" | "attempted" | "completed" | "revoked" = "eligible";
  let membershipExists = false;
  const services = {
    getUser: vi.fn(async () => ({
      id: "user_1", banned: false, locked: false, deprovisioned: false,
      primaryEmailAddressId: "email_1",
      emailAddresses: [{ id: "email_1", verification: { status: "verified" } }],
    })),
    claim: vi.fn(async () => {
      if (state !== "eligible") return state;
      state = "attempted";
      return "new" as const;
    }),
    createMembership: vi.fn(async () => {
      membershipExists = true;
      return { id: "membership_1" };
    }),
    complete: vi.fn(async () => {
      if (state !== "attempted") throw new Error("Receipt cannot be completed");
      state = "completed";
    }),
    receiptAllows: vi.fn(async () => state === "completed"),
    getReceiptState: vi.fn(async () => state),
    revoke: vi.fn(async () => { state = "revoked"; }),
    removeMembership: vi.fn(async () => { membershipExists = false; }),
  } satisfies RegistrationServices & { revoke(userId: string): Promise<void> };
  return { journal, events, services, getState: () => state, hasMembership: () => membershipExists };
}

const request = { userId: "user_1", organizationId: "org_company", actorId: "admin_1" };

describe("journaled registration operations", () => {
  it("records intent before changing membership and records the result", async () => {
    const { journal, services, events } = setup();
    await expect(registerWithJournal(request, journal, services)).resolves.toBeUndefined();
    expect(journal.append.mock.invocationCallOrder[0]).toBeLessThan(services.claim.mock.invocationCallOrder[0]);
    expect(journal.append.mock.invocationCallOrder[0]).toBeLessThan(services.createMembership.mock.invocationCallOrder[0]);
    expect([...events.values()]).toEqual([
      expect.objectContaining({ action: "registration", phase: "attempt", userId: "user_1", organizationId: "org_company" }),
      expect.objectContaining({ action: "registration", phase: "succeeded", organizationId: "org_company", membershipId: "membership_1" }),
    ]);
  });

  it("preserves the known membership in review evidence when completion fails", async () => {
    const { journal, services, events } = setup();
    services.complete.mockRejectedValueOnce(new Error("Completion failed"));
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Completion failed");
    expect([...events.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({
        action: "registration", phase: "review_required",
        organizationId: "org_company", membershipId: "membership_1",
      }),
    ]));
  });

  it("does not mutate membership if the intent cannot be confirmed", async () => {
    const { journal, services } = setup();
    journal.append.mockRejectedValueOnce(new Error("Journal unavailable"));
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Journal unavailable");
    expect(services.claim).not.toHaveBeenCalled();
    expect(services.createMembership).not.toHaveBeenCalled();
    journal.append.mockRejectedValueOnce(new Error("Journal unavailable"));
    await expect(revokeWithJournal(request, journal, services)).rejects.toThrow("Journal unavailable");
    expect(services.revoke).not.toHaveBeenCalled();
    await expect(revokeWithJournal(request, journal, services)).resolves.toBe("review_required");
    expect(journal.append.mock.invocationCallOrder[2]).toBeLessThan(services.revoke.mock.invocationCallOrder[0]);
    expect(services.revoke.mock.invocationCallOrder[0]).toBeLessThan(services.removeMembership.mock.invocationCallOrder[0]);
  });

  it("does not repeat an intent whose acknowledgement was lost", async () => {
    const { journal, services } = setup();
    const append = journal.append.getMockImplementation();
    if (!append) throw new Error("Missing journal test implementation");
    journal.append.mockImplementationOnce(async (event) => {
      await append(event);
      throw new Error("Intent response lost");
    });
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Intent response lost");
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Duplicate journal event");
    expect(services.createMembership).not.toHaveBeenCalled();
  });

  it("does not return success if the outcome cannot be recorded", async () => {
    const { journal, services } = setup();
    const append = journal.append.getMockImplementation();
    if (!append) throw new Error("Missing journal test implementation");
    journal.append.mockImplementationOnce(append).mockRejectedValueOnce(new Error("Outcome unavailable"));
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Outcome unavailable");
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Duplicate journal event");
    expect(services.createMembership).toHaveBeenCalledTimes(1);
  });

  it("does not repeat revocation when its outcome cannot be confirmed", async () => {
    const { journal, services } = setup();
    const append = journal.append.getMockImplementation();
    if (!append) throw new Error("Missing journal test implementation");
    journal.append.mockImplementationOnce(append).mockRejectedValueOnce(new Error("Outcome unavailable"));
    await expect(revokeWithJournal(request, journal, services)).rejects.toThrow("Outcome unavailable");
    await expect(revokeWithJournal(request, journal, services)).rejects.toThrow("Duplicate journal event");
    expect(services.revoke).toHaveBeenCalledTimes(1);
    expect(services.removeMembership).toHaveBeenCalledTimes(1);
  });

  it("preserves both the operation error and a failure to record it", async () => {
    const { journal, services } = setup();
    const operationError = new Error("Membership removal failed");
    const journalError = new Error("Outcome unavailable");
    const append = journal.append.getMockImplementation();
    if (!append) throw new Error("Missing journal test implementation");
    services.removeMembership.mockRejectedValueOnce(operationError);
    journal.append.mockImplementationOnce(append).mockRejectedValueOnce(journalError);
    const failure = await revokeWithJournal(request, journal, services).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AggregateError);
    expect((failure as AggregateError).errors).toEqual([operationError, journalError]);
  });

  it("uses the journaled identity even if the caller changes its request", async () => {
    const { journal, services } = setup();
    const mutableRequest = { ...request };
    const append = journal.append.getMockImplementation();
    if (!append) throw new Error("Missing journal test implementation");
    journal.append.mockImplementationOnce(async (event) => {
      mutableRequest.userId = "user_2";
      mutableRequest.organizationId = "other_org";
      await append(event);
    });
    await registerWithJournal(mutableRequest, journal, services);
    expect(services.createMembership).toHaveBeenCalledWith("user_1", "org_company", "org:admin");
  });

  it("only starts one concurrent registration for the same user", async () => {
    const { journal, services } = setup();
    const results = await Promise.allSettled([
      registerWithJournal(request, journal, services),
      registerWithJournal(request, journal, services),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(services.createMembership).toHaveBeenCalledTimes(1);
  });

  it("keeps a concurrent revocation for review and cleans up a late creation", async () => {
    const { journal, services, events, getState, hasMembership } = setup();
    let releaseCreation: () => void = () => {};
    let notifyStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const released = new Promise<void>((resolve) => { releaseCreation = resolve; });
    const createMembership = services.createMembership.getMockImplementation();
    if (!createMembership) throw new Error("Missing membership test implementation");
    services.createMembership.mockImplementation(async () => {
      notifyStarted();
      await released;
      return createMembership();
    });
    const registration = registerWithJournal(request, journal, services);
    const failedBeforeStart = registration.then(() => {
      throw new Error("Registration completed before membership creation started");
    }, (error: unknown) => { throw error; });
    try {
      await Promise.race([started, failedBeforeStart]);
      await expect(revokeWithJournal(request, journal, services)).resolves.toBe("review_required");
    } finally {
      releaseCreation();
    }
    await expect(registration).rejects.toThrow("Receipt cannot be completed");
    expect(getState()).toBe("revoked");
    expect(hasMembership()).toBe(false);
    expect([...events.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "revocation", phase: "attempt" }),
      expect.objectContaining({ action: "revocation", phase: "review_required" }),
      expect.objectContaining({ action: "registration", phase: "review_required" }),
    ]));
  });
});
