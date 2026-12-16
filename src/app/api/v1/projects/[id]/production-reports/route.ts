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
import { z } from "zod";
import mongoose from "mongoose";
import {
  findProductionReportPhoto,
  MAX_PRODUCTION_REPORT_PHOTO_BYTES,
} from "../../../../../../lib/production-report-photo-storage";
import { withProductionPhotoLock } from "../../../../../../lib/production-report-photo-cleanup";
import { requireProjectAccess } from "../../../../../../lib/project-auth";
import {
  isPointInsideZone,
  validateGpsSubmission,
} from "../../../../../../lib/geo-validation";

type CreateProductionReportInput = z.infer<
  typeof createProductionReportSchema
>;

class PhotoUnavailableError extends Error {}

type ExistingSubmission = Pick<
  ProductionReportDocument,
  | "workPackageId"
  | "workDate"
  | "completedQuantity"
  | "gps"
  | "photoId"
  | "photoUrl"
  | "notes"
  | "aiAssisted"
>;

function isSameSubmission(
  existing: ExistingSubmission,
  input: CreateProductionReportInput,
): boolean {
  const sameGps =
    existing.gps.lat === input.gps.lat &&
    existing.gps.lng === input.gps.lng &&
    existing.gps.accuracyMeters === input.gps.accuracyMeters &&
    existing.gps.deviceCapturedAt.getTime() ===
      new Date(input.gps.deviceCapturedAt).getTime() &&
    existing.gps.syncedOffline === input.gps.syncedOffline;
  const sameAiAssistance =
    existing.aiAssisted?.model === input.aiAssisted?.model &&
    existing.aiAssisted?.originalPromptText ===
      input.aiAssisted?.originalPromptText &&
    existing.aiAssisted?.confidence === input.aiAssisted?.confidence;

  return (
    existing.workPackageId === input.workPackageId &&
    existing.workDate === input.workDate &&
    existing.completedQuantity === input.completedQuantity &&
    existing.photoId === input.photoId &&
    existing.photoUrl === input.photoUrl &&
    existing.notes === input.notes &&
    sameGps &&
    sameAiAssistance
  );
}

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

function responseForSubmission(
  existing: ExistingSubmission,
  input: CreateProductionReportInput,
): Response {
  if (!isSameSubmission(existing, input)) {
    return Response.json(
      { error: "Client submission ID was reused with different report data." },
      { status: 409 },
    );
  }
  return Response.json(existing, { status: 200 });
}

function submissionFilter(
  projectId: string,
  submittedByUserId: string,
  clientSubmissionId: string,
) {
  return { projectId, submittedByUserId, clientSubmissionId };
}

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
    if (input.clientSubmissionId) {
      const existing = await ProductionReport.findOne(
        submissionFilter(
          access.projectId,
          submittedByUserId,
          input.clientSubmissionId,
        ),
      ).lean();
      if (existing) return responseForSubmission(existing, input);
    }

    if (input.photoUrl) {
      return Response.json(
        { error: "External photo URLs are not accepted for new production reports." },
        { status: 400 },
      );
    }

    if (input.photoId) {
      const photo = await findProductionReportPhoto({
        photoId: new mongoose.mongo.ObjectId(input.photoId),
        projectId: access.projectId,
        submittedByUserId,
      });
      if (!photo || photo.length > MAX_PRODUCTION_REPORT_PHOTO_BYTES) {
        return Response.json(
          { error: "Production report photo was not found for this worker." },
          { status: 404 },
        );
      }
    }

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
    try {
      const reportInput = {
        projectId: access.projectId,
        workPackageId: workPackage._id.toString(),
        submittedByUserId,
        ...(input.clientSubmissionId && {
          clientSubmissionId: input.clientSubmissionId,
        }),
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
        ...(input.photoId && { photoId: input.photoId }),
        ...(input.notes !== undefined && { notes: input.notes }),
        ...(input.aiAssisted && { aiAssisted: input.aiAssisted }),
        supervisorValidation: { status: "pending" as const },
      };
      const report = input.photoId
        ? await withProductionPhotoLock(async (session) => {
            if (input.photoId) {
              const photo = await findProductionReportPhoto({
                photoId: new mongoose.mongo.ObjectId(input.photoId),
                projectId: access.projectId,
                submittedByUserId,
                session,
              });
              if (!photo || photo.length > MAX_PRODUCTION_REPORT_PHOTO_BYTES) {
                throw new PhotoUnavailableError();
              }
            }
            const [created] = await ProductionReport.create([reportInput], { session });
            return created;
          })
        : await ProductionReport.create(reportInput);

      return Response.json(report, { status: 201 });
    } catch (error) {
      if (error instanceof PhotoUnavailableError) {
        return Response.json(
          { error: "Production report photo was not found for this worker." },
          { status: 404 },
        );
      }
      if (!input.clientSubmissionId || !isDuplicateKey(error)) throw error;
      const existing = await ProductionReport.findOne(
        submissionFilter(
          access.projectId,
          submittedByUserId,
          input.clientSubmissionId,
        ),
      ).lean();
      if (!existing) throw error;
      return responseForSubmission(existing, input);
    }
  } catch (error) {
    return productionReportApiError(
      error,
      "Unable to submit the production report.",
    );
  }
}
