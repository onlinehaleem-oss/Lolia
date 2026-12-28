-- LOLIA v3 - Security & Positions Hardening
-- 1) Revoke public anon SELECT on private trading signals (signal_snapshots)
-- 2) Add immutable initial_stop_loss to tracked_positions so Move SL -> BE
--    persists to Supabase and never inflates R-multiples 10x-30x.

drop policy if exists signal_snapshots_read_all on public.signal_snapshots;
drop policy if exists signal_snapshots_select_authenticated on public.signal_snapshots;

create policy signal_snapshots_select_authenticated on public.signal_snapshots
  for select
  to authenticated
  using (true);

alter table public.tracked_positions
  add column if not exists initial_stop_loss numeric(18, 6);

update public.tracked_positions
  set initial_stop_loss = stop_loss
  where initial_stop_loss is null;
