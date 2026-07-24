import { createSignedImageUrlMap } from "@/lib/storage/food-images";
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
type GoalRow = Pick<
  Database["public"]["Tables"]["daily_goals"]["Row"],
  | "calories_target"
  | "protein_target"
  | "carbohydrates_target"
  | "fat_target"
>;

const todayLogColumns =
  "id, food_id, consumed_grams, logged_at, local_log_date, food_name_snapshot, image_path_snapshot, calories_per_100g_snapshot, protein_per_100g_snapshot, carbohydrates_per_100g_snapshot, fat_per_100g_snapshot";
const todayFoodColumns =
  "id, name, image_path, calories_per_100g, protein_per_100g, carbohydrates_per_100g, fat_per_100g, is_favorite, created_at";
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

  const [goalResult, favoriteFoodsResult, fallbackFoodsResult, logsResult, streakResult] =
    await Promise.all([
    supabase
      .from("daily_goals")
      .select("calories_target, protein_target, carbohydrates_target, fat_target")
      .eq("user_id", user.id)
      .lte("effective_date", localDate)
      .order("effective_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("foods")
      .select(todayFoodColumns)
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .eq("is_favorite", true)
      .order("created_at", { ascending: false })
      .limit(quickFoodLimit),
    supabase
      .from("foods")
      .select(todayFoodColumns, { count: "exact" })
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(quickFoodLimit),
    supabase
      .from("food_logs")
      .select(todayLogColumns)
      .eq("user_id", user.id)
      .eq("local_log_date", localDate)
      .order("logged_at", { ascending: false }),
    supabase
      .rpc("get_today_log_day_stats", {
        p_today: localDate,
      })
      .single(),
    ]);

  const goal = goalResult.data as GoalRow | null;
  const goals = resolveDailyNutritionTargetsFromGoal(goal);

  const logs = (logsResult.data ?? []) as FoodLogRow[];
  const initialFoodRows = dedupeFoods([
    ...((favoriteFoodsResult.data ?? []) as TodayFoodRow[]),
    ...((fallbackFoodsResult.data ?? []) as TodayFoodRow[]),
  ]).slice(0, quickFoodLimit);
  const loggedFoodRows = await getMissingLoggedFoodRows(
    supabase,
    user.id,
    logs,
    initialFoodRows,
  );
  const foods = dedupeFoods([...initialFoodRows, ...loggedFoodRows]).slice(0, quickFoodLimit);
  const imageUrls = await createSignedImageUrlMap(supabase, [
    ...foods.map((food) => food.image_path),
    ...logs.map((log) => log.image_path_snapshot),
  ]);

  const foodOptions: TodayFoodOption[] = foods.map((food) => ({
    id: food.id,
    name: food.name,
    imageUrl: food.image_path ? imageUrls.get(food.image_path) ?? null : null,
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
      imageUrl: log.image_path_snapshot
        ? imageUrls.get(log.image_path_snapshot) ?? null
        : null,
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
    foodCount: fallbackFoodsResult.count ?? foods.length,
    foods: foodOptions,
    quickFoods: getQuickFoods(foodOptions, mappedLogs),
    logs: mappedLogs,
    streak: buildLogDayStatsFromAggregate(
      mapTodayLogDayStats(streakResult.data as TodayLogDayStatsRow | null),
      localDate,
    ),
    error:
      [
        profileError,
        goalResult.error,
        favoriteFoodsResult.error,
        fallbackFoodsResult.error,
        logsResult.error,
        streakResult.error,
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

async function getMissingLoggedFoodRows(
  supabase: Awaited<ReturnType<typeof getServerAuthContext>>["supabase"],
  userId: string,
  logs: FoodLogRow[],
  existingFoods: TodayFoodRow[],
) {
  const existingFoodIds = new Set(existingFoods.map((food) => food.id));
  const missingFoodIds = Array.from(
    new Set(
      logs
        .map((log) => log.food_id)
        .filter(
          (foodId): foodId is string =>
            typeof foodId === "string" && !existingFoodIds.has(foodId),
        ),
    ),
  ).slice(0, quickFoodLimit);

  if (missingFoodIds.length === 0) {
    return [] as TodayFoodRow[];
  }

  const { data } = await supabase
    .from("foods")
    .select(todayFoodColumns)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .in("id", missingFoodIds);

  return (data ?? []) as TodayFoodRow[];
}

function dedupeFoods(foods: TodayFoodRow[]) {
  const uniqueFoods = new Map<string, TodayFoodRow>();

  foods.forEach((food) => {
    uniqueFoods.set(food.id, food);
  });

  return Array.from(uniqueFoods.values());
}

function mapTodayLogDayStats(row: TodayLogDayStatsRow | null) {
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
