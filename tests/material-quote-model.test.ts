import { expect, test } from "vitest";
import {
  MaterialQuote,
  serializeMaterialQuote,
} from "../src/lib/models/material-quote";
import { MaterialQuoteDtoSchema } from "../src/lib/material-quote-dto";

const now = new Date("2026-12-10T12:00:00.000Z");

function makeSnapshot(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  };
}

test("serializes only the current quote DTO shape", async () => {
  const quote = new MaterialQuote(makeSnapshot());
  quote.createdAt = now;
  quote.updatedAt = now;

  await expect(quote.validate()).resolves.toBeUndefined();
  const dto = serializeMaterialQuote(quote);

  expect(MaterialQuoteDtoSchema.safeParse(dto).success).toBe(true);
  expect(Object.keys(dto).sort()).toEqual(
    [
      "advisoryFlags",
      "aiModel",
      "aiSummary",
      "createdAt",
      "id",
      "isNonBinding",
      "projectId",
      "query",
      "requestedQuantity",
      "requestedUnit",
      "status",
      "title",
      "updatedAt",
    ].sort(),
  );
});

test("validates a multi-material web-research draft without legacy query fields", async () => {
  const quote = new MaterialQuote({
    companyId: "company-1",
    projectId: "project-1",
    createdByUserId: "admin-1",
    title: "Concrete price research",
    status: "draft",
    isNonBinding: true,
    aiSummary: "Public listings are shown with their sources.",
    advisoryFlags: ["Prices and availability may change."],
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
  });
  quote.createdAt = now;
  quote.updatedAt = now;

  await expect(quote.validate()).resolves.toBeUndefined();
  expect(MaterialQuoteDtoSchema.safeParse(serializeMaterialQuote(quote)).success).toBe(
    true,
  );
});

test("rejects snapshots without material scope or with partial legacy scope", async () => {
  const missingScope = new MaterialQuote(
    makeSnapshot({
      query: undefined,
      requestedQuantity: undefined,
      requestedUnit: undefined,
    }),
  );
  const partialLegacyScope = new MaterialQuote(
    makeSnapshot({ requestedUnit: undefined }),
  );

  await expect(missingScope.validate()).rejects.toThrow(
    "A price-research report must include its material scope.",
  );
  await expect(partialLegacyScope.validate()).rejects.toThrow(
    "Legacy price-research fields must be provided together.",
  );
});

test("rejects binding snapshots", async () => {
  const bindingQuote = new MaterialQuote(makeSnapshot({ isNonBinding: false }));

  await expect(bindingQuote.validate()).rejects.toThrow();
});
