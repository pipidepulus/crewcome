import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  clerkClient: vi.fn(),
  clerkGetUser: vi.fn(),
  connectToDatabase: vi.fn(),
  companyFindOne: vi.fn(),
  companyFindOneAndUpdate: vi.fn(),
  companyCreate: vi.fn(),
  companyUpdateOne: vi.fn(),
  profileFindOne: vi.fn(),
  profileExists: vi.fn(),
  profileUpdateOne: vi.fn(),
  profileCreate: vi.fn(),
  ensureEligible: vi.fn(),
  claim: vi.fn(),
  retryAttempted: vi.fn(),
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
    findOneAndUpdate: mocks.companyFindOneAndUpdate,
    create: mocks.companyCreate,
    updateOne: mocks.companyUpdateOne,
  },
}));

vi.mock("@/lib/models/user-profile", () => ({
  UserProfile: {
    findOne: mocks.profileFindOne,
    exists: mocks.profileExists,
    updateOne: mocks.profileUpdateOne,
    create: mocks.profileCreate,
    deleteOne: mocks.removeUserProfile,
  },
}));

vi.mock("@/lib/registration-repository", () => ({
  registrationRepository: {
    ensureEligible: mocks.ensureEligible,
    claim: mocks.claim,
    retryAttempted: mocks.retryAttempted,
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
  clerkUserId?: string | null;
  role: string;
  companyId: string;
  email?: string;
  name?: string;
  isActive?: boolean;
  trade?: string;
  workerType?: string;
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
    firstName: "Ada",
    lastName: "Admin",
    emailAddresses: [{
      id: "email_1",
      emailAddress: "ADMIN@example.com",
      verification: { status: "verified" },
    }],
  });
  mocks.clerkClient.mockResolvedValue({
    users: { getUser: mocks.clerkGetUser },
  });
  mocks.connectToDatabase.mockResolvedValue(undefined);
  mocks.companyFindOne.mockReturnValue({
    lean: vi.fn().mockResolvedValue(null),
  });
  mocks.companyFindOneAndUpdate.mockReturnValue({
    lean: vi.fn().mockResolvedValue({
      _id: { toString: () => companyId },
      name: "crewcome demo company",
    }),
  });
  mocks.companyCreate.mockResolvedValue({
    toObject: () => ({ _id: { toString: () => companyId } }),
  });
  mocks.companyUpdateOne.mockResolvedValue({ matchedCount: 1 });
  mocks.profileFindOne.mockImplementation((query) => {
    const matchesByUser = query?.clerkUserId
      ? profile?.clerkUserId === query.clerkUserId
      : false;
    const matchesByEmail = query?.email
      ? profile?.email === query.email
      : false;
    return {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(
        matchesByUser || matchesByEmail ? profile : null,
      ),
    };
  });
  mocks.profileExists.mockResolvedValue(false);
  mocks.profileUpdateOne.mockImplementation(async (query, update) => {
    const pendingClerkId =
      query?.clerkUserId?.$in?.includes(null) &&
      (profile?.clerkUserId === undefined || profile?.clerkUserId === null);
    const missingClerkId =
      query?.clerkUserId?.$exists === false &&
      profile?.clerkUserId === undefined;
    if (profile && update?.$set?.clerkUserId && (pendingClerkId || missingClerkId)) {
      profile.clerkUserId = update.$set.clerkUserId;
      return { matchedCount: 1 };
    }
    return { matchedCount: 0 };
  });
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
  mocks.retryAttempted.mockImplementation(async () => {
    if (mocks.receiptState === "attempted") {
      mocks.receiptState = "eligible";
      return "eligible";
    }
    if (mocks.receiptState === "missing") {
      throw new Error("Registration receipt is missing");
    }
    return mocks.receiptState;
  });
  mocks.complete.mockImplementation(async () => {
    mocks.receiptState = "completed";
  });
  mocks.allows.mockImplementation(async () => mocks.receiptState === "completed");
  mocks.getReceiptState.mockImplementation(async () => mocks.receiptState);
  mocks.removeUserProfile.mockResolvedValue({ deletedCount: 0 });
});

it("registers the first verified Clerk user as admin and routes to the admin workspace", async () => {
  const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body).toMatchObject({
    message: "Registered as admin",
    profileId,
    companyId,
    role: "admin",
    redirectTo: "/admin",
  });
  expect(mocks.ensureEligible).toHaveBeenCalledWith("user_1");
  expect(mocks.profileCreate).toHaveBeenCalledWith({
    clerkUserId: "user_1",
    role: "admin",
    companyId,
    email: "admin@example.com",
    name: "Ada Admin",
    isActive: true,
  });
  expect(mocks.clerkGetUser.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.ensureEligible.mock.invocationCallOrder[0],
  );
  expect(mocks.ensureEligible.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.claim.mock.invocationCallOrder[0],
  );
  expect(mocks.receiptState).toBe("completed");
});

