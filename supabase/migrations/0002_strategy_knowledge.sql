-- LOLIA v2 - Modular Strategy Knowledge Brain
-- Stores user-curated trading strategies distilled from books, videos, and skills.
-- Follows Supabase Postgres Best Practices:
--   - bigint generated always as identity PK
--   - text + check constraints, timestamptz
--   - RLS enabled AND forced with (select auth.uid()) caching
--   - Composite index matching query filter

create table if not exists public.strategy_knowledge (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  title_ar text,
  source_type text not null default 'custom' check (source_type in ('skill', 'book', 'video', 'custom')),
  source_ref text,
  asset_scope text not null default 'ALL' check (asset_scope in ('XAUUSD', 'BTCUSDT', 'ALL')),
  regime_scope text not null default 'ALL' check (regime_scope in ('TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL')),
  rules text not null,
  enabled boolean not null default true,
  priority smallint not null default 70 check (priority between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists strategy_knowledge_user_enabled_asset_idx
  on public.strategy_knowledge (user_id, enabled, asset_scope);

alter table public.strategy_knowledge enable row level security;
alter table public.strategy_knowledge force row level security;

create policy strategy_knowledge_select_own on public.strategy_knowledge
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy strategy_knowledge_insert_own on public.strategy_knowledge
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy strategy_knowledge_update_own on public.strategy_knowledge
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy strategy_knowledge_delete_own on public.strategy_knowledge
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
