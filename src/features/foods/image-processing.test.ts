import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFoodImageOutputName,
  buildCompressedFoodImageName,
  detectFoodImageFormat,
  formatFoodImageFileSize,
  getScaledImageDimensions,
  inspectFoodImageFile,
  maxFoodImageDimension,
  prepareFoodImageForUpload,
} from "@/features/foods/image-processing";

describe("food image processing helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, "createImageBitmap");
  });

  it("detects image formats from file signatures", () => {
    expect(detectFoodImageFormat(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("jpeg");
    expect(
      detectFoodImageFormat(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)),
    ).toBe("png");
    expect(detectFoodImageFormat(asciiBytes("RIFF0000WEBP"))).toBe("webp");
    expect(detectFoodImageFormat(isoBaseMediaBytes("avif"))).toBe("avif");
    expect(detectFoodImageFormat(isoBaseMediaBytes("heic"))).toBe("heic");
    expect(detectFoodImageFormat(asciiBytes("<html>not an image</html>"))).toBe("unknown");
  });

  it("recognizes MIME-less and mislabeled supported images by bytes", async () => {
    await expect(
      inspectFoodImageFile(fileFromBytes("download", "", bytes(0xff, 0xd8, 0xff, 0xe0))),
    ).resolves.toMatchObject({
      detectedFormat: "jpeg",
      normalizedType: "image/jpeg",
      requiresTranscoding: true,
      uploadNative: true,
    });

    await expect(
      inspectFoodImageFile(fileFromBytes("food.jpg", "image/jpeg", asciiBytes("RIFF0000WEBP"))),
    ).resolves.toMatchObject({
      extension: "jpg",
      detectedFormat: "webp",
      normalizedType: "image/webp",
      requiresTranscoding: true,
    });
  });

  it("marks AVIF and HEIC for native decode and transcoding", async () => {
    await expect(
      inspectFoodImageFile(fileFromBytes("download.jpg", "image/jpeg", isoBaseMediaBytes("avif"))),
    ).resolves.toMatchObject({
      detectedFormat: "avif",
      normalizedType: null,
      requiresTranscoding: true,
      uploadNative: false,
    });

    await expect(
      inspectFoodImageFile(fileFromBytes("photo.heic", "application/octet-stream", isoBaseMediaBytes("heic"))),
    ).resolves.toMatchObject({
      detectedFormat: "heic",
      normalizedType: null,
      requiresTranscoding: true,
      uploadNative: false,
    });
  });

  it("rejects HTML saved with an image-like filename as invalid image data", async () => {
    await expect(
      prepareFoodImageForUpload(fileFromBytes("download.jpg", "image/jpeg", asciiBytes("<html>nope</html>"))),
    ).resolves.toEqual({
      ok: false,
      error: "This file is not a valid image or is corrupted. Please choose another file.",
    });
  });

  it("normalizes valid JPEG files with empty MIME metadata", async () => {
    mockCreateImageBitmap();
    mockCanvasEncoding("image/webp", 1200);

    const result = await prepareFoodImageForUpload(
      fileFromBytes("camera-download", "", bytes(0xff, 0xd8, 0xff, 0xe0)),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.original.type).toBe("image/jpeg");
      expect(result.original.name).toBe("camera-download.jpg");
      expect(result.thumbnail.type).toBe("image/webp");
      expect(result.thumbnail.name).toBe("camera-download-thumb.webp");
      expect(result.wasCompressed).toBe(false);
    }
  });

  it("converts browser-decodable AVIF input to WebP output", async () => {
    mockCreateImageBitmap();
    mockCanvasEncoding("image/webp", 1200);

    const result = await prepareFoodImageForUpload(
      fileFromBytes("avocado.jpg", "image/jpeg", isoBaseMediaBytes("avif")),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.original.type).toBe("image/webp");
      expect(result.original.name).toBe("avocado.webp");
      expect(result.thumbnail.type).toBe("image/webp");
      expect(result.wasCompressed).toBe(true);
      expect(result.metrics.encodeAttempts).toBe(1);
    }
  });

  it("converts browser-decodable HEIC input to WebP output", async () => {
    mockCreateImageBitmap();
    mockCanvasEncoding("image/webp", 1200);

    const result = await prepareFoodImageForUpload(
      fileFromBytes("photo.heic", "image/heic", isoBaseMediaBytes("heic")),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.original.type).toBe("image/webp");
      expect(result.original.name).toBe("photo.webp");
      expect(result.thumbnail.type).toBe("image/webp");
    }
  });

  it("returns format-specific errors when native AVIF or HEIC decoding fails", async () => {
    Object.defineProperty(globalThis, "createImageBitmap", {
      configurable: true,
      value: vi.fn().mockRejectedValue(new Error("decode failed")),
    });
    const originalImage = globalThis.Image;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:image"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(globalThis, "Image", {
      configurable: true,
      value: class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;

        set src(_value: string) {
          queueMicrotask(() => this.onerror?.());
        }
      },
    });

    try {
      await expect(
        prepareFoodImageForUpload(fileFromBytes("avocado.avif", "image/avif", isoBaseMediaBytes("avif"))),
      ).resolves.toEqual({
        ok: false,
        error:
          "This AVIF image cannot be processed by this browser. Please save it as JPEG, PNG, or WebP and try again.",
      });

      await expect(
        prepareFoodImageForUpload(fileFromBytes("photo.heic", "image/heic", isoBaseMediaBytes("heic"))),
      ).resolves.toEqual({
        ok: false,
        error:
          "This HEIC/HEIF image cannot be processed by this browser. If possible, choose a JPEG version or convert it to JPEG, PNG, or WebP and try again.",
      });
    } finally {
      Object.defineProperty(globalThis, "Image", {
        configurable: true,
        value: originalImage,
      });
      restoreUrlMethod("createObjectURL", originalCreateObjectURL);
      restoreUrlMethod("revokeObjectURL", originalRevokeObjectURL);
    }
  });

  it("retries createImageBitmap without orientation options before falling back", async () => {
    const createImageBitmapMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("unsupported option"))
      .mockResolvedValueOnce(createBitmapMock());
    Object.defineProperty(globalThis, "createImageBitmap", {
      configurable: true,
      value: createImageBitmapMock,
    });
    mockCanvasEncoding("image/webp", 1200);

    const result = await prepareFoodImageForUpload(
      fileFromBytes("camera.jpg", "image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0)),
    );

    expect(result.ok).toBe(true);
    expect(createImageBitmapMock).toHaveBeenCalledTimes(2);
    expect(createImageBitmapMock.mock.calls[0][1]).toEqual({ imageOrientation: "from-image" });
    expect(createImageBitmapMock.mock.calls[1][1]).toBeUndefined();
  });

  it("falls back to HTMLImageElement decoding and revokes object URLs", async () => {
    Object.defineProperty(globalThis, "createImageBitmap", {
      configurable: true,
      value: vi.fn().mockRejectedValue(new Error("bitmap failed")),
    });
    const revokeObjectURL = vi.fn();
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:image"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    const originalImage = globalThis.Image;
    class TestImage {
      naturalWidth = 800;
      naturalHeight = 600;
      decoding = "auto";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    Object.defineProperty(globalThis, "Image", {
      configurable: true,
      value: TestImage,
    });
    mockCanvasEncoding("image/webp", 1200);

    const result = await prepareFoodImageForUpload(
      fileFromBytes("camera.jpg", "image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0)),
    );

    expect(result.ok).toBe(true);
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:image");

    Object.defineProperty(globalThis, "Image", {
      configurable: true,
      value: originalImage,
    });
    restoreUrlMethod("createObjectURL", originalCreateObjectURL);
    restoreUrlMethod("revokeObjectURL", originalRevokeObjectURL);
  });

  it("closes successful ImageBitmap resources", async () => {
    const bitmap = createBitmapMock();
    Object.defineProperty(globalThis, "createImageBitmap", {
      configurable: true,
      value: vi.fn().mockResolvedValue(bitmap),
    });
    mockCanvasEncoding("image/webp", 1200);

    await prepareFoodImageForUpload(
      fileFromBytes("camera.jpg", "image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0)),
    );

    expect(bitmap.close).toHaveBeenCalled();
  });

  it("scales landscape images into the maximum 1600 px box", () => {
    expect(getScaledImageDimensions(3200, 1600, maxFoodImageDimension)).toEqual({
      width: 1600,
      height: 800,
    });
  });

  it("preserves smaller image dimensions", () => {
    expect(getScaledImageDimensions(800, 600, maxFoodImageDimension)).toEqual({
      width: 800,
      height: 600,
    });
  });

  it("formats final image sizes for the preview message", () => {
    expect(formatFoodImageFileSize(1024)).toBe("1 KB");
    expect(formatFoodImageFileSize(1024 * 1024)).toBe("1.0 MB");
  });

  it("renames compressed images with the encoded extension", () => {
    expect(buildCompressedFoodImageName("large.photo.png", "webp")).toBe(
      "large.photo.webp",
    );
    expect(buildCompressedFoodImageName("   ", "jpg")).toBe("food-image.jpg");
    expect(buildFoodImageOutputName("download.jpeg", "image/webp")).toBe("download.webp");
  });
});

function bytes(...values: number[]) {
  return new Uint8Array(values);
}

function asciiBytes(value: string) {
  return new Uint8Array(Array.from(value).map((character) => character.charCodeAt(0)));
}

function isoBaseMediaBytes(brand: string) {
  return new Uint8Array([
    0x00,
    0x00,
    0x00,
    0x18,
    0x66,
    0x74,
    0x79,
    0x70,
    ...Array.from(brand).map((character) => character.charCodeAt(0)),
    0x00,
    0x00,
    0x00,
    0x00,
    ...Array.from(brand).map((character) => character.charCodeAt(0)),
  ]);
}

function fileFromBytes(name: string, type: string, content: Uint8Array) {
  const buffer = content.buffer.slice(
    content.byteOffset,
    content.byteOffset + content.byteLength,
  ) as ArrayBuffer;
  const file = new File([buffer], name, { type });

  Object.defineProperty(file, "arrayBuffer", {
    configurable: true,
    value: async () => buffer,
  });
  Object.defineProperty(file, "slice", {
    configurable: true,
    value: (start = 0, end = content.byteLength) => ({
      arrayBuffer: async () => buffer.slice(start, end),
    }),
  });

  return file;
}

function mockCreateImageBitmap() {
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: vi.fn().mockResolvedValue(createBitmapMock()),
  });
}

function createBitmapMock() {
  return {
    width: 800,
    height: 600,
    close: vi.fn(),
  } as unknown as ImageBitmap;
}

function mockCanvasEncoding(outputType: string, size: number) {
  const createElement = document.createElement.bind(document);

  vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
    if (tagName !== "canvas") {
      return createElement(tagName);
    }

    return {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({
        drawImage: vi.fn(),
        fillRect: vi.fn(),
        fillStyle: "",
      })),
      toBlob: vi.fn((callback: BlobCallback, type: string) => {
        callback(new Blob([new Uint8Array(size)], { type: type || outputType }));
      }),
    } as unknown as HTMLCanvasElement;
  });
}

function restoreUrlMethod(
  method: "createObjectURL" | "revokeObjectURL",
  original: typeof URL.createObjectURL | typeof URL.revokeObjectURL,
) {
  if (original) {
    Object.defineProperty(URL, method, {
      configurable: true,
      value: original,
    });
  } else {
    Reflect.deleteProperty(URL, method);
  }
}
