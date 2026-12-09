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
 * Requires a Zinc API key. When the key is not configured or the request
 * cannot be made, reports unavailable rather than inventing prices.
 */
export async function zincMcpSearch(input: {
  query: string;
}): Promise<SupplierPriceResult> {
  const apiKey = process.env.ZINC_API_KEY;
  if (!apiKey) {
    return {
      source: "zinc_mcp",
      available: false,
      items: [],
      error: "ZINC_API_KEY is not configured",
    };
  }

  try {
    const response = await fetch(`${ZINC_MCP_BASE}/search`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ query: input.query }),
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
    const items = (data.results ?? []).map((item: unknown) => {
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
