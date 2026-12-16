export interface MaterialQuoteScopeInput {
  query?: unknown;
  requestedQuantity?: unknown;
  requestedUnit?: unknown;
  researchMaterials?: readonly unknown[];
}

export interface MaterialQuoteScopeIssue {
  path: "query" | "researchMaterials";
  message: string;
}

export function getMaterialQuoteScopeIssue(
  scope: MaterialQuoteScopeInput,
): MaterialQuoteScopeIssue | undefined {
  const legacyFields = [
    typeof scope.query === "string" && scope.query.trim().length > 0,
    typeof scope.requestedQuantity === "number" &&
      Number.isFinite(scope.requestedQuantity) &&
      scope.requestedQuantity > 0,
    typeof scope.requestedUnit === "string" &&
      scope.requestedUnit.trim().length > 0,
  ];
  const hasLegacyResearch = legacyFields.every(Boolean);
  const hasPartialLegacyResearch = legacyFields.some(Boolean) && !hasLegacyResearch;
  const hasWebResearch = Boolean(scope.researchMaterials?.length);

  if (hasPartialLegacyResearch) {
    return {
      path: "query",
      message: "Legacy price-research fields must be provided together.",
    };
  }
  if (!hasLegacyResearch && !hasWebResearch) {
    return {
      path: "researchMaterials",
      message: "A price-research report must include its material scope.",
    };
  }

  return undefined;
}
