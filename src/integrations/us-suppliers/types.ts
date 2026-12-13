export type SupplierSource =
  | "zinc_mcp"
  | "cintra_supply_mcp"
  | "ssg_mfg_mcp"
  | "serpapi_home_depot"
  | "omnicost_mcp"; // Legacy source retained for historical snapshots.

export type SupplierResultStatus =
  | "available"
  | "unavailable"
  | "not-applicable"
  | "requires-confirmation"
  | "pending";

export type SupplierPriceKind =
  | "catalog_price"
  | "catalog_benchmark"
  | "budgetary_estimate"
  | "supplier_quote";

export interface SupplierItemPrice {
  item: string;
  priceUsd: number;
  unit: string;
  kind: SupplierPriceKind;
  observedAt: Date;
  sourceUrl?: string;
}

export interface SupplierPriceResult {
  source: SupplierSource;
  status: SupplierResultStatus;
  checkedAt: Date;
  items: SupplierItemPrice[];
  message?: string;
  error?: string;
  externalReference?: string;
}
