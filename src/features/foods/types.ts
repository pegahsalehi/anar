import type { Database } from "@/types/database";

export type FoodRow = Database["public"]["Tables"]["foods"]["Row"];

export type FoodListItem = FoodRow & {
  imageUrl: string | null;
};

export type FoodPaginationCursor = {
  isFavorite: boolean;
  createdAt: string;
  id: string;
};

export type FoodPageResult = {
  foods: FoodListItem[];
  error: string | null;
  nextCursor: string | null;
  hasNextPage: boolean;
};

export type FoodFormValues = {
  name: string;
  caloriesPer100g: string;
  proteinPer100g: string;
  carbohydratesPer100g: string;
  fatPer100g: string;
  notes: string;
  isFavorite: boolean;
};

export type FoodMutationState = {
  status: "idle" | "error";
  message: string | null;
  fieldErrors: Partial<Record<keyof FoodFormValues | "image", string>>;
};

export type FoodActionState = {
  status: "idle" | "error" | "success";
  message: string | null;
};

export const initialFoodMutationState: FoodMutationState = {
  status: "idle",
  message: null,
  fieldErrors: {},
};

export const initialFoodActionState: FoodActionState = {
  status: "idle",
  message: null,
};
