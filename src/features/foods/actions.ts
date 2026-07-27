"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  buildFoodImagePath,
  buildFoodThumbnailPath,
  foodImagesBucket,
  removeFoodImageVariants,
  validatePreparedFoodImageSignature,
} from "@/lib/storage/food-images";
import {
  foodFormSchema,
  validateOptionalFoodImage,
  validateOptionalFoodThumbnail,
} from "@/features/foods/schemas";
import {
  duplicateFoodNameMessage,
  normalizeFoodNameForDuplicate,
} from "@/features/foods/validation";
import type { FoodActionState, FoodMutationState } from "@/features/foods/types";

type ServerSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;
type FoodImageUploadOperation = {
  operationId: string;
  action: "create" | "update";
};
type FoodImageUploadStage =
  | "authentication"
  | "validation"
  | "original-upload"
  | "thumbnail-upload"
  | "database-write"
  | "cleanup";
type FoodImageUploadLogDetails = {
  authenticatedUserPresent: boolean;
  fileType?: string;
  originalByteSize?: number;
  thumbnailByteSize?: number;
  supabaseError?: SafeSupabaseError;
};
type SafeSupabaseError = {
  code?: string;
  status?: string | number;
  name?: string;
};

export async function createFoodAction(
  _previousState: FoodMutationState,
  formData: FormData,
): Promise<FoodMutationState> {
  const operation = createFoodImageUploadOperation("create");
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    logFoodImageUpload(operation, "authentication", {
      authenticatedUserPresent: false,
    });
    return mutationError("Session expired; sign in and try again.");
  }

  const parsed = foodFormSchema.safeParse(Object.fromEntries(formData.entries()));
  const imageValidation = validateOptionalFoodImage(formData.get("image"));
  const thumbnailValidation = validateOptionalFoodThumbnail(formData.get("thumbnail"));

  if (!parsed.success || !imageValidation.ok || !thumbnailValidation.ok) {
    logFoodImageUpload(operation, "validation", {
      authenticatedUserPresent: true,
      fileType: getValidatedFileType(imageValidation),
      originalByteSize: getValidatedFileSize(imageValidation),
      thumbnailByteSize: getValidatedFileSize(thumbnailValidation),
    });
    return validationError(
      undefined,
      !imageValidation.ok
        ? imageValidation.error
        : !thumbnailValidation.ok
          ? thumbnailValidation.error
          : undefined,
    );
  }

  const imageSignatureValidation = imageValidation.file
    ? await validatePreparedFoodImageSignature(
        imageValidation.file,
        "Image could not be prepared on this device. Please choose another image.",
      )
    : { ok: true as const };
  const thumbnailSignatureValidation = thumbnailValidation.file
    ? await validatePreparedFoodImageSignature(
        thumbnailValidation.file,
        "Image thumbnail could not be prepared. Please choose another image.",
      )
    : { ok: true as const };

  if (!imageSignatureValidation.ok || !thumbnailSignatureValidation.ok) {
    logFoodImageUpload(operation, "validation", {
      authenticatedUserPresent: true,
      fileType: imageValidation.file?.type,
      originalByteSize: imageValidation.file?.size,
      thumbnailByteSize: thumbnailValidation.file?.size,
    });
    return validationError(
      undefined,
      !imageSignatureValidation.ok
        ? imageSignatureValidation.error
        : !thumbnailSignatureValidation.ok
          ? thumbnailSignatureValidation.error
          : undefined,
    );
  }

  const duplicateCheck = await hasDuplicateActiveFoodName(
    supabase,
    user.id,
    parsed.data.name,
  );

  if (!duplicateCheck.ok) {
    return mutationError("Food data could not be saved. Please try again.");
  }

  if (duplicateCheck.isDuplicate) {
    return duplicateFoodNameError();
  }

  let imagePath: string | null = null;
  let thumbnailPath: string | null = null;

  if (imageValidation.file) {
    if (!thumbnailValidation.file) {
      return mutationError("Image thumbnail could not be prepared. Please choose another image.");
    }

    imagePath = buildFoodImagePath(user.id, imageValidation.file.type);
    thumbnailPath = buildFoodThumbnailPath(imagePath, thumbnailValidation.file.type);
    const { error: uploadError } = await supabase.storage
      .from(foodImagesBucket)
      .upload(imagePath, imageValidation.file, {
        cacheControl: "3600",
        contentType: imageValidation.file.type,
        upsert: false,
      });

    if (uploadError) {
      logFoodImageUpload(operation, "original-upload", {
        authenticatedUserPresent: true,
        fileType: imageValidation.file.type,
        originalByteSize: imageValidation.file.size,
        supabaseError: getSafeSupabaseError(uploadError),
      });
      return mutationError("Original image upload failed. Please try again.");
    }

    const { error: thumbnailUploadError } = await supabase.storage
      .from(foodImagesBucket)
      .upload(thumbnailPath, thumbnailValidation.file, {
        cacheControl: "31536000",
        contentType: thumbnailValidation.file.type,
        upsert: false,
      });

    if (thumbnailUploadError) {
      logFoodImageUpload(operation, "thumbnail-upload", {
        authenticatedUserPresent: true,
        fileType: thumbnailValidation.file.type,
        originalByteSize: imageValidation.file.size,
        thumbnailByteSize: thumbnailValidation.file.size,
        supabaseError: getSafeSupabaseError(thumbnailUploadError),
      });
      await cleanupFoodImageVariants(supabase, [imagePath], operation);
      return mutationError("Thumbnail upload failed. Please try again.");
    }
  }

  const { error } = await supabase.from("foods").insert({
    user_id: user.id,
    name: parsed.data.name,
    image_path: imagePath,
    thumbnail_path: thumbnailPath,
    calories_per_100g: parsed.data.caloriesPer100g,
    protein_per_100g: parsed.data.proteinPer100g,
    carbohydrates_per_100g: parsed.data.carbohydratesPer100g,
    fat_per_100g: parsed.data.fatPer100g,
    notes: parsed.data.notes || null,
    is_favorite: parsed.data.isFavorite,
  });

  if (error) {
    logFoodImageUpload(operation, "database-write", {
      authenticatedUserPresent: true,
      fileType: imageValidation.file?.type,
      originalByteSize: imageValidation.file?.size,
      thumbnailByteSize: thumbnailValidation.file?.size,
      supabaseError: getSafeSupabaseError(error),
    });
    await cleanupFoodImageVariants(supabase, [imagePath, thumbnailPath], operation);

    if (isDuplicateFoodNameError(error)) {
      return duplicateFoodNameError();
    }

    return mutationError("Food data could not be saved. Please try again.");
  }

  revalidatePath("/foods");
  revalidatePath("/today");
  redirect("/foods?created=1");
}

