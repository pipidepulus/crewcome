import { materialQuoteAgent } from "@/agents/material-quote-agent";
import { projectAccessRepository } from "@/lib/project-access-repository";
import { requireProjectAccess } from "@/lib/project-auth";
import connectToDatabase from "@/lib/connect-mongodb";
import { MaterialQuote, serializeMaterialQuote } from "@/lib/models/material-quote";
import { priceResearchApiError } from "@/lib/price-research-api";
import {
  cintraSupplySearch,
  serpapiHomeDepotSearch,
  SsgPartSpecSchema,
  ssgMfgSearch,
  type SupplierPriceResult,
  zincMcpSearch,
} from "@/integrations/us-suppliers";
import { NextResponse } from "next/server";
import { z } from "zod";

const ResearchRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    query: z.string().trim().min(1).max(200),
    requestedQuantity: z.number().finite().positive(),
    requestedUnit: z.string().trim().min(1).max(40),
    ssgPartSpec: SsgPartSpecSchema.optional(),
  })
  .strict();

function settleSupplierResult(
  result: PromiseSettledResult<SupplierPriceResult>,
  source: SupplierPriceResult["source"],
): SupplierPriceResult {
  if (result.status === "fulfilled") {
    return result.value;
  }

  return {
    source,
    status: "unavailable",
    checkedAt: new Date(),
    items: [],
    error:
      result.reason instanceof Error
        ? result.reason.message
        : "Supplier request failed.",
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: projectId } = await context.params;
    const access = await requireProjectAccess(
      projectId,
      ["admin"],
      projectAccessRepository,
    );
    const input = ResearchRequestSchema.parse(await request.json());

    if (!process.env.OPENAI_API_KEY?.trim()) {
      return NextResponse.json(
        { error: "OPENAI_API_KEY is required to prepare the price-research report." },
        { status: 503 },
      );
    }

    await connectToDatabase();
    const [zinc, cintra, ssg, serpapi] = await Promise.allSettled([
      zincMcpSearch({ query: input.query }),
      cintraSupplySearch(),
      ssgMfgSearch({
        query: input.query,
        ...(input.ssgPartSpec ? { partSpec: input.ssgPartSpec } : {}),
      }),
      serpapiHomeDepotSearch({ query: input.query }),
    ]);
    const providerResults = [
      settleSupplierResult(zinc, "zinc_mcp"),
      settleSupplierResult(cintra, "cintra_supply_mcp"),
      settleSupplierResult(ssg, "ssg_mfg_mcp"),
      settleSupplierResult(serpapi, "serpapi_home_depot"),
    ];
    const summary = await materialQuoteAgent().generateSummary({
      query: input.query,
      sources: providerResults.map((provider) => ({
        source: provider.source,
        status: provider.status,
        message: provider.message,
        items: provider.items.map(({ item, unit, kind }) => ({
          item,
          unit,
          kind,
        })),
      })),
    });

    const quote = await MaterialQuote.create({
      companyId: access.companyId,
      projectId: access.projectId,
      createdByUserId: access.userId,
      title: input.title,
      query: input.query,
      requestedQuantity: input.requestedQuantity,
      requestedUnit: input.requestedUnit,
      status: "draft",
      isNonBinding: true,
      aiSummary: summary.draft.summary,
      advisoryFlags: summary.draft.advisoryFlags,
      aiModel: summary.model,
      providerResults,
    });

    return NextResponse.json(
      { quote: serializeMaterialQuote(quote) },
      { status: 201 },
    );
  } catch (cause) {
    return priceResearchApiError(
      cause,
      "Unable to prepare the price-research report.",
    );
  }
}
