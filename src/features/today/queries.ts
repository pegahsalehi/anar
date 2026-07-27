import {
  createSignedImageUrlMap,
  getFoodDisplayImagePath,
} from "@/lib/storage/food-images";
import { getLocalISODate, parseISODate } from "@/lib/dates";
import { formatDate, formatTime } from "@/lib/format";
import { getServerAuthContext } from "@/lib/supabase/auth";
import {
  aggregateNutrition,
  calculateConsumedNutrition,
  defaultDailyGoals,
  progressFromTotals,
  resolveDailyNutritionTargetsFromGoal,
} from "@/lib/nutrition";
import {
  buildLogDayStatsFromAggregate,
  calculateLogDayStats,
} from "@/features/today/streaks";
import type {
  FoodLogRow,
  TodayDashboardData,
  TodayFoodLogItem,
  TodayFoodOption,
} from "@/features/today/types";
import type { Database } from "@/types/database";
import { isRealSupabaseRequestError } from "@/lib/supabase/errors";

const todayDataLoadError = "Today data could not be loaded. Please try again.";

type TodayFoodRow = Pick<
  Database["public"]["Tables"]["foods"]["Row"],
  | "id"
  | "name"
  | "image_path"
  | "thumbnail_path"
  | "calories_per_100g"
  | "protein_per_100g"
  | "carbohydrates_per_100g"
  | "fat_per_100g"
  | "is_favorite"
  | "created_at"
>;

type TodayLogDayStatsRow = {
  active_days: number | null;
  current_streak: number | null;
  longest_streak: number | null;
  recent_active_dates: string[] | null;
};
type TodayDashboardRpcRow = {
  goal: GoalRow | null;
  foods: TodayFoodRow[];
  logs: FoodLogRow[];
  current_streak: number | null;
  longest_streak: number | null;
  active_days: number | null;
  recent_active_dates: string[] | null;
  has_more_foods: boolean | null;
};
type GoalRow = Pick<
  Database["public"]["Tables"]["daily_goals"]["Row"],
  | "calories_target"
  | "protein_target"
  | "carbohydrates_target"
  | "fat_target"
>;

const quickFoodLimit = 8;

export async function getTodayDashboardData(): Promise<TodayDashboardData> {
  const { authError, profile, profileError, supabase, user } = await getServerAuthContext();

  const empty = buildEmptyDashboardData();

  if (authError) {
    return {
      ...empty,
      error: todayDataLoadError,
    };
  }

  if (!user) {
    return empty;
  }

  const timezone = profile?.timezone ?? "UTC";
  const timeFormat = profile?.time_format ?? "12h";
  const localDate = getLocalISODate(new Date(), timezone);

  const dashboardResult = await supabase
    .rpc("get_today_dashboard", {
      p_quick_limit: quickFoodLimit,
      p_today: localDate,
    })
    .single();
  const dashboard = mapTodayDashboardRpcRow(dashboardResult.data);
  const goal = dashboard?.goal ?? null;
  const goals = resolveDailyNutritionTargetsFromGoal(goal);

  const logs = dashboard?.logs ?? [];
  const foods = dedupeFoods(dashboard?.foods ?? []).slice(0, quickFoodLimit);
  const imageUrls = await createSignedImageUrlMap(supabase, [
    ...foods.map(getFoodDisplayImagePath),
    ...logs.map(getFoodLogDisplayImagePath),
  ]);

  const foodOptions: TodayFoodOption[] = foods.map((food) => ({
    id: food.id,
    name: food.name,
    imageUrl: getSignedFoodImageUrl(food, imageUrls),
    is_favorite: food.is_favorite,
    calories_per_100g: food.calories_per_100g,
    protein_per_100g: food.protein_per_100g,
    carbohydrates_per_100g: food.carbohydrates_per_100g,
    fat_per_100g: food.fat_per_100g,
  }));

  const mappedLogs: TodayFoodLogItem[] = logs.map((log) => {
    const consumed = calculateConsumedNutrition(
      {
        calories: log.calories_per_100g_snapshot,
        protein: log.protein_per_100g_snapshot,
        carbohydrates: log.carbohydrates_per_100g_snapshot,
        fat: log.fat_per_100g_snapshot,
      },
      log.consumed_grams,
    );

    return {
      id: log.id,
      foodId: log.food_id,
      name: log.food_name_snapshot,
      grams: log.consumed_grams,
      calories: consumed.calories,
      protein: consumed.protein,
      carbohydrates: consumed.carbohydrates,
      fat: consumed.fat,
      loggedAt: log.logged_at,
      time: formatTime(new Date(log.logged_at), timezone, timeFormat),
      imageUrl: getSignedFoodLogImageUrl(log, imageUrls),
    };
  });

  const totals = aggregateNutrition(
    mappedLogs.map((log) => ({
      calories: log.calories,
      protein: log.protein,
      carbohydrates: log.carbohydrates,
      fat: log.fat,
    })),
  );

  return {
    localDate,
    displayDate: formatDate(parseISODate(localDate)),
    timezone,
    goals,
    totals,
    progress: progressFromTotals(totals, goals),
    foodCount: foods.length + (dashboard?.has_more_foods ? 1 : 0),
    foods: foodOptions,
    quickFoods: getQuickFoods(foodOptions, mappedLogs),
    logs: mappedLogs,
    streak: buildLogDayStatsFromAggregate(
      mapTodayLogDayStats(dashboard),
      localDate,
    ),
    error:
      [
        profileError,
        dashboardResult.error,
      ].some(isRealSupabaseRequestError)
        ? todayDataLoadError
        : null,
  };
}

