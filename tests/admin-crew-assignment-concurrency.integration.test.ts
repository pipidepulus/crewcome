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
  requireCompanyRole: vi.fn(),
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  resolveProjectTimeZone: vi.fn(),
}));

vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return { ...actual, requireCompanyRole: mocks.requireCompanyRole };
});

vi.mock("../src/lib/project-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/project-auth")>();
  return { ...actual, requireProjectAccess: mocks.requireProjectAccess };
});

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/services/jobsite-geocoding", () => ({
  resolveProjectTimeZone: mocks.resolveProjectTimeZone,
}));

import { Company } from "../src/lib/models/company";
import { Project } from "../src/lib/models/project";
import { UserProfile } from "../src/lib/models/user-profile";
import { PATCH as updateCrewProfile } from "../src/app/api/admin/crew/[id]/route";
import { POST as createProject } from "../src/app/api/admin/projects/route";
import { PATCH as updateProject } from "../src/app/api/admin/projects/[id]/route";

const mongoTestUri = process.env.CREWCOME_ADMIN_CREW_TX_TEST_MONGO_URI;
const databaseName = `crewcome_admin_crew_tx_test_${new mongoose.Types.ObjectId()}`;
const adminId = "clerk_admin_t2_test";
const geofence = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-87.63, 41.88],
      [-87.62, 41.88],
      [-87.62, 41.89],
      [-87.63, 41.88],
    ],
  ],
};

if (mongoTestUri) {
  let parsedUri: URL;
  try {
    parsedUri = new URL(mongoTestUri);
  } catch {
    throw new Error(
      "CREWCOME_ADMIN_CREW_TX_TEST_MONGO_URI must be a valid local MongoDB URI.",
    );
  }

  if (
    !["127.0.0.1", "localhost"].includes(parsedUri.hostname) ||
    parsedUri.pathname !== "/" ||
    parsedUri.searchParams.get("replicaSet") !== "rs0" ||
    parsedUri.username ||
    parsedUri.password
  ) {
    throw new Error(
      "CREWCOME_ADMIN_CREW_TX_TEST_MONGO_URI must target the local rs0 replica set without credentials.",
    );
  }
}

