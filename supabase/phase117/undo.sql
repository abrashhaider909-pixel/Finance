-- Phase 117 undo for 20261128160000_phase117_vault.sql.
-- Run only to roll back. Safe to run twice.
--
-- WARNING: this deletes every deal in public.vault_deals (the table is dropped),
-- including deals copied from saved_calculations and deals imported from browsers.
-- The originals in public.saved_calculations are NOT touched (Phase 117 never
-- changed its rows), so a later re-run of the copy brings those back.
-- Check first:  select count(*) from public.vault_deals;
--
-- What it does:
--   1. Drops the Phase 117 functions, the trigger on auth.users, the table
--      public.vault_deals (its policies, trigger and indexes go with it) and the
--      private helpers.
--   2. private.org_can: EXECUTE taken away from authenticated again (as after Phase 115).
--   3. public.saved_calculations: puts back the grants it had before Phase 117:
--      ALL privileges for anon and authenticated (that is what the grants dump showed:
--      SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER for both).
--      THIS REOPENS anon access and TRUNCATE (which ignores RLS). Compare with row 6 of
--      your first BEFORE.sql run; if that row showed something else, change section 3
--      to match it, or delete section 3 to keep the safer Phase 117 grants.
--
-- What it CANNOT restore:
--   * public.deals and public.shared_links. Phase 117 dropped them only if they were
--     empty, so no rows are lost, but undo does NOT recreate them: they had no RLS and
--     the app never used them. If you really need them back, their definition is in
--     supabase/migrations/phase18.sql. Tables that held rows were never dropped and
--     are untouched.
--   * Deals people saved in vault_deals while Phase 117 was live (see the warning).
-- No other table, row, policy, trigger or function is touched.
-- Afterwards, BEFORE.sql should show the same rows 2, 6, 10 and 11 as your first run.

begin;

-- 1. App functions first (two of them return the table's row type).
drop function if exists public.import_vault_deals(jsonb);
drop function if exists public.delete_vault_deal(uuid);
drop function if exists public.update_vault_deal(uuid, text, text[], jsonb, jsonb);
drop function if exists public.create_vault_deal(uuid, text, text, jsonb, jsonb, text[]);
drop function if exists private.copy_saved_calculations_to_vault();
drop function if exists private.vault_deal_for_change(uuid, uuid);

-- The trigger on auth.users, then its function.
drop trigger if exists vault_delete_personal_deals on auth.users;
drop function if exists private.vault_delete_personal_deals();

-- The table. Policies, the updated_at trigger and the indexes are dropped with it.
drop table if exists public.vault_deals;

-- Helpers (vault_tags_ok only after the table: its CHECK constraint used it).
drop function if exists private.vault_deals_set_updated_at();
drop function if exists private.vault_problem(text, text, jsonb, jsonb, text[], integer);
drop function if exists private.vault_clean_tags(text[]);
drop function if exists private.vault_tags_ok(text[]);
drop function if exists private.vault_lock(uuid, uuid);
drop function if exists private.vault_error(text);
drop function if exists private.vault_limits(uuid, uuid);

-- 2. org_can back to the Phase 115 grants (nobody but the owner may execute it).
do $phase117$
begin
  if to_regprocedure('private.org_can(uuid,text)') is not null then
    revoke all on function private.org_can(uuid, text) from public, anon, authenticated;
  end if;
end
$phase117$;

-- 3. saved_calculations grants as before Phase 117 (READ THE WARNING ABOVE).
do $phase117$
begin
  if to_regclass('public.saved_calculations') is not null then
    grant all on table public.saved_calculations to anon, authenticated;
  end if;
end
$phase117$;

notify pgrst, 'reload schema';

commit;
