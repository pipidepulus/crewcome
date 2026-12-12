import type { SupplierPriceResult } from "./types";

const ZINC_MCP_BASE = "https://mcp.zinc.com/mcp";

/**
 * Queries Zinc Hosted MCP for US retail catalog search across The Home Depot
 * and Lowe's.
 *
 * Read-only: exposes only read/search tools (allowlisted). Never exposes order
 * tools. Never places orders or manages inventory. Does not store a supplier
 * price catalog in MongoDB; prices persist only inside confirmed `MaterialQuote`
 * snapshots.
 *
 * The MCP Streamable HTTP endpoint is keyless for read-only search per provider
 * documentation. Uses JSON-RPC 2.0 `tools/call` against the `search-products`
 * tool. When the request cannot be made, reports unavailable rather than
 * inventing prices.
 */
export async function zincMcpSearch(input: {
  query: string;
}): Promise<SupplierPriceResult> {
  const rpcId = Math.floor(Math.random() * 1000000);

  try {
    const response = await fetch(ZINC_MCP_BASE, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: rpcId,
        method: "tools/call",
        params: {
          name: "search-products",
          arguments: { query: input.query },
        },
      }),
    });

    if (!response.ok) {
      return {
        source: "zinc_mcp",
        available: false,
        items: [],
        error: `Zinc MCP returned ${response.status}`,
      };
    }

    const data = await response.json();
    const items = (data.result?.items ?? []).map((item: unknown) => {
      const typed = item as {
        title?: string;
        price?: number;
        link?: string;
      };
      return {
        item: typed.title ?? "Unknown item",
        priceUsd: typed.price ?? 0,
        unit: "each",
        lastVerified: new Date(),
        sourceUrl: typed.link,
      };
    });

    return {
      source: "zinc_mcp",
      available: true,
      items,
    };
  } catch (cause) {
    return {
      source: "zinc_mcp",
      available: false,
      items: [],
      error: cause instanceof Error ? cause.message : "Unknown error",
    };
  }
}
