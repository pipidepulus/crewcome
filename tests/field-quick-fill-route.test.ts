import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  workPackageFindOne: vi.fn(),
  generateQuickFillDraft: vi.fn(),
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

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { findOne: mocks.workPackageFindOne },
}));

vi.mock("../src/agents/field-quick-fill-agent", () => ({
  fieldQuickFillAgent: () => ({
    generateDraft: mocks.generateQuickFillDraft,
  }),
}));

import { POST } from "../src/app/api/v1/projects/[id]/production-reports/quick-fill/route";

const projectId = "project_1";
const workPackageId = "cccccccccccccccccccccccc";

function packageQuery(value: unknown) {
  return {
    select: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
}

function request(note = "Placed 12 cubic yards.") {
  return new Request(
    `http://localhost/api/v1/projects/${projectId}/production-reports/quick-fill`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workPackageId, note }),
    },
  );
}

function routeParams() {
  return { params: Promise.resolve({ id: projectId }) };
}

describe("field Quick-Fill route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_worker",
      companyId: "company_1",
      projectId,
      role: "worker",
    });
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.workPackageFindOne.mockReturnValue(
      packageQuery({
        _id: workPackageId,
        projectId,
        name: "Concrete placement",
        unit: "CY",
      }),
    );
    mocks.generateQuickFillDraft.mockResolvedValue({
      draft: { completedQuantity: 12, confidence: 0.9 },
      model: "gpt-6-luna",
      validated: true,
      retries: 0,
    });
  });

  it("returns an advisory draft for a package in the assigned project", async () => {
    const response = await POST(request(), routeParams());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      completedQuantity: 12,
      notes: "Placed 12 cubic yards.",
      aiAssisted: {
        model: "gpt-6-luna",
        originalPromptText: "Placed 12 cubic yards.",
        confidence: 0.9,
      },
    });
    expect(mocks.requireProjectAccess.mock.calls[0].slice(0, 2)).toEqual([
      projectId,
      ["worker"],
    ]);
    expect(mocks.generateQuickFillDraft).toHaveBeenCalledWith({
      workPackageName: "Concrete placement",
      unit: "CY",
      note: "Placed 12 cubic yards.",
    });
  });

  it("does not ask AI to fill a package outside the assigned project", async () => {
    mocks.workPackageFindOne.mockReturnValue(packageQuery(null));

    const response = await POST(request(), routeParams());

    expect(response.status).toBe(404);
    expect(mocks.generateQuickFillDraft).not.toHaveBeenCalled();
  });
});
