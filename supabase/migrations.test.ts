import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const schemaMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260718132000_initial_private_nutrition_schema.sql",
  ),
  "utf8",
);
const storageMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260718132100_food_image_storage.sql",
  ),
  "utf8",
);
const fatMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260719090000_add_fat_nutrition_metric.sql",
  ),
  "utf8",
);
const duplicateFoodNameMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260719133000_add_active_food_name_unique_index.sql",
  ),
  "utf8",
);
const singleDailyNutritionTargetsMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260719203000_use_single_daily_nutrition_targets.sql",
  ),
  "utf8",
);
const profilePreferencesMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260720110000_add_profile_identity_and_preferences.sql",
  ),
  "utf8",
);
const imageAvatarIdsMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260720123000_use_image_avatar_ids.sql",
  ),
  "utf8",
);
const profileSelfInsertMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260720150000_allow_profile_self_insert.sql",
  ),
  "utf8",
);
const defaultDailyNutritionTargetsMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260720161000_set_default_daily_nutrition_targets.sql",
  ),
  "utf8",
);
const todayLogDayStatsMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260724123000_add_today_log_day_stats_rpc.sql",
  ),
  "utf8",
);
const mobilePerformanceMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260727090000_mobile_performance_data_paths.sql",
  ),
  "utf8",
);
const preserveCurrentStreakMigration = fs.readFileSync(
  path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20260727130000_preserve_current_streak_during_today.sql",
  ),
  "utf8",
);
const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
const allMigrationSql = fs
  .readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .map((file) => fs.readFileSync(path.join(migrationsDir, file), "utf8"))
  .join("\n");

