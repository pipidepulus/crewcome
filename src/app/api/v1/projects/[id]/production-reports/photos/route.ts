import { once } from "node:events";
import { finished } from "node:stream/promises";
import mongoose from "mongoose";
import connectMongo from "../../../../../../../lib/connect-mongodb";
import {
  productionReportApiError,
  requireProjectProfileId,
} from "../../../../../../../lib/production-report-api";
import { projectAccessRepository } from "../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../lib/project-auth";
import {
  ensureProductionReportPhotoUploadIndex,
  getProductionReportPhotoBucket,
  MAX_PRODUCTION_REPORT_PHOTO_BYTES,
  PRODUCTION_REPORT_PHOTO_CONTENT_TYPES,
  type ProductionReportPhotoContentType,
} from "../../../../../../../lib/production-report-photo-storage";
import { z } from "zod";

const uploadIdSchema = z.string().uuid();

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

function isAllowedContentType(
  value: string | undefined,
): value is ProductionReportPhotoContentType {
  return PRODUCTION_REPORT_PHOTO_CONTENT_TYPES.some(
    (contentType) => contentType === value,
  );
}

function uploadResponse(
  photo: { _id: unknown; length: number },
  uploadId: string,
  contentType: ProductionReportPhotoContentType,
  duplicate: boolean,
): Response {
  return Response.json(
    {
      photoId: String(photo._id),
      uploadId,
      sizeBytes: photo.length,
      contentType,
      duplicate,
    },
    { status: duplicate ? 200 : 201 },
  );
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
    const submittedByUserId = await requireProjectProfileId(
      access.userId,
      access.companyId,
    );
    await connectMongo();

    const uploadId = uploadIdSchema.safeParse(
      request.headers.get("x-photo-upload-id"),
    );
    if (!uploadId.success) {
      return Response.json(
        { error: "A valid X-Photo-Upload-Id UUID is required." },
        { status: 400 },
      );
    }

    const contentType = request.headers
      .get("content-type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    if (!isAllowedContentType(contentType)) {
      return Response.json(
        { error: "Use a JPEG, PNG, or WebP image." },
        { status: 415 },
      );
    }

    const declaredLength = request.headers.get("content-length");
    if (declaredLength !== null) {
      const parsedLength = Number(declaredLength);
      if (!Number.isSafeInteger(parsedLength) || parsedLength < 0) {
        return Response.json(
          { error: "Content-Length must be a non-negative integer." },
          { status: 400 },
        );
      }
      if (parsedLength > MAX_PRODUCTION_REPORT_PHOTO_BYTES) {
        return Response.json(
          { error: "Photo exceeds the 1 MiB upload limit." },
          { status: 413 },
        );
      }
    }

    if (!request.body) {
      return Response.json({ error: "Photo content is required." }, { status: 400 });
    }

    await ensureProductionReportPhotoUploadIndex();
    const bucket = getProductionReportPhotoBucket();
    const uploadMetadata = {
      "metadata.projectId": access.projectId,
      "metadata.submittedByUserId": submittedByUserId,
      "metadata.uploadId": uploadId.data,
    };
    const existing = await bucket.find(uploadMetadata).limit(1).next();
    if (existing) {
      return uploadResponse(
        existing,
        uploadId.data,
        contentType,
        true,
      );
    }

    const photoId = new mongoose.mongo.ObjectId();
    const uploadStream = bucket.openUploadStreamWithId(
      photoId,
      "production-report-photo",
      {
        metadata: {
          projectId: access.projectId,
          submittedByUserId,
          uploadId: uploadId.data,
          contentType,
        },
      },
    );
    const reader = request.body.getReader();
    let sizeBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sizeBytes += value.byteLength;
        if (sizeBytes > MAX_PRODUCTION_REPORT_PHOTO_BYTES) {
          await reader.cancel();
          await uploadStream.abort();
          return Response.json(
            { error: "Photo exceeds the 1 MiB upload limit." },
            { status: 413 },
          );
        }
        if (!uploadStream.write(value)) {
          await once(uploadStream, "drain");
        }
      }

      if (sizeBytes === 0) {
        await uploadStream.abort();
        return Response.json(
          { error: "Photo content cannot be empty." },
          { status: 400 },
        );
      }

      uploadStream.end();
      await finished(uploadStream);
      return uploadResponse(
        { _id: photoId, length: sizeBytes },
        uploadId.data,
        contentType,
        false,
      );
    } catch (error) {
      try {
        await uploadStream.abort();
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          "Photo upload failed and its partial GridFS data could not be removed.",
        );
      }

      if (isDuplicateKey(error)) {
        const duplicate = await bucket.find(uploadMetadata).limit(1).next();
        if (duplicate) {
          return uploadResponse(
            duplicate,
            uploadId.data,
            contentType,
            true,
          );
        }
      }
      throw error;
    } finally {
      reader.releaseLock();
    }
  } catch (error) {
    return productionReportApiError(
      error,
      "Unable to upload the production report photo.",
    );
  }
}
