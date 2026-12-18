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

const UpdateQuoteSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    action: z.enum(["save", "rename"]).optional(),
  })
  .strict();
const QuoteIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; quoteId: string }> },
) {
  let action: "save" | "rename" = "save";
  try {
    const { id: projectId, quoteId } = await context.params;
    const access = await requireProjectAccess(
      projectId,
      ["admin"],
      projectAccessRepository,
    );
    const validQuoteId = QuoteIdSchema.parse(quoteId);
    const update = UpdateQuoteSchema.parse(await request.json());
    action = update.action ?? "save";
    const { title } = update;
    await connectToDatabase();

    const quote = await MaterialQuote.findOne({
      _id: validQuoteId,
      companyId: access.companyId,
      projectId: access.projectId,
      ...(action === "save" ? { status: "draft" } : {}),
    }).exec();
    if (!quote) {
      return NextResponse.json(
        {
          error:
            action === "save"
              ? "Price-research draft was not found or is already saved."
              : "Price-research report was not found.",
        },
        { status: 404 },
      );
    }

    quote.title = title;
    if (action === "save") {
      quote.status = "saved";
    }
    await quote.save();
    return NextResponse.json({ quote: serializeMaterialQuote(quote) });
  } catch (cause) {
    return priceResearchApiError(
      cause,
      action === "save"
        ? "Unable to save the price-research report."
        : "Unable to rename the price-research report.",
    );
  }
}

export async function DELETE(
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

    const deletedQuote = await MaterialQuote.findOneAndDelete({
      _id: validQuoteId,
      companyId: access.companyId,
      projectId: access.projectId,
    }).exec();
    if (!deletedQuote) {
      return NextResponse.json(
        { error: "Price-research report was not found." },
        { status: 404 },
      );
    }

    return NextResponse.json({ deleted: true });
  } catch (cause) {
    return priceResearchApiError(
      cause,
      "Unable to delete the price-research report.",
    );
  }
}
