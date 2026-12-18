import { beforeEach, expect, test, vi } from "vitest";

const dependencies = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectToDatabase: vi.fn(),
  findMaterialQuote: vi.fn(),
  deleteMaterialQuote: vi.fn(),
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
    findOneAndDelete: dependencies.deleteMaterialQuote,
  },
}));

import {
  DELETE,
  PATCH,
} from "../src/app/api/admin/projects/[id]/quotes/[quoteId]/route";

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
    aiSummary: "Public material listings were researched.",
    advisoryFlags: [],
    aiModel: "gpt-6-luna",
    researchMaterials: [
      {
        materialId: "concrete-mix-80-lb-bag",
        label: "Concrete mix, 80-lb bag",
        requestedQuantity: 24,
        requestedUnit: "bag",
        status: "found",
        findings: [
          {
            item: "Concrete mix, 80-lb bag",
            priceText: "$8.99 per bag",
            sourceTitle: "Materials Supplier",
            sourceUrl: "https://materials.example/products/concrete",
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

function makeDeleteRequest() {
  return new Request(
    `http://localhost/api/admin/projects/project-1/quotes/${quoteId}`,
    { method: "DELETE" },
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
  expect(quote.researchMaterials[0].findings[0].priceText).toBe(
    "$8.99 per bag",
  );
  expect(quote.save).toHaveBeenCalledOnce();
  expect(dependencies.findMaterialQuote).toHaveBeenCalledWith(
    expect.objectContaining({
      _id: quoteId,
      companyId: "company-1",
      projectId: "project-1",
      status: "draft",
    }),
  );
  expect(body.quote.researchMaterials[0].findings[0].priceText).toBe(
    "$8.99 per bag",
  );
});

test("renames a saved report without changing its research data", async () => {
  const quote = makeQuote();
  quote.status = "saved";
  const originalResearchMaterials = JSON.stringify(quote.researchMaterials);
  dependencies.findMaterialQuote.mockReturnValue({
    exec: vi.fn().mockResolvedValue(quote),
  });

  const response = await PATCH(
    makeRequest({
      title: "Concrete mix — updated title",
      action: "rename",
    }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(quote.title).toBe("Concrete mix — updated title");
  expect(quote.status).toBe("saved");
  expect(JSON.stringify(quote.researchMaterials)).toBe(originalResearchMaterials);
  expect(dependencies.findMaterialQuote).toHaveBeenCalledWith({
    _id: quoteId,
    companyId: "company-1",
    projectId: "project-1",
  });
  expect(body.quote.title).toBe("Concrete mix — updated title");
});

test("renames a draft without saving it or changing its research data", async () => {
  const quote = makeQuote();
  const originalResearchMaterials = JSON.stringify(quote.researchMaterials);
  dependencies.findMaterialQuote.mockReturnValue({
    exec: vi.fn().mockResolvedValue(quote),
  });

  const response = await PATCH(
    makeRequest({
      title: "Concrete mix — draft title",
      action: "rename",
    }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(quote.title).toBe("Concrete mix — draft title");
  expect(quote.status).toBe("draft");
  expect(JSON.stringify(quote.researchMaterials)).toBe(originalResearchMaterials);
  expect(dependencies.findMaterialQuote).toHaveBeenCalledWith({
    _id: quoteId,
    companyId: "company-1",
    projectId: "project-1",
  });
  expect(body.quote.status).toBe("draft");
});

test("rejects price edits in the save request", async () => {
  const response = await PATCH(
    makeRequest({
      title: "Forged quote",
      action: "save",
      priceUsd: 0.01,
    }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );

  expect(response.status).toBe(400);
  expect(dependencies.findMaterialQuote).not.toHaveBeenCalled();
});

test("preserves the legacy save error for a title-only PATCH failure", async () => {
  dependencies.findMaterialQuote.mockReturnValue({
    exec: vi.fn().mockRejectedValue(new Error("database unavailable")),
  });

  const response = await PATCH(
    makeRequest({ title: "Concrete mix — December research" }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );

  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    error: "Unable to save the price-research report.",
  });
});

test("deletes only the report scoped to the authorized company and project", async () => {
  dependencies.deleteMaterialQuote.mockReturnValue({
    exec: vi.fn().mockResolvedValue(makeQuote()),
  });

  const response = await DELETE(makeDeleteRequest(), {
    params: Promise.resolve({ id: "project-1", quoteId }),
  });
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body).toEqual({ deleted: true });
  expect(dependencies.deleteMaterialQuote).toHaveBeenCalledWith({
    _id: quoteId,
    companyId: "company-1",
    projectId: "project-1",
  });
});

test("does not delete a report when project authorization fails", async () => {
  dependencies.requireProjectAccess.mockRejectedValue(
    new Error("Project access denied."),
  );

  const response = await DELETE(makeDeleteRequest(), {
    params: Promise.resolve({ id: "project-1", quoteId }),
  });

  expect(response.ok).toBe(false);
  expect(dependencies.deleteMaterialQuote).not.toHaveBeenCalled();
});

test("returns not found when no report matches the authorized project scope", async () => {
  dependencies.deleteMaterialQuote.mockReturnValue({
    exec: vi.fn().mockResolvedValue(null),
  });

  const response = await DELETE(makeDeleteRequest(), {
    params: Promise.resolve({ id: "project-1", quoteId }),
  });

  expect(response.status).toBe(404);
  expect(dependencies.deleteMaterialQuote).toHaveBeenCalledWith({
    _id: quoteId,
    companyId: "company-1",
    projectId: "project-1",
  });
});
