export type SupplierSource =
  | "estimationpro"
  | "serpapi_home_depot"
  | "zinc_mcp";

export interface SupplierItemPrice {
  item: string;
  priceUsd: number;
  unit: string;
  lastVerified: Date;
  sourceUrl?: string;
}

export interface SupplierPriceResult {
  source: SupplierSource;
  available: boolean;
  items: SupplierItemPrice[];
  error?: string;
}
