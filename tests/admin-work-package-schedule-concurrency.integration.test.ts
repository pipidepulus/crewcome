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
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
}));

vi.mock("../src/lib/project-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/project-auth")>();
  return { ...actual, requireProjectAccess: mocks.requireProjectAccess };
});

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

import { PATCH as updateWorkPackage } from "../src/app/api/admin/projects/[id]/work-packages/[packageId]/route";
import { POST as createWorkPackage } from "../src/app/api/admin/projects/[id]/work-packages/route";
import { PATCH as finishProjectSetup } from "../src/app/api/admin/projects/[id]/status/route";
import { Project } from "../src/lib/models/project";
import { UserProfile } from "../src/lib/models/user-profile";
import { WorkPackage } from "../src/lib/models/work-package";

const mongoTestUri = process.env.CREWCOME_WORK_PACKAGE_TX_TEST_MONGO_URI;
const databaseName = `crewcome_work_package_tx_test_${new mongoose.Types.ObjectId()}`;
const projectId = "work-package-capacity-tx-project";
const companyId = "work-package-capacity-tx-company";
const adminId = "work-package-capacity-tx-admin";
const workDate = "2026-03-10";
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
      "CREWCOME_WORK_PACKAGE_TX_TEST_MONGO_URI must be a valid local MongoDB URI.",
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
      "CREWCOME_WORK_PACKAGE_TX_TEST_MONGO_URI must target the local rs0 replica set without credentials.",
    );
  }
}

