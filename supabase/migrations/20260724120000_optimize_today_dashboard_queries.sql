create index if not exists foods_user_active_favorite_created_idx
  on public.foods (user_id, is_favorite desc, created_at desc)
  where deleted_at is null;

create index if not exists foods_user_active_created_idx
  on public.foods (user_id, created_at desc)
  where deleted_at is null;

create index if not exists food_logs_user_local_log_date_logged_at_idx
  on public.food_logs (user_id, local_log_date, logged_at desc);

create or replace function public.get_food_log_dates(
  p_start_date date default null,
  p_end_date date default null
)
returns table(local_log_date date)
language sql
stable
set search_path = public
as $$
  select food_logs.local_log_date
  from public.food_logs
  where food_logs.user_id = auth.uid()
    and (p_start_date is null or food_logs.local_log_date >= p_start_date)
    and (p_end_date is null or food_logs.local_log_date <= p_end_date)
  group by food_logs.local_log_date
  order by food_logs.local_log_date;
$$;

revoke all on function public.get_food_log_dates(date, date) from public, anon;
grant execute on function public.get_food_log_dates(date, date) to authenticated;
