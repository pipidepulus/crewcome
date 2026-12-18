import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AuthorizationError } from "@/lib/auth";

const dependencies = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectToDatabase: vi.fn(),
  createMaterialQuote: vi.fn(),
  materialQuoteAgent: vi.fn(),
  generateResearch: vi.fn(),
}));

vi.mock("@/lib/project-auth", () => ({
  requireProjectAccess: dependencies.requireProjectAccess,
}));
vi.mock("@/lib/project-access-repository", () => ({
  projectAccessRepository: {},
}));
vi.mock("@/lib/connect-mongodb", () => ({
  default: dependencies.connectToDatabase,
}));
vi.mock("@/lib/models/material-quote", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/models/material-quote")>()),
  MaterialQuote: {
    create: dependencies.createMaterialQuote,
  },
}));
vi.mock("@/agents/material-quote-agent", () => ({
  materialQuoteAgent: dependencies.materialQuoteAgent,
}));

import { POST } from "../src/app/api/admin/projects/[id]/quotes/research/route";

const checkedAt = new Date("2026-12-10T12:00:00.000Z");
const sourceUrl = "https://materials.example/products/concrete";
const researchResult = {
  draft: {
    summary: "The report contains sourced public listings for selected materials.",
    advisoryFlags: ["Prices and availability may change."],
    materials: [
      {
        materialId: "ready-mix-concrete-4000-psi",
        findings: [
          {
            item: "Ready-mix concrete, 4,000 PSI",
            priceText: "$165.00 per cubic yard",
            sourceTitle: "Materials Supplier",
            sourceUrl,
          },
        ],
      },
      {
        materialId: "concrete-mix-80-lb-bag",
        findings: [],
      },
    ],
  },
  model: "gpt-6-luna",
  validated: true,
  retries: 0,
  advisoryOnly: true,
};

