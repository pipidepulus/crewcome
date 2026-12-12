import { expect, test, vi, beforeEach, afterEach } from "vitest";
import {
  estimateProCosts,
  serpapiHomeDepotSearch,
  zincMcpSearch,
  type SupplierPriceResult,
  type SupplierItemPrice,
} from "../src/integrations/us-suppliers";

const zipCode = "90210";
const mockFetch = vi.fn();

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("estimateProCosts calls public API without API key or Bearer header", async () => {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ items: [] }),
  });

  const result = await estimateProCosts({ zipCode });

  expect(mockFetch).toHaveBeenCalledTimes(1);
  const [url, options] = mockFetch.mock.calls[0];
  expect(url).toBe(`https://estimationpro.ai/api/v1/costs?zip=${encodeURIComponent(zipCode)}`);
  expect(options?.headers).not.toHaveProperty("authorization");
  expect(result.source).toBe("estimationpro");
  expect(result.available).toBe(true);
  expect(result.items).toEqual([]);
});

test("estimateProCosts maps items from public API response", async () => {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      items: [
        { item: "Portland cement", priceUsd: 12.5, unit: "bag", lastVerified: "2026-12-01", sourceUrl: "https://example.com" },
      ],
    }),
  });

  const result = await estimateProCosts({ zipCode });

  expect(result.available).toBe(true);
  expect(result.items).toHaveLength(1);
  expect(result.items[0]).toMatchObject({
    item: "Portland cement",
    priceUsd: 12.5,
    unit: "bag",
    sourceUrl: "https://example.com",
  });
  expect(result.items[0].lastVerified).toEqual(new Date("2026-12-01"));
});

test("estimateProCosts falls back to unavailable on network error", async () => {
  mockFetch.mockRejectedValueOnce(new Error("Network error"));

  const result = await estimateProCosts({ zipCode });

  expect(result.source).toBe("estimationpro");
  expect(result.available).toBe(false);
  expect(result.items).toEqual([]);
  expect(result.error).toMatch(/network/i);
});

test("serpapiHomeDepotSearch still requires SERPAPI_API_KEY", async () => {
  const result = await serpapiHomeDepotSearch({ zipCode, query: "concrete" });

  expect(result.source).toBe("serpapi_home_depot");
  expect(result.available).toBe(false);
  expect(result.items).toEqual([]);
  expect(result.error).toMatch(/not configured|unavailable/i);
  expect(mockFetch).not.toHaveBeenCalled();
});

test("zincMcpSearch calls MCP Streamable HTTP without API key or Bearer header", async () => {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      jsonrpc: "2.0",
      id: 1,
      result: { items: [] },
    }),
  });

  const result = await zincMcpSearch({ query: "lumber" });

  expect(mockFetch).toHaveBeenCalledTimes(1);
  const [url, options] = mockFetch.mock.calls[0];
  expect(url).toBe("https://mcp.zinc.com/mcp");
  expect(options?.method).toBe("POST");
  expect(options?.headers).not.toHaveProperty("authorization");
  expect(options?.headers?.["content-type"]).toBe("application/json");

  const body = JSON.parse(options?.body as string);
  expect(body.jsonrpc).toBe("2.0");
  expect(body.method).toBe("tools/call");
  expect(body.params).toMatchObject({ name: "search-products" });

  expect(result.source).toBe("zinc_mcp");
  expect(result.available).toBe(true);
  expect(result.items).toEqual([]);
});

test("zincMcpSearch maps items from MCP JSON-RPC response", async () => {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      jsonrpc: "2.0",
      id: 1,
      result: {
        items: [
          { title: "2x4 lumber", price: 8.99, link: "https://example.com/lumber" },
        ],
      },
    }),
  });

  const result = await zincMcpSearch({ query: "lumber" });

  expect(result.available).toBe(true);
  expect(result.items).toHaveLength(1);
  expect(result.items[0]).toMatchObject({
    item: "2x4 lumber",
    priceUsd: 8.99,
    unit: "each",
    sourceUrl: "https://example.com/lumber",
  });
});

test("zincMcpSearch falls back to unavailable on network error", async () => {
  mockFetch.mockRejectedValueOnce(new Error("Network error"));

  const result = await zincMcpSearch({ query: "lumber" });

  expect(result.source).toBe("zinc_mcp");
  expect(result.available).toBe(false);
  expect(result.items).toEqual([]);
  expect(result.error).toMatch(/network/i);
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
    error: "Network error",
  };
  expect(result.source).toBe("estimationpro");
  expect(result.available).toBe(false);
  expect(result.items).toEqual([]);
  expect(result.error).toBe("Network error");
});