it.each([
  ["missing", undefined],
  ["explicitly null", null],
])("links a verified pre-registered supervisor with a %s Clerk ID", async (_label, clerkUserId) => {
  profile = {
    _id: { toString: () => profileId },
    clerkUserId,
    role: "supervisor",
    companyId,
    email: "admin@example.com",
    name: "Field Supervisor",
    isActive: true,
  };

  const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body).toMatchObject({
    message: "Registered as supervisor",
    profileId,
    companyId,
    role: "supervisor",
    redirectTo: "/field",
  });
  expect(mocks.profileUpdateOne).toHaveBeenCalledWith(
    expect.objectContaining({
    _id: profileId,
      companyId,
      email: "admin@example.com",
      role: "supervisor",
      clerkUserId: { $in: [null] },
    }),
    { $set: { clerkUserId: "user_1" } },
  );
  expect(mocks.profileCreate).not.toHaveBeenCalled();
  expect(mocks.claim).toHaveBeenCalledWith("user_1");
});

it("allows only one of two concurrent registrations to claim the first admin", async () => {
  const companies: Array<{
    _id: { toString(): string };
    name: string;
  }> = [];
  const profiles: Array<{
    _id: { toString(): string };
    clerkUserId: string;
    role: string;
    companyId: string;
    email: string;
    name: string;
    isActive: boolean;
  }> = [];
  const receipts = new Map<
    string,
    "eligible" | "attempted" | "completed" | "revoked" | "missing"
  >();
  const upsertIds: string[] = [];
  let bootstrapOwner: string | null = null;
  let companyNumber = 0;
  let profileNumber = 0;
  let userNumber = 0;

  mocks.auth.mockImplementation(async () => ({
    userId: `user_${++userNumber}`,
  }));
  mocks.clerkGetUser.mockImplementation(async (userId: string) => ({
    id: userId,
    banned: false,
    locked: false,
    deprovisioned: false,
    primaryEmailAddressId: `email_${userId}`,
    firstName: userId,
    lastName: "User",
    emailAddresses: [{
      id: `email_${userId}`,
      emailAddress: `${userId}@example.com`,
      verification: { status: "verified" },
    }],
  }));
  mocks.companyFindOne.mockReturnValue({
    lean: vi.fn().mockResolvedValue(null),
  });
  mocks.companyFindOneAndUpdate.mockImplementation((filter, update) => {
    upsertIds.push(String(filter._id));
    return {
      lean: vi.fn().mockImplementation(async () => {
        if (companies.length === 0) {
          const createdCompanyId = `company_${++companyNumber}`;
          companies.push({
            _id: { toString: () => createdCompanyId },
            name: update.$setOnInsert.name,
          });
        }
        return companies[0];
      }),
    };
  });
  mocks.companyCreate.mockImplementation(async (values) => {
    const createdCompanyId = `company_${++companyNumber}`;
    const company = {
      _id: { toString: () => createdCompanyId },
      name: values.name,
    };
    companies.push(company);
    return { toObject: () => company };
  });
  mocks.profileFindOne.mockImplementation((query) => {
    const existing = profiles.find((candidate) =>
      query?.clerkUserId
        ? candidate.clerkUserId === query.clerkUserId
        : query?.email
          ? candidate.email === query.email && candidate.companyId === query.companyId
          : false,
    );
    return {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(existing ?? null),
    };
  });
  mocks.profileExists.mockImplementation(async (query) =>
    profiles.some(
      (candidate) =>
        candidate.companyId === query.companyId &&
        candidate.role === query.role,
    ),
  );
  mocks.companyUpdateOne.mockImplementation(async (_filter, update) => {
    const requestedOwner = update?.$set?.adminBootstrapClerkUserId;
    if (typeof requestedOwner !== "string") {
      return { matchedCount: 1 };
    }
    if (bootstrapOwner && bootstrapOwner !== requestedOwner) {
      return { matchedCount: 0 };
    }
    bootstrapOwner = requestedOwner;
    return { matchedCount: 1 };
  });
  mocks.profileCreate.mockImplementation(async (values) => {
    const createdProfileId = `profile_${++profileNumber}`;
    const created = {
      _id: { toString: () => createdProfileId },
      ...values,
    };
    profiles.push(created);
    return created;
  });
  mocks.ensureEligible.mockImplementation(async (userId: string) => {
    if (!receipts.has(userId)) receipts.set(userId, "eligible");
  });
  mocks.claim.mockImplementation(async (userId: string) => {
    if (receipts.get(userId) !== "eligible") {
      return receipts.get(userId) ?? "missing";
    }
    receipts.set(userId, "attempted");
    return "new";
  });
  mocks.retryAttempted.mockImplementation(async (userId: string) => {
    if (receipts.get(userId) !== "attempted") {
      throw new Error("Registration attempt is no longer retryable");
    }
    receipts.set(userId, "eligible");
    return "eligible";
  });
  mocks.complete.mockImplementation(async (userId: string) => {
    receipts.set(userId, "completed");
  });
  mocks.allows.mockImplementation(async (userId: string) =>
    receipts.get(userId) === "completed",
  );
  mocks.getReceiptState.mockImplementation(async (userId: string) =>
    receipts.get(userId) ?? "missing",
  );

  const responses = await Promise.all([
    POST(new Request("http://localhost/api/register", { method: "POST" })),
    POST(new Request("http://localhost/api/register", { method: "POST" })),
  ]);
  const statuses = responses.map((response) => response.status);
  const adminProfiles = profiles.filter((candidate) => candidate.role === "admin");

  expect(companies).toHaveLength(1);
  expect([...statuses].sort()).toEqual([201, 403]);
  expect(adminProfiles).toHaveLength(1);
  expect(bootstrapOwner).toBe(adminProfiles[0].clerkUserId);
  expect(mocks.companyFindOneAndUpdate).toHaveBeenCalledTimes(2);
  expect(upsertIds[0]).toBe(upsertIds[1]);
});

