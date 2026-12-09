import { expect, test } from "vitest";
import {
  estimateProCosts,
  serpapiHomeDepotSearch,
  zincMcpSearch,
  type SupplierPriceResult,
  type SupplierItemPrice,
} from "../src/integrations/us-suppliers";

const zipCode = "90210";

test("estimateProCosts returns unavailable when API key is not configured", async () => {
  const result = await estimateProCosts({ zipCode });
  expect(result.source).toBe("estimationpro");
  expect(result.available).toBe(false);
  expect(result.items).toEqual([]);
  expect(result.error).toMatch(/not configured|unavailable/i);
});

test("serpapiHomeDepotSearch returns unavailable when API key is not configured", async () => {
  const result = await serpapiHomeDepotSearch({ zipCode, query: "concrete" });
  expect(result.source).toBe("serpapi_home_depot");
  expect(result.available).toBe(false);
  expect(result.items).toEqual([]);
  expect(result.error).toMatch(/not configured|unavailable/i);
});

test("zincMcpSearch returns unavailable when API key is not configured", async () => {
  const result = await zincMcpSearch({ query: "lumber" });
  expect(result.source).toBe("zinc_mcp");
  expect(result.available).toBe(false);
  expect(result.items).toEqual([]);
  expect(result.error).toMatch(/not configured|unavailable/i);
});

test("SupplierItemPrice shape requires source, priceUsd, unit, lastVerified", () => {
  const item: SupplierItemPrice = {
    item: "Portland cement",
    priceUsd: 12.5,
    unit: "bag",
    lastVerified: new Date("2026-12-01T00:00:00.000Z"),
  };
  expect(item.item).toBe("Portland cement");
  expect(item.priceUsd).toBe(12.5);
  expect(item.unit).toBe("bag");
  expect(item.lastVerified).toEqual(new Date("2026-12-01T00:00:00.000Z"));
});

test("SupplierPriceResult shape requires source, available, items", () => {
  const result: SupplierPriceResult = {
    source: "estimationpro",
    available: false,
    items: [],
    error: "API key not configured",
  };
  expect(result.source).toBe("estimationpro");
  expect(result.available).toBe(false);
  expect(result.items).toEqual([]);
  expect(result.error).toBe("API key not configured");
});
