import { beforeEach, describe, expect, it, vi } from "vitest";
import { provisionRegistration, recoverRegistration, revokeRegistration } from "../src/services/registration-provisioning";

const services = {
  getUser: vi.fn(),
  claim: vi.fn(),
  createMembership: vi.fn(),
  complete: vi.fn(),
  revoke: vi.fn(),
  removeMembership: vi.fn(),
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
      emailAddresses: [{ id: "email_1", verification: { status: "verified" } }],
    });
    services.claim.mockResolvedValue("new");
    services.createMembership.mockResolvedValue({ id: "membership_1" });
    services.complete.mockResolvedValue(undefined);
    services.removeMembership.mockResolvedValue(undefined);
    services.getReceiptState.mockResolvedValue("attempted");
    services.receiptAllows.mockResolvedValue(false);
  });

  it("verifies the primary email and claims before creating admin membership", async () => {
    await expect(provisionRegistration("user_1", "org_company", services)).resolves.toBeUndefined();
    expect(services.getUser).toHaveBeenCalledWith("user_1");
    expect(services.claim).toHaveBeenCalledWith("user_1");
    expect(services.createMembership).toHaveBeenCalledWith("user_1", "org_company", "org:admin");
    expect(services.complete).toHaveBeenCalledWith("user_1", "membership_1");
    expect(services.claim.mock.invocationCallOrder[0]).toBeLessThan(services.createMembership.mock.invocationCallOrder[0]);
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
      emailAddresses: [{ id: "email_1", verification: { status: "verified" } }],
      ...fields,
    });
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toThrow();
    expect(services.claim).not.toHaveBeenCalled();
    expect(services.createMembership).not.toHaveBeenCalled();
  });

  it("does not grant again after a completed attempt", async () => {
    services.claim.mockResolvedValue("completed");
    await expect(provisionRegistration("user_1", "org_company", services)).resolves.toBeUndefined();
    expect(services.createMembership).not.toHaveBeenCalled();
  });

  it("never creates a membership after an earlier revocation", async () => {
    services.claim.mockResolvedValue("revoked");
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toThrow();
    expect(services.createMembership).not.toHaveBeenCalled();
  });

  it("never creates a membership without a trusted registration authorization", async () => {
    services.claim.mockResolvedValue("missing");
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toThrow();
    expect(services.createMembership).not.toHaveBeenCalled();
  });

  it("records revocation before removing the Clerk membership", async () => {
    await expect(revokeRegistration("user_1", "org_company", services)).resolves.toBe("review_required");
    expect(services.revoke).toHaveBeenCalledWith("user_1");
    expect(services.removeMembership).toHaveBeenCalledWith("user_1", "org_company");
    expect(services.revoke.mock.invocationCallOrder[0]).toBeLessThan(services.removeMembership.mock.invocationCallOrder[0]);
  });

  it("does not remove membership if revocation cannot be recorded", async () => {
    services.revoke.mockRejectedValue(new Error("Database unavailable"));
    await expect(revokeRegistration("user_1", "org_company", services)).rejects.toThrow();
    expect(services.removeMembership).not.toHaveBeenCalled();
  });

  it("does not complete provisioning if revocation wins while Clerk is creating membership", async () => {
    let releaseCreation: () => void = () => {};
    let notifyStarted: () => void = () => {};
    const creationStarted = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const continueCreation = new Promise<void>((resolve) => { releaseCreation = resolve; });
    let state: "attempted" | "revoked" = "attempted";
    let membershipExists = false;
    const concurrent = {
      ...services,
      createMembership: vi.fn(async () => {
        notifyStarted();
        await continueCreation;
        membershipExists = true;
        return { id: "membership_1" };
      }),
      complete: vi.fn(async () => {
        if (state !== "attempted") throw new Error("Registration receipt could not be completed");
      }),
      revoke: vi.fn(async () => { state = "revoked"; }),
      getReceiptState: vi.fn(async () => state),
      removeMembership: vi.fn(async () => { membershipExists = false; }),
    };
    const provisioning = provisionRegistration("user_1", "org_company", concurrent);
    await creationStarted;
    await revokeRegistration("user_1", "org_company", concurrent);
    releaseCreation();
    await expect(provisioning).rejects.toThrow("Registration receipt could not be completed");
    expect(state).toBe("revoked");
    expect(membershipExists).toBe(false);
    expect(concurrent.removeMembership).toHaveBeenCalledTimes(2);
  });

  it("retries cleanup when a revoked in-flight creation has an ambiguous result", async () => {
    services.createMembership.mockRejectedValue(new Error("Clerk response lost"));
    services.getReceiptState.mockResolvedValue("revoked");
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toThrow("Clerk response lost");
    expect(services.removeMembership).toHaveBeenCalledWith("user_1", "org_company");
    expect(services.complete).not.toHaveBeenCalled();
  });

  it("retries cleanup when a revoked in-flight creation returns an invalid membership", async () => {
    services.createMembership.mockResolvedValue({ id: 123 });
    services.getReceiptState.mockResolvedValue("revoked");
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toThrow("Clerk did not return a membership identifier");
    expect(services.removeMembership).toHaveBeenCalledWith("user_1", "org_company");
    expect(services.complete).not.toHaveBeenCalled();
  });

  it("does not retry an uncertain or concurrent attempt", async () => {
    services.claim.mockResolvedValue("attempted");
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toThrow();
    expect(services.createMembership).not.toHaveBeenCalled();
  });

  it("does not adopt an unrelated admin membership after an ambiguous attempt", async () => {
    services.getReceiptState.mockResolvedValue("attempted");
    const findMembership = vi.fn().mockResolvedValue({ id: "unrelated", role: "org:admin" });
    const recoveryServices = { ...services, findMembership };
    await expect(recoverRegistration("user_1", "org_company", recoveryServices)).rejects.toThrow("administrator review");
    expect(findMembership).not.toHaveBeenCalled();
    expect(services.complete).not.toHaveBeenCalled();
    expect(services.createMembership).not.toHaveBeenCalled();
  });

  it("retries removal for a revoked registration without creating a membership", async () => {
    services.getReceiptState.mockResolvedValue("revoked");
    await expect(recoverRegistration("user_1", "org_company", services)).resolves.toBe("review_required");
    expect(services.removeMembership).toHaveBeenCalledWith("user_1", "org_company");
    expect(services.createMembership).not.toHaveBeenCalled();
  });

  it("does not mark a failed membership attempt complete", async () => {
    services.createMembership.mockRejectedValue(new Error("Clerk unavailable"));
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toThrow("Clerk unavailable");
    expect(services.complete).not.toHaveBeenCalled();
  });

  it("reports both the completion and revocation cleanup failures", async () => {
    services.complete.mockRejectedValue(new Error("Receipt update failed"));
    services.getReceiptState.mockResolvedValue("revoked");
    services.removeMembership.mockRejectedValue(new Error("Clerk removal failed"));
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toMatchObject({
      message: "Registration failed and revocation cleanup requires review",
      errors: [expect.objectContaining({ message: "Receipt update failed" }), expect.objectContaining({ message: "Clerk removal failed" })],
    });
  });

  it("reconciles an ambiguous completion when the matching receipt was committed", async () => {
    services.complete.mockRejectedValue(new Error("Response lost"));
    services.receiptAllows.mockResolvedValue(true);
    await expect(provisionRegistration("user_1", "org_company", services)).resolves.toBeUndefined();
    expect(services.receiptAllows).toHaveBeenCalledWith("user_1", "membership_1");
    expect(services.removeMembership).not.toHaveBeenCalled();
  });

  it("does not complete a receipt for a malformed membership identifier", async () => {
    services.createMembership.mockResolvedValue({ id: 123 });
    await expect(provisionRegistration("user_1", "org_company", services)).rejects.toThrow();
    expect(services.complete).not.toHaveBeenCalled();
  });
});
