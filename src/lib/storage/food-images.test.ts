import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFoodImagePath,
  buildFoodThumbnailPath,
  createSignedImageUrlMap,
  foodImagesBucket,
  getFoodDisplayImagePath,
  maxFoodImageSizeBytes,
  maxFoodThumbnailSizeBytes,
  removeFoodImage,
  removeFoodImageVariants,
  validatePreparedFoodImageSignature,
  validateFoodImage,
  type FoodImageFile,
} from "@/lib/storage/food-images";
import { DEFAULT_FOOD_IMAGE_SRC } from "@/lib/food-image";

describe("food image storage helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stores images under the authenticated user's folder", () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue(
      "00000000-0000-4000-8000-000000000000",
    );

    expect(buildFoodImagePath("user-123", "image/png")).toBe(
      "user-123/00000000-0000-4000-8000-000000000000.png",
    );
  });

  it("stores thumbnails under a private user thumbnail folder", () => {
    expect(buildFoodThumbnailPath("user-123/food-original.jpg", "image/webp")).toBe(
      "user-123/thumbs/food-original.webp",
    );
  });

  it("prefers thumbnail paths for display while falling back for legacy images", () => {
    expect(
      getFoodDisplayImagePath({
        image_path: "user-123/original.webp",
        thumbnail_path: "user-123/thumbs/original.webp",
      }),
    ).toBe("user-123/thumbs/original.webp");
    expect(
      getFoodDisplayImagePath({
        image_path: "user-123/original.webp",
        thumbnail_path: null,
      }),
    ).toBe("user-123/original.webp");
  });

  it("validates allowed type and size", () => {
    const file = createImageFile({ name: "food.jpg", type: "image/jpeg" });

    expect(validateFoodImage(file)).toEqual({ ok: true, file });
  });

  it("rejects oversized files", () => {
    const file = createImageFile({
      name: "food.png",
      type: "image/png",
      size: maxFoodImageSizeBytes + 1,
    });

    expect(validateFoodImage(file)).toEqual({
      ok: false,
      error: "Images must be 1 MB or smaller.",
    });
  });

  it("validates prepared image bytes against the declared upload type", async () => {
    await expect(
      validatePreparedFoodImageSignature(
        createImageFile({
          content: bytes(0xff, 0xd8, 0xff, 0xe0),
          name: "food.jpg",
          type: "image/jpeg",
        }),
        "bad image",
      ),
    ).resolves.toEqual({ ok: true, detectedType: "image/jpeg" });

    await expect(
      validatePreparedFoodImageSignature(
        createImageFile({
          content: bytes(0xff, 0xd8, 0xff, 0xe0),
          name: "food.webp",
          type: "image/webp",
        }),
        "bad image",
      ),
    ).resolves.toEqual({ ok: false, error: "bad image" });
  });

  it("keeps prepared original and thumbnail limits bounded for Server Actions", () => {
    expect(maxFoodImageSizeBytes).toBe(1024 * 1024);
    expect(maxFoodThumbnailSizeBytes).toBe(256 * 1024);
  });

  it("does not pass the public fallback image to signed URL creation", async () => {
    const createSignedUrls = vi.fn().mockResolvedValue({
      data: [{ path: "user-123/food.webp", signedUrl: "/signed/food.webp" }],
      error: null,
    });
    const from = vi.fn(() => ({ createSignedUrls }));
    const supabase = {
      storage: { from },
    };

    const result = await createSignedImageUrlMap(supabase as never, [
      DEFAULT_FOOD_IMAGE_SRC,
      "user-123/food.webp",
      null,
    ]);

    expect(from).toHaveBeenCalledWith(foodImagesBucket);
    expect(createSignedUrls).toHaveBeenCalledWith(["user-123/food.webp"], 60 * 60);
    expect(result.get("user-123/food.webp")).toBe("/signed/food.webp");
    expect(result.has(DEFAULT_FOOD_IMAGE_SRC)).toBe(false);
  });

  it("does not remove the public fallback image from storage", async () => {
    const remove = vi.fn();
    const from = vi.fn(() => ({ remove }));
    const supabase = {
      storage: { from },
    };

    await removeFoodImage(supabase as never, DEFAULT_FOOD_IMAGE_SRC);

    expect(from).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("removes original and thumbnail variants without duplicate storage calls", async () => {
    const remove = vi.fn();
    const from = vi.fn(() => ({ remove }));
    const supabase = {
      storage: { from },
    };

    await removeFoodImageVariants(supabase as never, [
      "user-123/original.webp",
      "user-123/thumbs/original.webp",
      "user-123/thumbs/original.webp",
      DEFAULT_FOOD_IMAGE_SRC,
    ]);

    expect(from).toHaveBeenCalledWith(foodImagesBucket);
    expect(remove).toHaveBeenCalledWith([
      "user-123/original.webp",
      "user-123/thumbs/original.webp",
    ]);
  });
});

function createImageFile({
  name,
  type,
  size = 1024,
  content,
}: {
  name: string;
  type: string;
  size?: number;
  content?: Uint8Array;
}) {
  const data = content ?? new Uint8Array(size);
  const buffer = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  ) as ArrayBuffer;

  return {
    name,
    type,
    size,
    arrayBuffer: async () => buffer,
    slice: (start = 0, end = data.byteLength) => ({
      arrayBuffer: async () => buffer.slice(start, end),
    }),
  } as unknown as FoodImageFile;
}

function bytes(...values: number[]) {
  return new Uint8Array(values);
}
