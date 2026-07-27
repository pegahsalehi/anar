import type { FoodLogListItem } from "@/components/nutrition/food-log-item";
import { createSignedImageUrlMap } from "@/lib/storage/food-images";
import { formatTime } from "@/lib/format";
import { addISODays, getLocalISODate, type WeekStartsOn } from "@/lib/dates";
import { getServerAuthContext } from "@/lib/supabase/auth";
import {
  aggregateNutrition,
  calculateConsumedNutrition,
  defaultDailyGoals,
  progressFromTotals,
  resolveDailyNutritionTargetsFromGoal,
  type DailyNutritionProgress,
} from "@/lib/nutrition";
import type { WeeklyProgressData } from "@/features/history/types";
import {
  buildWeeklyProgressData,
  resolveHistoryWeekStart,
} from "@/features/history/weekly-progress";
import { calculateLogDayStats, type LogDayStats } from "@/features/today/streaks";
import type { Database } from "@/types/database";

type FoodLogRow = Database["public"]["Tables"]["food_logs"]["Row"];
type LogDayCountRow = {
  local_log_date: string;
  log_count: number;
};
type HistoryDateFoodLogRow = Pick<
  FoodLogRow,
  | "id"
  | "consumed_grams"
  | "logged_at"
  | "food_name_snapshot"
  | "image_path_snapshot"
  | "thumbnail_path_snapshot"
  | "calories_per_100g_snapshot"
  | "protein_per_100g_snapshot"
  | "carbohydrates_per_100g_snapshot"
  | "fat_per_100g_snapshot"
>;
type GoalRow = Pick<
  Database["public"]["Tables"]["daily_goals"]["Row"],
  | "calories_target"
  | "protein_target"
  | "carbohydrates_target"
  | "fat_target"
>;
type WeeklyGoalRow = Pick<
  Database["public"]["Tables"]["daily_goals"]["Row"],
  | "effective_date"
  | "calories_target"
  | "protein_target"
  | "carbohydrates_target"
  | "fat_target"
>;
type WeeklyFoodLogRow = Pick<
  FoodLogRow,
  | "local_log_date"
  | "consumed_grams"
  | "calories_per_100g_snapshot"
  | "protein_per_100g_snapshot"
  | "carbohydrates_per_100g_snapshot"
  | "fat_per_100g_snapshot"
>;

type HistoryDateData = {
  activeDates: string[];
  activeDateCounts: Record<string, number>;
  weekStartsOn: WeekStartsOn;
  streak: LogDayStats;
  logs: FoodLogListItem[];
  progress: DailyNutritionProgress;
  error: string | null;
};

type HistoryActiveDatesData = {
  activeDates: string[];
  activeDateCounts: Record<string, number>;
  weeklyProgress: WeeklyProgressData;
  streak: LogDayStats;
  error: string | null;
};

const historyDateLogColumns =
  "id, consumed_grams, logged_at, food_name_snapshot, image_path_snapshot, thumbnail_path_snapshot, calories_per_100g_snapshot, protein_per_100g_snapshot, carbohydrates_per_100g_snapshot, fat_per_100g_snapshot";

export async function getHistoryActiveDates(
  weekStart?: string,
): Promise<HistoryActiveDatesData> {
  const { profile, profileError, supabase, user } = await getServerAuthContext();
  const empty = buildEmptyHistoryActiveDatesData(weekStart);

  if (!user) {
    return {
      ...empty,
      error: "You must be signed in.",
    };
  }

  const timezone = profile?.timezone ?? "UTC";
  const weekStartsOn = profile?.week_starts_on ?? "monday";
  const today = getLocalISODate(new Date(), timezone);
  const resolvedWeekStart = resolveHistoryWeekStart(weekStart, today, weekStartsOn);
  const weekEnd = addISODays(resolvedWeekStart, 6);

  const [activeDatesResult, weeklyLogsResult, weeklyGoalsResult] = await Promise.all([
    supabase.rpc("get_food_log_date_counts", {}),
    supabase
      .from("food_logs")
      .select(
        "local_log_date, consumed_grams, calories_per_100g_snapshot, protein_per_100g_snapshot, carbohydrates_per_100g_snapshot, fat_per_100g_snapshot",
      )
      .eq("user_id", user.id)
      .gte("local_log_date", resolvedWeekStart)
      .lte("local_log_date", weekEnd),
    supabase
      .from("daily_goals")
      .select("effective_date, calories_target, protein_target, carbohydrates_target, fat_target")
      .eq("user_id", user.id)
      .lte("effective_date", weekEnd)
      .order("effective_date", { ascending: true }),
  ]);

  const activeDateRows = (activeDatesResult.data ?? []) as LogDayCountRow[];
  const activeDates = getUniqueActiveDates(activeDateRows);
  const activeDateCounts = getActiveDateCounts(activeDateRows);

  return {
    activeDates,
    activeDateCounts,
    weeklyProgress: buildWeeklyProgressData({
      goals: (weeklyGoalsResult.data ?? []) as WeeklyGoalRow[],
      logs: (weeklyLogsResult.data ?? []) as WeeklyFoodLogRow[],
      today,
      weekStartsOn,
      weekStart: resolvedWeekStart,
    }),
    streak: calculateLogDayStats(
      activeDates,
      today,
    ),
    error:
      profileError ||
      activeDatesResult.error ||
      weeklyLogsResult.error ||
      weeklyGoalsResult.error
        ? "History dates could not be loaded."
        : null,
  };
}