function requestWithJson(
  url: string,
  body: unknown,
  method = "PATCH",
): Request {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe.skipIf(!mongoTestUri)(
  "work package schedule MongoDB contention",
  () => {
    let workerId = "";
    let packages: Awaited<ReturnType<typeof WorkPackage.create>>;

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

      const worker = await UserProfile.create({
        companyId,
        role: "worker",
        name: "Capacity Test Worker",
        email: "capacity-worker@example.test",
        trade: "general_laborer",
        workerType: "general_laborer",
        isActive: true,
      });
      workerId = worker._id.toString();

      await Project.create({
        _id: projectId,
        companyId,
        name: "Capacity Transaction Test",
        code: "CAP-TX-01",
        status: "planning",
        isDemoSeed: false,
        usZipCode: "60601",
        usStateCode: "IL",
        timeZone: "America/Chicago",
        supervisorId: "capacity-test-supervisor",
        assignedWorkerIds: [workerId],
        geofence,
        gpsAccuracyThresholdMeters: 50,
        maxDailyHoursPerWorker: 8,
        workPackageScheduleRevision: 0,
        subZones: [],
        laborRatesUsd: { general_laborer: 24 },
        laborRateHistory: [],
        createdByAdminId: adminId,
      });

      packages = await WorkPackage.create([
        {
          projectId,
          name: "Foundation",
          unit: "CY",
          plannedQuantity: 125,
          targetHours: 6,
          primaryWorkerType: "general_laborer",
          laborSchedule: [],
          activityWindowStart: new Date("2026-03-01T00:00:00.000Z"),
          activityWindowEnd: new Date("2026-03-31T00:00:00.000Z"),
        },
        {
          projectId,
          name: "Drywall",
          unit: "SF",
          plannedQuantity: 2000,
          targetHours: 6,
          primaryWorkerType: "general_laborer",
          laborSchedule: [],
          activityWindowStart: new Date("2026-03-01T00:00:00.000Z"),
          activityWindowEnd: new Date("2026-03-31T00:00:00.000Z"),
        },
      ]);

      vi.clearAllMocks();
      mocks.requireProjectAccess.mockImplementation(
        async (requestedProjectId: string) => ({
          userId: adminId,
          companyId,
          projectId: requestedProjectId,
          role: "admin",
        }),
      );
      mocks.connectMongo.mockResolvedValue(undefined);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("prevents concurrent package saves from exceeding a worker's daily limit", async () => {
      const responses = await Promise.all(
        packages.map((workPackage) =>
          updateWorkPackage(
            requestWithJson(
              `http://localhost/api/admin/projects/${projectId}/work-packages/${workPackage._id}`,
              {
                name: workPackage.name,
                unit: workPackage.unit,
                plannedQuantity: workPackage.plannedQuantity,
                targetHours: workPackage.targetHours,
                primaryWorkerType: workPackage.primaryWorkerType,
                activityWindowStart: "2026-03-01",
                activityWindowEnd: "2026-03-31",
                laborSchedule: [
                  { workerId, workDate, plannedHours: 6 },
                ],
                expectedUpdatedAt: workPackage.updatedAt.toISOString(),
              },
            ),
            {
              params: Promise.resolve({
                id: projectId,
                packageId: workPackage._id.toString(),
              }),
            },
          ),
        ),
      );

      expect(
        responses.map(({ status }) => status).sort((first, second) => first - second),
      ).toEqual([200, 409]);

      const savedPackages = await WorkPackage.find({ projectId }).lean();
      const assignments = savedPackages.flatMap(
        ({ laborSchedule }) => laborSchedule ?? [],
      );
      expect(assignments).toHaveLength(1);
      expect(assignments[0]).toMatchObject({
        workerId,
        workDate,
        plannedHours: 6,
      });

      const savedProject = await Project.findById(projectId).lean();
      expect(savedProject?.workPackageScheduleRevision).toBe(1);
    });

    it("increments the project schedule revision when creating a package", async () => {
      const response = await createWorkPackage(
        requestWithJson(
          `http://localhost/api/admin/projects/${projectId}/work-packages`,
          {
            name: "Site cleanup",
            unit: "EA",
            plannedQuantity: 1,
            targetHours: 4,
            primaryWorkerType: "general_laborer",
            activityWindowStart: "2026-03-01",
            activityWindowEnd: "2026-03-31",
          },
          "POST",
        ),
        { params: Promise.resolve({ id: projectId }) },
      );

      expect(response.status).toBe(201);
      expect(
        await WorkPackage.findOne({
          projectId,
          name: "Site cleanup",
        }).lean(),
      ).toMatchObject({
        projectId,
        name: "Site cleanup",
        targetHours: 4,
      });
      const savedProject = await Project.findById(projectId).lean();
      expect(savedProject?.workPackageScheduleRevision).toBe(1);
    });

    it("activates a planning project only after its packages have valid schedules", async () => {
      const finishResponse = () =>
        finishProjectSetup(
          requestWithJson(
            `http://localhost/api/admin/projects/${projectId}/status`,
            { action: "finishSetup" },
          ),
          { params: Promise.resolve({ id: projectId }) },
        );

      const incompleteResponse = await finishResponse();
      expect(incompleteResponse.status).toBe(409);
      expect((await Project.findById(projectId).lean())?.status).toBe(
        "planning",
      );

      for (const [index, workPackage] of packages.entries()) {
        const response = await updateWorkPackage(
          requestWithJson(
            `http://localhost/api/admin/projects/${projectId}/work-packages/${workPackage._id}`,
            {
              name: workPackage.name,
              unit: workPackage.unit,
              plannedQuantity: workPackage.plannedQuantity,
              targetHours: workPackage.targetHours,
              primaryWorkerType: workPackage.primaryWorkerType,
              activityWindowStart: "2026-03-01",
              activityWindowEnd: "2026-03-31",
              laborSchedule: [
                {
                  workerId,
                  workDate: index === 0 ? workDate : "2026-03-11",
                  plannedHours: workPackage.targetHours,
                },
              ],
              expectedUpdatedAt: workPackage.updatedAt.toISOString(),
            },
          ),
          {
            params: Promise.resolve({
              id: projectId,
              packageId: workPackage._id.toString(),
            }),
          },
        );
        expect(response.status).toBe(200);
      }

      const activeResponse = await finishResponse();
      expect(activeResponse.status).toBe(200);
      expect(await activeResponse.json()).toMatchObject({
        project: { id: projectId, status: "active" },
      });
      const savedProject = await Project.findById(projectId).lean();
      expect(savedProject).toMatchObject({
        status: "active",
        workPackageScheduleRevision: 2,
      });
    });
  },
);
