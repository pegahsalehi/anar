import { revalidatePath } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFoodAction,
  softDeleteFoodAction,
  toggleFavoriteFoodAction,
  updateFoodAction,
} from "@/features/foods/actions";
import { initialFoodActionState, initialFoodMutationState } from "@/features/foods/types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(),
}));

describe("food library actions", () => {
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
  });

  it("returns a safe favorite error and does not revalidate when Supabase rejects the write", async () => {
    mockSupabaseMutation({
      error: { message: "violates row-level security policy" },
      data: null,
    });

    const result = await toggleFavoriteFoodAction("food-1", true, initialFoodActionState);

    expect(result).toEqual({
      status: "error",
      message: "The favorite status could not be updated. Please try again.",
    });
    expect(result.message).not.toContain("row-level security");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates Foods and Today after a successful favorite update", async () => {
    mockSupabaseMutation({
      error: null,
      data: { id: "food-1" },
    });

    const result = await toggleFavoriteFoodAction("food-1", true, initialFoodActionState);

    expect(result.status).toBe("success");
    expect(revalidatePath).toHaveBeenCalledWith("/foods");
    expect(revalidatePath).toHaveBeenCalledWith("/today");
  });

  it("returns a safe delete error and does not revalidate when Supabase rejects the delete", async () => {
    mockSupabaseMutation({
      error: { message: "permission denied for table foods" },
      data: null,
    });

    const result = await softDeleteFoodAction("food-1", initialFoodActionState);

    expect(result).toEqual({
      status: "error",
      message: "The food could not be deleted. Please try again.",
    });
    expect(result.message).not.toContain("permission denied");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates Foods and Today after a successful food delete", async () => {
    mockSupabaseMutation({
      error: null,
      data: { id: "food-1" },
    });

    const result = await softDeleteFoodAction("food-1", initialFoodActionState);

    expect(result.status).toBe("success");
    expect(revalidatePath).toHaveBeenCalledWith("/foods");
    expect(revalidatePath).toHaveBeenCalledWith("/today");
  });

  it("creates a food by uploading prepared original and thumbnail before inserting paths", async () => {
    const image = imageFile("food.jpg", "image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0));
    const thumbnail = imageFile("food-thumb.webp", "image/webp", asciiBytes("RIFF0000WEBP"));
    const supabase = mockFoodWriteSupabase();

    await createFoodAction(initialFoodMutationState, validFoodFormData({ image, thumbnail }));

    expect(supabase.upload).toHaveBeenCalledTimes(2);
    expect(supabase.upload.mock.calls[0][1]).toBe(image);
    expect(supabase.upload.mock.calls[0][2]).toMatchObject({
      contentType: "image/jpeg",
      upsert: false,
    });
    expect(supabase.upload.mock.calls[1][1]).toBe(thumbnail);
    expect(supabase.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        name: "Walnuts",
        image_path: expect.stringMatching(/^user-1\/.+\.jpg$/),
        thumbnail_path: expect.stringMatching(/^user-1\/thumbs\/.+\.webp$/),
      }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/foods");
    expect(revalidatePath).toHaveBeenCalledWith("/today");
  });

  it("does not upload when authentication has expired", async () => {
    const supabase = mockFoodWriteSupabase({ user: null });

    const result = await createFoodAction(initialFoodMutationState, validFoodFormData());

    expect(result).toEqual({
      status: "error",
      message: "Session expired; sign in and try again.",
      fieldErrors: {},
    });
    expect(supabase.upload).not.toHaveBeenCalled();
    expect(supabase.insert).not.toHaveBeenCalled();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "food-image-upload",
      expect.objectContaining({
        action: "create",
        stage: "authentication",
        authenticatedUserPresent: false,
      }),
    );
  });

  it("rejects prepared image MIME and signature mismatches before upload", async () => {
    const supabase = mockFoodWriteSupabase();
    const mislabeledImage = imageFile("food.webp", "image/webp", bytes(0xff, 0xd8, 0xff, 0xe0));

    const result = await createFoodAction(
      initialFoodMutationState,
      validFoodFormData({ image: mislabeledImage }),
    );

    expect(result.fieldErrors.image).toBe(
      "Image could not be prepared on this device. Please choose another image.",
    );
    expect(supabase.upload).not.toHaveBeenCalled();
    expect(supabase.insert).not.toHaveBeenCalled();
  });

  it("returns an original-upload error without creating a food row", async () => {
    const supabase = mockFoodWriteSupabase({
      originalUploadError: { statusCode: 500, name: "StorageError" },
    });

    const result = await createFoodAction(initialFoodMutationState, validFoodFormData());

    expect(result.message).toBe("Original image upload failed. Please try again.");
    expect(supabase.upload).toHaveBeenCalledTimes(1);
    expect(supabase.insert).not.toHaveBeenCalled();
    expect(supabase.remove).not.toHaveBeenCalled();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "food-image-upload",
      expect.objectContaining({
        action: "create",
        stage: "original-upload",
        supabaseError: { status: 500, name: "StorageError" },
      }),
    );
  });

  it("removes the new original when thumbnail upload fails", async () => {
    const supabase = mockFoodWriteSupabase({
      thumbnailUploadError: { status: 503, name: "StorageError" },
    });

    const result = await createFoodAction(initialFoodMutationState, validFoodFormData());

    expect(result.message).toBe("Thumbnail upload failed. Please try again.");
    expect(supabase.upload).toHaveBeenCalledTimes(2);
    expect(supabase.insert).not.toHaveBeenCalled();
    expect(supabase.remove).toHaveBeenCalledWith([
      expect.stringMatching(/^user-1\/.+\.jpg$/),
    ]);
  });

  it("removes newly uploaded variants when the database write fails", async () => {
    const supabase = mockFoodWriteSupabase({
      insertError: { code: "42501", message: "permission denied" },
    });

    const result = await createFoodAction(initialFoodMutationState, validFoodFormData());

    expect(result.message).toBe("Food data could not be saved. Please try again.");
    expect(supabase.remove).toHaveBeenCalledWith([
      expect.stringMatching(/^user-1\/.+\.jpg$/),
      expect.stringMatching(/^user-1\/thumbs\/.+\.webp$/),
    ]);
    expect(result.message).not.toContain("permission denied");
  });

  it("does not upload prepared files when the food name is a duplicate", async () => {
    const supabase = mockFoodWriteSupabase({
      duplicateRows: [{ id: "other-food", name: "Walnuts" }],
    });

    const result = await createFoodAction(initialFoodMutationState, validFoodFormData());

    expect(result.fieldErrors.name).toBe("A food with this name already exists.");
    expect(supabase.upload).not.toHaveBeenCalled();
    expect(supabase.insert).not.toHaveBeenCalled();
  });

  it("preserves old update images until the new image and database update succeed", async () => {
    const supabase = mockFoodWriteSupabase();

    await updateFoodAction("food-1", initialFoodMutationState, validFoodFormData());

    expect(supabase.upload).toHaveBeenCalledTimes(2);
    expect(supabase.update).toHaveBeenCalledWith(
      expect.objectContaining({
        image_path: expect.stringMatching(/^user-1\/.+\.jpg$/),
        thumbnail_path: expect.stringMatching(/^user-1\/thumbs\/.+\.webp$/),
      }),
    );
    expect(supabase.remove).toHaveBeenCalledWith([
      "user-1/old-original.jpg",
      "user-1/thumbs/old-original.webp",
    ]);
  });

  it("removes only newly uploaded update variants when the database update fails", async () => {
    const supabase = mockFoodWriteSupabase({
      updateError: { code: "42501", message: "permission denied" },
    });

    const result = await updateFoodAction("food-1", initialFoodMutationState, validFoodFormData());

    expect(result.message).toBe("Food data could not be saved. Please try again.");
    expect(supabase.remove).toHaveBeenCalledWith([
      expect.stringMatching(/^user-1\/.+\.jpg$/),
      expect.stringMatching(/^user-1\/thumbs\/.+\.webp$/),
    ]);
    expect(supabase.remove).not.toHaveBeenCalledWith([
      "user-1/old-original.jpg",
      "user-1/thumbs/old-original.webp",
    ]);
  });
});

