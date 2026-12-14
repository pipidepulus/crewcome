import { afterEach, describe, expect, it, vi } from "vitest";
import { compressFieldPhoto } from "../src/lib/field-photo-compression";

function installBrowserImageMocks(compressedSizes: number[]) {
  const image = { width: 4000, height: 3000, close: vi.fn() };
  const context = {
    fillStyle: "",
    fillRect: vi.fn(),
    drawImage: vi.fn(),
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
    toBlob: vi.fn((callback: BlobCallback) => {
      const size = compressedSizes.shift();
      if (size === undefined) {
        throw new Error("No mocked compressed photo size remains.");
      }
      callback(new Blob([new Uint8Array(size)], { type: "image/jpeg" }));
    }),
  };

  vi.stubGlobal("document", { createElement: vi.fn(() => canvas) });
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockResolvedValue(image),
  );
  return { canvas, image };
}

function photoFile(): File {
  return Object.assign(new Blob(["photo"], { type: "image/png" }), {
    name: "site-photo.png",
    lastModified: 0,
    webkitRelativePath: "",
  });
}

describe("field photo compression", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stops once a JPEG reaches the approximately 150 KB target", async () => {
    const { canvas, image } = installBrowserImageMocks([149_000, 90_000]);

    const compressed = await compressFieldPhoto(photoFile());

    expect(compressed.type).toBe("image/jpeg");
    expect(compressed.size).toBe(149_000);
    expect(canvas.toBlob).toHaveBeenCalledOnce();
    expect(image.close).toHaveBeenCalledOnce();
  });

  it("returns the smallest result under the existing 1 MiB cap when the target is unreachable", async () => {
    const { canvas } = installBrowserImageMocks([
      400_000,
      300_000,
      180_000,
      181_000,
      190_000,
      200_000,
      220_000,
      250_000,
      300_000,
      350_000,
    ]);

    const compressed = await compressFieldPhoto(photoFile());

    expect(compressed.size).toBe(180_000);
    expect(canvas.toBlob).toHaveBeenCalledTimes(10);
  });
});
