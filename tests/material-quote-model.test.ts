import { expect, test } from "vitest";
import { MaterialQuote } from "../src/lib/models/material-quote";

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
  await expect(new MaterialQuote(makeSnapshot()).validate()).resolves.toBeUndefined();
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