function buildEmptyDashboardData(): TodayDashboardData {
  const goals = defaultDailyGoals;
  const totals = { calories: 0, protein: 0, carbohydrates: 0, fat: 0 };

  return {
    localDate: "",
    displayDate: "",
    timezone: "UTC",
    goals,
    totals,
    progress: progressFromTotals(totals, goals),
    foodCount: 0,
    foods: [],
    quickFoods: [],
    logs: [],
    streak: {
      ...calculateLogDayStats([], getLocalISODate(new Date(), "UTC")),
    },
    error: null,
  };
}

function dedupeFoods(foods: TodayFoodRow[]) {
  const uniqueFoods = new Map<string, TodayFoodRow>();

  foods.forEach((food) => {
    uniqueFoods.set(food.id, food);
  });

  return Array.from(uniqueFoods.values());
}

function mapTodayLogDayStats(row: TodayLogDayStatsRow | null | undefined) {
  if (!row) {
    return null;
  }

  return {
    activeDays: row.active_days ?? 0,
    currentStreak: row.current_streak ?? 0,
    longestStreak: row.longest_streak ?? 0,
    recentActiveDates: row.recent_active_dates ?? [],
  };
}

function mapTodayDashboardRpcRow(row: unknown): TodayDashboardRpcRow | null {
  if (!row || typeof row !== "object") {
    return null;
  }

  const value = row as Partial<TodayDashboardRpcRow>;

  return {
    active_days: value.active_days ?? 0,
    current_streak: value.current_streak ?? 0,
    foods: Array.isArray(value.foods) ? (value.foods as TodayFoodRow[]) : [],
    goal: isGoalRow(value.goal) ? value.goal : null,
    has_more_foods: Boolean(value.has_more_foods),
    logs: Array.isArray(value.logs) ? (value.logs as FoodLogRow[]) : [],
    longest_streak: value.longest_streak ?? 0,
    recent_active_dates: Array.isArray(value.recent_active_dates)
      ? value.recent_active_dates.filter((date): date is string => typeof date === "string")
      : [],
  };
}

function isGoalRow(value: unknown): value is GoalRow {
  return Boolean(value && typeof value === "object");
}

function getFoodLogDisplayImagePath(log: FoodLogRow) {
  return log.thumbnail_path_snapshot ?? log.image_path_snapshot ?? null;
}

function getSignedFoodImageUrl(food: TodayFoodRow, imageUrls: Map<string, string>) {
  const imagePath = getFoodDisplayImagePath(food);

  return imagePath ? imageUrls.get(imagePath) ?? null : null;
}

function getSignedFoodLogImageUrl(log: FoodLogRow, imageUrls: Map<string, string>) {
  const imagePath = getFoodLogDisplayImagePath(log);

  return imagePath ? imageUrls.get(imagePath) ?? null : null;
}

function getQuickFoods(foods: TodayFoodOption[], logs: TodayFoodLogItem[]) {
  const quickFoods = new Map<string, TodayFoodOption>();

  foods
    .filter((food) => food.is_favorite)
    .forEach((food) => quickFoods.set(food.id, food));

  logs.forEach((log) => {
    if (!log.foodId || quickFoods.has(log.foodId)) {
      return;
    }

    const food = foods.find((item) => item.id === log.foodId);
    if (food) {
      quickFoods.set(food.id, food);
    }
  });

  foods.forEach((food) => {
    if (quickFoods.size >= 8 || quickFoods.has(food.id)) {
      return;
    }

    quickFoods.set(food.id, food);
  });

  return Array.from(quickFoods.values()).slice(0, 8);
}