function requestWithJson(url: string, method: string, body: unknown): Request {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function createProjectInput(
  supervisorId: string,
  assignedWorkerIds: string[],
) {
  return {
    name: "T2 Transaction Warehouse",
    code: "T2-TX-01",
    address: "123 Test Jobsite Avenue",
    usZipCode: "60601",
    usStateCode: "IL",
    timeZone: "America/Chicago",
    supervisorId,
    assignedWorkerIds,
    geofence,
    gpsAccuracyThresholdMeters: 50,
    subZones: [],
    laborRatesUsd: { general_laborer: 24 },
  };
}

function createBarrier() {
  let signalEntered!: () => void;
  let resumeQuery!: () => void;
  const entered = new Promise<void>((resolve) => {
    signalEntered = resolve;
  });
  const paused = new Promise<void>((resolve) => {
    resumeQuery = resolve;
  });

  return {
    entered,
    async wait() {
      signalEntered();
      await paused;
    },
    release() {
      resumeQuery();
    },
  };
}

function pauseQueryExecution<T>(
  query: { exec: () => Promise<T> },
  barrier: ReturnType<typeof createBarrier>,
): void {
  const execute = query.exec.bind(query);
  query.exec = async () => {
    await barrier.wait();
    return execute();
  };
}

function pauseNextProfileUpdateMany(
  barrier: ReturnType<typeof createBarrier>,
): void {
  const updateMany = UserProfile.updateMany.bind(UserProfile);
  let shouldPause = true;
  vi.spyOn(UserProfile, "updateMany").mockImplementation((...args) => {
    const query = updateMany(...args);
    if (shouldPause) {
      shouldPause = false;
      pauseQueryExecution(query, barrier);
    }
    return query;
  });
}

function pauseNextProfileFindOneAndUpdate(
  barrier: ReturnType<typeof createBarrier>,
): void {
  const findOneAndUpdate = UserProfile.findOneAndUpdate.bind(UserProfile);
  let shouldPause = true;
  vi.spyOn(UserProfile, "findOneAndUpdate").mockImplementation((...args) => {
    const query = findOneAndUpdate(...args);
    if (shouldPause) {
      shouldPause = false;
      pauseQueryExecution(query, barrier);
    }
    return query;
  });
}

describe.skipIf(!mongoTestUri)("admin crew assignment MongoDB contention", () => {
  let companyId = "";
  let supervisorId = "";
  let workerId = "";

  beforeAll(async () => {
    if (!mongoTestUri) return;
    await mongoose.connect(mongoTestUri, {
      dbName: databaseName,
      serverSelectionTimeoutMS: 5000,
    });
  });

  afterAll(async () => {
    if (!mongoTestUri) return;
    if (mongoose.connection.db) await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    if (!mongoTestUri) return;
    await mongoose.connection.db?.dropDatabase();

    const company = await Company.create({
      name: "Crewcome T2 concurrency test",
      isActive: true,
    });
    companyId = company._id.toString();

    const [supervisor, worker] = await UserProfile.create([
      {
        companyId,
        role: "supervisor",
        name: "T2 Test Supervisor",
        email: "t2-supervisor@example.test",
        isActive: true,
      },
      {
        companyId,
        role: "worker",
        name: "T2 Test Worker",
        email: "t2-worker@example.test",
        trade: "general_laborer",
        workerType: "general_laborer",
        isActive: true,
      },
    ]);
    supervisorId = supervisor._id.toString();
    workerId = worker._id.toString();

    vi.clearAllMocks();
    mocks.requireCompanyRole.mockResolvedValue({
      userId: adminId,
      companyId,
      role: "admin",
    });
    mocks.requireProjectAccess.mockImplementation(async (projectId: string) => ({
      userId: adminId,
      companyId,
      projectId,
      role: "admin",
    }));
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.resolveProjectTimeZone.mockResolvedValue({
      ok: true,
      timeZone: "America/Chicago",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function createProjectResponse(assignedWorkerIds: string[]) {
    return createProject(
      requestWithJson(
        "http://localhost/api/admin/projects",
        "POST",
        createProjectInput(supervisorId, assignedWorkerIds),
      ),
    );
  }

  async function updateCrew(body: Record<string, unknown>) {
    return updateCrewProfile(
      requestWithJson(
        `http://localhost/api/admin/crew/${workerId}`,
        "PATCH",
        body,
      ),
      { params: Promise.resolve({ id: workerId }) },
    );
  }

  it("rejects project creation when worker deactivation commits first", async () => {
    const barrier = createBarrier();
    pauseNextProfileUpdateMany(barrier);

    const projectResponsePromise = createProjectResponse([workerId]);
    await barrier.entered;

    let deactivationResponse: Response;
    try {
      deactivationResponse = await updateCrew({ isActive: false });
    } finally {
      barrier.release();
    }

    const projectResponse = await projectResponsePromise;
    expect(deactivationResponse!.status).toBe(200);
    expect(projectResponse.status).toBe(400);
    expect(await Project.countDocuments({ companyId })).toBe(0);

    const worker = await UserProfile.findById(workerId).lean();
    expect(worker?.isActive).toBe(false);
    expect(worker?.role).toBe("worker");
  });

  it("rejects a role change when project-settings assignment commits first", async () => {
    const initialProjectResponse = await createProjectResponse([]);
    expect(initialProjectResponse.status).toBe(201);

    const initialProject = await Project.findOne({
      companyId,
      code: "T2-TX-01",
    }).lean();
    expect(initialProject).not.toBeNull();
    if (!initialProject) throw new Error("The test project was not created.");

    const barrier = createBarrier();
    pauseNextProfileFindOneAndUpdate(barrier);
    const projectExists = vi.spyOn(Project, "exists");

    const crewResponsePromise = updateCrew({ role: "supervisor" });
    await barrier.entered;

    let projectResponse: Response;
    try {
      projectResponse = await updateProject(
        requestWithJson(
          `http://localhost/api/admin/projects/${initialProject._id}`,
          "PATCH",
          {
            ...createProjectInput(supervisorId, [workerId]),
            name: "T2 Transaction Warehouse Updated",
            code: "T2-TX-02",
            expectedUpdatedAt: initialProject.updatedAt.toISOString(),
          },
        ),
        { params: Promise.resolve({ id: initialProject._id }) },
      );
    } finally {
      barrier.release();
    }

    const crewResponse = await crewResponsePromise;
    expect(projectResponse.status).toBe(200);
    expect(crewResponse.status).toBe(409);
    expect(projectExists).toHaveBeenCalledTimes(2);

    const savedProject = await Project.findById(initialProject._id).lean();
    const savedWorker = await UserProfile.findById(workerId).lean();
    expect(savedProject?.assignedWorkerIds).toContain(workerId);
    expect(savedWorker?.role).toBe("worker");
    expect(savedWorker?.isActive).toBe(true);
    expect(savedWorker?.trade).toBe("general_laborer");
  });
});
