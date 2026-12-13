import { expect, test } from "vitest";
import { MaterialQuoteDtoSchema } from "../src/lib/material-quote-dto";

const checkedAt = "2026-12-10T12:00:00.000Z";

function makeDto(source: "serpapi_home_depot" | "omnicost_mcp") {
  return {
    id: "0123456789abcdef01234567",
    projectId: "project-1",
    title: "Concrete price research",
    query: "concrete mix",
    requestedQuantity: 1,
    requestedUnit: "each",
    status: "saved",
    isNonBinding: true,
    aiSummary: "Provider result retained.",
    advisoryFlags: [],
    aiModel: "gpt-6-luna",
    providerResults: [
      {
        source,
        status: "available",
        checkedAt,
        items: [],
      },
    ],
    createdAt: checkedAt,
    updatedAt: checkedAt,
  };
}

test("accepts SerpAPI results and historical Omnicost snapshots", () => {
  expect(MaterialQuoteDtoSchema.safeParse(makeDto("serpapi_home_depot")).success).toBe(
    true,
  );
  expect(MaterialQuoteDtoSchema.safeParse(makeDto("omnicost_mcp")).success).toBe(
    true,
  );
});
