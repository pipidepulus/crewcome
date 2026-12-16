export type LegacySupplierSource =
  | "zinc_mcp"
  | "cintra_supply_mcp"
  | "ssg_mfg_mcp"
  | "serpapi_home_depot"
  | "omnicost_mcp";

export type LegacySupplierResultStatus =
  | "available"
  | "unavailable"
  | "not-applicable"
  | "requires-confirmation"
  | "pending";

export type LegacySupplierPriceKind =
  | "catalog_price"
  | "catalog_benchmark"
  | "budgetary_estimate"
  | "supplier_quote";

export interface LegacySupplierItemPrice {
  item: string;
  priceUsd: number;
  unit: string;
  kind: LegacySupplierPriceKind;
  observedAt: Date;
  sourceUrl?: string;
}

export interface LegacySupplierPriceResult {
  source: LegacySupplierSource;
  status: LegacySupplierResultStatus;
  checkedAt: Date;
  items: LegacySupplierItemPrice[];
  message?: string;
  error?: string;
  externalReference?: string;
}
