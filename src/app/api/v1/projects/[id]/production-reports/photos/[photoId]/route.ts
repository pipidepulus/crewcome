import mongoose from "mongoose";
import connectMongo from "../../../../../../../../lib/connect-mongodb";
import {
  productionReportApiError,
  requireProjectProfileId,
} from "../../../../../../../../lib/production-report-api";
import { projectAccessRepository } from "../../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../../lib/project-auth";
import {
  findProductionReportPhoto,
  getProductionReportPhotoBucket,
  MAX_PRODUCTION_REPORT_PHOTO_BYTES,
  PRODUCTION_REPORT_PHOTO_CONTENT_TYPES,
  type ProductionReportPhotoContentType,
} from "../../../../../../../../lib/production-report-photo-storage";

function isAllowedContentType(
  value: string | undefined,
): value is ProductionReportPhotoContentType {
  return PRODUCTION_REPORT_PHOTO_CONTENT_TYPES.some(
    (contentType) => contentType === value,
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; photoId: string }> },
): Promise<Response> {
  try {
    const { id, photoId: rawPhotoId } = await params;
    const access = await requireProjectAccess(
      id,
      ["worker", "supervisor"],
      projectAccessRepository,
    );
    const submittedByUserId =
      access.role === "worker"
        ? await requireProjectProfileId(access.userId, access.companyId)
        : undefined;
    if (!mongoose.Types.ObjectId.isValid(rawPhotoId)) {
      return Response.json({ error: "Photo not found." }, { status: 404 });
    }

    await connectMongo();
    const photoId = new mongoose.mongo.ObjectId(rawPhotoId);
    const photo = await findProductionReportPhoto({
      photoId,
      projectId: access.projectId,
      ...(submittedByUserId && { submittedByUserId }),
    });
    if (!photo) {
      return Response.json({ error: "Photo not found." }, { status: 404 });
    }

    const contentType = photo.metadata?.contentType;
    if (
      !isAllowedContentType(contentType) ||
      photo.length > MAX_PRODUCTION_REPORT_PHOTO_BYTES
    ) {
      return Response.json(
        { error: "Stored production report photo is invalid." },
        { status: 500 },
      );
    }

    const bucket = getProductionReportPhotoBucket();
    const downloadStream = bucket.openDownloadStream(photoId);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        downloadStream.on("data", (chunk: Uint8Array) => {
          controller.enqueue(new Uint8Array(chunk));
        });
        downloadStream.on("end", () => controller.close());
        downloadStream.on("error", (error: Error) => controller.error(error));
      },
      cancel() {
        downloadStream.destroy();
      },
    });
    return new Response(body, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Length": String(photo.length),
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return productionReportApiError(
      error,
      "Unable to retrieve the production report photo.",
    );
  }
}
