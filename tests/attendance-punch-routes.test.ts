import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  requireProjectProfileId: vi.fn(),
  connectMongo: vi.fn(),
  attendanceShiftFindOne: vi.fn(),
  attendanceShiftFind: vi.fn(),
}));

vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: mocks.requireProjectAccess,
}));

vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: {},
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/lib/production-report-api", () => ({
  requireProjectProfileId: mocks.requireProjectProfileId,
}));

vi.mock("../src/lib/models/attendance-record", () => ({
  AttendanceRecord: {},
}));

vi.mock("../src/lib/models/attendance-shift", () => ({
  AttendanceShift: {
    findOne: mocks.attendanceShiftFindOne,
    find: mocks.attendanceShiftFind,
  },
}));

vi.mock("../src/lib/models/project", () => ({
  Project: {},
}));

vi.mock("../src/lib/models/user-profile", () => ({
  UserProfile: {},
}));

import {
  GET,
  POST,
} from "../src/app/api/v1/projects/[id]/attendance/punches/route";

const projectId = "project_1";
const workerProfileId = "worker_profile";

function routeParams() {
  return { params: Promise.resolve({ id: projectId }) };
}

function emptyQuery(value: unknown) {
  return { lean: vi.fn().mockResolvedValue(value) };
}

describe("attendance punch routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_worker",
      companyId: "company_1",
      projectId,
      role: "worker",
    });
    mocks.requireProjectProfileId.mockResolvedValue(workerProfileId);
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.attendanceShiftFindOne.mockReturnValue(emptyQuery(null));
    mocks.attendanceShiftFind.mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    });
  });

  it("loads punch state only for the assigned worker in the authorized project", async () => {
    const response = await GET(
      new Request(
        `http://localhost/api/v1/projects/${projectId}/attendance/punches`,
      ),
      routeParams(),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      openShift: null,
      reviewShifts: [],
    });
    expect(mocks.requireProjectAccess.mock.calls[0].slice(0, 2)).toEqual([
      projectId,
      ["worker"],
    ]);
    expect(mocks.attendanceShiftFindOne).toHaveBeenCalledWith({
      projectId,
      workerId: workerProfileId,
      status: "open",
    });
    expect(mocks.attendanceShiftFind).toHaveBeenCalledWith({
      projectId,
      workerId: workerProfileId,
      status: "needs_review",
    });
  });

  it("rejects malformed punch submissions as invalid requests", async () => {
    const response = await POST(
      new Request(
        `http://localhost/api/v1/projects/${projectId}/attendance/punches`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "clock_in" }),
        },
      ),
      routeParams(),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Invalid request",
    });
    expect(mocks.requireProjectAccess.mock.calls[0].slice(0, 2)).toEqual([
      projectId,
      ["worker"],
    ]);
  });
});
