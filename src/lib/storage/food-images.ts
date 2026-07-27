import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_FOOD_IMAGE_SRC } from "@/lib/food-image";
import type { Database } from "@/types/database";

export const foodImagesBucket = "food-images";
export const maxFoodImageSizeBytes = 1024 * 1024;
export const maxFoodThumbnailSizeBytes = 256 * 1024;
export const allowedFoodImageTypes = ["image/jpeg", "image/png", "image/webp"] as const;
const signatureByteCount = 64;

export type FoodImageFile = Blob & {
  name: string;
  size: number;
  type: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
};

export type DetectedFoodImageFormat = "jpeg" | "png" | "webp" | "avif" | "heic" | "unknown";

export type FoodImageValidationResult =
  | { ok: true; file: FoodImageFile }
  | { ok: false; error: string };

const extensionByType: Record<(typeof allowedFoodImageTypes)[number], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const typeByDetectedFormat: Partial<
  Record<DetectedFoodImageFormat, (typeof allowedFoodImageTypes)[number]>
> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export function validateFoodImage(file: FoodImageFile | null): FoodImageValidationResult {
  if (!file || file.size === 0) {
    return { ok: false, error: "Choose an image file." };
  }

  if (!allowedFoodImageTypes.includes(file.type as (typeof allowedFoodImageTypes)[number])) {
    return { ok: false, error: "Use a JPEG, PNG, or WebP image." };
  }

  if (file.size > maxFoodImageSizeBytes) {
    return { ok: false, error: "Images must be 1 MB or smaller." };
  }

  return { ok: true, file };
}

export async function validatePreparedFoodImageSignature(
  file: FoodImageFile,
  error: string,
) {
  const detectedType = typeByDetectedFormat[
    detectFoodImageFormat(await readInitialFoodImageBytes(file))
  ];

  if (!detectedType || detectedType !== file.type) {
    return { ok: false as const, error };
  }

  return { ok: true as const, detectedType };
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

export function buildFoodImagePath(userId: string, mimeType: string) {
  const extension = extensionByType[mimeType as (typeof allowedFoodImageTypes)[number]] ?? "webp";
  return `${userId}/${crypto.randomUUID()}.${extension}`;
}

export function buildFoodThumbnailPath(imagePath: string, mimeType: string) {
  const extension = extensionByType[mimeType as (typeof allowedFoodImageTypes)[number]] ?? "webp";
  const separatorIndex = imagePath.lastIndexOf("/");
  const directory = separatorIndex >= 0 ? imagePath.slice(0, separatorIndex) : "";
  const filename = separatorIndex >= 0 ? imagePath.slice(separatorIndex + 1) : imagePath;
  const basename = filename.replace(/\.[^.]+$/, "") || crypto.randomUUID();

  return directory ? `${directory}/thumbs/${basename}.${extension}` : `thumbs/${basename}.${extension}`;
}

export function getFoodDisplayImagePath({
  image_path,
  thumbnail_path,
}: {
  image_path: string | null | undefined;
  thumbnail_path?: string | null | undefined;
}) {
  return thumbnail_path ?? image_path ?? null;
}

export async function createSignedImageUrlMap(
  supabase: SupabaseClient<Database>,
  paths: Array<string | null | undefined>,
) {
  const uniquePaths = Array.from(
    new Set(
      paths.filter(
        (path): path is string => Boolean(path) && path !== DEFAULT_FOOD_IMAGE_SRC,
      ),
    ),
  );

  if (uniquePaths.length === 0) {
    return new Map<string, string>();
  }

  const { data, error } = await supabase.storage
    .from(foodImagesBucket)
    .createSignedUrls(uniquePaths, 60 * 60);

  if (error || !data) {
    return new Map<string, string>();
  }

  return new Map(
    data
      .filter((item) => item.path && item.signedUrl)
      .map((item) => [item.path as string, item.signedUrl as string]),
  );
}

export async function removeFoodImage(
  supabase: SupabaseClient<Database>,
  path: string | null | undefined,
) {
  if (!path || path === DEFAULT_FOOD_IMAGE_SRC) {
    return;
  }

  return supabase.storage.from(foodImagesBucket).remove([path]);
}

export async function removeFoodImageVariants(
  supabase: SupabaseClient<Database>,
  paths: Array<string | null | undefined>,
) {
  const removablePaths = Array.from(
    new Set(
      paths.filter(
        (path): path is string => Boolean(path) && path !== DEFAULT_FOOD_IMAGE_SRC,
      ),
    ),
  );

  if (removablePaths.length === 0) {
    return;
  }

  return supabase.storage.from(foodImagesBucket).remove(removablePaths);
}

async function readInitialFoodImageBytes(file: FoodImageFile) {
  const blob = file.slice(0, signatureByteCount);

  return new Uint8Array(await blob.arrayBuffer()).slice(0, signatureByteCount);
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