export async function updateFoodAction(
  foodId: string,
  _previousState: FoodMutationState,
  formData: FormData,
): Promise<FoodMutationState> {
  const operation = createFoodImageUploadOperation("update");
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    logFoodImageUpload(operation, "authentication", {
      authenticatedUserPresent: false,
    });
    return mutationError("Session expired; sign in and try again.");
  }

  const parsed = foodFormSchema.safeParse(Object.fromEntries(formData.entries()));
  const imageValidation = validateOptionalFoodImage(formData.get("image"));
  const thumbnailValidation = validateOptionalFoodThumbnail(formData.get("thumbnail"));

  if (!parsed.success || !imageValidation.ok || !thumbnailValidation.ok) {
    logFoodImageUpload(operation, "validation", {
      authenticatedUserPresent: true,
      fileType: getValidatedFileType(imageValidation),
      originalByteSize: getValidatedFileSize(imageValidation),
      thumbnailByteSize: getValidatedFileSize(thumbnailValidation),
    });
    return validationError(
      parsed.error,
      !imageValidation.ok
        ? imageValidation.error
        : !thumbnailValidation.ok
          ? thumbnailValidation.error
          : undefined,
    );
  }

  const imageSignatureValidation = imageValidation.file
    ? await validatePreparedFoodImageSignature(
        imageValidation.file,
        "Image could not be prepared on this device. Please choose another image.",
      )
    : { ok: true as const };
  const thumbnailSignatureValidation = thumbnailValidation.file
    ? await validatePreparedFoodImageSignature(
        thumbnailValidation.file,
        "Image thumbnail could not be prepared. Please choose another image.",
      )
    : { ok: true as const };

  if (!imageSignatureValidation.ok || !thumbnailSignatureValidation.ok) {
    logFoodImageUpload(operation, "validation", {
      authenticatedUserPresent: true,
      fileType: imageValidation.file?.type,
      originalByteSize: imageValidation.file?.size,
      thumbnailByteSize: thumbnailValidation.file?.size,
    });
    return validationError(
      parsed.error,
      !imageSignatureValidation.ok
        ? imageSignatureValidation.error
        : !thumbnailSignatureValidation.ok
          ? thumbnailSignatureValidation.error
          : undefined,
    );
  }

  const { data: existingFood, error: loadError } = await supabase
    .from("foods")
    .select("id, image_path, thumbnail_path")
    .eq("id", foodId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (loadError || !existingFood) {
    return mutationError("Food was not found.");
  }

  const duplicateCheck = await hasDuplicateActiveFoodName(
    supabase,
    user.id,
    parsed.data.name,
    foodId,
  );

  if (!duplicateCheck.ok) {
    return mutationError("Food data could not be saved. Please try again.");
  }

  if (duplicateCheck.isDuplicate) {
    return duplicateFoodNameError();
  }

  let nextImagePath = existingFood.image_path;
  let nextThumbnailPath = existingFood.thumbnail_path;
  let uploadedImagePath: string | null = null;
  let uploadedThumbnailPath: string | null = null;

  if (parsed.data.imageAction === "remove") {
    nextImagePath = null;
    nextThumbnailPath = null;
  }

  if (parsed.data.imageAction === "replace" && imageValidation.file) {
    if (!thumbnailValidation.file) {
      return mutationError("Image thumbnail could not be prepared. Please choose another image.");
    }

    uploadedImagePath = buildFoodImagePath(user.id, imageValidation.file.type);
    uploadedThumbnailPath = buildFoodThumbnailPath(uploadedImagePath, thumbnailValidation.file.type);
    const { error: uploadError } = await supabase.storage
      .from(foodImagesBucket)
      .upload(uploadedImagePath, imageValidation.file, {
        cacheControl: "3600",
        contentType: imageValidation.file.type,
        upsert: false,
      });

    if (uploadError) {
      logFoodImageUpload(operation, "original-upload", {
        authenticatedUserPresent: true,
        fileType: imageValidation.file.type,
        originalByteSize: imageValidation.file.size,
        supabaseError: getSafeSupabaseError(uploadError),
      });
      return mutationError("Original image upload failed. Please try again.");
    }

    const { error: thumbnailUploadError } = await supabase.storage
      .from(foodImagesBucket)
      .upload(uploadedThumbnailPath, thumbnailValidation.file, {
        cacheControl: "31536000",
        contentType: thumbnailValidation.file.type,
        upsert: false,
      });

    if (thumbnailUploadError) {
      logFoodImageUpload(operation, "thumbnail-upload", {
        authenticatedUserPresent: true,
        fileType: thumbnailValidation.file.type,
        originalByteSize: imageValidation.file.size,
        thumbnailByteSize: thumbnailValidation.file.size,
        supabaseError: getSafeSupabaseError(thumbnailUploadError),
      });
      await cleanupFoodImageVariants(supabase, [uploadedImagePath], operation);
      return mutationError("Thumbnail upload failed. Please try again.");
    }

    nextImagePath = uploadedImagePath;
    nextThumbnailPath = uploadedThumbnailPath;
  }

  const { error } = await supabase
    .from("foods")
    .update({
      name: parsed.data.name,
      image_path: nextImagePath,
      thumbnail_path: nextThumbnailPath,
      calories_per_100g: parsed.data.caloriesPer100g,
      protein_per_100g: parsed.data.proteinPer100g,
      carbohydrates_per_100g: parsed.data.carbohydratesPer100g,
      fat_per_100g: parsed.data.fatPer100g,
      notes: parsed.data.notes || null,
      is_favorite: parsed.data.isFavorite,
    })
    .eq("id", foodId)
    .eq("user_id", user.id);

  if (error) {
    logFoodImageUpload(operation, "database-write", {
      authenticatedUserPresent: true,
      fileType: imageValidation.file?.type,
      originalByteSize: imageValidation.file?.size,
      thumbnailByteSize: thumbnailValidation.file?.size,
      supabaseError: getSafeSupabaseError(error),
    });
    await cleanupFoodImageVariants(
      supabase,
      [uploadedImagePath, uploadedThumbnailPath],
      operation,
    );

    if (isDuplicateFoodNameError(error)) {
      return duplicateFoodNameError();
    }

    return mutationError("Food data could not be saved. Please try again.");
  }

  if (
    (existingFood.image_path && existingFood.image_path !== nextImagePath) ||
    (existingFood.thumbnail_path && existingFood.thumbnail_path !== nextThumbnailPath)
  ) {
    await cleanupFoodImageVariants(
      supabase,
      [existingFood.image_path, existingFood.thumbnail_path],
      operation,
    );
  }

  revalidatePath("/foods");
  revalidatePath("/today");
  redirect("/foods?updated=1");
}