function mockSupabaseMutation(result: { data: unknown; error: unknown }) {
  const builder = createMutationBuilder(result);

  vi.mocked(createServerSupabaseClient).mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      }),
    },
    from: vi.fn(() => builder),
  } as never);
}

function createMutationBuilder(result: { data: unknown; error: unknown }) {
  const builder = {
    eq: vi.fn(() => builder),
    is: vi.fn(() => builder),
    maybeSingle: vi.fn().mockResolvedValue(result),
    select: vi.fn(() => builder),
    update: vi.fn(() => builder),
  };

  return builder;
}

function mockFoodWriteSupabase({
  user = { id: "user-1" },
  duplicateRows = [],
  originalUploadError = null,
  thumbnailUploadError = null,
  insertError = null,
  updateError = null,
  removeError = null,
}: {
  user?: { id: string } | null;
  duplicateRows?: Array<{ id: string; name: string }>;
  originalUploadError?: unknown;
  thumbnailUploadError?: unknown;
  insertError?: unknown;
  updateError?: unknown;
  removeError?: unknown;
} = {}) {
  const upload = vi
    .fn()
    .mockResolvedValueOnce({ error: originalUploadError })
    .mockResolvedValueOnce({ error: thumbnailUploadError });
  const remove = vi.fn().mockResolvedValue({ error: removeError });
  const insert = vi.fn().mockResolvedValue({ error: insertError });
  const updateWriteBuilder = createThenableBuilder({ error: updateError });
  const update = vi.fn(() => updateWriteBuilder);
  const duplicateBuilder = createThenableBuilder({
    data: duplicateRows,
    error: null,
  });
  const existingFoodBuilder = createThenableBuilder({
    data: {
      id: "food-1",
      image_path: "user-1/old-original.jpg",
      thumbnail_path: "user-1/thumbs/old-original.webp",
    },
    error: null,
  });
  const from = vi.fn(() => ({
    insert,
    select: vi.fn((columns: string) =>
      columns.includes("image_path") ? existingFoodBuilder : duplicateBuilder,
    ),
    update,
  }));
  const storageFrom = vi.fn(() => ({
    remove,
    upload,
  }));

  vi.mocked(createServerSupabaseClient).mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user },
        error: null,
      }),
    },
    from,
    storage: { from: storageFrom },
  } as never);

  return {
    from,
    insert,
    remove,
    upload,
    update,
  };
}

