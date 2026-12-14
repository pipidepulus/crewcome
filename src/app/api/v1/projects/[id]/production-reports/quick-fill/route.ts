import { Types } from "mongoose";
import { z } from "zod";
import { fieldQuickFillAgent } from "../../../../../../../agents/field-quick-fill-agent";
import connectMongo from "../../../../../../../lib/connect-mongodb";
import { WorkPackage } from "../../../../../../../lib/models/work-package";
import { productionReportApiError } from "../../../../../../../lib/production-report-api";
import { projectAccessRepository } from "../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../lib/project-auth";

const quickFillInputSchema = z
  .object({
    workPackageId: z.string().regex(/^[a-f\d]{24}$/i),
    note: z.string().trim().min(1).max(1000),
  })
  .strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const access = await requireProjectAccess(
      id,
      ["worker"],
      projectAccessRepository,
    );
    await connectMongo();

    const input = quickFillInputSchema.parse(await request.json());
    const workPackage = await WorkPackage.findOne({
      _id: new Types.ObjectId(input.workPackageId),
      projectId: access.projectId,
    })
      .select("name unit")
      .lean();
    if (!workPackage) {
      return Response.json({ error: "Work package not found." }, { status: 404 });
    }

    const result = await fieldQuickFillAgent().generateDraft({
      workPackageName: workPackage.name,
      unit: workPackage.unit,
      note: input.note,
    });

    return Response.json({
      completedQuantity: result.draft.completedQuantity,
      notes: input.note,
      aiAssisted: {
        model: result.model,
        originalPromptText: input.note,
        confidence: result.draft.confidence,
      },
    });
  } catch (error) {
    return productionReportApiError(
      error,
      "Unable to generate a production report draft.",
    );
  }
}
