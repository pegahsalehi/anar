import {
  allowedFoodImageTypes,
  detectFoodImageFormat,
  maxFoodImageSizeBytes,
  maxFoodThumbnailSizeBytes,
  type DetectedFoodImageFormat,
} from "@/lib/storage/food-images";

export { detectFoodImageFormat } from "@/lib/storage/food-images";
export type { DetectedFoodImageFormat } from "@/lib/storage/food-images";

export const maxFoodImageDimension = 1600;
export const foodThumbnailDimension = 256;
export const acceptedFoodImageInputTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
  ".heic",
  ".heif",
] as const;

const qualitySteps = [0.86, 0.78, 0.7, 0.62, 0.54, 0.46, 0.38, 0.3];
const thumbnailQualitySteps = [0.78, 0.7, 0.62, 0.54, 0.46];
const scaleSteps = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4];
const thumbnailScaleSteps = [1, 0.85, 0.7, 0.55];
const signatureByteCount = 64;

const uploadTypeByFormat = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;

const extensionByUploadType = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

const unsupportedFormatMessage = "Use a JPEG, PNG, WebP, or AVIF image.";
const invalidImageMessage =
  "This file is not a valid image or is corrupted. Please choose another file.";
const decodeImageMessage = "This image could not be decoded. Please choose another image.";
const avifDecodeMessage =
  "This AVIF image cannot be processed by this browser. Please save it as JPEG, PNG, or WebP and try again.";
const heicUnsupportedMessage =
  "This HEIC/HEIF image cannot be processed by this browser. If possible, choose a JPEG version or convert it to JPEG, PNG, or WebP and try again.";
const canvasUnavailableMessage = "Image processing is not available in this browser.";

type PreparedFoodImageResult =
  | {
      ok: true;
      original: File;
      thumbnail: File;
      wasCompressed: boolean;
      metrics: {
        originalBytes: number;
        thumbnailBytes: number;
        sourceWidth: number;
        sourceHeight: number;
        outputWidth: number;
        outputHeight: number;
        encodeAttempts: number;
      };
    }
  | { ok: false; error: string };

export type FoodImagePreparationStage = "reading" | "decoding" | "resizing" | "thumbnail";

type PrepareFoodImageOptions = {
  signal?: AbortSignal;
  onStageChange?: (stage: FoodImagePreparationStage) => void;
};

export type FoodImageFileInspection = {
  declaredType: string;
  extension: string | null;
  detectedFormat: DetectedFoodImageFormat;
  normalizedType: (typeof allowedFoodImageTypes)[number] | null;
  requiresTranscoding: boolean;
  uploadNative: boolean;
};

type Dimensions = {
  width: number;
  height: number;
};

type DecodedImage = {
  width: number;
  height: number;
  source: CanvasImageSource;
  close: () => void;
};

