-- Trading Platform OS - Initial Supabase Schema
-- Follows Supabase Postgres Best Practices:
--   - bigint generated always as identity for sequential tables
--   - text (not varchar), timestamptz (not timestamp), numeric(18, 6) for prices
--   - RLS enabled AND forced on all public tables
--   - (select auth.uid()) wrapped in RLS policies for per-query caching
--   - Explicit indexes on foreign keys & query filters

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  preferred_lang text not null default 'ar' check (preferred_lang in ('ar', 'en')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

create policy profiles_select_own on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create policy profiles_insert_own on public.profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy profiles_update_own on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- 2. Signal Snapshots (logged by server service_role, readable by clients)
create table if not exists public.signal_snapshots (
  id bigint generated always as identity primary key,
  symbol text not null check (symbol in ('XAUUSD', 'BTCUSDT')),
  timeframe text not null check (timeframe in ('1m', '5m', '15m', '1h', '4h')),
  verdict text not null,
  confidence smallint check (confidence between 0 and 100),
  entry_price numeric(18, 6),
  stop_loss numeric(18, 6),
  tp1 numeric(18, 6),
  tp2 numeric(18, 6),
  risk_reward numeric(8, 2),
  headline_ar text,
  headline_en text,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists signal_snapshots_symbol_tf_created_idx
  on public.signal_snapshots (symbol, timeframe, created_at desc);

alter table public.signal_snapshots enable row level security;
alter table public.signal_snapshots force row level security;

create policy signal_snapshots_read_all on public.signal_snapshots
  for select
  to anon, authenticated
  using (true);

-- 3. Tracked Positions (per-user private trade monitor)
create table if not exists public.tracked_positions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  symbol text not null check (symbol in ('XAUUSD', 'BTCUSDT')),
  timeframe text not null check (timeframe in ('1m', '5m', '15m', '1h', '4h')),
  side text not null check (side in ('BUY', 'SELL')),
  entry_price numeric(18, 6) not null,
  stop_loss numeric(18, 6) not null,
  tp1 numeric(18, 6) not null,
  tp2 numeric(18, 6) not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'CLOSED_TP', 'CLOSED_SL', 'CLOSED_MANUAL')),
  exit_price numeric(18, 6),
  notes text,
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists tracked_positions_user_id_idx
  on public.tracked_positions (user_id);

create index if not exists tracked_positions_user_status_idx
  on public.tracked_positions (user_id, status);

alter table public.tracked_positions enable row level security;
alter table public.tracked_positions force row level security;

create policy tracked_positions_select_own on public.tracked_positions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy tracked_positions_insert_own on public.tracked_positions
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy tracked_positions_update_own on public.tracked_positions
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy tracked_positions_delete_own on public.tracked_positions
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
