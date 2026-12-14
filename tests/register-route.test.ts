import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  clerkClient: vi.fn(),
  clerkGetUser: vi.fn(),
  connectToDatabase: vi.fn(),
  companyFindOne: vi.fn(),
  companyCreate: vi.fn(),
  profileFindOne: vi.fn(),
  profileCreate: vi.fn(),
  ensureEligible: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  allows: vi.fn(),
  getReceiptState: vi.fn(),
  removeUserProfile: vi.fn(),
  receiptState: "missing" as "eligible" | "attempted" | "completed" | "revoked" | "missing",
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mocks.auth,
  clerkClient: mocks.clerkClient,
}));

vi.mock("@/lib/connect-mongodb", () => ({
  default: mocks.connectToDatabase,
}));

vi.mock("@/lib/models/company", () => ({
  Company: {
    findOne: mocks.companyFindOne,
    create: mocks.companyCreate,
  },
}));

vi.mock("@/lib/models/user-profile", () => ({
  UserProfile: {
    findOne: mocks.profileFindOne,
    create: mocks.profileCreate,
    deleteOne: mocks.removeUserProfile,
  },
}));

vi.mock("@/lib/registration-repository", () => ({
  registrationRepository: {
    ensureEligible: mocks.ensureEligible,
    claim: mocks.claim,
    complete: mocks.complete,
    allows: mocks.allows,
    getReceiptState: mocks.getReceiptState,
  },
}));

import { POST } from "../src/app/api/register/route";

const profileId = "profile_1";
const companyId = "company_1";
let profile: {
  _id: { toString(): string };
  clerkUserId: string;
  role: string;
  companyId: string;
} | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.receiptState = "missing";
  profile = null;

  mocks.auth.mockResolvedValue({ userId: "user_1" });
  mocks.clerkGetUser.mockResolvedValue({
    id: "user_1",
    banned: false,
    locked: false,
    deprovisioned: false,
    primaryEmailAddressId: "email_1",
    emailAddresses: [{ id: "email_1", verification: { status: "verified" } }],
  });
  mocks.clerkClient.mockResolvedValue({
    users: { getUser: mocks.clerkGetUser },
  });
  mocks.connectToDatabase.mockResolvedValue(undefined);
  mocks.companyFindOne.mockReturnValue({
    lean: vi.fn().mockResolvedValue(null),
  });
  mocks.companyCreate.mockResolvedValue({
    toObject: () => ({ _id: { toString: () => companyId } }),
  });
  mocks.profileFindOne.mockImplementation(() => ({
    lean: vi.fn().mockResolvedValue(profile),
  }));
  mocks.profileCreate.mockImplementation(async (values) => {
    profile = {
      _id: { toString: () => profileId },
      ...values,
    };
    return profile;
  });
  mocks.ensureEligible.mockImplementation(async () => {
    if (mocks.receiptState === "missing") {
      mocks.receiptState = "eligible";
    }
  });
  mocks.claim.mockImplementation(async () => {
    if (mocks.receiptState !== "eligible") return mocks.receiptState;
    mocks.receiptState = "attempted";
    return "new";
  });
  mocks.complete.mockImplementation(async () => {
    mocks.receiptState = "completed";
  });
  mocks.allows.mockImplementation(async () => mocks.receiptState === "completed");
  mocks.getReceiptState.mockImplementation(async () => mocks.receiptState);
  mocks.removeUserProfile.mockResolvedValue({ deletedCount: 0 });
});

it("registers a verified Clerk user as admin when no receipt exists yet", async () => {
  const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body).toMatchObject({
    message: "Registered as admin",
    profileId,
    companyId,
  });
  expect(mocks.ensureEligible).toHaveBeenCalledWith("user_1");
  expect(mocks.profileCreate).toHaveBeenCalledWith({
    clerkUserId: "user_1",
    role: "admin",
    companyId,
  });
  expect(mocks.clerkGetUser.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.ensureEligible.mock.invocationCallOrder[0],
  );
  expect(mocks.ensureEligible.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.claim.mock.invocationCallOrder[0],
  );
  expect(mocks.receiptState).toBe("completed");
});
