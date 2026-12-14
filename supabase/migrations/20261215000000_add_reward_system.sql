create table public.reward_wallets (
  user_id uuid not null references auth.users(id) on delete cascade,
  child_id text not null,
  total_points integer not null default 0 check (total_points >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, child_id),
  constraint reward_wallets_child_fk foreign key (child_id, user_id)
    references public.children(id, user_id) on delete cascade
);

create table public.daily_reward_awards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  child_id text not null,
  reward_date date not null,
  completion_rate numeric(5,2) not null check (completion_rate >= 0 and completion_rate <= 100),
  completed_count integer not null check (completed_count >= 0),
  total_count integer not null check (total_count >= 0),
  points integer not null check (points >= 0 and points <= 10),
  created_at timestamptz not null default now(),
  constraint daily_reward_awards_child_fk foreign key (child_id, user_id)
    references public.children(id, user_id) on delete cascade,
  constraint daily_reward_awards_once unique (user_id, child_id, reward_date)
);

create table public.reward_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 100),
  description text,
  child_scope text[] not null default array['SB','SJ']::text[]
    check (cardinality(child_scope) between 1 and 2 and child_scope <@ array['SB','SJ']::text[]),
  starts_on date not null,
  ends_on date not null,
  condition_type text not null check (condition_type in ('completed_schedules','learning_notes','consecutive_days','manual')),
  condition_value integer not null default 1 check (condition_value >= 1),
  subject text,
  reward_type text not null check (reward_type in ('badge','character')),
  reward_name text not null check (length(trim(reward_name)) between 1 and 80),
  reward_emoji text not null default '🏅',
  reward_description text,
  grant_mode text not null default 'auto' check (grant_mode in ('auto','manual')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reward_events_date_range check (ends_on >= starts_on)
);

create table public.reward_event_awards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  child_id text not null,
  event_id uuid not null references public.reward_events(id) on delete restrict,
  reward_type text not null check (reward_type in ('badge','character')),
  reward_name text not null,
  reward_emoji text not null default '🏅',
  reward_description text,
  awarded_at timestamptz not null default now(),
  constraint reward_event_awards_child_fk foreign key (child_id, user_id)
    references public.children(id, user_id) on delete cascade,
  constraint reward_event_awards_once unique (event_id, child_id)
);

create index reward_events_owner_active_idx on public.reward_events(user_id, is_active, starts_on, ends_on);
create index reward_event_awards_child_idx on public.reward_event_awards(user_id, child_id, awarded_at desc);
create index daily_reward_awards_child_date_idx on public.daily_reward_awards(user_id, child_id, reward_date desc);

alter table public.reward_wallets enable row level security;
alter table public.daily_reward_awards enable row level security;
alter table public.reward_events enable row level security;
alter table public.reward_event_awards enable row level security;

create policy "reward_wallets_owner_all" on public.reward_wallets
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "daily_reward_awards_owner_all" on public.daily_reward_awards
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "reward_events_owner_all" on public.reward_events
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "reward_event_awards_owner_all" on public.reward_event_awards
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.reward_wallets, public.daily_reward_awards, public.reward_events, public.reward_event_awards to authenticated;
grant all on public.reward_wallets, public.daily_reward_awards, public.reward_events, public.reward_event_awards to service_role;

create or replace function public.apply_daily_reward(
  p_user_id uuid,
  p_child_id text,
  p_reward_date date,
  p_completion_rate numeric,
  p_completed_count integer,
  p_total_count integer,
  p_points integer
) returns table(awarded_points integer, total_points integer, already_awarded boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_points integer;
  v_total integer;
begin
  insert into public.daily_reward_awards
    (user_id, child_id, reward_date, completion_rate, completed_count, total_count, points)
  values
    (p_user_id, p_child_id, p_reward_date, p_completion_rate, p_completed_count, p_total_count, p_points)
  on conflict (user_id, child_id, reward_date) do nothing
  returning points into v_points;

  if not found then
    select w.total_points into v_total
    from public.reward_wallets w
    where w.user_id = p_user_id and w.child_id = p_child_id;
    return query select 0, coalesce(v_total, 0), true;
    return;
  end if;

  insert into public.reward_wallets(user_id, child_id, total_points)
  values (p_user_id, p_child_id, p_points)
  on conflict (user_id, child_id)
  do update set total_points = public.reward_wallets.total_points + excluded.total_points,
                updated_at = now()
  returning public.reward_wallets.total_points into v_total;

  return query select p_points, coalesce(v_total, 0), false;
end;
$$;

revoke all on function public.apply_daily_reward(uuid,text,date,numeric,integer,integer,integer) from public, anon, authenticated;
grant execute on function public.apply_daily_reward(uuid,text,date,numeric,integer,integer,integer) to service_role;
