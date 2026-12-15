import { beforeEach, describe, expect, it, vi } from "vitest";
import { provisionRegistration, recoverRegistration, revokeRegistration } from "../src/services/registration-provisioning";

const services = {
  getUser: vi.fn(),
  findPreRegisteredProfile: vi.fn(),
  claimFirstAdmin: vi.fn(),
  ensureEligible: vi.fn(),
  claim: vi.fn(),
  retryAttempted: vi.fn(),
  createUserProfile: vi.fn(),
  linkPreRegisteredProfile: vi.fn(),
  complete: vi.fn(),
  revoke: vi.fn(),
  removeUserProfile: vi.fn(),
  getReceiptState: vi.fn(),
  receiptAllows: vi.fn(),
};

describe("initial registration provisioning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    services.getUser.mockResolvedValue({
      id: "user_1",
      banned: false,
      locked: false,
      deprovisioned: false,
      primaryEmailAddressId: "email_1",
      firstName: "Ada",
      lastName: "Admin",
      emailAddresses: [{
        id: "email_1",
        emailAddress: "ADMIN@example.com",
        verification: { status: "verified" },
      }],
    });
    services.findPreRegisteredProfile.mockResolvedValue(null);
    services.claimFirstAdmin.mockResolvedValue(true);
    services.ensureEligible.mockResolvedValue(undefined);
    services.claim.mockResolvedValue("new");
    services.retryAttempted.mockResolvedValue("eligible");
    services.createUserProfile.mockResolvedValue({ id: "profile_1" });
    services.linkPreRegisteredProfile.mockResolvedValue({ id: "profile_1" });
    services.complete.mockResolvedValue(undefined);
    services.removeUserProfile.mockResolvedValue(undefined);
    services.getReceiptState.mockResolvedValue("attempted");
    services.receiptAllows.mockResolvedValue(false);
  });

  it("verifies the primary email and reserves the first admin before claiming and creating its profile", async () => {
    await expect(provisionRegistration("user_1", "company_1", services)).resolves.toBeUndefined();
    expect(services.getUser).toHaveBeenCalledWith("user_1");
    expect(services.findPreRegisteredProfile).toHaveBeenCalledWith(
      "company_1",
      "admin@example.com",
    );
    expect(services.claimFirstAdmin).toHaveBeenCalledWith("company_1", "user_1");
    expect(services.ensureEligible).toHaveBeenCalledWith("user_1");
    expect(services.claim).toHaveBeenCalledWith("user_1");
    expect(services.createUserProfile).toHaveBeenCalledWith(
      "user_1",
      "admin",
      "company_1",
      { email: "admin@example.com", name: "Ada Admin" },
    );
    expect(services.complete).toHaveBeenCalledWith("user_1", "profile_1");
    expect(services.getUser.mock.invocationCallOrder[0]).toBeLessThan(services.ensureEligible.mock.invocationCallOrder[0]);
    expect(services.claimFirstAdmin.mock.invocationCallOrder[0]).toBeLessThan(services.ensureEligible.mock.invocationCallOrder[0]);
    expect(services.ensureEligible.mock.invocationCallOrder[0]).toBeLessThan(services.claim.mock.invocationCallOrder[0]);
    expect(services.claim.mock.invocationCallOrder[0]).toBeLessThan(services.createUserProfile.mock.invocationCallOrder[0]);
  });

  it("lets the reserved first admin retry after profile creation fails", async () => {
    const receipts = new Map<string, "eligible" | "attempted" | "completed" | "revoked">();
    const profileError = new Error("Database unavailable");
    let reservedUserId: string | null = null;
    const retryServices = {
      ...services,
      getUser: vi.fn(async (userId: string) => ({
        id: userId,
        banned: false,
        locked: false,
        deprovisioned: false,
        primaryEmailAddressId: "email_1",
        firstName: "Ada",
        lastName: "Admin",
        emailAddresses: [{
          id: "email_1",
          emailAddress: "ADMIN@example.com",
          verification: { status: "verified" },
        }],
      })),
      claimFirstAdmin: vi.fn(async (_companyId: string, userId: string) => {
        if (reservedUserId && reservedUserId !== userId) return false;
        reservedUserId = userId;
        return true;
      }),
      ensureEligible: vi.fn(async (userId: string) => {
        if (!receipts.has(userId)) receipts.set(userId, "eligible");
      }),
      claim: vi.fn(async (userId: string): Promise<"new" | "attempted" | "completed" | "revoked" | "missing"> => {
        const state = receipts.get(userId);
        if (state === "eligible") {
          receipts.set(userId, "attempted");
          return "new";
        }
        return state ?? "missing";
      }),
      createUserProfile: vi.fn()
        .mockRejectedValueOnce(profileError)
        .mockResolvedValueOnce({ id: "profile_1" }),
      complete: vi.fn(async (userId: string, _profileId: string) => {
        if (receipts.get(userId) !== "attempted") {
          throw new Error("Registration receipt could not be completed");
        }
        receipts.set(userId, "completed");
      }),
      getReceiptState: vi.fn(async (userId: string) => receipts.get(userId) ?? "missing"),
      retryAttempted: vi.fn(async (userId: string) => {
        if (receipts.get(userId) !== "attempted") {
          throw new Error("Registration attempt is no longer retryable");
        }
        receipts.set(userId, "eligible");
        return "eligible" as const;
      }),
    };

    await expect(provisionRegistration("user_1", "company_1", retryServices))
      .rejects.toBe(profileError);
    expect(retryServices.retryAttempted).toHaveBeenCalledWith("user_1");

    await expect(provisionRegistration("user_2", "company_1", retryServices))
      .rejects.toThrow("An administrator must register your email before you can access this company.");
    expect(reservedUserId).toBe("user_1");
    expect(retryServices.createUserProfile).toHaveBeenCalledTimes(1);

    await expect(provisionRegistration("user_1", "company_1", retryServices))
      .resolves.toBeUndefined();
    expect(retryServices.claimFirstAdmin).toHaveBeenNthCalledWith(3, "company_1", "user_1");
    expect(retryServices.createUserProfile).toHaveBeenCalledTimes(2);
    expect(retryServices.complete).toHaveBeenCalledWith("user_1", "profile_1");
  });

  it.each([
    ["supervisor", {
      id: "crew_profile_1",
      companyId: "company_1",
      email: "admin@example.com",
      role: "supervisor",
      isActive: true,
      clerkUserId: null,
    }],
    ["worker", {
      id: "crew_profile_1",
      companyId: "company_1",
      email: "admin@example.com",
      role: "worker",
      isActive: true,
      clerkUserId: null,
      trade: "general_laborer",
      workerType: "general_laborer",
    }],
  ])("links a verified email to its pre-registered %s profile without changing its role or trade", async (_role, profile) => {
    services.findPreRegisteredProfile.mockResolvedValue(profile);

    await expect(provisionRegistration("user_1", "company_1", services)).resolves.toBeUndefined();

    expect(services.claimFirstAdmin).not.toHaveBeenCalled();
    expect(services.createUserProfile).not.toHaveBeenCalled();
    expect(services.linkPreRegisteredProfile).toHaveBeenCalledWith(profile, "user_1");
    expect(services.complete).toHaveBeenCalledWith("user_1", "profile_1");
  });

  it("does not grant admin to an unregistered email after the company has an admin", async () => {
    services.claimFirstAdmin.mockResolvedValue(false);

    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow(
      "An administrator must register your email before you can access this company.",
    );

    expect(services.ensureEligible).not.toHaveBeenCalled();
    expect(services.claim).not.toHaveBeenCalled();
    expect(services.createUserProfile).not.toHaveBeenCalled();
    expect(services.linkPreRegisteredProfile).not.toHaveBeenCalled();
  });

  it("does not link a deactivated pre-registered profile", async () => {
    services.findPreRegisteredProfile.mockResolvedValue({
      id: "crew_profile_1",
      companyId: "company_1",
      email: "admin@example.com",
      role: "worker",
      isActive: false,
      clerkUserId: null,
      trade: "general_laborer",
    });

    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow(
      "This crew profile is inactive. Contact an administrator.",
    );

    expect(services.ensureEligible).not.toHaveBeenCalled();
    expect(services.claim).not.toHaveBeenCalled();
    expect(services.linkPreRegisteredProfile).not.toHaveBeenCalled();
  });

  it("does not link a crew profile already bound to another Clerk account", async () => {
    services.findPreRegisteredProfile.mockResolvedValue({
      id: "crew_profile_1",
      companyId: "company_1",
      email: "admin@example.com",
      role: "supervisor",
      isActive: true,
      clerkUserId: "other_user",
    });

    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow(
      "This crew profile is already linked to another account.",
    );

    expect(services.ensureEligible).not.toHaveBeenCalled();
    expect(services.claim).not.toHaveBeenCalled();
    expect(services.linkPreRegisteredProfile).not.toHaveBeenCalled();
  });

  it("fails closed when a verified user cannot receive an eligibility receipt", async () => {
    const error = new Error("Database unavailable");
    services.ensureEligible.mockRejectedValue(error);

    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toBe(error);
    expect(services.claim).not.toHaveBeenCalled();
    expect(services.createUserProfile).not.toHaveBeenCalled();
  });

  it.each([
    ["banned", { banned: true }],
    ["locked", { locked: true }],
    ["deprovisioned", { deprovisioned: true }],
    ["different user", { id: "other" }],
    ["missing primary email", { primaryEmailAddressId: null }],
    ["unverified primary email", { emailAddresses: [{ id: "email_1", verification: { status: "unverified" } }] }],
    ["non-string email identifiers", {
      primaryEmailAddressId: 123,
      emailAddresses: [{ id: 123, verification: { status: "verified" } }],
    }],
    ["malformed email", { emailAddresses: [null] }],
  ])("denies %s without claiming or granting", async (_label, fields) => {
    services.getUser.mockResolvedValue({
      id: "user_1", banned: false, locked: false, deprovisioned: false,
      primaryEmailAddressId: "email_1",
      emailAddresses: [{
        id: "email_1",
        emailAddress: "admin@example.com",
        verification: { status: "verified" },
      }],
      ...fields,
    });
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow();
    expect(services.ensureEligible).not.toHaveBeenCalled();
    expect(services.claim).not.toHaveBeenCalled();
    expect(services.createUserProfile).not.toHaveBeenCalled();
  });

  it("does not grant again after a completed attempt", async () => {
    services.claim.mockResolvedValue("completed");
    await expect(provisionRegistration("user_1", "company_1", services)).resolves.toBeUndefined();
    expect(services.createUserProfile).not.toHaveBeenCalled();
  });

  it("never creates a user profile after an earlier revocation", async () => {
    services.claim.mockResolvedValue("revoked");
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow();
    expect(services.createUserProfile).not.toHaveBeenCalled();
  });

  it("never creates a user profile without a trusted registration authorization", async () => {
    services.claim.mockResolvedValue("missing");
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow();
    expect(services.createUserProfile).not.toHaveBeenCalled();
  });

  it("records revocation before removing the user profile", async () => {
    await expect(revokeRegistration("user_1", services)).resolves.toBe("review_required");
    expect(services.revoke).toHaveBeenCalledWith("user_1");
    expect(services.removeUserProfile).toHaveBeenCalledWith("user_1");
    expect(services.revoke.mock.invocationCallOrder[0]).toBeLessThan(services.removeUserProfile.mock.invocationCallOrder[0]);
  });

  it("does not remove user profile if revocation cannot be recorded", async () => {
    services.revoke.mockRejectedValue(new Error("Database unavailable"));
    await expect(revokeRegistration("user_1", services)).rejects.toThrow();
    expect(services.removeUserProfile).not.toHaveBeenCalled();
  });

  it("does not complete provisioning if revocation wins while creation is in flight", async () => {
    let releaseCreation: () => void = () => {};
    let notifyStarted: () => void = () => {};
    const creationStarted = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const continueCreation = new Promise<void>((resolve) => { releaseCreation = resolve; });
    let state: "attempted" | "revoked" = "attempted";
    let profileExists = false;
    const concurrent = {
      ...services,
      createUserProfile: vi.fn(async () => {
        notifyStarted();
        await continueCreation;
        profileExists = true;
        return { id: "profile_1" };
      }),
      complete: vi.fn(async () => {
        if (state !== "attempted") throw new Error("Registration receipt could not be completed");
      }),
      revoke: vi.fn(async () => { state = "revoked"; }),
      getReceiptState: vi.fn(async () => state),
      removeUserProfile: vi.fn(async () => { profileExists = false; }),
    };
    const provisioning = provisionRegistration("user_1", "company_1", concurrent);
    await creationStarted;
    await revokeRegistration("user_1", concurrent);
    releaseCreation();
    await expect(provisioning).rejects.toThrow("Registration receipt could not be completed");
    expect(state).toBe("revoked");
    expect(profileExists).toBe(false);
    expect(concurrent.removeUserProfile).toHaveBeenCalledTimes(2);
  });

  it("retries cleanup when a revoked in-flight creation has an ambiguous result", async () => {
    services.createUserProfile.mockRejectedValue(new Error("Database response lost"));
    services.getReceiptState.mockResolvedValue("revoked");
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow("Database response lost");
    expect(services.removeUserProfile).toHaveBeenCalledWith("user_1");
    expect(services.complete).not.toHaveBeenCalled();
  });

  it("retries cleanup when a revoked in-flight creation returns an invalid profile", async () => {
    services.createUserProfile.mockResolvedValue({ id: 123 });
    services.getReceiptState.mockResolvedValue("revoked");
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow("MongoDB did not return a user profile identifier");
    expect(services.removeUserProfile).toHaveBeenCalledWith("user_1");
    expect(services.complete).not.toHaveBeenCalled();
  });

  it("does not retry an uncertain or concurrent attempt", async () => {
    services.claim.mockResolvedValue("attempted");
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow();
    expect(services.createUserProfile).not.toHaveBeenCalled();
  });

  it("retries removal for a revoked registration without creating a user profile", async () => {
    services.getReceiptState.mockResolvedValue("revoked");
    await expect(recoverRegistration("user_1", services)).resolves.toBe("review_required");
    expect(services.removeUserProfile).toHaveBeenCalledWith("user_1");
    expect(services.createUserProfile).not.toHaveBeenCalled();
  });

  it("does not mark a failed profile attempt complete", async () => {
    services.createUserProfile.mockRejectedValue(new Error("Database unavailable"));
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow("Database unavailable");
    expect(services.complete).not.toHaveBeenCalled();
  });

  it("reports both the completion and removal cleanup failures", async () => {
    services.complete.mockRejectedValue(new Error("Receipt update failed"));
    services.getReceiptState.mockResolvedValue("revoked");
    services.removeUserProfile.mockRejectedValue(new Error("Database removal failed"));
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toMatchObject({
      message: "Registration failed and cleanup requires review",
      errors: [expect.objectContaining({ message: "Receipt update failed" }), expect.objectContaining({ message: "Database removal failed" })],
    });
  });

  it("reconciles an ambiguous completion when the matching receipt was committed", async () => {
    services.complete.mockRejectedValue(new Error("Response lost"));
    services.receiptAllows.mockResolvedValue(true);
    await expect(provisionRegistration("user_1", "company_1", services)).resolves.toBeUndefined();
    expect(services.receiptAllows).toHaveBeenCalledWith("user_1", "profile_1");
    expect(services.removeUserProfile).not.toHaveBeenCalled();
  });

  it("does not complete a receipt for a malformed profile identifier", async () => {
    services.createUserProfile.mockResolvedValue({ id: 123 });
    await expect(provisionRegistration("user_1", "company_1", services)).rejects.toThrow();
    expect(services.complete).not.toHaveBeenCalled();
  });
});
