create extension if not exists pg_trgm with schema extensions;

alter table public.foods
  add column if not exists thumbnail_path text;

alter table public.food_logs
  add column if not exists thumbnail_path_snapshot text;

create index if not exists foods_user_active_favorite_created_id_idx
  on public.foods (user_id, is_favorite desc, created_at desc, id desc)
  where deleted_at is null;

create index if not exists foods_user_active_created_id_idx
  on public.foods (user_id, created_at desc, id desc)
  where deleted_at is null;

create index if not exists foods_active_name_trgm_idx
  on public.foods using gin (lower(name) extensions.gin_trgm_ops)
  where deleted_at is null;

create index if not exists food_logs_user_local_log_date_logged_at_id_idx
  on public.food_logs (user_id, local_log_date, logged_at desc, id desc);

create or replace function public.get_food_library_page(
  p_query text default '',
  p_cursor_is_favorite boolean default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 25
)
returns table(
  id uuid,
  user_id uuid,
  name text,
  image_path text,
  thumbnail_path text,
  calories_per_100g numeric,
  protein_per_100g numeric,
  carbohydrates_per_100g numeric,
  fat_per_100g numeric,
  notes text,
  is_favorite boolean,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  with input as (
    select
      lower(btrim(coalesce(p_query, ''))) as normalized_query,
      replace(
        replace(
          replace(lower(btrim(coalesce(p_query, ''))), '\', '\\'),
          '%',
          '\%'
        ),
        '_',
        '\_'
      ) as escaped_query,
      least(greatest(coalesce(p_limit, 25), 1), 50) as result_limit
  )
  select
    foods.id,
    foods.user_id,
    foods.name,
    foods.image_path,
    foods.thumbnail_path,
    foods.calories_per_100g,
    foods.protein_per_100g,
    foods.carbohydrates_per_100g,
    foods.fat_per_100g,
    foods.notes,
    foods.is_favorite,
    foods.created_at,
    foods.updated_at,
    foods.deleted_at
  from public.foods, input
  where foods.user_id = auth.uid()
    and foods.deleted_at is null
    and (
      input.normalized_query = ''
      or lower(foods.name) like '%' || input.escaped_query || '%' escape '\'
    )
    and (
      p_cursor_id is null
      or p_cursor_created_at is null
      or p_cursor_is_favorite is null
      or foods.is_favorite < p_cursor_is_favorite
      or (
        foods.is_favorite = p_cursor_is_favorite
        and foods.created_at < p_cursor_created_at
      )
      or (
        foods.is_favorite = p_cursor_is_favorite
        and foods.created_at = p_cursor_created_at
        and foods.id < p_cursor_id
      )
    )
  order by foods.is_favorite desc, foods.created_at desc, foods.id desc
  limit (select result_limit from input);
$$;

revoke all on function public.get_food_library_page(text, boolean, timestamptz, uuid, integer) from public, anon;
grant execute on function public.get_food_library_page(text, boolean, timestamptz, uuid, integer) to authenticated;

create or replace function public.get_food_log_date_counts(
  p_start_date date default null,
  p_end_date date default null
)
returns table(
  local_log_date date,
  log_count integer
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    food_logs.local_log_date,
    count(*)::integer as log_count
  from public.food_logs
  where food_logs.user_id = auth.uid()
    and (p_start_date is null or food_logs.local_log_date >= p_start_date)
    and (p_end_date is null or food_logs.local_log_date <= p_end_date)
  group by food_logs.local_log_date
  order by food_logs.local_log_date desc;
$$;

revoke all on function public.get_food_log_date_counts(date, date) from public, anon;
grant execute on function public.get_food_log_date_counts(date, date) to authenticated;

create or replace function public.search_log_food_options(
  p_query text default '',
  p_limit integer default 20
)
returns table(
  id uuid,
  name text,
  image_path text,
  thumbnail_path text,
  calories_per_100g numeric,
  protein_per_100g numeric,
  carbohydrates_per_100g numeric,
  fat_per_100g numeric,
  is_favorite boolean,
  created_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  with input as (
    select
      lower(btrim(coalesce(p_query, ''))) as normalized_query,
      least(greatest(coalesce(p_limit, 20), 1), 50) as result_limit
  )
  select
    foods.id,
    foods.name,
    foods.image_path,
    foods.thumbnail_path,
    foods.calories_per_100g,
    foods.protein_per_100g,
    foods.carbohydrates_per_100g,
    foods.fat_per_100g,
    foods.is_favorite,
    foods.created_at
  from public.foods, input
  where foods.user_id = auth.uid()
    and foods.deleted_at is null
    and (
      input.normalized_query = ''
      or lower(foods.name) like '%' || input.normalized_query || '%'
    )
  order by
    case
      when input.normalized_query = '' then 3
      when lower(foods.name) = input.normalized_query then 0
      when lower(foods.name) like input.normalized_query || '%' then 1
      else 2
    end,
    foods.is_favorite desc,
    foods.created_at desc,
    foods.id desc
  limit (select result_limit from input);
$$;

revoke all on function public.search_log_food_options(text, integer) from public, anon;
grant execute on function public.search_log_food_options(text, integer) to authenticated;

create or replace function public.get_today_dashboard(
  p_today date,
  p_quick_limit integer default 8
)
returns table(
  goal jsonb,
  foods jsonb,
  logs jsonb,
  current_streak integer,
  longest_streak integer,
  active_days integer,
  recent_active_dates date[],
  has_more_foods boolean
)
language sql
stable
security invoker
set search_path = public
as $$
  with input as (
    select least(greatest(coalesce(p_quick_limit, 8), 0), 24) as quick_limit
  ),
  current_goal as (
    select
      daily_goals.calories_target,
      daily_goals.protein_target,
      daily_goals.carbohydrates_target,
      daily_goals.fat_target
    from public.daily_goals
    where daily_goals.user_id = auth.uid()
      and daily_goals.effective_date <= p_today
    order by daily_goals.effective_date desc
    limit 1
  ),
  food_candidates as (
    select
      foods.id,
      foods.name,
      foods.image_path,
      foods.thumbnail_path,
      foods.calories_per_100g,
      foods.protein_per_100g,
      foods.carbohydrates_per_100g,
      foods.fat_per_100g,
      foods.is_favorite,
      foods.created_at
    from public.foods, input
    where foods.user_id = auth.uid()
      and foods.deleted_at is null
    order by foods.is_favorite desc, foods.created_at desc, foods.id desc
    limit (select quick_limit + 1 from input)
  ),
  quick_foods as (
    select food_candidates.*
    from food_candidates, input
    order by food_candidates.is_favorite desc, food_candidates.created_at desc, food_candidates.id desc
    limit (select quick_limit from input)
  ),
  today_logs as (
    select
      food_logs.id,
      food_logs.food_id,
      food_logs.consumed_grams,
      food_logs.logged_at,
      food_logs.local_log_date,
      food_logs.food_name_snapshot,
      food_logs.image_path_snapshot,
      food_logs.thumbnail_path_snapshot,
      food_logs.calories_per_100g_snapshot,
      food_logs.protein_per_100g_snapshot,
      food_logs.carbohydrates_per_100g_snapshot,
      food_logs.fat_per_100g_snapshot
    from public.food_logs
    where food_logs.user_id = auth.uid()
      and food_logs.local_log_date = p_today
    order by food_logs.logged_at desc, food_logs.id desc
  ),
  distinct_dates as (
    select distinct food_logs.local_log_date
    from public.food_logs
    where food_logs.user_id = auth.uid()
  ),
  ordered_dates as (
    select
      distinct_dates.local_log_date,
      distinct_dates.local_log_date
        - (row_number() over (order by distinct_dates.local_log_date))::integer as streak_group
    from distinct_dates
  ),
  streaks as (
    select
      max(ordered_dates.local_log_date) as end_date,
      count(*)::integer as streak_length
    from ordered_dates
    group by ordered_dates.streak_group
  ),
  week_bounds as (
    select p_today - (extract(isodow from p_today)::integer - 1) as week_start
  )
  select
    (select to_jsonb(current_goal) from current_goal) as goal,
    coalesce(
      (
        select jsonb_agg(to_jsonb(quick_foods) order by quick_foods.is_favorite desc, quick_foods.created_at desc, quick_foods.id desc)
        from quick_foods
      ),
      '[]'::jsonb
    ) as foods,
    coalesce(
      (
        select jsonb_agg(to_jsonb(today_logs) order by today_logs.logged_at desc, today_logs.id desc)
        from today_logs
      ),
      '[]'::jsonb
    ) as logs,
    coalesce(
      (select streaks.streak_length from streaks where streaks.end_date = p_today),
      0
    )::integer as current_streak,
    coalesce((select max(streaks.streak_length) from streaks), 0)::integer as longest_streak,
    coalesce((select count(*) from distinct_dates), 0)::integer as active_days,
    coalesce(
      (
        select array_agg(distinct_dates.local_log_date order by distinct_dates.local_log_date)
        from distinct_dates, week_bounds
        where distinct_dates.local_log_date >= week_bounds.week_start
          and distinct_dates.local_log_date <= week_bounds.week_start + 6
      ),
      '{}'::date[]
    ) as recent_active_dates,
    (select count(*) from food_candidates) > (select quick_limit from input) as has_more_foods;
$$;

revoke all on function public.get_today_dashboard(date, integer) from public, anon;
grant execute on function public.get_today_dashboard(date, integer) to authenticated;
