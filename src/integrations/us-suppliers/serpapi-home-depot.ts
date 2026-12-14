import {
  asRecord,
  getProviderRows,
  mapPricedRows,
} from "./response-mapping";
import type { SupplierPriceResult } from "./types";

const SERPAPI_ENDPOINT = "https://serpapi.com/search";
const SERPAPI_REQUEST_TIMEOUT_MS = 15_000;

export async function serpapiHomeDepotSearch(input: {
  query: string;
}): Promise<SupplierPriceResult> {
  const checkedAt = new Date();
  const apiKey = process.env.SERPAPI_API_KEY?.trim();
  if (!apiKey) {
    return {
      source: "serpapi_home_depot",
      status: "unavailable",
      checkedAt,
      items: [],
      error: "SERPAPI_API_KEY is required for Home Depot price research.",
    };
  }

  const url = new URL(SERPAPI_ENDPOINT);
  url.searchParams.set("engine", "home_depot");
  url.searchParams.set("country", "us");
  url.searchParams.set("q", input.query);
  url.searchParams.set("api_key", apiKey);

  try {
    const response = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(SERPAPI_REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      return {
        source: "serpapi_home_depot",
        status: "unavailable",
        checkedAt,
        items: [],
        error: `SerpAPI returned ${response.status}.`,
      };
    }

    const payload: unknown = await response.json();
    const providerError = asRecord(payload)?.error;
    if (typeof providerError === "string" && providerError.trim()) {
      return {
        source: "serpapi_home_depot",
        status: "unavailable",
        checkedAt,
        items: [],
        error: redactApiKey(providerError.trim(), apiKey),
      };
    }

    const items = mapPricedRows(
      getProviderRows(payload),
      "catalog_price",
      checkedAt,
    );
    return {
      source: "serpapi_home_depot",
      status: items.length ? "available" : "not-applicable",
      checkedAt,
      items,
      ...(!items.length
        ? {
            message:
              "SerpAPI returned no USD-priced Home Depot products for this search.",
          }
        : {}),
    };
  } catch (cause) {
    return {
      source: "serpapi_home_depot",
      status: "unavailable",
      checkedAt,
      items: [],
      error:
        cause instanceof Error
          ? redactApiKey(cause.message, apiKey)
          : "SerpAPI request failed.",
    };
  }
}

function redactApiKey(message: string, apiKey: string): string {
  return message
    .replaceAll(encodeURIComponent(apiKey), "[redacted]")
    .replaceAll(apiKey, "[redacted]");
}
