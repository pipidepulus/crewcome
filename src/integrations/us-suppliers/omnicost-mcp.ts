import {
  buildSearchArguments,
  getMcpTool,
  withMcpSession,
} from "./mcp-client";
import {
  getProviderRows,
  getToolPayload,
  mapPricedRows,
} from "./response-mapping";
import type { SupplierPriceResult } from "./types";

const OMNICOST_MCP_ENDPOINT = "https://omnicost.com/api/mcp";
const OMNICOST_ALLOWED_TOOLS = ["search_catalog"] as const;

export async function omnicostMcpSearch(input: {
  query: string;
}): Promise<SupplierPriceResult> {
  const checkedAt = new Date();
  const bearerToken = process.env.OMNICOST_API_KEY?.trim();
  if (!bearerToken) {
    return {
      source: "omnicost_mcp",
      status: "unavailable",
      checkedAt,
      items: [],
      error: "OMNICOST_API_KEY is required for Omnicost MCP price research.",
    };
  }

  try {
    const payload = await withMcpSession(
      {
        endpoint: OMNICOST_MCP_ENDPOINT,
        allowedTools: OMNICOST_ALLOWED_TOOLS,
        bearerToken,
      },
      async (client) => {
        const tool = getMcpTool(await client.listTools(), "search_catalog");
        const args = buildSearchArguments(tool, input.query, {
          region: "US",
          limit: 5,
        });
        return getToolPayload(await client.callTool(tool.name, args));
      },
    );
    const items = mapPricedRows(
      getProviderRows(payload),
      "catalog_benchmark",
      checkedAt,
      {
        priceFields: ["median_price", "medianPrice", "priceUsd", "price_usd"],
      },
    );

    return {
      source: "omnicost_mcp",
      status: items.length ? "available" : "not-applicable",
      checkedAt,
      items,
      ...(!items.length
        ? {
            message:
              "Omnicost returned no USD-priced catalog benchmarks for this US search.",
          }
        : {}),
    };
  } catch (cause) {
    return {
      source: "omnicost_mcp",
      status: "unavailable",
      checkedAt,
      items: [],
      error:
        cause instanceof Error ? cause.message : "Omnicost MCP request failed.",
    };
  }
}