describe("Supabase migrations", () => {
  it("grant app-owned tables only to authenticated", () => {
    expect(schemaMigration).toContain(
      "grant select, update on table public.profiles to authenticated;",
    );
    expect(schemaMigration).toContain(
      "grant select, insert, update on table public.daily_goals to authenticated;",
    );
    expect(schemaMigration).toContain(
      "grant select, insert, update on table public.foods to authenticated;",
    );
    expect(schemaMigration).toContain(
      "grant select, insert, update, delete on table public.food_logs to authenticated;",
    );
    expect(schemaMigration).not.toMatch(
      /grant\s+.+\s+on\s+table\s+public\.(profiles|daily_goals|foods|food_logs)\s+to\s+anon/i,
    );
    expect(fatMigration).toContain(
      "grant select, insert, update on table public.daily_goals to authenticated;",
    );
    expect(fatMigration).toContain(
      "grant select, insert, update on table public.foods to authenticated;",
    );
    expect(fatMigration).toContain(
      "grant select, insert, update, delete on table public.food_logs to authenticated;",
    );
    expect(fatMigration).not.toMatch(
      /grant\s+.+\s+on\s+table\s+public\.(daily_goals|foods|food_logs)\s+to\s+anon/i,
    );
    expect(duplicateFoodNameMigration).toContain(
      "grant select, insert, update on table public.foods to authenticated;",
    );
    expect(duplicateFoodNameMigration).not.toMatch(
      /grant\s+.+\s+on\s+table\s+public\.foods\s+to\s+anon/i,
    );
    expect(singleDailyNutritionTargetsMigration).toContain(
      "grant select, insert, update on table public.daily_goals to authenticated;",
    );
    expect(singleDailyNutritionTargetsMigration).not.toMatch(
      /grant\s+.+\s+on\s+table\s+public\.daily_goals\s+to\s+anon/i,
    );
    expect(profileSelfInsertMigration).toContain(
      "grant select, insert, update on table public.profiles to authenticated;",
    );
    expect(profileSelfInsertMigration).not.toMatch(
      /grant\s+.+\s+on\s+table\s+public\.profiles\s+to\s+anon/i,
    );
  });

  it("keeps strict owner RLS policies and private storage policies", () => {
    expect(schemaMigration).toContain("alter table public.profiles enable row level security;");
    expect(schemaMigration).toContain("alter table public.foods enable row level security;");
    expect(schemaMigration).toContain("using (auth.uid() = user_id)");
    expect(schemaMigration).toContain("with check (auth.uid() = user_id)");
    expect(storageMigration).toContain("'food-images'");
    expect(storageMigration).toContain("false,");
    expect(storageMigration).toContain("to authenticated");
    expect(storageMigration).toContain("(storage.foldername(name))[1] = auth.uid()::text");
    expect(profileSelfInsertMigration).toContain('create policy "profiles_insert_own"');
    expect(profileSelfInsertMigration).toContain("on public.profiles");
    expect(profileSelfInsertMigration).toContain("for insert");
    expect(profileSelfInsertMigration).toContain("to authenticated");
    expect(profileSelfInsertMigration).toContain("with check (auth.uid() = id)");
    expect(profileSelfInsertMigration).not.toMatch(/for\s+all/i);
    expect(profileSelfInsertMigration).not.toMatch(/using\s*\(\s*true\s*\)/i);
  });

  it("cascades user-owned database rows when an Auth user is deleted", () => {
    expect(schemaMigration).toContain(
      "id uuid primary key references auth.users(id) on delete cascade",
    );
    expect(schemaMigration).toContain(
      "user_id uuid not null references auth.users(id) on delete cascade",
    );
    expect(schemaMigration.match(/references auth\.users\(id\) on delete cascade/g)).toHaveLength(
      4,
    );
  });

  it("adds fat columns with safe backfills and constraints", () => {
    expect(fatMigration).toContain("add column if not exists fat_target");
    expect(fatMigration).toContain("add column if not exists fat_per_100g");
    expect(fatMigration).toContain("add column if not exists fat_per_100g_snapshot");
    expect(fatMigration).toContain("set fat_target = 70");
    expect(fatMigration).toContain("set fat_per_100g = 0");
    expect(fatMigration).toContain("set fat_per_100g_snapshot = 0");
    expect(fatMigration).toContain("daily_goals_positive_fat");
    expect(fatMigration).toContain("foods_nonnegative_fat");
    expect(fatMigration).toContain("food_logs_nonnegative_fat");
  });

  it("prevents duplicate active food names per user", () => {
    expect(duplicateFoodNameMigration).toContain("create unique index if not exists");
    expect(duplicateFoodNameMigration).toContain("foods_user_active_name_unique_idx");
    expect(duplicateFoodNameMigration).toContain("on public.foods (user_id, lower(btrim(name)))");
    expect(duplicateFoodNameMigration).toContain("where deleted_at is null");
  });

  it("converts legacy daily nutrition data to targets without weakening ownership", () => {
    expect(singleDailyNutritionTargetsMigration).toContain(
      "calories_target = (greatest(coalesce(calories_min, calories_target, 0), 0) + greatest(coalesce(calories_max, calories_target, 0), 0)) / 2",
    );
    expect(singleDailyNutritionTargetsMigration).toContain(
      "drop column if exists calories_min",
    );
    expect(singleDailyNutritionTargetsMigration).toContain(
      "drop column if exists fat_max",
    );
    expect(singleDailyNutritionTargetsMigration).toContain(
      "daily_goals_nonnegative_calories_target",
    );
    expect(singleDailyNutritionTargetsMigration).toContain(
      "alter table public.daily_goals enable row level security;",
    );
    expect(singleDailyNutritionTargetsMigration).toContain(
      "grant select, insert, update on table public.daily_goals to authenticated;",
    );
  });

  it("adds profile identity and preference fields with safe defaults", () => {
    expect(profilePreferencesMigration).toContain(
      "add column if not exists avatar_id text not null default 'pomegranate'",
    );
    expect(profilePreferencesMigration).toContain(
      "add column if not exists week_starts_on text not null default 'monday'",
    );
    expect(profilePreferencesMigration).toContain(
      "add column if not exists time_format text not null default '12h'",
    );
    expect(profilePreferencesMigration).toContain("profiles_avatar_id_check");
    expect(profilePreferencesMigration).toContain("profiles_week_starts_on_check");
    expect(profilePreferencesMigration).toContain("profiles_time_format_check");
  });

  it("maps legacy avatar ids to image-backed avatar ids", () => {
    expect(imageAvatarIdsMigration).toContain(
      "drop constraint if exists profiles_avatar_id_check",
    );
    expect(imageAvatarIdsMigration).toContain("alter column avatar_id set default '1'");
    expect(imageAvatarIdsMigration).toContain("when 'pomegranate' then '4'");
    expect(imageAvatarIdsMigration).toContain("when 'avocado' then '1'");
    expect(imageAvatarIdsMigration).toContain("when 'strawberry' then '2'");
    expect(imageAvatarIdsMigration).toContain("when 'carrot' then '6'");
    expect(imageAvatarIdsMigration).toContain("when 'lemon' then '3'");
    expect(imageAvatarIdsMigration).toContain("when 'walnut' then '9'");
    expect(imageAvatarIdsMigration).toContain(
      "check (avatar_id in ('1', '2', '3', '4', '5', '6', '7', '8', '9'))",
    );
  });

  it("sets future daily nutrition defaults without rewriting saved targets", () => {
    expect(defaultDailyNutritionTargetsMigration).toContain(
      "alter column calories_target set default 2000",
    );
    expect(defaultDailyNutritionTargetsMigration).toContain(
      "alter column protein_target set default 50",
    );
    expect(defaultDailyNutritionTargetsMigration).toContain(
      "alter column carbohydrates_target set default 275",
    );
    expect(defaultDailyNutritionTargetsMigration).toContain("alter column fat_target set default 78");
    expect(defaultDailyNutritionTargetsMigration).toContain(
      "create or replace function public.handle_new_user_profile()",
    );
    expect(defaultDailyNutritionTargetsMigration).toContain("    2000,\n    50,\n    275,\n    78");
    expect(defaultDailyNutritionTargetsMigration).toContain(
      "on conflict (user_id, effective_date) do nothing",
    );
    expect(defaultDailyNutritionTargetsMigration).not.toMatch(
      /update\s+public\.daily_goals\s+set/i,
    );
  });

  it("adds a compact authenticated Today streak stats RPC", () => {
    expect(todayLogDayStatsMigration).toContain(
      "create or replace function public.get_today_log_day_stats",
    );
    expect(todayLogDayStatsMigration).toContain("set search_path = public");
    expect(todayLogDayStatsMigration).toContain("where food_logs.user_id = auth.uid()");
    expect(todayLogDayStatsMigration).not.toMatch(/p_user_id/i);
    expect(todayLogDayStatsMigration).toContain("select distinct food_logs.local_log_date");
    expect(todayLogDayStatsMigration).toContain("current_streak integer");
    expect(todayLogDayStatsMigration).toContain("longest_streak integer");
    expect(todayLogDayStatsMigration).toContain("active_days integer");
    expect(todayLogDayStatsMigration).toContain("recent_active_dates date[]");
    expect(todayLogDayStatsMigration).toContain(
      "revoke all on function public.get_today_log_day_stats(date) from public, anon;",
    );
    expect(todayLogDayStatsMigration).toContain(
      "grant execute on function public.get_today_log_day_stats(date) to authenticated;",
    );
  });

  it("adds authenticated mobile performance RPCs and thumbnail-safe columns", () => {
    expect(mobilePerformanceMigration).toContain("add column if not exists thumbnail_path");
    expect(mobilePerformanceMigration).toContain(
      "add column if not exists thumbnail_path_snapshot",
    );
    expect(mobilePerformanceMigration).toContain(
      "create or replace function public.get_today_dashboard",
    );
    expect(mobilePerformanceMigration).toContain(
      "create or replace function public.get_food_library_page",
    );
    expect(mobilePerformanceMigration).toContain(
      "create or replace function public.get_food_log_date_counts",
    );
    expect(mobilePerformanceMigration).toContain(
      "create or replace function public.search_log_food_options",
    );
    expect(mobilePerformanceMigration).toContain("security invoker");
    expect(mobilePerformanceMigration).toContain("where food_logs.user_id = auth.uid()");
    expect(mobilePerformanceMigration).toContain("where foods.user_id = auth.uid()");
    expect(mobilePerformanceMigration).not.toMatch(/p_user_id/i);
    expect(mobilePerformanceMigration).toContain(
      "grant execute on function public.get_today_dashboard(date, integer) to authenticated;",
    );
    expect(mobilePerformanceMigration).toContain(
      "grant execute on function public.get_food_library_page(text, boolean, timestamptz, uuid, integer) to authenticated;",
    );
    expect(mobilePerformanceMigration).toContain(
      "grant execute on function public.get_food_log_date_counts(date, date) to authenticated;",
    );
    expect(mobilePerformanceMigration).toContain(
      "grant execute on function public.search_log_food_options(text, integer) to authenticated;",
    );
    expect(mobilePerformanceMigration).toContain(
      "foods_user_active_favorite_created_id_idx",
    );
    expect(mobilePerformanceMigration).toContain(
      "food_logs_user_local_log_date_logged_at_id_idx",
    );
  });

  it("keeps pg_trgm in extensions and schema-qualifies trigram index operator classes", () => {
    expect(mobilePerformanceMigration).toContain(
      "create extension if not exists pg_trgm with schema extensions;",
    );
    expect(mobilePerformanceMigration).toContain(
      "create index if not exists foods_active_name_trgm_idx\n  on public.foods using gin (lower(name) extensions.gin_trgm_ops)\n  where deleted_at is null;",
    );
    expect(mobilePerformanceMigration.replace(/extensions\.gin_trgm_ops/g, ""))
      .not.toContain("gin_trgm_ops");
    expect(allMigrationSql.replace(/extensions\.gin_trgm_ops/g, ""))
      .not.toMatch(/\b(?:gin_trgm_ops|gist_trgm_ops)\b/);
    expect(allMigrationSql).not.toMatch(
      /\b(?:similarity|word_similarity|strict_word_similarity|show_trgm)\s*\(/i,
    );
    expect(mobilePerformanceMigration.match(/set search_path = public/g)).toHaveLength(4);
    expect(mobilePerformanceMigration).toContain(
      "create or replace function public.get_food_library_page(",
    );
    expect(mobilePerformanceMigration).toContain(
      "create or replace function public.get_food_log_date_counts(",
    );
    expect(mobilePerformanceMigration).toContain(
      "create or replace function public.search_log_food_options(",
    );
    expect(mobilePerformanceMigration).toContain(
      "create or replace function public.get_today_dashboard(",
    );
    expect(mobilePerformanceMigration).toContain("where foods.user_id = auth.uid()");
    expect(mobilePerformanceMigration).toContain("where food_logs.user_id = auth.uid()");
    expect(mobilePerformanceMigration).toContain(
      "revoke all on function public.get_food_library_page(text, boolean, timestamptz, uuid, integer) from public, anon;",
    );
    expect(mobilePerformanceMigration).toContain(
      "grant execute on function public.get_food_library_page(text, boolean, timestamptz, uuid, integer) to authenticated;",
    );
    expect(mobilePerformanceMigration).toContain(
      "revoke all on function public.get_food_log_date_counts(date, date) from public, anon;",
    );
    expect(mobilePerformanceMigration).toContain(
      "grant execute on function public.get_food_log_date_counts(date, date) to authenticated;",
    );
    expect(mobilePerformanceMigration).toContain(
      "revoke all on function public.search_log_food_options(text, integer) from public, anon;",
    );
    expect(mobilePerformanceMigration).toContain(
      "grant execute on function public.search_log_food_options(text, integer) to authenticated;",
    );
    expect(mobilePerformanceMigration).toContain(
      "revoke all on function public.get_today_dashboard(date, integer) from public, anon;",
    );
    expect(mobilePerformanceMigration).toContain(
      "grant execute on function public.get_today_dashboard(date, integer) to authenticated;",
    );
  });

  it("preserves current streaks through the in-progress local day in Today RPCs", () => {
    expect(preserveCurrentStreakMigration).toContain(
      "create or replace function public.get_today_log_day_stats",
    );
    expect(preserveCurrentStreakMigration).toContain(
      "create or replace function public.get_today_dashboard",
    );
    expect(preserveCurrentStreakMigration.match(/security invoker/g)).toHaveLength(2);
    expect(preserveCurrentStreakMigration.match(/set search_path = public/g)).toHaveLength(2);
    expect(preserveCurrentStreakMigration.match(/where food_logs\.user_id = auth\.uid\(\)/g))
      .toHaveLength(3);
    expect(preserveCurrentStreakMigration.match(/streaks\.end_date = p_today\r?\n/g))
      .toHaveLength(2);
    expect(preserveCurrentStreakMigration.match(/streaks\.end_date = p_today - 1/g))
      .toHaveLength(2);
    expect(preserveCurrentStreakMigration.match(/order by streaks\.end_date desc/g))
      .toHaveLength(2);
    expect(preserveCurrentStreakMigration.match(/limit 1/g)).toHaveLength(3);
    expect(preserveCurrentStreakMigration).toContain(
      "grant execute on function public.get_today_log_day_stats(date) to authenticated;",
    );
    expect(preserveCurrentStreakMigration).toContain(
      "grant execute on function public.get_today_dashboard(date, integer) to authenticated;",
    );
    expect(preserveCurrentStreakMigration).not.toMatch(/p_user_id/i);
  });
});
