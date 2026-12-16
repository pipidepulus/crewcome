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
    aiSummary: "Zinc returned a catalog price.",
    advisoryFlags: [],
    aiModel: "gpt-6-luna",
    providerResults: [
      {
        source: "zinc_mcp",
        status: "available",
        checkedAt: now,
        items: [
          {
            item: "Concrete mix",
            priceUsd: 8.99,
            unit: "bag",
            kind: "catalog_price",
            observedAt: now,
          },
        ],
      },
    ],
    ...overrides,
  };
}

test("validates a project-scoped provider-sourced quote snapshot", async () => {
  const quote = new MaterialQuote(makeSnapshot());
  quote.createdAt = now;
  quote.updatedAt = now;

  await expect(quote.validate()).resolves.toBeUndefined();
  expect(MaterialQuoteDtoSchema.safeParse(serializeMaterialQuote(quote)).success).toBe(
    true,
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
    providerResults: [],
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
      providerResults: [],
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

test("accepts SerpAPI and retains historical Omnicost snapshot sources", async () => {
  const quote = new MaterialQuote(
    makeSnapshot({
      providerResults: [
        {
          source: "serpapi_home_depot",
          status: "available",
          checkedAt: now,
          items: [],
        },
        {
          source: "omnicost_mcp",
          status: "available",
          checkedAt: now,
          items: [],
        },
      ],
    }),
  );

  await expect(quote.validate()).resolves.toBeUndefined();
});

test("rejects binding snapshots and non-positive prices", async () => {
  const bindingQuote = new MaterialQuote(makeSnapshot({ isNonBinding: false }));
  const zeroPriceQuote = new MaterialQuote(
    makeSnapshot({
      providerResults: [
        {
          source: "zinc_mcp",
          status: "available",
          checkedAt: now,
          items: [
            {
              item: "Concrete mix",
              priceUsd: 0,
              unit: "bag",
              kind: "catalog_price",
              observedAt: now,
            },
          ],
        },
      ],
    }),
  );

  await expect(bindingQuote.validate()).rejects.toThrow();
  await expect(zeroPriceQuote.validate()).rejects.toThrow();
});

test("rejects sources outside the approved provider set", async () => {
  const quote = new MaterialQuote(
    makeSnapshot({
      providerResults: [
        {
          source: "unsupported_supplier",
          status: "available",
          checkedAt: now,
          items: [],
        },
      ],
    }),
  );

  await expect(quote.validate()).rejects.toThrow();
});
