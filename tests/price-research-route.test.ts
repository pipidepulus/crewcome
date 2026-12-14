import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AuthorizationError } from "@/lib/auth";

const dependencies = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectToDatabase: vi.fn(),
  createMaterialQuote: vi.fn(),
  zincMcpSearch: vi.fn(),
  cintraSupplySearch: vi.fn(),
  submitCintraSupplyRfq: vi.fn(),
  ssgMfgSearch: vi.fn(),
  serpapiHomeDepotSearch: vi.fn(),
  materialQuoteAgent: vi.fn(),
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
vi.mock("@/integrations/us-suppliers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/integrations/us-suppliers")>()),
  zincMcpSearch: dependencies.zincMcpSearch,
  cintraSupplySearch: dependencies.cintraSupplySearch,
  submitCintraSupplyRfq: dependencies.submitCintraSupplyRfq,
  ssgMfgSearch: dependencies.ssgMfgSearch,
  serpapiHomeDepotSearch: dependencies.serpapiHomeDepotSearch,
}));
vi.mock("@/agents/material-quote-agent", () => ({
  materialQuoteAgent: dependencies.materialQuoteAgent,
}));

import { POST } from "../src/app/api/admin/projects/[id]/quotes/research/route";

const checkedAt = new Date("2026-12-10T12:00:00.000Z");
const zincResult = {
  source: "zinc_mcp",
  status: "available",
  checkedAt,
  items: [
    {
      item: "Concrete mix",
      priceUsd: 8.99,
      unit: "bag",
      kind: "catalog_price",
      observedAt: checkedAt,
    },
  ],
};
const cintraResult = {
  source: "cintra_supply_mcp",
  status: "requires-confirmation",
  checkedAt,
  items: [],
};
const ssgResult = {
  source: "ssg_mfg_mcp",
  status: "not-applicable",
  checkedAt,
  items: [],
};
const serpapiResult = {
  source: "serpapi_home_depot",
  status: "available",
  checkedAt,
  items: [
    {
      item: "Concrete mix",
      priceUsd: 8.99,
      unit: "each",
      kind: "catalog_price",
      observedAt: checkedAt,
      sourceUrl: "https://www.homedepot.com/p/concrete-mix/1",
    },
  ],
};

afterEach(() => {
  vi.unstubAllEnvs();
});

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/admin/projects/project-1/quotes/research", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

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
  dependencies.zincMcpSearch.mockResolvedValue(zincResult);
  dependencies.cintraSupplySearch.mockResolvedValue(cintraResult);
  dependencies.ssgMfgSearch.mockResolvedValue(ssgResult);
  dependencies.serpapiHomeDepotSearch.mockResolvedValue(serpapiResult);
  dependencies.materialQuoteAgent.mockReturnValue({
    generateSummary: vi.fn().mockResolvedValue({
      draft: {
        summary: "Zinc returned a catalog price.",
        advisoryFlags: [],
      },
      model: "gpt-6-luna",
      validated: true,
      retries: 0,
      advisoryOnly: true,
    }),
  });
  dependencies.createMaterialQuote.mockImplementation(async (input) => ({
    ...input,
    _id: { toString: () => "quote-1" },
    createdAt: checkedAt,
    updatedAt: checkedAt,
  }));
});

test("creates a server-priced draft and does not send an RFQ during research", async () => {
  const response = await POST(
    makeRequest({
      title: "Concrete price research",
      query: "concrete mix",
      requestedQuantity: 24,
      requestedUnit: "bags",
    }),
    { params: Promise.resolve({ id: "project-1" }) },
  );
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body.quote).toMatchObject({
    id: "quote-1",
    projectId: "project-1",
    status: "draft",
    providerResults: expect.arrayContaining([
      expect.objectContaining({
        source: "zinc_mcp",
        items: [
          expect.objectContaining({
            item: "Concrete mix",
            priceUsd: 8.99,
            unit: "bag",
          }),
        ],
      }),
    ]),
  });
  expect(dependencies.requireProjectAccess).toHaveBeenCalledWith(
    "project-1",
    ["admin"],
    {},
  );
  expect(dependencies.zincMcpSearch).toHaveBeenCalledWith({
    query: "concrete mix",
  });
  expect(dependencies.serpapiHomeDepotSearch).toHaveBeenCalledWith({
    query: "concrete mix",
  });
  expect(dependencies.submitCintraSupplyRfq).not.toHaveBeenCalled();
  expect(dependencies.createMaterialQuote).toHaveBeenCalledWith(
    expect.objectContaining({
      companyId: "company-1",
      projectId: "project-1",
      createdByUserId: "admin-1",
      providerResults: [
        zincResult,
        cintraResult,
        ssgResult,
        serpapiResult,
      ],
      isNonBinding: true,
    }),
  );
});

test("saves research when a supplier rejects and records that provider as unavailable", async () => {
  dependencies.zincMcpSearch.mockRejectedValue(new Error("Zinc request failed"));

  const response = await POST(
    makeRequest({
      title: "Concrete price research",
      query: "concrete mix",
      requestedQuantity: 24,
      requestedUnit: "bags",
    }),
    { params: Promise.resolve({ id: "project-1" }) },
  );

  expect(response.status).toBe(201);
  expect(dependencies.materialQuoteAgent).toHaveBeenCalledOnce();
  expect(dependencies.createMaterialQuote).toHaveBeenCalledWith(
    expect.objectContaining({
      providerResults: expect.arrayContaining([
        expect.objectContaining({
          source: "zinc_mcp",
          status: "unavailable",
          items: [],
          error: "Zinc request failed",
        }),
      ]),
    }),
  );
});

test("rejects client-supplied prices instead of saving them", async () => {
  const response = await POST(
    makeRequest({
      title: "Forged quote",
      query: "concrete mix",
      requestedQuantity: 1,
      requestedUnit: "bag",
      providerResults: [
        {
          source: "zinc_mcp",
          items: [{ item: "Fake", priceUsd: 0.01 }],
        },
      ],
    }),
    { params: Promise.resolve({ id: "project-1" }) },
  );

  expect(response.status).toBe(400);
  expect(dependencies.zincMcpSearch).not.toHaveBeenCalled();
  expect(dependencies.createMaterialQuote).not.toHaveBeenCalled();
});

test("does not call providers when project-admin authorization fails", async () => {
  dependencies.requireProjectAccess.mockRejectedValue(
    new AuthorizationError("FORBIDDEN", "Project access is required"),
  );

  const response = await POST(
    makeRequest({
      title: "Concrete price research",
      query: "concrete mix",
      requestedQuantity: 1,
      requestedUnit: "bag",
    }),
    { params: Promise.resolve({ id: "project-1" }) },
  );

  expect(response.status).toBe(403);
  expect(dependencies.zincMcpSearch).not.toHaveBeenCalled();
  expect(dependencies.createMaterialQuote).not.toHaveBeenCalled();
});
