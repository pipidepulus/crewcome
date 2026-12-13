import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connectToDatabase: vi.fn(),
  requireProjectAccess: vi.fn(),
  projectAccessRepository: {},
  projectFindOne: vi.fn(),
  projectFindOneLean: vi.fn(),
  workPackageFind: vi.fn(),
  workPackageFindLean: vi.fn(),
  attendanceFind: vi.fn(),
  attendanceFindLean: vi.fn(),
}));

vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: mocks.requireProjectAccess,
}));

vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: mocks.projectAccessRepository,
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectToDatabase,
}));

vi.mock("../src/lib/models/project", () => ({
  Project: { findOne: mocks.projectFindOne },
}));

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { find: mocks.workPackageFind },
}));

vi.mock("../src/lib/models/attendance-record", () => ({
  AttendanceRecord: { find: mocks.attendanceFind },
}));

import { AuthorizationError } from "../src/lib/auth";
import { GET } from "../src/app/api/admin/projects/[id]/report/route";

const access = {
  userId: "clerk_admin_1",
  companyId: "company_1",
  role: "admin" as const,
  projectId: "project_1",
};

const project = {
  _id: "project_1",
  companyId: "company_1",
  name: "Warehouse",
  code: "WH-01",
  status: "active",
  timeZone: "America/Chicago",
  laborRatesUsd: { general_laborer: 24 },
};

function shiftAttribution(shiftId: string, startedAt: string, rateUsd: number) {
  return {
    shiftId,
    approvedHoursMs: 3_600_000,
    workerType: "general_laborer",
    rateUsd,
    rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
    shiftStartedAt: new Date(startedAt),
  };
}

function callReport() {
  return GET(new Request("http://localhost/api/admin/projects/project_1/report"), {
    params: Promise.resolve({ id: "project_1" }),
  });
}

describe("admin project report route", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-08T07:30:00.000Z"));
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue(access);
    mocks.connectToDatabase.mockResolvedValue(undefined);
    mocks.projectFindOne.mockReturnValue({ lean: mocks.projectFindOneLean });
    mocks.projectFindOneLean.mockResolvedValue(project);
    mocks.workPackageFind.mockReturnValue({ lean: mocks.workPackageFindLean });
    mocks.workPackageFindLean.mockResolvedValue([
      {
        projectId: "project_1",
        targetHours: 10,
        primaryWorkerType: "general_laborer",
      },
    ]);
    mocks.attendanceFind.mockReturnValue({ lean: mocks.attendanceFindLean });
    mocks.attendanceFindLean.mockResolvedValue([
      {
        workDate: "2026-03-02",
        approvedHours: 3_600_000,
        shiftLaborAttributions: [
          shiftAttribution("shift-current", "2026-03-02T08:00:00.000Z", 24),
        ],
      },
      {
        workDate: "2026-02-23",
        approvedHours: 3_600_000,
        shiftLaborAttributions: [
          shiftAttribution("shift-previous", "2026-02-23T08:00:00.000Z", 20),
        ],
      },
      {
        workDate: "2025-12-01",
        approvedHours: 3_600_000,
        shiftLaborAttributions: [],
      },
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scopes reads to the authorized project and reports cost-backed values", async () => {
    const response = await callReport();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      "project_1",
      ["admin"],
      mocks.projectAccessRepository,
    );
    expect(mocks.projectFindOne).toHaveBeenCalledWith({
      _id: "project_1",
      companyId: "company_1",
    });
    expect(mocks.workPackageFind).toHaveBeenCalledWith({
      projectId: "project_1",
    });
    expect(mocks.attendanceFind).toHaveBeenCalledWith({
      projectId: "project_1",
    });
    expect(body.costs).toEqual({
      planned: { status: "available", totalCostUsd: 240 },
      actual: {
        status: "unavailable",
        reason: "missing_shift_attribution",
        uncostedApprovedHoursMs: 3_600_000,
      },
      currentPeriod: { status: "available", totalCostUsd: 24 },
      previousPeriod: { status: "available", totalCostUsd: 20 },
      trend: {
        status: "available",
        deltaUsd: 4,
        changePercent: 20,
      },
    });
    expect(body.dateRanges).toEqual({
      current: { startDate: "2026-03-02", endDate: "2026-03-08" },
      previous: { startDate: "2026-02-23", endDate: "2026-03-01" },
    });
    expect(body.laborHours).toEqual({
      approved: 3,
      currentPeriod: 1,
      previousPeriod: 1,
      trend: { status: "available", deltaHours: 0 },
    });
  });

  it("does not produce trend deltas when a period has uncosted hours", async () => {
    mocks.attendanceFindLean.mockResolvedValue([
      {
        workDate: "2026-03-02",
        approvedHours: 3_600_000,
        shiftLaborAttributions: [],
      },
      {
        workDate: "2026-02-23",
        approvedHours: 3_600_000,
        shiftLaborAttributions: [
          shiftAttribution("shift-previous", "2026-02-23T08:00:00.000Z", 20),
        ],
      },
    ]);

    const response = await callReport();
    const body = await response.json();

    expect(body.costs.currentPeriod).toEqual({
      status: "unavailable",
      reason: "missing_shift_attribution",
      uncostedApprovedHoursMs: 3_600_000,
    });
    expect(body.costs.trend).toEqual({ status: "unavailable" });
  });

  it("stops before reading report data when project access is denied", async () => {
    mocks.requireProjectAccess.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "Project access is required"),
    );

    const response = await callReport();

    expect(response.status).toBe(403);
    expect(mocks.projectFindOne).not.toHaveBeenCalled();
    expect(mocks.workPackageFind).not.toHaveBeenCalled();
    expect(mocks.attendanceFind).not.toHaveBeenCalled();
  });
});
