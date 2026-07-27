"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  buildFoodImagePath,
  buildFoodThumbnailPath,
  foodImagesBucket,
  removeFoodImage,
  removeFoodImageVariants,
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

export async function createFoodAction(
  _previousState: FoodMutationState,
  formData: FormData,
): Promise<FoodMutationState> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return mutationError("You must be signed in to create foods.");
  }

  const parsed = foodFormSchema.safeParse(Object.fromEntries(formData.entries()));
  const imageValidation = validateOptionalFoodImage(formData.get("image"));
  const thumbnailValidation = validateOptionalFoodThumbnail(formData.get("thumbnail"));

  if (!parsed.success || !imageValidation.ok || !thumbnailValidation.ok) {
    return validationError(
      parsed.error,
      !imageValidation.ok
        ? imageValidation.error
        : !thumbnailValidation.ok
          ? thumbnailValidation.error
          : undefined,
    );
  }

  const duplicateCheck = await hasDuplicateActiveFoodName(
    supabase,
    user.id,
    parsed.data.name,
  );

  if (!duplicateCheck.ok) {
    return mutationError("Food could not be saved. Please try again.");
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
      return mutationError("Image upload failed. Please try again.");
    }

    const { error: thumbnailUploadError } = await supabase.storage
      .from(foodImagesBucket)
      .upload(thumbnailPath, thumbnailValidation.file, {
        cacheControl: "31536000",
        contentType: thumbnailValidation.file.type,
        upsert: false,
      });

    if (thumbnailUploadError) {
      await removeFoodImage(supabase, imagePath);
      return mutationError("Image upload failed. Please try again.");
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
    await removeFoodImageVariants(supabase, [imagePath, thumbnailPath]);

    if (isDuplicateFoodNameError(error)) {
      return duplicateFoodNameError();
    }

    return mutationError("Food could not be saved. Please try again.");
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
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return mutationError("You must be signed in to update foods.");
  }

  const parsed = foodFormSchema.safeParse(Object.fromEntries(formData.entries()));
  const imageValidation = validateOptionalFoodImage(formData.get("image"));
  const thumbnailValidation = validateOptionalFoodThumbnail(formData.get("thumbnail"));

  if (!parsed.success || !imageValidation.ok || !thumbnailValidation.ok) {
    return validationError(
      parsed.error,
      !imageValidation.ok
        ? imageValidation.error
        : !thumbnailValidation.ok
          ? thumbnailValidation.error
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
    return mutationError("Food could not be updated. Please try again.");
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
      return mutationError("Image upload failed. Please try again.");
    }

    const { error: thumbnailUploadError } = await supabase.storage
      .from(foodImagesBucket)
      .upload(uploadedThumbnailPath, thumbnailValidation.file, {
        cacheControl: "31536000",
        contentType: thumbnailValidation.file.type,
        upsert: false,
      });

    if (thumbnailUploadError) {
      await removeFoodImage(supabase, uploadedImagePath);
      return mutationError("Image upload failed. Please try again.");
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
    await removeFoodImageVariants(supabase, [uploadedImagePath, uploadedThumbnailPath]);

    if (isDuplicateFoodNameError(error)) {
      return duplicateFoodNameError();
    }

    return mutationError("Food could not be updated. Please try again.");
  }

  if (
    (existingFood.image_path && existingFood.image_path !== nextImagePath) ||
    (existingFood.thumbnail_path && existingFood.thumbnail_path !== nextThumbnailPath)
  ) {
    await removeFoodImageVariants(supabase, [
      existingFood.image_path,
      existingFood.thumbnail_path,
    ]);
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
