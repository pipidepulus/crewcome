import type { SupplierPriceResult } from "./types";

const ESTIMATIONPRO_BASE = "https://estimationpro.ai/api/v1";

/**
 * Queries EstimationPro Free API for US trade cost benchmarks and
 * state/metro multipliers.
 *
 * Read-only: queries `/costs`, `/trades`, and `/multipliers` only. Never
 * places orders or manages inventory. Does not store a supplier price catalog
 * in MongoDB; prices persist only inside confirmed `MaterialQuote` snapshots.
 *
 * Requires no API key per provider documentation, but is limited to
 * non-commercial use with attribution and 100 requests/day per IP shared
 * across these endpoints. When the key is not configured or the request
 * cannot be made, reports unavailable rather than inventing prices.
 */
export async function estimateProCosts(input: {
  zipCode: string;
}): Promise<SupplierPriceResult> {
  const apiKey = process.env.ESTIMATIONPRO_API_KEY;
  if (!apiKey) {
    return {
      source: "estimationpro",
      available: false,
      items: [],
      error: "ESTIMATIONPRO_API_KEY is not configured",
    };
  }

  try {
    const response = await fetch(
      `${ESTIMATIONPRO_BASE}/costs?zip=${encodeURIComponent(input.zipCode)}`,
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
      },
    );

    if (!response.ok) {
      return {
        source: "estimationpro",
        available: false,
        items: [],
        error: `EstimationPro API returned ${response.status}`,
      };
    }

    const data = await response.json();
    const items = (data.items ?? []).map((item: unknown) => {
      const typed = item as {
        item?: string;
        priceUsd?: number;
        unit?: string;
        lastVerified?: string;
        sourceUrl?: string;
      };
      return {
        item: typed.item ?? "Unknown item",
        priceUsd: typed.priceUsd ?? 0,
        unit: typed.unit ?? "unit",
        lastVerified: typed.lastVerified
          ? new Date(typed.lastVerified)
          : new Date(),
        sourceUrl: typed.sourceUrl,
      };
    });

    return {
      source: "estimationpro",
      available: true,
      items,
    };
  } catch (cause) {
    return {
      source: "estimationpro",
      available: false,
      items: [],
      error: cause instanceof Error ? cause.message : "Unknown error",
    };
  }
}