export async function getHistoryDateData(date: string): Promise<HistoryDateData> {
  const { profile, profileError, supabase, user } = await getServerAuthContext();

  const empty = buildEmptyHistoryDateData();

  if (!user) {
    return {
      ...empty,
      error: "You must be signed in.",
    };
  }

  const [activeDatesResult, goalResult, logsResult] = await Promise.all([
    supabase.rpc("get_food_log_date_counts", {}),
    supabase
      .from("daily_goals")
      .select("calories_target, protein_target, carbohydrates_target, fat_target")
      .eq("user_id", user.id)
      .lte("effective_date", date)
      .order("effective_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("food_logs")
      .select(historyDateLogColumns)
      .eq("user_id", user.id)
      .eq("local_log_date", date)
      .order("logged_at", { ascending: false }),
  ]);

  const goal = goalResult.data as GoalRow | null;
  const timezone = profile?.timezone ?? "UTC";
  const timeFormat = profile?.time_format ?? "12h";
  const weekStartsOn = profile?.week_starts_on ?? "monday";
  const activeDateRows = (activeDatesResult.data ?? []) as LogDayCountRow[];
  const activeDates = getUniqueActiveDates(activeDateRows);
  const activeDateCounts = getActiveDateCounts(activeDateRows);
  const imageUrls = await createSignedImageUrlMap(
    supabase,
    ((logsResult.data ?? []) as HistoryDateFoodLogRow[]).map(getFoodLogDisplayImagePath),
  );
  const logRows = (logsResult.data ?? []) as HistoryDateFoodLogRow[];
  const logs: FoodLogListItem[] =
    logRows.map((log) => {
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
        name: log.food_name_snapshot,
        grams: log.consumed_grams,
        calories: consumed.calories,
        protein: consumed.protein,
        carbohydrates: consumed.carbohydrates,
        fat: consumed.fat,
        time: formatTime(new Date(log.logged_at), timezone, timeFormat),
        imageUrl: getSignedFoodLogImageUrl(log, imageUrls),
      };
    });
  const totals = aggregateNutrition(
    logs.map((log) => ({
      calories: log.calories,
      protein: log.protein,
      carbohydrates: log.carbohydrates,
      fat: log.fat,
    })),
  );
  const goals = resolveDailyNutritionTargetsFromGoal(goal);

  return {
    activeDates,
    activeDateCounts,
    weekStartsOn,
    streak: calculateLogDayStats(activeDates, getLocalISODate(new Date(), timezone)),
    logs,
    progress: progressFromTotals(totals, goals),
    error:
      profileError || activeDatesResult.error || goalResult.error || logsResult.error
        ? "History data could not be loaded."
        : null,
  };
}

function buildEmptyHistoryActiveDatesData(weekStart?: string): HistoryActiveDatesData {
  const today = getLocalISODate(new Date(), "UTC");
  const resolvedWeekStart = resolveHistoryWeekStart(weekStart, today);

  return {
    activeDates: [],
    activeDateCounts: {},
    weeklyProgress: buildWeeklyProgressData({
      goals: [],
      logs: [],
      today,
      weekStart: resolvedWeekStart,
    }),
    streak: calculateLogDayStats([], today),
    error: null,
  };
}

function buildEmptyHistoryDateData(): HistoryDateData {
  const today = getLocalISODate(new Date(), "UTC");

  return {
    activeDates: [],
    activeDateCounts: {},
    weekStartsOn: "monday",
    streak: calculateLogDayStats([], today),
    logs: [],
    progress: progressFromTotals(
      { calories: 0, protein: 0, carbohydrates: 0, fat: 0 },
      defaultDailyGoals,
    ),
    error: null,
  };
}

function getUniqueActiveDates(rows: unknown) {
  return ((rows ?? []) as LogDayCountRow[]).map((log) => log.local_log_date);
}

function getActiveDateCounts(rows: unknown) {
  return ((rows ?? []) as LogDayCountRow[]).reduce<Record<string, number>>((counts, log) => {
    counts[log.local_log_date] = log.log_count;
    return counts;
  }, {});
}

function getFoodLogDisplayImagePath(log: Pick<HistoryDateFoodLogRow, "image_path_snapshot" | "thumbnail_path_snapshot">) {
  return log.thumbnail_path_snapshot ?? log.image_path_snapshot ?? null;
}

function getSignedFoodLogImageUrl(log: HistoryDateFoodLogRow, imageUrls: Map<string, string>) {
  const imagePath = getFoodLogDisplayImagePath(log);

  return imagePath ? imageUrls.get(imagePath) ?? null : null;
}
