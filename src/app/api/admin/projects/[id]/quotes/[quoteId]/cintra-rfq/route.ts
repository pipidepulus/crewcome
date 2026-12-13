import { projectAccessRepository } from "@/lib/project-access-repository";
import { requireProjectAccess } from "@/lib/project-auth";
import connectToDatabase from "@/lib/connect-mongodb";
import {
  MaterialQuote,
  serializeMaterialQuote,
} from "@/lib/models/material-quote";
import { priceResearchApiError } from "@/lib/price-research-api";
import { submitCintraSupplyRfq } from "@/integrations/us-suppliers";
import { NextResponse } from "next/server";
import { z } from "zod";

const CintraConfirmationSchema = z
  .object({
    confirmed: z.literal(true),
    contactName: z.string().trim().min(1).max(120),
    contactEmail: z.string().trim().email().max(254),
  })
  .strict();
const QuoteIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

export async function POST(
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
    const confirmation = CintraConfirmationSchema.parse(await request.json());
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
    const currentProvider =
      providerIndex >= 0 ? quote.providerResults[providerIndex] : undefined;
    if (!currentProvider || currentProvider.status !== "requires-confirmation") {
      return NextResponse.json(
        {
          error:
            "Cintra RFQ is not available for this report or a request is already in progress.",
        },
        { status: 409 },
      );
    }

    const pendingResult = {
      source: "cintra_supply_mcp" as const,
      status: "pending" as const,
      checkedAt: new Date(),
      items: [],
      message: "Cintra RFQ submission started; do not retry until its status is checked.",
    };
    const claimedQuote = await MaterialQuote.findOneAndUpdate(
      {
        _id: validQuoteId,
        companyId: access.companyId,
        projectId: access.projectId,
        providerResults: {
          $elemMatch: {
            source: "cintra_supply_mcp",
            status: "requires-confirmation",
          },
        },
      },
      {
        $set: {
          "providerResults.$.status": pendingResult.status,
          "providerResults.$.checkedAt": pendingResult.checkedAt,
          "providerResults.$.items": pendingResult.items,
          "providerResults.$.message": pendingResult.message,
        },
        $unset: {
          "providerResults.$.error": 1,
          "providerResults.$.externalReference": 1,
        },
      },
      { new: true, runValidators: true },
    ).exec();
    if (!claimedQuote) {
      return NextResponse.json(
        {
          error:
            "Cintra RFQ is not available for this report or a request is already in progress.",
        },
        { status: 409 },
      );
    }
    const claimedProviderIndex = claimedQuote.providerResults.findIndex(
      (provider) => provider.source === "cintra_supply_mcp",
    );
    if (claimedProviderIndex < 0) {
      throw new Error("Cintra RFQ claim lost its provider result.");
    }

    const result = await submitCintraSupplyRfq({
      confirmed: true,
      query: claimedQuote.query,
      quantity: claimedQuote.requestedQuantity,
      unit: claimedQuote.requestedUnit,
      contactName: confirmation.contactName,
      contactEmail: confirmation.contactEmail,
    });

    if (result.status === "unavailable") {
      claimedQuote.providerResults[claimedProviderIndex] = {
        ...pendingResult,
        checkedAt: result.checkedAt,
        message:
          "Cintra RFQ submission outcome is uncertain. Verify with Cintra before attempting again.",
        ...(result.error ? { error: result.error } : {}),
      };
    } else {
      claimedQuote.providerResults[claimedProviderIndex] = result;
    }
    await claimedQuote.save();

    return NextResponse.json(
      { quote: serializeMaterialQuote(claimedQuote) },
      { status: 202 },
    );
  } catch (cause) {
    return priceResearchApiError(
      cause,
      "Unable to submit or record the Cintra RFQ.",
    );
  }
}
