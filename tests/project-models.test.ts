import { describe, expect, it } from "vitest";
import { AttendanceRecord } from "../src/lib/models/attendance-record";
import { Project } from "../src/lib/models/project";
import { UserProfile } from "../src/lib/models/user-profile";
import { WorkPackage } from "../src/lib/models/work-package";

describe("project cost models", () => {
  it("uses the existing projects collection and string project identifiers", async () => {
    const project = new Project({
      _id: "project_1",
      companyId: "company_1",
      name: "Warehouse",
      code: "WH-01",
      address: "123 Jobsite Avenue",
      status: "planning",
      isDemoSeed: false,
      usZipCode: "60601",
      usStateCode: "IL",
      timeZone: "America/Chicago",
      timeZoneHistory: [],
      supervisorId: "supervisor_1",
      assignedWorkerIds: ["worker_1"],
      geofence: {
        type: "Polygon",
        coordinates: [
          [
            [-87.63, 41.88],
            [-87.62, 41.88],
            [-87.62, 41.89],
            [-87.63, 41.88],
          ],
        ],
      },
      gpsAccuracyThresholdMeters: 50,
      subZones: [],
      laborRatesUsd: { general_laborer: 24 },
      laborRateHistory: [],
      createdByAdminId: "admin_1",
    });

    await project.validate();

    expect(Project.collection.name).toBe("projects");
    expect(project._id).toBe("project_1");
    expect(project.companyId).toBe("company_1");
    expect(project.address).toBe("123 Jobsite Avenue");
  });

  it("accepts a documented worker type on a user profile", async () => {
    const profile = new UserProfile({
      clerkUserId: "clerk_worker_1",
      name: "Heavy Equipment Operator",
      email: "worker@example.com",
      role: "worker",
      companyId: "company_1",
      trade: "heavy_equipment_operator",
      workerType: "heavy_equipment_operator",
    });

    await profile.validate();

    expect(profile.get("workerType")).toBe("heavy_equipment_operator");
  });

  it("preserves per-shift rate attribution without replacing daily approval totals", async () => {
    const record = new AttendanceRecord({
      projectId: "project_1",
      workerId: "worker_1",
      workDate: "2026-01-02",
      approvedHours: 3_600_000,
      approvedBy: "clerk_admin_1",
      allocatedPackageHours: [],
      unallocatedHours: 3_600_000,
      rawPunchPreserved: true,
      shiftLaborAttributions: [
        {
          shiftId: "shift_1",
          approvedHoursMs: 3_600_000,
          workerType: "general_laborer",
          rateUsd: 24,
          rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
          shiftStartedAt: new Date("2026-01-02T08:00:00.000Z"),
        },
      ],
    });

    await record.validate();

    expect(record.approvedHours).toBe(3_600_000);
    expect(record.get("shiftLaborAttributions")).toMatchObject([
      {
        shiftId: "shift_1",
        approvedHoursMs: 3_600_000,
        workerType: "general_laborer",
        rateUsd: 24,
      },
    ]);
  });

  it("rejects unsupported worker types on a profile", async () => {
    const profile = new UserProfile({
      clerkUserId: "clerk_worker_1",
      role: "worker",
      companyId: "company_1",
      workerType: "unlisted_trade",
    });

    await expect(profile.validate()).rejects.toThrow();
  });

  it("preserves legacy work packages and validates worker types when present", async () => {
    const packageFields = {
      projectId: "project_1",
      name: "Concrete placement",
      unit: "CY",
      plannedQuantity: 100,
      targetHours: 20,
      activityWindowStart: new Date("2026-01-01T00:00:00.000Z"),
      activityWindowEnd: new Date("2026-01-31T00:00:00.000Z"),
    };
    const legacyPackage = new WorkPackage(packageFields);
    await legacyPackage.validate();

    const typedPackage = new WorkPackage({
      ...packageFields,
      primaryWorkerType: "concrete_finisher",
    });
    await typedPackage.validate();

    const invalidPackage = new WorkPackage({
      ...packageFields,
      primaryWorkerType: "unlisted_trade",
    });

    expect(legacyPackage.get("primaryWorkerType")).toBeUndefined();
    expect(typedPackage.get("primaryWorkerType")).toBe("concrete_finisher");
    await expect(invalidPackage.validate()).rejects.toThrow();
  });
});
