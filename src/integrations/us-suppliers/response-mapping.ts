import { extractMcpToolPayload, isRecord } from "./mcp-client";
import type {
  SupplierItemPrice,
  SupplierPriceKind,
} from "./types";
import type { McpToolCallResult } from "./mcp-client";

const PRICE_FIELDS = [
  "priceUsd",
  "price_usd",
  "unitPriceUsd",
  "unit_price_usd",
  "unitPrice",
  "unit_price",
  "price",
] as const;
const NAME_FIELDS = [
  "title",
  "name",
  "description",
  "product_name",
  "productName",
] as const;
const UNIT_FIELDS = ["unit", "unitOfMeasure", "unit_of_measure"] as const;
const DATE_FIELDS = [
  "observedAt",
  "observed_at",
  "lastVerified",
  "last_verified",
  "recorded_at",
  "recordedAt",
  "updated_at",
  "updatedAt",
] as const;
const URL_FIELDS = ["sourceUrl", "source_url", "url", "link"] as const;

export function getProviderRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (!isRecord(payload)) {
    return [];
  }

  const containers = [payload, asRecord(payload.data)].filter(
    (value): value is Record<string, unknown> => value !== undefined,
  );
  for (const container of containers) {
    for (const key of ["items", "products", "results", "lines", "matches"]) {
      if (Array.isArray(container[key])) {
        return (container[key] as unknown[]).filter(isRecord);
      }
    }
  }

  for (const key of ["estimate", "quote"]) {
    if (isRecord(payload[key])) {
      return [payload[key]];
    }
  }
  return [];
}

export function mapPricedRows(
  rows: Record<string, unknown>[],
  kind: SupplierPriceKind,
  checkedAt: Date,
  options: {
    priceFields?: readonly string[];
    nameFields?: readonly string[];
    unitFields?: readonly string[];
    defaultUnit?: string;
  } = {},
): SupplierItemPrice[] {
  const priceFields = options.priceFields ?? PRICE_FIELDS;
  const nameFields = options.nameFields ?? NAME_FIELDS;
  const unitFields = options.unitFields ?? UNIT_FIELDS;

  return rows.flatMap((row) => {
    const priceUsd = readUsdPrice(row, priceFields);
    if (priceUsd === null) {
      return [];
    }

    const name = readText(row, nameFields);
    if (!name) {
      return [];
    }

    const observedAt = readDate(row, DATE_FIELDS) ?? checkedAt;
    const sourceUrl = readHttpsUrl(row, URL_FIELDS);
    return [
      {
        item: name,
        priceUsd,
        unit: readText(row, unitFields) ?? options.defaultUnit ?? "not specified",
        kind,
        observedAt,
        ...(sourceUrl ? { sourceUrl } : {}),
      },
    ];
  });
}

export function readText(
  record: Record<string, unknown>,
  fields: readonly string[],
): string | undefined {
  for (const field of fields) {
    const value = record[field];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

export function readUsdPrice(
  record: Record<string, unknown>,
  fields: readonly string[] = PRICE_FIELDS,
): number | null {
  for (const field of fields) {
    const value = record[field];
    if (value === undefined || value === null) {
      continue;
    }

    const explicitUsd = /(?:usd|_usd)$/i.test(field);
    if (isRecord(value)) {
      const currency = readText(value, ["currency", "currency_code", "currencyCode"])
        ?.toUpperCase();
      if (currency && currency !== "USD") {
        continue;
      }
      const cents = positiveFiniteNumber(value.cents);
      if (cents !== null && currency === "USD") {
        return cents / 100;
      }
      const amount = positiveFiniteNumber(value.amount);
      if (amount !== null && (explicitUsd || currency === "USD")) {
        return amount;
      }
      continue;
    }

    const number = positiveFiniteNumber(value);
    if (number === null) {
      continue;
    }
    const currency = readText(record, ["currency", "currency_code", "currencyCode"])
      ?.toUpperCase();
    if (currency && currency !== "USD" && !explicitUsd) {
      continue;
    }
    return number;
  }
  return null;
}

export function getToolPayload(result: McpToolCallResult): unknown {
  return extractMcpToolPayload(result);
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function readDate(
  record: Record<string, unknown>,
  fields: readonly string[],
): Date | undefined {
  const value = readText(record, fields);
  if (!value) {
    return undefined;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function readHttpsUrl(
  record: Record<string, unknown>,
  fields: readonly string[],
): string | undefined {
  const value = readText(record, fields);
  if (!value) {
    return undefined;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function positiveFiniteNumber(value: unknown): number | null {
  let number: number;
  if (typeof value === "number") {
    number = value;
  } else if (typeof value === "string") {
    const normalized = value.trim().replace(/^\$/, "").replaceAll(",", "");
    if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
      return null;
    }
    number = Number(normalized);
  } else {
    return null;
  }
  return Number.isFinite(number) && number > 0 ? number : null;
}
