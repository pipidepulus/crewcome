import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  connectMongo: vi.fn(),
  profileFind: vi.fn(),
  profileFindOne: vi.fn(),
  profileFindOneAndUpdate: vi.fn(),
  profileCreate: vi.fn(),
  projectExists: vi.fn(),
  startSession: vi.fn(),
  withTransaction: vi.fn(),
  endSession: vi.fn(),
}));

vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return {
    ...actual,
    requireCompanyRole: mocks.requireCompanyRole,
  };
});

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: {
    find: mocks.profileFind,
    findOne: mocks.profileFindOne,
    findOneAndUpdate: mocks.profileFindOneAndUpdate,
    create: mocks.profileCreate,
  },
}));

vi.mock("../src/lib/models/project", () => ({
  Project: {
    exists: mocks.projectExists,
  },
}));

vi.mock("mongoose", async (importOriginal) => {
  const actual = await importOriginal<typeof import("mongoose")>();
  return {
    ...actual,
    default: {
      ...actual.default,
      startSession: mocks.startSession,
    },
  };
});

import { GET, POST } from "../src/app/api/admin/crew/route";
import { PATCH } from "../src/app/api/admin/crew/[id]/route";

const principal = {
  userId: "clerk_admin_1",
  companyId: "company_1",
  role: "admin" as const,
};