export async function prepareFoodImageForUpload(
  file: File,
  options: PrepareFoodImageOptions = {},
): Promise<PreparedFoodImageResult> {
  if (file.size === 0) {
    return { ok: false, error: invalidImageMessage };
  }

  reportStage(options, "reading");
  throwIfAborted(options.signal);

  const inspection = await inspectFoodImageFile(file);

  throwIfAborted(options.signal);

  if (inspection.detectedFormat === "unknown") {
    return { ok: false, error: imageLooksLikeUserSelectedImage(file) ? invalidImageMessage : unsupportedFormatMessage };
  }

  if (
    !inspection.normalizedType &&
    inspection.detectedFormat !== "avif" &&
    inspection.detectedFormat !== "heic"
  ) {
    return { ok: false, error: unsupportedFormatMessage };
  }

  let image: DecodedImage;

  try {
    reportStage(options, "decoding");
    image = await decodeImage(file, options.signal);
  } catch {
    return {
      ok: false,
      error:
        inspection.detectedFormat === "avif"
          ? avifDecodeMessage
          : inspection.detectedFormat === "heic"
            ? heicUnsupportedMessage
            : decodeImageMessage,
    };
  }

  let preparedCanvas: HTMLCanvasElement | null = null;

  try {
    throwIfAborted(options.signal);

    if (image.width <= 0 || image.height <= 0) {
      return { ok: false, error: invalidImageMessage };
    }

    const baseDimensions = getScaledImageDimensions(
      image.width,
      image.height,
      maxFoodImageDimension,
    );

    const thumbnailOutputType = (await canEncodeWebP()) ? "image/webp" : "image/jpeg";
    let preparedFile: File | null = null;
    let wasCompressed = false;
    let encodeAttempts = 0;

    if (
      inspection.uploadNative &&
      inspection.normalizedType &&
      file.type === inspection.normalizedType &&
      file.size <= maxFoodImageSizeBytes &&
      image.width <= maxFoodImageDimension &&
      image.height <= maxFoodImageDimension
    ) {
      preparedFile = file;
    } else if (
      inspection.uploadNative &&
      inspection.normalizedType &&
      file.size <= maxFoodImageSizeBytes &&
      image.width <= maxFoodImageDimension &&
      image.height <= maxFoodImageDimension
    ) {
      preparedFile = renameFoodImageFile(file, inspection.normalizedType);
    } else {
      const extension = extensionByUploadType[thumbnailOutputType];

      reportStage(options, "resizing");

      for (const scale of scaleSteps) {
        throwIfAborted(options.signal);

        const dimensions = {
          width: Math.max(1, Math.round(baseDimensions.width * scale)),
          height: Math.max(1, Math.round(baseDimensions.height * scale)),
        };
        const canvas = drawImageToCanvas(image.source, dimensions, thumbnailOutputType);
        let keepCanvasForThumbnail = false;

        try {
          for (const quality of qualitySteps) {
            throwIfAborted(options.signal);
            encodeAttempts += 1;

            const blob = await canvasToBlob(canvas, thumbnailOutputType, quality, options.signal);

            if (!blob) {
              continue;
            }

            const compressedFile = new File([blob], buildCompressedFoodImageName(file.name, extension), {
              type: blob.type || thumbnailOutputType,
              lastModified: Date.now(),
            });

            if (compressedFile.size <= maxFoodImageSizeBytes) {
              preparedFile = compressedFile;
              preparedCanvas = canvas;
              keepCanvasForThumbnail = true;
              wasCompressed = true;
              break;
            }
          }
        } finally {
          if (!keepCanvasForThumbnail) {
            releaseCanvas(canvas);
          }
        }

        if (preparedFile) {
          break;
        }
      }
    }

    if (!preparedFile) {
      return {
        ok: false,
        error:
          "Image could not be compressed below 1 MB. Please choose a smaller image.",
      };
    }

    reportStage(options, "thumbnail");

    const thumbnailFile = await createFoodThumbnailFile(
      preparedCanvas ?? image.source,
      file.name,
      thumbnailOutputType,
      options.signal,
    );

    const outputDimensions = getCanvasSourceDimensions(preparedCanvas ?? image.source);

    return {
      ok: true,
      original: preparedFile,
      thumbnail: thumbnailFile,
      wasCompressed,
      metrics: {
        originalBytes: preparedFile.size,
        thumbnailBytes: thumbnailFile.size,
        sourceWidth: image.width,
        sourceHeight: image.height,
        outputWidth: outputDimensions.width,
        outputHeight: outputDimensions.height,
        encodeAttempts,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : canvasUnavailableMessage,
    };
  } finally {
    releaseCanvas(preparedCanvas);
    image.close();
  }
}

export async function inspectFoodImageFile(file: File): Promise<FoodImageFileInspection> {
  const detectedFormat = detectFoodImageFormat(await readInitialFileBytes(file));
  const normalizedType =
    detectedFormat === "jpeg" || detectedFormat === "png" || detectedFormat === "webp"
      ? uploadTypeByFormat[detectedFormat]
      : null;

  return {
    declaredType: file.type,
    extension: getFileExtension(file.name),
    detectedFormat,
    normalizedType,
    requiresTranscoding:
      detectedFormat === "avif" ||
      detectedFormat === "heic" ||
      (Boolean(normalizedType) && file.type !== normalizedType),
    uploadNative: Boolean(normalizedType),
  };
}

export function getScaledImageDimensions(width: number, height: number, maxDimension: number) {
  if (width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }

  const scale = Math.min(1, maxDimension / Math.max(width, height));

  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

export function formatFoodImageFileSize(size: number) {
  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildCompressedFoodImageName(name: string, extension: string) {
  const basename = name.replace(/\.[^.]+$/, "").trim() || "food-image";
  return `${basename}.${extension}`;
}

export function buildFoodThumbnailImageName(name: string, extension: string) {
  const basename = name.replace(/\.[^.]+$/, "").trim() || "food-image";
  return `${basename}-thumb.${extension}`;
}

export function buildFoodImageOutputName(name: string, mimeType: (typeof allowedFoodImageTypes)[number]) {
  return buildCompressedFoodImageName(name, extensionByUploadType[mimeType]);
}

function renameFoodImageFile(file: File, mimeType: (typeof allowedFoodImageTypes)[number]) {
  return new File([file], buildFoodImageOutputName(file.name, mimeType), {
    type: mimeType,
    lastModified: file.lastModified,
  });
}

function drawImageToCanvas(
  image: CanvasImageSource,
  dimensions: Dimensions,
  outputType: string,
) {
  const canvas = document.createElement("canvas");
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Image compression is not available in this browser.");
  }

  if (outputType === "image/jpeg") {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, dimensions.width, dimensions.height);
  }

  context.drawImage(image, 0, 0, dimensions.width, dimensions.height);

  return canvas;
}

async function createFoodThumbnailFile(
  image: CanvasImageSource,
  name: string,
  outputType: "image/jpeg" | "image/webp",
  signal?: AbortSignal,
) {
  const extension = extensionByUploadType[outputType];
  const baseDimensions = getCanvasSourceDimensions(image);
  const thumbnailDimensions = getScaledImageDimensions(
    baseDimensions.width,
    baseDimensions.height,
    foodThumbnailDimension,
  );

  for (const scale of thumbnailScaleSteps) {
    throwIfAborted(signal);

    const dimensions = {
      width: Math.max(1, Math.round(thumbnailDimensions.width * scale)),
      height: Math.max(1, Math.round(thumbnailDimensions.height * scale)),
    };
    const canvas = drawImageToCanvas(image, dimensions, outputType);

    try {
      for (const quality of thumbnailQualitySteps) {
        throwIfAborted(signal);

        const blob = await canvasToBlob(canvas, outputType, quality, signal);

        if (!blob) {
          continue;
        }

        const thumbnailFile = new File(
          [blob],
          buildFoodThumbnailImageName(name, extension),
          {
            type: blob.type || outputType,
            lastModified: Date.now(),
          },
        );

        if (thumbnailFile.size <= maxFoodThumbnailSizeBytes) {
          return thumbnailFile;
        }
      }
    } finally {
      releaseCanvas(canvas);
    }
  }

  throw new Error("Image thumbnail could not be prepared. Please choose another image.");
}

function getCanvasSourceDimensions(image: CanvasImageSource) {
  if ("width" in image && "height" in image) {
    return {
      width: Number(image.width) || 1,
      height: Number(image.height) || 1,
    };
  }

  return { width: 1, height: 1 };
}

async function decodeImage(file: File, signal?: AbortSignal): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createDecodedBitmap(file, signal, { imageOrientation: "from-image" });
    } catch {
      throwIfAborted(signal);
    }

    try {
      return await createDecodedBitmap(file, signal);
    } catch {
      throwIfAborted(signal);
    }
  }

  return loadImage(file, signal);
}

