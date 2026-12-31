-- Portable AI Knowledge Brain Schema (Supabase / PostgreSQL)
-- Domain-agnostic table for storing user-taught rules distilled from docs, books, videos, and SOPs.
-- Follows Supabase Postgres Best Practices:
--   - bigint generated always as identity PK
--   - text + check constraints, timestamptz
--   - Composite index matching active-rule query filter
--   - RLS enabled AND forced with (select auth.uid()) initplan caching

create table if not exists public.ai_knowledge_modules (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  title_ar text,
  source_type text not null default 'custom'
    check (source_type in ('skill', 'book', 'video', 'doc', 'custom')),
  source_ref text,
  domain_scope text not null default 'ALL',
  context_tag text not null default 'ALL',
  rules text not null,
  enabled boolean not null default true,
  priority smallint not null default 75 check (priority between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_knowledge_modules_user_enabled_domain_idx
  on public.ai_knowledge_modules (user_id, enabled, domain_scope);

alter table public.ai_knowledge_modules enable row level security;
alter table public.ai_knowledge_modules force row level security;

create policy ai_knowledge_select_own on public.ai_knowledge_modules
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy ai_knowledge_insert_own on public.ai_knowledge_modules
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy ai_knowledge_update_own on public.ai_knowledge_modules
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy ai_knowledge_delete_own on public.ai_knowledge_modules
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
