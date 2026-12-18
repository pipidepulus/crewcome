import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  clerkClient: vi.fn(),
  clerkGetUser: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mocks.auth,
  clerkClient: mocks.clerkClient,
}));

import connectToDatabase from "../src/lib/connect-mongodb";
import { Company } from "../src/lib/models/company";
import { UserProfile } from "../src/lib/models/user-profile";
import { connectDatabase } from "../src/lib/mongodb";
import { POST } from "../src/app/api/register/route";

const demoCompanyName = "crewcome demo company";
const testUserIds = ["bootstrap_test_user_1", "bootstrap_test_user_2"];
const mongoTestUri = process.env.MONGODB_TEST_URI;

if (mongoTestUri) {
  let parsedUri: URL;
  try {
    parsedUri = new URL(mongoTestUri);
  } catch {
    throw new Error("MONGODB_TEST_URI must be a valid local MongoDB URI.");
  }

  if (
    !["127.0.0.1", "localhost"].includes(parsedUri.hostname) ||
    parsedUri.pathname !== "/crewcome_admin_concurrency_test" ||
    parsedUri.searchParams.get("replicaSet") !== "rs0"
  ) {
    throw new Error(
      "MONGODB_TEST_URI must target the local crewcome_admin_concurrency_test replica set.",
    );
  }
}

describe.skipIf(!mongoTestUri)("first-admin MongoDB concurrency", () => {
  let companyId = "";
  let receiptConnection: Awaited<ReturnType<typeof connectDatabase>> | undefined;
  const pendingAuthUserIds: string[] = [];

  beforeAll(async () => {
    if (!mongoTestUri) return;
    process.env.MONGODB_URI = mongoTestUri;
    await connectToDatabase();
    receiptConnection = await connectDatabase();
  });

  afterAll(async () => {
    if (!mongoTestUri) return;
    await receiptConnection?.close();
    await mongoose.disconnect();
    if (process.env.MONGODB_URI === mongoTestUri) {
      delete process.env.MONGODB_URI;
    }
    Reflect.deleteProperty(globalThis, "__crewcomeMongoConnectionCache");
    Reflect.deleteProperty(globalThis, "__crewcomeMongooseCache");
  });

  beforeEach(async () => {
    if (!mongoTestUri || !receiptConnection) return;
    const database = receiptConnection.db;
    if (!database) throw new Error("The local test database is unavailable.");
    await Promise.all([
      Company.deleteMany({ name: demoCompanyName }),
      UserProfile.deleteMany({ clerkUserId: { $in: testUserIds } }),
      database
        .collection<{ _id: string }>("registrationreceipts")
        .deleteMany({ _id: { $in: testUserIds } }),
    ]);
    const company = await Company.create({
      name: demoCompanyName,
      isActive: true,
    });
    companyId = company._id.toString();

    pendingAuthUserIds.length = 0;
    mocks.auth.mockReset();
    mocks.clerkClient.mockReset();
    mocks.clerkGetUser.mockReset();
    mocks.auth.mockImplementation(async () => {
      const userId = pendingAuthUserIds.shift();
      if (!userId) throw new Error("No test Clerk user was queued.");
      return { userId };
    });
    mocks.clerkClient.mockResolvedValue({
      users: { getUser: mocks.clerkGetUser },
    });
    mocks.clerkGetUser.mockImplementation(async (userId: string) => ({
      id: userId,
      banned: false,
      locked: false,
      deprovisioned: false,
      primaryEmailAddressId: `email_${userId}`,
      firstName: userId,
      lastName: "Admin",
      emailAddresses: [{
        id: `email_${userId}`,
        emailAddress: `${userId}@example.com`,
        verification: { status: "verified" },
      }],
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates exactly one admin when two verified users race to register", async () => {
    pendingAuthUserIds.push(...testUserIds);

    const responses = await Promise.all([
      POST(new Request("http://localhost/api/register", { method: "POST" })),
      POST(new Request("http://localhost/api/register", { method: "POST" })),
    ]);
    const bodies = await Promise.all(responses.map((response) => response.json()));

    expect(responses.map((response) => response.status).sort()).toEqual([201, 403]);
    const winnerIndex = responses.findIndex((response) => response.status === 201);
    const admins = await UserProfile.find({ companyId, role: "admin" }).lean();
    const company = await Company.findById(companyId).lean();

    expect(bodies[winnerIndex]).toMatchObject({ role: "admin", redirectTo: "/admin" });
    expect(admins).toHaveLength(1);
    expect(admins[0]._id.toString()).toBe(bodies[winnerIndex].profileId);
    expect(testUserIds).toContain(admins[0].clerkUserId);
    expect(company?.adminBootstrapClerkUserId).toBe(admins[0].clerkUserId);
    expect(bodies.find((body, index) => responses[index].status === 403)).toEqual({
      error: "The company already has an administrator or setup is in progress. Ask an administrator to register your email first.",
    });
  });

  it("keeps the first-admin reservation for its owner after profile creation fails", async () => {
    const createProfile = vi
      .spyOn(UserProfile, "create")
      .mockRejectedValueOnce(new Error("Synthetic profile write failure"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    pendingAuthUserIds.push(testUserIds[0], testUserIds[1], testUserIds[0]);

    try {
      const failedAttempt = await POST(
        new Request("http://localhost/api/register", { method: "POST" }),
      );
      expect(failedAttempt.status).toBe(500);

      const companyAfterFailure = await Company.findById(companyId).lean();
      expect(companyAfterFailure?.adminBootstrapClerkUserId).toBe(testUserIds[0]);

      const otherUser = await POST(
        new Request("http://localhost/api/register", { method: "POST" }),
      );
      expect(otherUser.status).toBe(403);

      const retry = await POST(
        new Request("http://localhost/api/register", { method: "POST" }),
      );
      expect(retry.status).toBe(201);

      const admins = await UserProfile.find({ companyId, role: "admin" }).lean();
      expect(admins).toHaveLength(1);
      expect(admins[0].clerkUserId).toBe(testUserIds[0]);
      expect(createProfile).toHaveBeenCalledTimes(2);
    } finally {
      createProfile.mockRestore();
      errorLog.mockRestore();
    }
  });
});