export async function toggleFavoriteFoodAction(
  foodId: string,
  nextFavorite: boolean,
  _previousState: FoodActionState,
): Promise<FoodActionState> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return foodActionError("You must be signed in to update foods.");
  }

  const { data, error } = await supabase
    .from("foods")
    .update({ is_favorite: nextFavorite })
    .eq("id", foodId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return foodActionError("The favorite status could not be updated. Please try again.");
  }

  revalidatePath("/foods");
  revalidatePath("/today");

  return {
    status: "success",
    message: "Favorite status updated.",
  };
}

export async function softDeleteFoodAction(
  foodId: string,
  _previousState: FoodActionState,
): Promise<FoodActionState> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return foodActionError("You must be signed in to delete foods.");
  }

  const { data: existingFood, error: loadError } = await supabase
    .from("foods")
    .select("id, image_path, thumbnail_path")
    .eq("id", foodId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (loadError || !existingFood) {
    return foodActionError("The food could not be deleted. Please try again.");
  }

  const { data, error } = await supabase
    .from("foods")
    .update({
      deleted_at: new Date().toISOString(),
      image_path: null,
      thumbnail_path: null,
    })
    .eq("id", foodId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return foodActionError("The food could not be deleted. Please try again.");
  }

  await removeFoodImageVariants(supabase, [
    existingFood.image_path,
    existingFood.thumbnail_path,
  ]);

  revalidatePath("/foods");
  revalidatePath("/today");

  return {
    status: "success",
    message: "Food deleted.",
  };
}