function createThenableBuilder<T>(result: T) {
  const builder = {
    eq: vi.fn(() => builder),
    is: vi.fn(() => builder),
    maybeSingle: vi.fn().mockResolvedValue(result),
    select: vi.fn(() => builder),
    then: (resolve: (value: T) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };

  return builder;
}

function validFoodFormData({
  image = imageFile("food.jpg", "image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0)),
  thumbnail = imageFile("food-thumb.webp", "image/webp", asciiBytes("RIFF0000WEBP")),
  imageAction = "replace",
}: {
  image?: File;
  thumbnail?: File;
  imageAction?: "keep" | "remove" | "replace";
} = {}) {
  const formData = new FormData();
  formData.set("name", "Walnuts");
  formData.set("caloriesPer100g", "654");
  formData.set("proteinPer100g", "15.2");
  formData.set("carbohydratesPer100g", "13.7");
  formData.set("fatPer100g", "65.2");
  formData.set("notes", "Shelf stable");
  formData.set("imageAction", imageAction);
  formData.set("image", image);
  formData.set("thumbnail", thumbnail);

  return formData;
}

function imageFile(name: string, type: string, content: Uint8Array) {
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

function bytes(...values: number[]) {
  return new Uint8Array(values);
}

function asciiBytes(value: string) {
  return new Uint8Array(Array.from(value).map((character) => character.charCodeAt(0)));
}
