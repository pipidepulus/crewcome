import { projectAccessRepository } from "@/lib/project-access-repository";
import { requireProjectAccess } from "@/lib/project-auth";
import connectToDatabase from "@/lib/connect-mongodb";
import {
  MaterialQuote,
  serializeMaterialQuote,
} from "@/lib/models/material-quote";
import { priceResearchApiError } from "@/lib/price-research-api";
import { getCintraSupplyQuote } from "@/integrations/us-suppliers";
import { NextResponse } from "next/server";
import { z } from "zod";

const QuoteIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string; quoteId: string }> },
) {
  try {
    const { id: projectId, quoteId } = await context.params;
    const access = await requireProjectAccess(
      projectId,
      ["admin"],
      projectAccessRepository,
    );
    const validQuoteId = QuoteIdSchema.parse(quoteId);
    await connectToDatabase();

    const quote = await MaterialQuote.findOne({
      _id: validQuoteId,
      companyId: access.companyId,
      projectId: access.projectId,
    }).exec();
    if (!quote) {
      return NextResponse.json(
        { error: "Price-research report was not found." },
        { status: 404 },
      );
    }

    const providerIndex = quote.providerResults.findIndex(
      (provider) => provider.source === "cintra_supply_mcp",
    );
    const reference =
      providerIndex >= 0
        ? quote.providerResults[providerIndex].externalReference
        : undefined;
    if (!reference) {
      return NextResponse.json(
        { error: "No Cintra RFQ reference is available for this report." },
        { status: 409 },
      );
    }

    const result = await getCintraSupplyQuote(reference);
    quote.providerResults[providerIndex] = result;
    await quote.save();

    return NextResponse.json({ quote: serializeMaterialQuote(quote) });
  } catch (cause) {
    return priceResearchApiError(
      cause,
      "Unable to refresh the Cintra quote status.",
    );
  }
}
