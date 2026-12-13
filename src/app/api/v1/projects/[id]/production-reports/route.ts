import { Types, type QueryFilter } from "mongoose";
import connectMongo from "../../../../../../lib/connect-mongodb";
import { Project } from "../../../../../../lib/models/project";
import { ProductionReport } from "../../../../../../lib/models/production-report";
import type { ProductionReportDocument } from "../../../../../../lib/models/production-report";
import { WorkPackage } from "../../../../../../lib/models/work-package";
import { projectAccessRepository } from "../../../../../../lib/project-access-repository";
import {
  productionReportApiError,
  requireProjectProfileId,
} from "../../../../../../lib/production-report-api";
import {
  createProductionReportSchema,
  productionReportListQuerySchema,
} from "../../../../../../lib/production-report-validation";
import { requireProjectAccess } from "../../../../../../lib/project-auth";
import {
  isPointInsideZone,
  validateGpsSubmission,
} from "../../../../../../lib/geo-validation";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const access = await requireProjectAccess(
      id,
      ["worker", "supervisor"],
      projectAccessRepository,
    );
    await connectMongo();

    const url = new URL(request.url);
    const queryInput = productionReportListQuerySchema.parse(
      Object.fromEntries(url.searchParams.entries()),
    );
    const filter: QueryFilter<ProductionReportDocument> = {
      projectId: access.projectId,
    };

    if (access.role === "worker") {
      filter.submittedByUserId = await requireProjectProfileId(
        access.userId,
        access.companyId,
      );
    }
    if (queryInput.workDate) filter.workDate = queryInput.workDate;
    if (queryInput.status) {
      filter["supervisorValidation.status"] = queryInput.status;
    }
    if (queryInput.cursor) {
      filter._id = { $lt: new Types.ObjectId(queryInput.cursor) };
    }

    const results = await ProductionReport.find(filter)
      .sort({ _id: -1 })
      .limit(queryInput.limit + 1)
      .lean();
    const hasMore = results.length > queryInput.limit;
    const reports = results.slice(0, queryInput.limit);
    const nextCursor =
      hasMore && reports.length > 0
        ? reports[reports.length - 1]._id.toString()
        : null;

    return Response.json({ reports, hasMore, nextCursor });
  } catch (error) {
    return productionReportApiError(
      error,
      "Unable to retrieve production reports.",
    );
  }
}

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

    const input = createProductionReportSchema.parse(await request.json());
    const submittedByUserId = await requireProjectProfileId(
      access.userId,
      access.companyId,
    );
    const project = await Project.findOne({
      _id: access.projectId,
      companyId: access.companyId,
    }).lean();
    if (!project) {
      return Response.json({ error: "Project not found." }, { status: 404 });
    }

    const workPackage = await WorkPackage.findOne({
      _id: input.workPackageId,
      projectId: access.projectId,
    }).lean();
    if (!workPackage) {
      return Response.json(
        { error: "Work package not found." },
        { status: 404 },
      );
    }

    const gpsResult = validateGpsSubmission({
      lng: input.gps.lng,
      lat: input.gps.lat,
      accuracyMeters: input.gps.accuracyMeters,
      deviceCapturedAt: new Date(input.gps.deviceCapturedAt),
      zonePolygon: project.geofence,
      thresholdMeters: project.gpsAccuracyThresholdMeters,
    });
    const matchedZone =
      !gpsResult.flags.includes("OUTSIDE_PERIMETER") &&
      project.subZones.find((zone) =>
        isPointInsideZone(input.gps.lng, input.gps.lat, zone.geometry),
      );
    const report = await ProductionReport.create({
      projectId: access.projectId,
      workPackageId: workPackage._id.toString(),
      submittedByUserId,
      workDate: input.workDate,
      completedQuantity: input.completedQuantity,
      unit: workPackage.unit,
      gps: {
        lat: gpsResult.lat,
        lng: gpsResult.lng,
        accuracyMeters: gpsResult.accuracyMeters,
        deviceCapturedAt: gpsResult.deviceCapturedAt,
        serverReceivedAt: new Date(),
        ...(input.gps.syncedOffline !== undefined && {
          syncedOffline: input.gps.syncedOffline,
        }),
      },
      geofenceStatus: gpsResult.status,
      geofenceFlags: gpsResult.flags,
      ...(matchedZone && { matchedZoneId: matchedZone.zoneId }),
      ...(input.photoUrl && { photoUrl: input.photoUrl }),
      ...(input.notes !== undefined && { notes: input.notes }),
      ...(input.aiAssisted && { aiAssisted: input.aiAssisted }),
      supervisorValidation: { status: "pending" },
    });

    return Response.json(report, { status: 201 });
  } catch (error) {
    return productionReportApiError(
      error,
      "Unable to submit the production report.",
    );
  }
}
