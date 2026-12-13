import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mcp = vi.hoisted(() => ({ withMcpSession: vi.fn() }));
vi.mock("../src/integrations/us-suppliers/mcp-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/integrations/us-suppliers/mcp-client")>()),
  withMcpSession: mcp.withMcpSession,
}));

import {
  cintraSupplySearch,
  getCintraSupplyQuote,
  omnicostMcpSearch,
  ssgMfgSearch,
  submitCintraSupplyRfq,
  zincMcpSearch,
} from "../src/integrations/us-suppliers";

function setupMcp(
  toolName: string,
  payload: unknown,
  inputSchema: unknown = { type: "object", properties: { query: { type: "string" } } },
) {
  const client = {
    listTools: vi.fn().mockResolvedValue([{ name: toolName, inputSchema }]),
    callTool: vi.fn().mockResolvedValue({
      structuredContent: payload,
      content: [],
      isError: false,
    }),
  };
  mcp.withMcpSession.mockImplementation(async (_options, operation) =>
    operation(client),
  );
  return client;
}

describe("MCP price research providers", () => {
  const originalOmnicostKey = process.env.OMNICOST_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.OMNICOST_API_KEY;
  });

  afterEach(() => {
    if (originalOmnicostKey === undefined) {
      delete process.env.OMNICOST_API_KEY;
    } else {
      process.env.OMNICOST_API_KEY = originalOmnicostKey;
    }
  });

  it("maps Zinc search results without exposing order tools", async () => {
    const client = setupMcp("search-products", {
      items: [
        {
          title: "Concrete mix",
          price: 8.99,
          unit: "bag",
          link: "https://shop.example/concrete",
        },
      ],
    });

    const result = await zincMcpSearch({ query: "concrete mix" });

    expect(result).toMatchObject({
      source: "zinc_mcp",
      status: "available",
      items: [
        {
          item: "Concrete mix",
          priceUsd: 8.99,
          unit: "bag",
          sourceUrl: "https://shop.example/concrete",
          kind: "catalog_price",
        },
      ],
    });
    expect(mcp.withMcpSession).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "https://mcp.zinc.com/mcp",
        allowedTools: ["search-products"],
      }),
      expect.any(Function),
    );
    expect(client.callTool).toHaveBeenCalledWith("search-products", {
      query: "concrete mix",
    });
  });

  it("does not submit a Cintra RFQ during ordinary price research", async () => {
    const result = await cintraSupplySearch();

    expect(result).toMatchObject({
      source: "cintra_supply_mcp",
      status: "requires-confirmation",
      items: [],
    });
    expect(mcp.withMcpSession).not.toHaveBeenCalled();
  });

  it("submits a Cintra RFQ only through the confirmed, contact-bearing flow", async () => {
    const client = setupMcp(
      "submit_rfq",
      { rfq_id: "rfq-123", status: "received" },
      {
        type: "object",
        properties: {
          contact_name: { type: "string" },
          contact_email: { type: "string" },
          parts: { type: "array" },
        },
      },
    );

    const result = await submitCintraSupplyRfq({
      confirmed: true,
      query: "Portland cement",
      quantity: 24,
      unit: "bags",
      contactName: "Project admin",
      contactEmail: "admin@example.com",
    });

    expect(result).toMatchObject({
      source: "cintra_supply_mcp",
      status: "pending",
      externalReference: "rfq-123",
    });
    expect(client.callTool).toHaveBeenCalledWith("submit_rfq", {
      contact_name: "Project admin",
      contact_email: "admin@example.com",
      parts: [{ description: "Portland cement", quantity: 24, unit: "bags" }],
    });
    expect(mcp.withMcpSession).toHaveBeenCalledWith(
      expect.objectContaining({
        allowedTools: ["submit_rfq"],
      }),
      expect.any(Function),
    );
  });

  it("maps a ready Cintra quote without exposing acceptance or order tools", async () => {
    const client = setupMcp(
      "get_quote",
      {
        status: "ready",
        lines: [
          {
            description: "Portland cement",
            unit_price_usd: 12.5,
            unit: "bag",
          },
        ],
      },
      {
        type: "object",
        properties: { rfq_id: { type: "string" } },
      },
    );

    const result = await getCintraSupplyQuote("rfq-123");

    expect(result).toMatchObject({
      source: "cintra_supply_mcp",
      status: "available",
      externalReference: "rfq-123",
      items: [{ item: "Portland cement", priceUsd: 12.5, unit: "bag" }],
    });
    expect(client.callTool).toHaveBeenCalledWith("get_quote", {
      rfq_id: "rfq-123",
    });
    expect(mcp.withMcpSession).toHaveBeenCalledWith(
      expect.objectContaining({
        allowedTools: ["get_quote"],
      }),
      expect.any(Function),
    );
  });

  it("marks SSG results without prices as not applicable unless a part estimate is available", async () => {
    setupMcp("search_catalog", { results: [{ name: "Custom brackets" }] });

    const result = await ssgMfgSearch({ query: "steel bracket" });

    expect(result).toMatchObject({
      source: "ssg_mfg_mcp",
      status: "not-applicable",
      items: [],
    });
    expect(result.message).toMatch(/custom part/i);
    expect(mcp.withMcpSession).not.toHaveBeenCalled();
  });

  it("reports incomplete required SSG part specifications as not applicable", async () => {
    const client = setupMcp(
      "estimate_part",
      { estimate: { unit_price_usd: 18.4 } },
      {
        type: "object",
        properties: {
          template: { type: "string" },
          process: { type: "string" },
          material: { type: "string" },
          quantity: { type: "number" },
        },
        required: ["template", "process", "material", "quantity"],
      },
    );

    const result = await ssgMfgSearch({
      query: "steel bracket",
      partSpec: { template: "bracket", material: "steel-1008-crs" },
    });

    expect(result).toMatchObject({
      source: "ssg_mfg_mcp",
      status: "not-applicable",
      items: [],
    });
    expect(result.message).toMatch(/missing required fields: process, quantity/i);
    expect(client.callTool).not.toHaveBeenCalled();
  });

  it("uses a supplied SSG part specification for budgetary estimates", async () => {
    const client = setupMcp(
      "estimate_part",
      {
        estimate: {
          unit_price_usd: 18.4,
          unit: "each",
          description: "Stamped steel bracket",
        },
      },
      {
        type: "object",
        properties: {
          template: { type: "string" },
          process: { type: "string" },
          material: { type: "string" },
          quantity: { type: "number" },
        },
      },
    );
    const partSpec = {
      template: "bracket",
      process: "metal-stamping",
      material: "steel-1008-crs",
      quantity: 250,
    };

    const result = await ssgMfgSearch({
      query: "steel bracket",
      partSpec,
    });

    expect(result).toMatchObject({
      source: "ssg_mfg_mcp",
      status: "available",
      items: [
        {
          item: "Stamped steel bracket",
          priceUsd: 18.4,
          unit: "each",
          kind: "budgetary_estimate",
        },
      ],
    });
    expect(client.callTool).toHaveBeenCalledWith("estimate_part", partSpec);
  });

  it("does not call Omnicost without its configured bearer key", async () => {
    const result = await omnicostMcpSearch({ query: "ready-mix concrete" });

    expect(result).toMatchObject({
      source: "omnicost_mcp",
      status: "unavailable",
      items: [],
    });
    expect(result.error).toMatch(/OMNICOST_API_KEY/);
    expect(mcp.withMcpSession).not.toHaveBeenCalled();
  });

  it("queries Omnicost in the US and excludes non-USD catalog values", async () => {
    process.env.OMNICOST_API_KEY = "test-key";
    const client = setupMcp(
      "search_catalog",
      {
        results: [
          {
            name: "Ready-mix concrete",
            unit: "CY",
            median_price: {
              cents: 16500,
              currency: "USD",
              recorded_at: "2026-12-10T12:00:00.000Z",
            },
          },
          {
            name: "Concrete block",
            unit: "each",
            median_price: {
              cents: 500,
              currency: "EUR",
              recorded_at: "2026-12-10T12:00:00.000Z",
            },
          },
        ],
      },
      {
        type: "object",
        properties: {
          query: { type: "string" },
          region: { type: "string" },
          limit: { type: "integer" },
        },
      },
    );

    const result = await omnicostMcpSearch({ query: "ready-mix concrete" });

    expect(result).toMatchObject({
      source: "omnicost_mcp",
      status: "available",
      items: [
        {
          item: "Ready-mix concrete",
          priceUsd: 165,
          unit: "CY",
          kind: "catalog_benchmark",
        },
      ],
    });
    expect(client.callTool).toHaveBeenCalledWith("search_catalog", {
      query: "ready-mix concrete",
      region: "US",
      limit: 5,
    });
    expect(mcp.withMcpSession).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "https://omnicost.com/api/mcp",
        bearerToken: "test-key",
        allowedTools: ["search_catalog"],
      }),
      expect.any(Function),
    );
  });
});
