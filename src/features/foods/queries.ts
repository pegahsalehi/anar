import { notFound } from "next/navigation";
import { getServerAuthContext } from "@/lib/supabase/auth";
import {
  createSignedImageUrlMap,
  getFoodDisplayImagePath,
} from "@/lib/storage/food-images";
import type {
  FoodListItem,
  FoodPageResult,
  FoodPaginationCursor,
  FoodRow,
} from "@/features/foods/types";
import type { Database } from "@/types/database";

const foodColumns =
  "id, user_id, name, image_path, thumbnail_path, calories_per_100g, protein_per_100g, carbohydrates_per_100g, fat_per_100g, notes, is_favorite, created_at, updated_at, deleted_at";
const foodPageSize = 24;
const maxFoodSearchLength = 120;
type FoodLibraryPageRow =
  Database["public"]["Functions"]["get_food_library_page"]["Returns"][number];

export async function getAuthenticatedFoods({
  cursor,
  searchTerm,
}: {
  cursor?: string;
  searchTerm?: string;
} = {}): Promise<FoodPageResult> {
  const { supabase, user } = await getServerAuthContext();

  if (!user) {
    return buildEmptyFoodPage("You must be signed in.");
  }

  const decodedCursor = decodeFoodPaginationCursor(cursor);
  const trimmedSearch = normalizeFoodSearchTerm(searchTerm);
  const { data, error } = await supabase.rpc("get_food_library_page", {
    p_cursor_created_at: decodedCursor?.createdAt ?? null,
    p_cursor_id: decodedCursor?.id ?? null,
    p_cursor_is_favorite: decodedCursor?.isFavorite ?? null,
    p_limit: foodPageSize + 1,
    p_query: trimmedSearch,
  });

  if (error) {
    return buildEmptyFoodPage("Food Library could not be loaded.");
  }

  const rows = (data ?? []).slice(0, foodPageSize);
  const hasNextPage = (data ?? []).length > foodPageSize;
  const imageUrls = await createSignedImageUrlMap(
    supabase,
    rows.map(getFoodDisplayImagePath),
  );

  return {
    foods: rows.map((food) => ({
      ...food,
      imageUrl: getSignedFoodImageUrl(food, imageUrls),
    })),
    error: null,
    hasNextPage,
    nextCursor: hasNextPage ? encodeFoodPaginationCursor(rows[rows.length - 1]) : null,
  };
}

export async function getAuthenticatedFoodForEdit(id: string) {
  const { supabase, user } = await getServerAuthContext();

  if (!user) {
    notFound();
  }

  const { data, error } = await supabase
    .from("foods")
    .select(foodColumns)
    .eq("id", id)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (error || !data) {
    notFound();
  }

  const food = data as FoodRow;
  const editImagePath = food.image_path ?? food.thumbnail_path;
  const imageUrls = await createSignedImageUrlMap(supabase, [editImagePath]);

  return {
    food,
    imageUrl: editImagePath ? imageUrls.get(editImagePath) ?? null : null,
  };
}

export function encodeFoodPaginationCursor(food: Pick<FoodRow, "created_at" | "id" | "is_favorite">) {
  const cursor: FoodPaginationCursor = {
    createdAt: food.created_at,
    id: food.id,
    isFavorite: food.is_favorite,
  };

  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeFoodPaginationCursor(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as unknown;

    if (!isFoodPaginationCursor(decoded)) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}

function getSignedFoodImageUrl(
  food: Pick<FoodLibraryPageRow, "image_path" | "thumbnail_path">,
  imageUrls: Map<string, string>,
) {
  const displayPath = getFoodDisplayImagePath(food);

  return displayPath ? imageUrls.get(displayPath) ?? null : null;
}

function normalizeFoodSearchTerm(value: string | null | undefined) {
  return value?.trim().slice(0, maxFoodSearchLength) ?? "";
}

function isFoodPaginationCursor(value: unknown): value is FoodPaginationCursor {
  if (!value || typeof value !== "object") {
    return false;
  }

  const cursor = value as Partial<FoodPaginationCursor>;

  return (
    typeof cursor.isFavorite === "boolean" &&
    typeof cursor.createdAt === "string" &&
    typeof cursor.id === "string"
  );
}

function buildEmptyFoodPage(error: string): FoodPageResult {
  return {
    foods: [],
    error,
    hasNextPage: false,
    nextCursor: null,
  };
}
