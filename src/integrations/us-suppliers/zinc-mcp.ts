import { withMcpSession } from "./mcp-client";
import {
  buildSearchArguments,
  getMcpTool,
} from "./mcp-client";
import { getProviderRows, getToolPayload, mapPricedRows } from "./response-mapping";
import type { SupplierPriceResult } from "./types";

const ZINC_MCP_ENDPOINT = "https://mcp.zinc.com/mcp";
const ZINC_ALLOWED_TOOLS = ["search-products"] as const;

export async function zincMcpSearch(input: {
  query: string;
}): Promise<SupplierPriceResult> {
  const checkedAt = new Date();
  try {
    const payload = await withMcpSession(
      {
        endpoint: ZINC_MCP_ENDPOINT,
        allowedTools: ZINC_ALLOWED_TOOLS,
      },
      async (client) => {
        const tool = getMcpTool(await client.listTools(), "search-products");
        const args = buildSearchArguments(tool, input.query);
        return getToolPayload(await client.callTool(tool.name, args));
      },
    );
    const items = mapPricedRows(
      getProviderRows(payload),
      "catalog_price",
      checkedAt,
    );

    return {
      source: "zinc_mcp",
      status: items.length ? "available" : "not-applicable",
      checkedAt,
      items,
      ...(!items.length
        ? { message: "Zinc returned no USD-priced products for this search." }
        : {}),
    };
  } catch (cause) {
    return {
      source: "zinc_mcp",
      status: "unavailable",
      checkedAt,
      items: [],
      error: cause instanceof Error ? cause.message : "Zinc MCP request failed.",
    };
  }
}