function validationError(
  error: z.ZodError | undefined,
  imageError?: string,
): FoodMutationState {
  const fieldErrors: FoodMutationState["fieldErrors"] = {};

  error?.issues.forEach((issue) => {
    const field = issue.path[0];

    if (
      typeof field === "string" &&
      (field === "name" ||
        field === "caloriesPer100g" ||
        field === "proteinPer100g" ||
        field === "carbohydratesPer100g" ||
        field === "fatPer100g" ||
        field === "notes" ||
        field === "isFavorite") &&
      !fieldErrors[field]
    ) {
      fieldErrors[field] = issue.message;
    }
  });

  if (imageError) {
    fieldErrors.image = imageError;
  }

  return {
    status: "error",
    message: "Please fix the highlighted fields.",
    fieldErrors,
  };
}

function createFoodImageUploadOperation(
  action: FoodImageUploadOperation["action"],
): FoodImageUploadOperation {
  return {
    operationId: crypto.randomUUID(),
    action,
  };
}

function logFoodImageUpload(
  operation: FoodImageUploadOperation,
  stage: FoodImageUploadStage,
  details: FoodImageUploadLogDetails,
) {
  console.warn("food-image-upload", {
    operationId: operation.operationId,
    action: operation.action,
    stage,
    authenticatedUserPresent: details.authenticatedUserPresent,
    fileType: details.fileType,
    originalByteSize: details.originalByteSize,
    thumbnailByteSize: details.thumbnailByteSize,
    supabaseError: details.supabaseError,
  });
}

