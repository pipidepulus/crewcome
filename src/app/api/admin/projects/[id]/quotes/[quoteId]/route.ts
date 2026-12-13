import { projectAccessRepository } from "@/lib/project-access-repository";
import { requireProjectAccess } from "@/lib/project-auth";
import connectToDatabase from "@/lib/connect-mongodb";
import {
  MaterialQuote,
  serializeMaterialQuote,
} from "@/lib/models/material-quote";
import { priceResearchApiError } from "@/lib/price-research-api";
import { NextResponse } from "next/server";
import { z } from "zod";

const SaveQuoteSchema = z
  .object({ title: z.string().trim().min(1).max(120) })
  .strict();
const QuoteIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

export async function PATCH(
  request: Request,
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
    const { title } = SaveQuoteSchema.parse(await request.json());
    await connectToDatabase();

    const quote = await MaterialQuote.findOne({
      _id: validQuoteId,
      companyId: access.companyId,
      projectId: access.projectId,
      status: "draft",
    }).exec();
    if (!quote) {
      return NextResponse.json(
        { error: "Price-research draft was not found or is already saved." },
        { status: 404 },
      );
    }

    quote.title = title;
    quote.status = "saved";
    await quote.save();
    return NextResponse.json({ quote: serializeMaterialQuote(quote) });
  } catch (cause) {
    return priceResearchApiError(cause, "Unable to save the price-research report.");
  }
}
