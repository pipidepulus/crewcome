import { MAX_PRODUCTION_REPORT_PHOTO_BYTES } from "./production-report-photo-policy";

const FIELD_PHOTO_COMPRESSION_TARGET_BYTES = 150_000;

export async function compressFieldPhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  try {
    let scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    let smallestCompressedPhoto: Blob | null = null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        throw new Error("The browser could not prepare the photo for upload.");
      }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      const quality = Math.max(0.28, 0.84 - attempt * 0.07);
      const compressed = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error("The browser could not compress this photo."));
          },
          "image/jpeg",
          quality,
        );
      });

      if (
        smallestCompressedPhoto === null ||
        compressed.size < smallestCompressedPhoto.size
      ) {
        smallestCompressedPhoto = compressed;
      }
      if (compressed.size <= FIELD_PHOTO_COMPRESSION_TARGET_BYTES) {
        return compressed;
      }
      scale *= 0.82;
    }

    if (
      smallestCompressedPhoto &&
      smallestCompressedPhoto.size <= MAX_PRODUCTION_REPORT_PHOTO_BYTES
    ) {
      return smallestCompressedPhoto;
    }
    throw new Error("This photo could not be reduced below the 1 MiB limit.");
  } finally {
    image.close();
  }
}
