create or replace function public.get_today_log_day_stats(
  p_today date
)
returns table(
  current_streak integer,
  longest_streak integer,
  active_days integer,
  recent_active_dates date[]
)
language sql
stable
set search_path = public
as $$
  with distinct_dates as (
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
    select
      p_today - (extract(isodow from p_today)::integer - 1) as week_start
  )
  select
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
    ) as recent_active_dates;
$$;

revoke all on function public.get_today_log_day_stats(date) from public, anon;
grant execute on function public.get_today_log_day_stats(date) to authenticated;