it("denies an unregistered verified email after a company admin already exists", async () => {
  mocks.profileExists.mockResolvedValue(true);

  const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));
  const body = await response.json();

  expect(response.status).toBe(403);
  expect(body).toEqual({
    error: "The company already has an administrator or setup is in progress. Ask an administrator to register your email first.",
  });
  expect(mocks.profileCreate).not.toHaveBeenCalled();
  expect(mocks.companyUpdateOne).not.toHaveBeenCalled();
});

it("releases a first-admin reservation when revoked setup has no profile", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.profileCreate.mockRejectedValue(new Error("Database unavailable"));
  mocks.getReceiptState.mockResolvedValue("revoked");

  try {
    const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));

    expect(response.status).toBe(500);
    expect(mocks.companyUpdateOne).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        _id: companyId,
        $or: expect.arrayContaining([
          { adminBootstrapClerkUserId: { $exists: false } },
          { adminBootstrapClerkUserId: null },
          { adminBootstrapClerkUserId: "user_1" },
        ]),
      }),
      { $set: { adminBootstrapClerkUserId: "user_1" } },
    );
    expect(mocks.companyUpdateOne).toHaveBeenNthCalledWith(
      2,
      { adminBootstrapClerkUserId: "user_1" },
      { $unset: { adminBootstrapClerkUserId: "" } },
    );
  } finally {
    log.mockRestore();
  }
});

it("rejects unverified users when another admin exists", async () => {
  mocks.profileExists.mockResolvedValue(true);
  mocks.clerkGetUser.mockResolvedValue({
    id: "user_1",
    banned: false,
    locked: false,
    deprovisioned: false,
    primaryEmailAddressId: "email_1",
    emailAddresses: [{
      id: "email_1",
      emailAddress: "ADMIN@example.com",
      verification: { status: "unverified" },
    }],
  });

  const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));

  expect(response.status).toBe(403);
  expect(mocks.profileCreate).not.toHaveBeenCalled();
});

it("preserves a pre-registered supervisor role when another admin exists", async () => {
  profile = {
    _id: { toString: () => profileId },
    clerkUserId: null,
    role: "supervisor",
    companyId,
    email: "admin@example.com",
    name: "Field Supervisor",
    isActive: true,
  };

  const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));

  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ role: "supervisor", companyId });
  expect(mocks.profileCreate).not.toHaveBeenCalled();
});

it("returns a generic error when registration infrastructure fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.connectToDatabase.mockRejectedValue(new Error("Internal database details"));

  try {
    const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Registration failed" });
    expect(log).toHaveBeenCalledWith("Registration failed", { type: "Error" });
  } finally {
    log.mockRestore();
  }
});

it("returns a generic error when the registered profile cannot be loaded", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.profileCreate.mockResolvedValue({ _id: { toString: () => profileId } });

  try {
    const response = await POST(new Request("http://localhost/api/register", { method: "POST" }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Registration failed" });
    expect(log).toHaveBeenCalledWith("Registration completed without a profile");
  } finally {
    log.mockRestore();
  }
});