async function createDecodedBitmap(
  file: File,
  signal?: AbortSignal,
  options?: ImageBitmapOptions,
): Promise<DecodedImage> {
  throwIfAborted(signal);

  const bitmap = options ? await createImageBitmap(file, options) : await createImageBitmap(file);

  if (signal?.aborted) {
    bitmap.close();
    throw new Error("Image preparation was cancelled.");
  }

  return {
    width: bitmap.width,
    height: bitmap.height,
    source: bitmap,
    close: () => bitmap.close(),
  };
}

function loadImage(file: File, signal?: AbortSignal): Promise<DecodedImage> {
  const objectUrl = URL.createObjectURL(file);

  return new Promise<DecodedImage>((resolve, reject) => {
    const image = new Image();
    let isSettled = false;

    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", handleAbort);
      URL.revokeObjectURL(objectUrl);
    };

    const settle = (callback: () => void) => {
      if (isSettled) {
        return;
      }

      isSettled = true;
      cleanup();
      callback();
    };

    const handleAbort = () => {
      settle(() => reject(new Error("Image preparation was cancelled.")));
    };

    if (signal?.aborted) {
      handleAbort();
      return;
    }

    signal?.addEventListener("abort", handleAbort, { once: true });

    image.onload = () => {
      const decodedImage = {
        width: image.naturalWidth,
        height: image.naturalHeight,
        source: image,
        close: () => {},
      };

      settle(() => resolve(decodedImage));
    };
    image.onerror = () => {
      settle(() => reject(new Error(decodeImageMessage)));
    };
    image.decoding = "async";
    image.src = objectUrl;
  });
}

async function canEncodeWebP() {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;

  try {
    const blob = await canvasToBlob(canvas, "image/webp", 0.8);
    return blob?.type === "image/webp";
  } finally {
    releaseCanvas(canvas);
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
  signal?: AbortSignal,
) {
  return new Promise<Blob | null>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Image preparation was cancelled."));
      return;
    }

    if (!canvas.toBlob) {
      resolve(null);
      return;
    }

    canvas.toBlob((blob) => {
      if (signal?.aborted) {
        reject(new Error("Image preparation was cancelled."));
        return;
      }

      resolve(blob);
    }, type, quality);
  });
}

function releaseCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) {
    return;
  }

  canvas.width = 0;
  canvas.height = 0;
}

function reportStage(options: PrepareFoodImageOptions, stage: FoodImagePreparationStage) {
  options.onStageChange?.(stage);
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new Error("Image preparation was cancelled.");
  }
}

function getFileExtension(name: string) {
  const match = /\.([^.]+)$/.exec(name.trim().toLowerCase());
  return match?.[1] ?? null;
}

function imageLooksLikeUserSelectedImage(file: File) {
  const extension = getFileExtension(file.name);

  return (
    file.type.startsWith("image/") ||
    file.type === "" ||
    file.type === "application/octet-stream" ||
    Boolean(extension && ["jpg", "jpeg", "png", "webp", "avif", "heic", "heif"].includes(extension))
  );
}

async function readInitialFileBytes(file: File) {
  const blob = file.slice(0, signatureByteCount);

  return new Uint8Array(await readBlobBytes(blob)).slice(0, signatureByteCount);
}

function readBlobBytes(blob: Blob) {
  if (typeof blob.arrayBuffer === "function") {
    return blob.arrayBuffer();
  }

  if (typeof Response === "function") {
    return new Response(blob).arrayBuffer();
  }

  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
        return;
      }

      reject(new Error(invalidImageMessage));
    };
    reader.onerror = () => reject(new Error(invalidImageMessage));
    reader.readAsArrayBuffer(blob);
  });
}
