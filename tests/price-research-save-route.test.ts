import { beforeEach, expect, test, vi } from "vitest";

const dependencies = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectToDatabase: vi.fn(),
  findMaterialQuote: vi.fn(),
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
    findOne: dependencies.findMaterialQuote,
  },
}));

import { PATCH } from "../src/app/api/admin/projects/[id]/quotes/[quoteId]/route";

const quoteId = "0123456789abcdef01234567";
const checkedAt = new Date("2026-12-10T12:00:00.000Z");

function makeQuote() {
  return {
    _id: { toString: () => quoteId },
    companyId: "company-1",
    projectId: "project-1",
    createdByUserId: "admin-1",
    title: "Concrete price research",
    query: "concrete mix",
    requestedQuantity: 24,
    requestedUnit: "bags",
    status: "draft",
    isNonBinding: true,
    aiSummary: "Zinc returned a catalog price.",
    advisoryFlags: [],
    aiModel: "gpt-6-luna",
    providerResults: [
      {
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
      },
    ],
    createdAt: checkedAt,
    updatedAt: checkedAt,
    save: vi.fn().mockResolvedValue(undefined),
  };
}

function makeRequest(body: unknown) {
  return new Request(
    `http://localhost/api/admin/projects/project-1/quotes/${quoteId}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  dependencies.requireProjectAccess.mockResolvedValue({
    userId: "admin-1",
    companyId: "company-1",
    role: "admin",
    projectId: "project-1",
  });
  dependencies.connectToDatabase.mockResolvedValue(undefined);
});

test("saves a draft title without accepting client-supplied prices", async () => {
  const quote = makeQuote();
  dependencies.findMaterialQuote.mockReturnValue({
    exec: vi.fn().mockResolvedValue(quote),
  });

  const response = await PATCH(
    makeRequest({ title: "Concrete mix — December research" }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(quote.title).toBe("Concrete mix — December research");
  expect(quote.status).toBe("saved");
  expect(quote.providerResults[0].items[0].priceUsd).toBe(8.99);
  expect(quote.save).toHaveBeenCalledOnce();
  expect(dependencies.findMaterialQuote).toHaveBeenCalledWith(
    expect.objectContaining({
      _id: quoteId,
      companyId: "company-1",
      projectId: "project-1",
      status: "draft",
    }),
  );
  expect(body.quote.providerResults[0].items[0].priceUsd).toBe(8.99);
});

test("rejects price edits in the save request", async () => {
  const response = await PATCH(
    makeRequest({ title: "Forged quote", priceUsd: 0.01 }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );

  expect(response.status).toBe(400);
  expect(dependencies.findMaterialQuote).not.toHaveBeenCalled();
});
