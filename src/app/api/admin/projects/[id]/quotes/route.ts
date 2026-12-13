import { projectAccessRepository } from "@/lib/project-access-repository";
import { requireProjectAccess } from "@/lib/project-auth";
import connectToDatabase from "@/lib/connect-mongodb";
import {
  MaterialQuote,
  serializeMaterialQuote,
} from "@/lib/models/material-quote";
import { priceResearchApiError } from "@/lib/price-research-api";
import { NextResponse } from "next/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: projectId } = await context.params;
    const access = await requireProjectAccess(
      projectId,
      ["admin"],
      projectAccessRepository,
    );
    await connectToDatabase();
    const quotes = await MaterialQuote.find({
      companyId: access.companyId,
      projectId: access.projectId,
    })
      .sort({ createdAt: -1 })
      .limit(25)
      .exec();

    return NextResponse.json({
      quotes: quotes.map(serializeMaterialQuote),
    });
  } catch (cause) {
    return priceResearchApiError(cause, "Unable to load price-research reports.");
  }
}