function makeRequest(body: unknown) {
  return new Request(
    "http://localhost/api/admin/projects/project-1/quotes/research",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

function validRequestBody() {
  return {
    title: "Concrete price research",
    materials: [
      { materialId: "ready-mix-concrete-4000-psi", quantity: 24 },
      { materialId: "concrete-mix-80-lb-bag", quantity: 12 },
    ],
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
  dependencies.requireProjectAccess.mockResolvedValue({
    userId: "admin-1",
    companyId: "company-1",
    role: "admin",
    projectId: "project-1",
  });
  dependencies.connectToDatabase.mockResolvedValue(undefined);
  dependencies.materialQuoteAgent.mockReturnValue({
    generateResearch: dependencies.generateResearch,
  });
  dependencies.generateResearch.mockResolvedValue(researchResult);
  dependencies.createMaterialQuote.mockImplementation(async (input) => ({
    ...input,
    _id: { toString: () => "quote-1" },
    createdAt: checkedAt,
    updatedAt: checkedAt,
  }));
});

test("researches selected catalog materials and creates a non-binding draft", async () => {
  const response = await POST(
    makeRequest(validRequestBody()),
    { params: Promise.resolve({ id: "project-1" }) },
  );
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body.quote).toMatchObject({
    id: "quote-1",
    projectId: "project-1",
    status: "draft",
    isNonBinding: true,
    researchMaterials: [
      {
        materialId: "ready-mix-concrete-4000-psi",
        label: "Ready-mix concrete, 4,000 PSI",
        requestedQuantity: 24,
        requestedUnit: "CY",
        status: "found",
        findings: [
          {
            item: "Ready-mix concrete, 4,000 PSI",
            priceText: "$165.00 per cubic yard",
            sourceTitle: "Materials Supplier",
            sourceUrl,
          },
        ],
      },
      {
        materialId: "concrete-mix-80-lb-bag",
        label: "Concrete mix, 80-lb bag",
        requestedQuantity: 12,
        requestedUnit: "bag",
        status: "no-results",
        findings: [],
      },
    ],
  });
  expect(dependencies.requireProjectAccess).toHaveBeenCalledWith(
    "project-1",
    ["admin"],
    {},
  );
  expect(dependencies.materialQuoteAgent).toHaveBeenCalledOnce();
  expect(dependencies.generateResearch).toHaveBeenCalledWith({
    materials: [
      {
        materialId: "ready-mix-concrete-4000-psi",
        label: "Ready-mix concrete, 4,000 PSI",
        quantity: 24,
        unit: "CY",
      },
      {
        materialId: "concrete-mix-80-lb-bag",
        label: "Concrete mix, 80-lb bag",
        quantity: 12,
        unit: "bag",
      },
    ],
  });
  expect(dependencies.createMaterialQuote).toHaveBeenCalledWith(
    expect.objectContaining({
      companyId: "company-1",
      projectId: "project-1",
      createdByUserId: "admin-1",
      status: "draft",
      isNonBinding: true,
      researchMaterials: expect.arrayContaining([
        expect.objectContaining({
          materialId: "ready-mix-concrete-4000-psi",
          requestedQuantity: 24,
        }),
      ]),
    }),
  );
});

test("does not save a report when no source-verified findings remain", async () => {
  const warning =
    "Some candidate listings were omitted because their source URLs were not returned by web search. Only source-verified findings are included; no unverified prices were retained.";
  dependencies.generateResearch.mockResolvedValue({
    ...researchResult,
    draft: {
      ...researchResult.draft,
      summary: warning,
      advisoryFlags: [],
      materials: researchResult.draft.materials.map((material) => ({
        ...material,
        findings: [],
      })),
    },
  });

  const response = await POST(
    makeRequest(validRequestBody()),
    { params: Promise.resolve({ id: "project-1" }) },
  );
  const body = await response.json();

  expect(response.status).toBe(502);
  expect(body).toEqual({
    error:
      "No source-verified price findings were found. No research snapshot was saved. Try searching again with fewer materials.",
  });
  expect(dependencies.createMaterialQuote).not.toHaveBeenCalled();
  expect(dependencies.generateResearch).toHaveBeenCalledOnce();
});

test("rejects duplicate or unknown materials before starting web research", async () => {
  const response = await POST(
    makeRequest({
      title: "Invalid research",
      materials: [
        { materialId: "ready-mix-concrete-4000-psi", quantity: 1 },
        { materialId: "ready-mix-concrete-4000-psi", quantity: 2 },
      ],
    }),
    { params: Promise.resolve({ id: "project-1" }) },
  );

  expect(response.status).toBe(400);
  expect(dependencies.materialQuoteAgent).not.toHaveBeenCalled();
  expect(dependencies.generateResearch).not.toHaveBeenCalled();
  expect(dependencies.createMaterialQuote).not.toHaveBeenCalled();
});

test("rejects client-supplied prices instead of saving them", async () => {
  const response = await POST(
    makeRequest({
      ...validRequestBody(),
      priceUsd: 0.01,
    }),
    { params: Promise.resolve({ id: "project-1" }) },
  );

  expect(response.status).toBe(400);
  expect(dependencies.materialQuoteAgent).not.toHaveBeenCalled();
  expect(dependencies.createMaterialQuote).not.toHaveBeenCalled();
});

test("does not research or save when project-admin authorization fails", async () => {
  dependencies.requireProjectAccess.mockRejectedValue(
    new AuthorizationError("FORBIDDEN", "Project access is required"),
  );

  const response = await POST(
    makeRequest(validRequestBody()),
    { params: Promise.resolve({ id: "project-1" }) },
  );

  expect(response.status).toBe(403);
  expect(dependencies.materialQuoteAgent).not.toHaveBeenCalled();
  expect(dependencies.generateResearch).not.toHaveBeenCalled();
  expect(dependencies.createMaterialQuote).not.toHaveBeenCalled();
});

test("reports missing OpenAI configuration without starting research", async () => {
  vi.stubEnv("OPENAI_API_KEY", "");

  const response = await POST(
    makeRequest(validRequestBody()),
    { params: Promise.resolve({ id: "project-1" }) },
  );
  const body = await response.json();

  expect(response.status).toBe(503);
  expect(body.error).toMatch(/OPENAI_API_KEY/);
  expect(dependencies.materialQuoteAgent).not.toHaveBeenCalled();
  expect(dependencies.createMaterialQuote).not.toHaveBeenCalled();
});
