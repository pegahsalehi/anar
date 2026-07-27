import {
  allowedFoodImageTypes,
  maxFoodImageSizeBytes,
  maxFoodThumbnailSizeBytes,
} from "@/lib/storage/food-images";

export const maxFoodImageDimension = 1600;
export const foodThumbnailDimension = 256;
export const acceptedFoodImageInputTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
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
  "HEIC images are not supported yet. Please convert this image to JPEG, PNG, or WebP and try again.";
const canvasUnavailableMessage = "Image processing is not available in this browser.";

type PreparedFoodImageResult =
  | { ok: true; file: File; thumbnailFile: File; wasCompressed: boolean }
  | { ok: false; error: string };

export type DetectedFoodImageFormat = "jpeg" | "png" | "webp" | "avif" | "heic" | "unknown";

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

export async function prepareFoodImageForUpload(file: File): Promise<PreparedFoodImageResult> {
  if (file.size === 0) {
    return { ok: false, error: invalidImageMessage };
  }

  const inspection = await inspectFoodImageFile(file);

  if (inspection.detectedFormat === "heic") {
    return { ok: false, error: heicUnsupportedMessage };
  }

  if (inspection.detectedFormat === "unknown") {
    return { ok: false, error: imageLooksLikeUserSelectedImage(file) ? invalidImageMessage : unsupportedFormatMessage };
  }

  if (!inspection.normalizedType && inspection.detectedFormat !== "avif") {
    return { ok: false, error: unsupportedFormatMessage };
  }

  let image: DecodedImage;

  try {
    image = await decodeImage(file);
  } catch {
    return {
      ok: false,
      error: inspection.detectedFormat === "avif" ? avifDecodeMessage : decodeImageMessage,
    };
  }

  try {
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

      for (const scale of scaleSteps) {
        const dimensions = {
          width: Math.max(1, Math.round(baseDimensions.width * scale)),
          height: Math.max(1, Math.round(baseDimensions.height * scale)),
        };
        const canvas = drawImageToCanvas(image.source, dimensions, thumbnailOutputType);

        for (const quality of qualitySteps) {
          const blob = await canvasToBlob(canvas, thumbnailOutputType, quality);

          if (!blob) {
            continue;
          }

          const compressedFile = new File([blob], buildCompressedFoodImageName(file.name, extension), {
            type: blob.type || thumbnailOutputType,
            lastModified: Date.now(),
          });

          if (compressedFile.size <= maxFoodImageSizeBytes) {
            preparedFile = compressedFile;
            wasCompressed = true;
            break;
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

    const thumbnailFile = await createFoodThumbnailFile(
      image.source,
      file.name,
      thumbnailOutputType,
    );

    return { ok: true, file: preparedFile, thumbnailFile, wasCompressed };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : canvasUnavailableMessage,
    };
  } finally {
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
      (Boolean(normalizedType) && file.type !== normalizedType),
    uploadNative: Boolean(normalizedType),
  };
}

export function detectFoodImageFormat(bytes: Uint8Array): DetectedFoodImageFormat {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }

  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === "RIFF" && readAscii(bytes, 8, 12) === "WEBP") {
    return "webp";
  }

  if (bytes.length >= 12 && readAscii(bytes, 4, 8) === "ftyp") {
    const brands = readIsoBaseMediaBrands(bytes);

    if (brands.some((brand) => brand === "avif" || brand === "avis")) {
      return "avif";
    }

    if (
      brands.some((brand) =>
        ["heic", "heix", "hevc", "hevx", "heif", "heis", "heim", "hevm", "mif1", "msf1"].includes(brand),
      )
    ) {
      return "heic";
    }
  }

  return "unknown";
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
) {
  const extension = extensionByUploadType[outputType];
  const baseDimensions = getCanvasSourceDimensions(image);
  const thumbnailDimensions = getScaledImageDimensions(
    baseDimensions.width,
    baseDimensions.height,
    foodThumbnailDimension,
  );

  for (const scale of thumbnailScaleSteps) {
    const dimensions = {
      width: Math.max(1, Math.round(thumbnailDimensions.width * scale)),
      height: Math.max(1, Math.round(thumbnailDimensions.height * scale)),
    };
    const canvas = drawImageToCanvas(image, dimensions, outputType);

    for (const quality of thumbnailQualitySteps) {
      const blob = await canvasToBlob(canvas, outputType, quality);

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

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });

    return {
      width: bitmap.width,
      height: bitmap.height,
      source: bitmap,
      close: () => bitmap.close(),
    };
  }

  return loadImage(file);
}

function loadImage(file: File): Promise<DecodedImage> {
  const objectUrl = URL.createObjectURL(file);

  return new Promise<DecodedImage>((resolve, reject) => {
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({
        width: image.naturalWidth,
        height: image.naturalHeight,
        source: image,
        close: () => {},
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(decodeImageMessage));
    };
    image.src = objectUrl;
  });
}

async function canEncodeWebP() {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;

  const blob = await canvasToBlob(canvas, "image/webp", 0.8);
  return blob?.type === "image/webp";
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => {
    if (!canvas.toBlob) {
      resolve(null);
      return;
    }

    canvas.toBlob(resolve, type, quality);
  });
}

function readAscii(bytes: Uint8Array, start: number, end: number) {
  return String.fromCharCode(...bytes.slice(start, end));
}

function readIsoBaseMediaBrands(bytes: Uint8Array) {
  const brands = [readAscii(bytes, 8, 12)];

  for (let index = 16; index + 4 <= bytes.length; index += 4) {
    brands.push(readAscii(bytes, index, index + 4));
  }

  return brands;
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
