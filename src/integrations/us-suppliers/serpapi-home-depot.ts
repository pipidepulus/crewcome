import type { SupplierPriceResult } from "./types";

const SERPAPI_BASE = "https://serpapi.com/search";

/**
 * Queries SerpApi Home Depot US for live retail SKU prices and store
 * availability by usZipCode.
 *
 * Read-only: queries the Home Depot engine only. Never places orders or
 * manages inventory. Does not store a supplier price catalog in MongoDB;
 * prices persist only inside confirmed `MaterialQuote` snapshots.
 *
 * Requires a SerpApi API key. Free tier: 250 searches/month; cached searches
 * do not count. When the key is not configured or the request cannot be made,
 * reports unavailable rather than inventing prices.
 */
export async function serpapiHomeDepotSearch(input: {
  zipCode: string;
  query: string;
}): Promise<SupplierPriceResult> {
  const apiKey = process.env.SERPAPI_API_KEY;
  if (!apiKey) {
    return {
      source: "serpapi_home_depot",
      available: false,
      items: [],
      error: "SERPAPI_API_KEY is not configured",
    };
  }

  try {
    const response = await fetch(
      `${SERPAPI_BASE}?engine=home_depot&q=${encodeURIComponent(
        input.query,
      )}&zip=${encodeURIComponent(input.zipCode)}&api_key=${apiKey}`,
      {
        headers: {
          Accept: "application/json",
        },
      },
    );

    if (!response.ok) {
      return {
        source: "serpapi_home_depot",
        available: false,
        items: [],
        error: `SerpApi returned ${response.status}`,
      };
    }

    const data = await response.json();
    const items = (data.shopping_results ?? []).map((item: unknown) => {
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
      source: "serpapi_home_depot",
      available: true,
      items,
    };
  } catch (cause) {
    return {
      source: "serpapi_home_depot",
      available: false,
      items: [],
      error: cause instanceof Error ? cause.message : "Unknown error",
    };
  }
}
