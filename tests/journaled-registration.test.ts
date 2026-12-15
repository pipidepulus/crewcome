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
  let profileExists = false;
  const services = {
    getUser: vi.fn(async () => ({
      id: "user_1", banned: false, locked: false, deprovisioned: false,
      primaryEmailAddressId: "email_1",
      firstName: "Ada",
      lastName: "Admin",
      emailAddresses: [{
        id: "email_1",
        emailAddress: "admin@example.com",
        verification: { status: "verified" },
      }],
    })),
    findPreRegisteredProfile: vi.fn(async () => null),
    claimFirstAdmin: vi.fn(async () => true),
    ensureEligible: vi.fn(async () => undefined),
    claim: vi.fn(async () => {
      if (state !== "eligible") return state;
      state = "attempted";
      return "new" as const;
    }),
    retryAttempted: vi.fn(async () => {
      if (state === "attempted") {
        state = "eligible";
        return "eligible" as const;
      }
      if (state === "eligible" || state === "completed" || state === "revoked") {
        return state;
      }
      throw new Error("Registration attempt is no longer retryable");
    }),
    createUserProfile: vi.fn(async () => {
      profileExists = true;
      return { id: "profile_1" };
    }),
    linkPreRegisteredProfile: vi.fn(async () => ({ id: "profile_1" })),
    complete: vi.fn(async () => {
      if (state !== "attempted") throw new Error("Receipt cannot be completed");
      state = "completed";
    }),
    receiptAllows: vi.fn(async () => state === "completed"),
    getReceiptState: vi.fn(async () => state),
    revoke: vi.fn(async () => { state = "revoked"; }),
    removeUserProfile: vi.fn(async () => { profileExists = false; }),
  } satisfies RegistrationServices & { revoke(userId: string): Promise<void> };
  return { journal, events, services, getState: () => state, hasProfile: () => profileExists };
}

const request = { userId: "user_1", companyId: "company_1", actorId: "admin_1" };

describe("journaled registration operations", () => {
  it("records intent before changing user profile and records the result", async () => {
    const { journal, services, events } = setup();
    await expect(registerWithJournal(request, journal, services)).resolves.toBeUndefined();
    expect(journal.append.mock.invocationCallOrder[0]).toBeLessThan(services.claim.mock.invocationCallOrder[0]);
    expect(journal.append.mock.invocationCallOrder[0]).toBeLessThan(services.createUserProfile.mock.invocationCallOrder[0]);
    expect([...events.values()]).toEqual([
      expect.objectContaining({ action: "registration", phase: "attempt", userId: "user_1", companyId: "company_1" }),
      expect.objectContaining({ action: "registration", phase: "succeeded", companyId: "company_1", profileId: "profile_1" }),
    ]);
  });

  it("preserves the known profile in review evidence when completion fails", async () => {
    const { journal, services, events } = setup();
    services.complete.mockRejectedValueOnce(new Error("Completion failed"));
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Completion failed");
    expect([...events.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({
        action: "registration", phase: "review_required",
        companyId: "company_1", profileId: "profile_1",
      }),
    ]));
  });

  it("does not mutate user profile if the intent cannot be confirmed", async () => {
    const { journal, services } = setup();
    journal.append.mockRejectedValueOnce(new Error("Journal unavailable"));
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Journal unavailable");
    expect(services.claim).not.toHaveBeenCalled();
    expect(services.createUserProfile).not.toHaveBeenCalled();
    journal.append.mockRejectedValueOnce(new Error("Journal unavailable"));
    await expect(revokeWithJournal(request, journal, services)).rejects.toThrow("Journal unavailable");
    expect(services.revoke).not.toHaveBeenCalled();
    await expect(revokeWithJournal(request, journal, services)).resolves.toBe("review_required");
    expect(journal.append.mock.invocationCallOrder[2]).toBeLessThan(services.revoke.mock.invocationCallOrder[0]);
    expect(services.revoke.mock.invocationCallOrder[0]).toBeLessThan(services.removeUserProfile.mock.invocationCallOrder[0]);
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
    expect(services.createUserProfile).not.toHaveBeenCalled();
  });

  it("does not return success if the outcome cannot be recorded", async () => {
    const { journal, services } = setup();
    const append = journal.append.getMockImplementation();
    if (!append) throw new Error("Missing journal test implementation");
    journal.append.mockImplementationOnce(append).mockRejectedValueOnce(new Error("Outcome unavailable"));
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Outcome unavailable");
    await expect(registerWithJournal(request, journal, services)).rejects.toThrow("Duplicate journal event");
    expect(services.createUserProfile).toHaveBeenCalledTimes(1);
  });

  it("does not repeat revocation when its outcome cannot be confirmed", async () => {
    const { journal, services } = setup();
    const append = journal.append.getMockImplementation();
    if (!append) throw new Error("Missing journal test implementation");
    journal.append.mockImplementationOnce(append).mockRejectedValueOnce(new Error("Outcome unavailable"));
    await expect(revokeWithJournal(request, journal, services)).rejects.toThrow("Outcome unavailable");
    await expect(revokeWithJournal(request, journal, services)).rejects.toThrow("Duplicate journal event");
    expect(services.revoke).toHaveBeenCalledTimes(1);
    expect(services.removeUserProfile).toHaveBeenCalledTimes(1);
  });

  it("preserves both the operation error and a failure to record it", async () => {
    const { journal, services } = setup();
    const operationError = new Error("User profile removal failed");
    const journalError = new Error("Outcome unavailable");
    const append = journal.append.getMockImplementation();
    if (!append) throw new Error("Missing journal test implementation");
    services.removeUserProfile.mockRejectedValueOnce(operationError);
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
      mutableRequest.companyId = "other_company";
      await append(event);
    });
    await registerWithJournal(mutableRequest, journal, services);
    expect(services.createUserProfile).toHaveBeenCalledWith(
      "user_1",
      "admin",
      "company_1",
      { email: "admin@example.com", name: "Ada Admin" },
    );
  });

  it("only starts one concurrent registration for the same user", async () => {
    const { journal, services } = setup();
    const results = await Promise.allSettled([
      registerWithJournal(request, journal, services),
      registerWithJournal(request, journal, services),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(services.createUserProfile).toHaveBeenCalledTimes(1);
  });

  it("keeps a concurrent revocation for review and cleans up a late creation", async () => {
    const { journal, services, events, getState, hasProfile } = setup();
    let releaseCreation: () => void = () => {};
    let notifyStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const released = new Promise<void>((resolve) => { releaseCreation = resolve; });
    const createUserProfile = services.createUserProfile.getMockImplementation();
    if (!createUserProfile) throw new Error("Missing user profile test implementation");
    services.createUserProfile.mockImplementation(async () => {
      notifyStarted();
      await released;
      return createUserProfile();
    });
    const registration = registerWithJournal(request, journal, services);
    const failedBeforeStart = registration.then(() => {
      throw new Error("Registration completed before user profile creation started");
    }, (error: unknown) => { throw error; });
    try {
      await Promise.race([started, failedBeforeStart]);
      await expect(revokeWithJournal(request, journal, services)).resolves.toBe("review_required");
    } finally {
      releaseCreation();
    }
    await expect(registration).rejects.toThrow("Receipt cannot be completed");
    expect(getState()).toBe("revoked");
    expect(hasProfile()).toBe(false);
    expect([...events.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "revocation", phase: "attempt" }),
      expect.objectContaining({ action: "revocation", phase: "review_required" }),
      expect.objectContaining({ action: "registration", phase: "review_required" }),
    ]));
  });
});