async function cleanupFoodImageVariants(
  supabase: ServerSupabaseClient,
  paths: Array<string | null | undefined>,
  operation: FoodImageUploadOperation,
) {
  try {
    const result = await removeFoodImageVariants(supabase, paths);

    if (result?.error) {
      logFoodImageUpload(operation, "cleanup", {
        authenticatedUserPresent: true,
        supabaseError: getSafeSupabaseError(result.error),
      });
    }
  } catch (error) {
    logFoodImageUpload(operation, "cleanup", {
      authenticatedUserPresent: true,
      supabaseError: getSafeSupabaseError(error),
    });
  }
}

function getValidatedFile(
  result:
    | { ok: true; file: { type: string; size: number } | null }
    | { ok: false; error: string },
) {
  return result.ok ? result.file : null;
}

function getValidatedFileType(
  result:
    | { ok: true; file: { type: string; size: number } | null }
    | { ok: false; error: string },
) {
  return getValidatedFile(result)?.type;
}

function getValidatedFileSize(
  result:
    | { ok: true; file: { type: string; size: number } | null }
    | { ok: false; error: string },
) {
  return getValidatedFile(result)?.size;
}

async function hasDuplicateActiveFoodName(
  supabase: ServerSupabaseClient,
  userId: string,
  name: string,
  ignoredFoodId?: string,
) {
  const { data, error } = await supabase
    .from("foods")
    .select("id, name")
    .eq("user_id", userId)
    .is("deleted_at", null);

  if (error) {
    return { ok: false as const };
  }

  const normalizedName = normalizeFoodNameForDuplicate(name);

  return {
    ok: true as const,
    isDuplicate: (data ?? []).some(
      (food) =>
        food.id !== ignoredFoodId &&
        normalizeFoodNameForDuplicate(food.name) === normalizedName,
    ),
  };
}

function duplicateFoodNameError(): FoodMutationState {
  return {
    status: "error",
    message: "Please fix the highlighted fields.",
    fieldErrors: {
      name: duplicateFoodNameMessage,
    },
  };
}

function mutationError(message: string): FoodMutationState {
  return {
    status: "error",
    message,
    fieldErrors: {},
  };
}

function foodActionError(message: string): FoodActionState {
  return {
    status: "error",
    message,
  };
}

function isDuplicateFoodNameError(error: { code?: string }) {
  return error.code === "23505";
}

function getSafeSupabaseError(error: unknown): SafeSupabaseError | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }

  const record = error as Record<string, unknown>;
  const safeError: SafeSupabaseError = {};

  if (typeof record.code === "string") {
    safeError.code = record.code;
  }

  if (typeof record.status === "string" || typeof record.status === "number") {
    safeError.status = record.status;
  } else if (typeof record.statusCode === "string" || typeof record.statusCode === "number") {
    safeError.status = record.statusCode;
  }

  if (typeof record.name === "string") {
    safeError.name = record.name;
  }

  return Object.keys(safeError).length > 0 ? safeError : undefined;
}