function query(value: unknown) {
  return {
    session: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
}

function existsQuery(value: unknown) {
  const result = Promise.resolve(value);
  return Object.assign(result, {
    session: vi.fn().mockReturnValue(result),
  });
}

function profile(id: string, values: Record<string, unknown>) {
  return {
    _id: { toString: () => id },
    ...values,
  };
}

function request(method: string, value?: unknown): Request {
  return new Request("http://localhost/api/admin/crew", {
    method,
    headers: { "content-type": "application/json" },
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  });
}

describe("admin crew routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCompanyRole.mockResolvedValue(principal);
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.withTransaction.mockImplementation((callback) => callback());
    mocks.startSession.mockResolvedValue({
      withTransaction: mocks.withTransaction,
      endSession: mocks.endSession,
    });
    mocks.profileFind.mockReturnValue(query([]));
    mocks.profileFindOne.mockReturnValue(query(null));
    mocks.profileFindOneAndUpdate.mockReturnValue(query(null));
    mocks.projectExists.mockReturnValue(existsQuery(null));
  });

  it("lists company admins and crew without exposing another company", async () => {
    const members = [
      profile("admin_profile", {
        name: "Company Admin",
        email: "admin@example.com",
        role: "admin",
        isActive: true,
        clerkUserId: "clerk_admin_1",
      }),
      profile("pending_worker", {
        name: "Pending Worker",
        email: "worker@example.com",
        role: "worker",
        isActive: true,
        trade: "general_laborer",
        clerkUserId: undefined,
      }),
    ];
    mocks.profileFind.mockReturnValue(query(members));

    const response = await GET();

    expect(response.status).toBe(200);
    expect(mocks.requireCompanyRole).toHaveBeenCalledWith(["admin"]);
    expect(mocks.profileFind).toHaveBeenCalledWith({ companyId: "company_1" });
    await expect(response.json()).resolves.toEqual([
      {
        id: "admin_profile",
        name: "Company Admin",
        email: "admin@example.com",
        role: "admin",
        isActive: true,
        hasPwaLogin: true,
      },
      {
        id: "pending_worker",
        name: "Pending Worker",
        email: "worker@example.com",
        role: "worker",
        isActive: true,
        hasPwaLogin: false,
        trade: "general_laborer",
        workerType: "general_laborer",
      },
    ]);
  });

  it("creates a supervisor profile with a normalized email and no Clerk account", async () => {
    const createdProfile = profile("supervisor_profile", {
      name: "Sam Supervisor",
      email: "sam@example.com",
      role: "supervisor",
      isActive: true,
    });
    mocks.profileCreate.mockResolvedValue(createdProfile);

    const response = await POST(
      request("POST", {
        name: "  Sam Supervisor  ",
        email: " SAM@EXAMPLE.COM ",
        role: "supervisor",
      }),
    );

    expect(response.status).toBe(201);
    expect(mocks.profileCreate).toHaveBeenCalledWith({
      companyId: "company_1",
      name: "Sam Supervisor",
      email: "sam@example.com",
      role: "supervisor",
      isActive: true,
    });
    await expect(response.json()).resolves.toMatchObject({
      id: "supervisor_profile",
      role: "supervisor",
      hasPwaLogin: false,
    });
  });

  it("serializes legacy profiles without name or email", async () => {
    mocks.profileFind.mockReturnValue(
      query([
        profile("legacy_worker", {
          role: "worker",
          isActive: true,
          clerkUserId: "clerk_worker_1",
        }),
      ]),
    );

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      {
        id: "legacy_worker",
        name: "Legacy profile",
        email: "Email unavailable",
        role: "worker",
        isActive: true,
        hasPwaLogin: true,
      },
    ]);
  });

  it("requires a catalog trade when creating a worker and stores the shared type", async () => {
    const createdProfile = profile("worker_profile", {
      name: "Concrete Worker",
      email: "worker@example.com",
      role: "worker",
      isActive: true,
      trade: "concrete_finisher",
      workerType: "concrete_finisher",
    });
    mocks.profileCreate.mockResolvedValue(createdProfile);

    const response = await POST(
      request("POST", {
        name: "Concrete Worker",
        email: "worker@example.com",
        role: "worker",
        trade: "concrete_finisher",
      }),
    );

    expect(response.status).toBe(201);
    expect(mocks.profileCreate).toHaveBeenCalledWith({
      companyId: "company_1",
      name: "Concrete Worker",
      email: "worker@example.com",
      role: "worker",
      trade: "concrete_finisher",
      workerType: "concrete_finisher",
      isActive: true,
    });
    await expect(response.json()).resolves.toMatchObject({
      id: "worker_profile",
      role: "worker",
      trade: "concrete_finisher",
      workerType: "concrete_finisher",
      hasPwaLogin: false,
    });
  });

  it.each([
    ["missing", undefined],
    ["unsupported", "nonexistent_trade"],
  ])("rejects a worker with a %s trade", async (_label, trade) => {
    const response = await POST(
      request("POST", {
        name: "Worker",
        email: "worker@example.com",
        role: "worker",
        ...(trade === undefined ? {} : { trade }),
      }),
    );

    expect(response.status).toBe(400);
    expect(mocks.profileCreate).not.toHaveBeenCalled();
  });

  it("returns a conflict when the normalized company email already exists", async () => {
    mocks.profileCreate.mockRejectedValue({ code: 11000 });

    const response = await POST(
      request("POST", {
        name: "Another Supervisor",
        email: "sam@example.com",
        role: "supervisor",
      }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "A crew profile with this email already exists in the company.",
    });
  });

  it("changes a crew role with its required trade and can deactivate the profile", async () => {
    const existing = profile("supervisor_profile", {
      role: "supervisor",
      trade: undefined,
      workerType: undefined,
    });
    const updated = profile("supervisor_profile", {
      name: "Sam Supervisor",
      email: "sam@example.com",
      role: "worker",
      trade: "general_laborer",
      workerType: "general_laborer",
      isActive: false,
    });
    mocks.profileFindOne.mockReturnValue(query(existing));
    mocks.profileFindOneAndUpdate.mockReturnValue(query(updated));

    const response = await PATCH(
      request("PATCH", {
        role: "worker",
        trade: "general_laborer",
        isActive: false,
      }),
      { params: Promise.resolve({ id: "aaaaaaaaaaaaaaaaaaaaaaaa" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.profileFindOne).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "company_1",
        role: { $in: ["supervisor", "worker"] },
      }),
    );
    expect(mocks.profileFindOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "company_1",
        role: { $in: ["supervisor", "worker"] },
      }),
      {
        $set: expect.objectContaining({
          role: "worker",
          trade: "general_laborer",
          workerType: "general_laborer",
          isActive: false,
        }),
      },
      expect.objectContaining({
        new: true,
        runValidators: true,
        session: expect.any(Object),
      }),
    );
    expect(mocks.withTransaction).toHaveBeenCalledOnce();
    expect(mocks.endSession).toHaveBeenCalledOnce();
    await expect(response.json()).resolves.toMatchObject({
      role: "worker",
      trade: "general_laborer",
      isActive: false,
    });
  });

  it.each([
    ["role change", { role: "worker", trade: "general_laborer" }],
    ["deactivation", { isActive: false }],
  ])("rejects a %s that would strand a project assignment", async (_label, body) => {
    const id = "aaaaaaaaaaaaaaaaaaaaaaaa";
    mocks.profileFindOne.mockReturnValue(
      query(profile(id, { role: "supervisor" })),
    );
    mocks.projectExists.mockReturnValue(existsQuery({ _id: "project_1" }));

    const response = await PATCH(
      request("PATCH", body),
      { params: Promise.resolve({ id }) },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error:
        "Reassign this crew member from all projects before changing their role or deactivating them.",
    });
    expect(mocks.projectExists).toHaveBeenCalledWith({
      companyId: "company_1",
      $or: [{ supervisorId: id }, { assignedWorkerIds: id }],
    });
    expect(mocks.projectExists.mock.results[0].value.session).toHaveBeenCalledWith(
      expect.any(Object),
    );
    expect(mocks.profileFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("does not allow a crew profile to become a worker without a trade", async () => {
    mocks.profileFindOne.mockReturnValue(
      query(profile("supervisor_profile", { role: "supervisor" })),
    );

    const response = await PATCH(
      request("PATCH", { role: "worker" }),
      { params: Promise.resolve({ id: "aaaaaaaaaaaaaaaaaaaaaaaa" }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.profileFindOneAndUpdate).not.toHaveBeenCalled();
  });
});
