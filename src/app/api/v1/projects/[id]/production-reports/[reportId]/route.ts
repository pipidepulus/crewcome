import connectMongo from "../../../../../../../lib/connect-mongodb";
import { ProductionReport } from "../../../../../../../lib/models/production-report";
import { projectAccessRepository } from "../../../../../../../lib/project-access-repository";
import {
  productionReportApiError,
  requireProjectProfileId,
} from "../../../../../../../lib/production-report-api";
import {
  productionReportIdSchema,
  reviewProductionReportSchema,
} from "../../../../../../../lib/production-report-validation";
import { requireProjectAccess } from "../../../../../../../lib/project-auth";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; reportId: string }> },
): Promise<Response> {
  try {
    const { id, reportId: rawReportId } = await params;
    const access = await requireProjectAccess(
      id,
      ["supervisor"],
      projectAccessRepository,
    );
    await connectMongo();

    const reportId = productionReportIdSchema.parse(rawReportId);
    const input = reviewProductionReportSchema.parse(await request.json());
    const bySupervisorId = await requireProjectProfileId(
      access.userId,
      access.companyId,
    );
    const report = await ProductionReport.findOne({
      _id: reportId,
      projectId: access.projectId,
    }).lean();
    if (!report) {
      return Response.json(
        { error: "Production report not found." },
        { status: 404 },
      );
    }
    if (report.supervisorValidation.status !== "pending") {
      return Response.json(
        { error: "Production report has already been reviewed." },
        { status: 409 },
      );
    }

    const supervisorValidation = {
      status: input.status,
      bySupervisorId,
      validatedAt: new Date(),
      ...(input.status === "validated" &&
        input.adjustedQuantity !== undefined && {
          adjustedQuantity: input.adjustedQuantity,
        }),
    };
    const updatedReport = await ProductionReport.findOneAndUpdate(
      {
        _id: reportId,
        projectId: access.projectId,
        "supervisorValidation.status": "pending",
      },
      { $set: { supervisorValidation } },
      { new: true, runValidators: true },
    ).lean();

    if (!updatedReport) {
      return Response.json(
        { error: "Production report has already been reviewed." },
        { status: 409 },
      );
    }

    return Response.json(updatedReport);
  } catch (error) {
    return productionReportApiError(
      error,
      "Unable to review the production report.",
    );
  }
}
