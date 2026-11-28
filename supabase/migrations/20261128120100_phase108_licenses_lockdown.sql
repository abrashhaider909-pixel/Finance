-- Phase 108: record the licenses lock-down already applied in the live database,
-- so the repo matches it. Safe to run twice. Nothing else about licenses changes.
-- The webhook and license check use the service role, which bypasses RLS.
-- There is intentionally no undo: undoing would reopen public access.

begin;

drop policy if exists "Allow service role all" on public.licenses;
drop policy if exists "Service role can manage licenses" on public.licenses;
drop policy if exists "allow all" on public.licenses;

alter table public.licenses enable row level security;

revoke all on table public.licenses from anon, authenticated;

commit;
