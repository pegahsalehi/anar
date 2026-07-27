"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { buildFoodLogInsertPayload } from "@/features/today/logging";
import { logFoodSchema, updateFoodLogSchema } from "@/features/today/schemas";
import type {
  FoodLogActionState,
  LogFoodMutationState,
  LogFoodOptionsResult,
} from "@/features/today/types";
import { getLocalISODate } from "@/lib/dates";
import {
  createSignedImageUrlMap,
  getFoodDisplayImagePath,
} from "@/lib/storage/food-images";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type LogFoodOptionRow =
  Database["public"]["Functions"]["search_log_food_options"]["Returns"][number];

const logFoodOptionsLimit = 20;
const maxLogFoodSearchLength = 120;

export async function addFoodLogAction(
  _previousState: LogFoodMutationState,
  formData: FormData,
): Promise<LogFoodMutationState> {
  const parsed = logFoodSchema.safeParse(Object.fromEntries(formData.entries()));

  if (!parsed.success) {
    return validationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return mutationError("You must be signed in to log food.");
  }

  const { data: food, error: foodError } = await supabase
    .from("foods")
    .select(
      "id, name, image_path, thumbnail_path, calories_per_100g, protein_per_100g, carbohydrates_per_100g, fat_per_100g",
    )
    .eq("id", parsed.data.foodId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (foodError || !food) {
    return mutationError("Food was not found in your library.");
  }

  const timezone = await getUserTimezone(supabase, user.id);
  const loggedAt = new Date().toISOString();
  const payload = buildFoodLogInsertPayload({
    userId: user.id,
    food,
    consumedGrams: parsed.data.grams,
    loggedAt,
    localLogDate: getLocalISODate(new Date(loggedAt), timezone),
  });

  const { error } = await supabase.from("food_logs").insert(payload);

  if (error) {
    return mutationError("Food could not be logged. Please try again.");
  }

  revalidatePath("/today");
  revalidatePath("/history");

  return {
    status: "success",
    message: "Food logged.",
    fieldErrors: {},
  };
}

export async function getLogFoodOptionsAction(
  searchTerm = "",
): Promise<LogFoodOptionsResult> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      foods: [],
      error: "Saved foods could not be loaded. Please try again.",
    };
  }

  const { data, error } = await supabase.rpc("search_log_food_options", {
    p_limit: logFoodOptionsLimit,
    p_query: searchTerm.trim().slice(0, maxLogFoodSearchLength),
  });

  if (error || !data) {
    return {
      foods: [],
      error: "Saved foods could not be loaded. Please try again.",
    };
  }

  const rows = (data ?? []) as LogFoodOptionRow[];
  const imageUrls = await createSignedImageUrlMap(
    supabase,
    rows.map(getFoodDisplayImagePath),
  );

  return {
    foods: rows.map((food) => ({
      id: food.id,
      name: food.name,
      imageUrl: getSignedLogFoodOptionImageUrl(food, imageUrls),
      is_favorite: food.is_favorite,
      calories_per_100g: food.calories_per_100g,
      protein_per_100g: food.protein_per_100g,
      carbohydrates_per_100g: food.carbohydrates_per_100g,
      fat_per_100g: food.fat_per_100g,
    })),
    error: null,
  };
}

export async function updateFoodLogGramsAction(
  logId: string,
  _previousState: FoodLogActionState,
  formData: FormData,
): Promise<FoodLogActionState> {
  const parsed = updateFoodLogSchema.safeParse(Object.fromEntries(formData.entries()));

  if (!parsed.success) {
    return foodLogActionError("The food log could not be updated. Please try again.");
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return foodLogActionError("You must be signed in to update food logs.");
  }

  const { data, error } = await supabase
    .from("food_logs")
    .update({ consumed_grams: parsed.data.grams })
    .eq("id", logId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return foodLogActionError("The food log could not be updated. Please try again.");
  }

  revalidatePath("/today");
  revalidatePath("/history");

  return {
    status: "success",
    message: "Food log updated.",
  };
}

export async function deleteFoodLogAction(
  logId: string,
  _previousState: FoodLogActionState,
): Promise<FoodLogActionState> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return foodLogActionError("You must be signed in to delete food logs.");
  }

  const { data, error } = await supabase
    .from("food_logs")
    .delete()
    .eq("id", logId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return foodLogActionError("The food log could not be deleted. Please try again.");
  }

  revalidatePath("/today");
  revalidatePath("/history");

  return {
    status: "success",
    message: "Food log deleted.",
  };
}

async function getUserTimezone(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  userId: string,
) {
  const { data } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .maybeSingle();

  return data?.timezone ?? "UTC";
}

function validationError(error: z.ZodError): LogFoodMutationState {
  const fieldErrors: LogFoodMutationState["fieldErrors"] = {};

  error.issues.forEach((issue) => {
    const field = issue.path[0];
    if ((field === "foodId" || field === "grams") && !fieldErrors[field]) {
      fieldErrors[field] = issue.message;
    }
  });

  return {
    status: "error",
    message: "Please fix the highlighted fields.",
    fieldErrors,
  };
}

function mutationError(message: string): LogFoodMutationState {
  return {
    status: "error",
    message,
    fieldErrors: {},
  };
}

function foodLogActionError(message: string): FoodLogActionState {
  return {
    status: "error",
    message,
  };
}

function getSignedLogFoodOptionImageUrl(
  food: LogFoodOptionRow,
  imageUrls: Map<string, string>,
) {
  const imagePath = getFoodDisplayImagePath(food);

  return imagePath ? imageUrls.get(imagePath) ?? null : null;
}
