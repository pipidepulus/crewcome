export const MAX_PRODUCTION_REPORT_PHOTO_BYTES = 1_048_576;

export const PRODUCTION_REPORT_PHOTO_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type ProductionReportPhotoContentType =
  (typeof PRODUCTION_REPORT_PHOTO_CONTENT_TYPES)[number];
