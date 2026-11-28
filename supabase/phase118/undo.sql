-- Phase 118 undo for 20261128170000_phase118_share_links.sql.
-- Run only to roll back. Safe to run twice.
--
-- !!! ORDER: run THIS file BEFORE any Phase 117 undo (supabase/phase117/undo.sql). !!!
-- Phase 117's undo drops public.vault_deals, and it cannot while public.vault_share_links
-- still points at it: it would stop with "cannot drop table vault_deals because other
-- objects depend on it". Undo 118 first, then 117 if you need to.
--
-- WARNING: this deletes every share link (the table is dropped). Every link anyone has
-- sent stops working at once. Deals in public.vault_deals are NOT touched.
-- Check first:  select count(*) from public.vault_share_links;
--
-- What it does: drops the Phase 118 functions, the table public.vault_share_links (its
-- policies, indexes and grants go with it) and the private helpers.
-- Phase 118 changed nothing else, so nothing else needs putting back: no other table,
-- row, policy, trigger, grant or function is touched.
-- Afterwards, BEFORE.sql should show the same rows as your first run (rows 2 and 5 back
-- to "(none)").

begin;

-- 1. App functions first.
drop function if exists public.open_share_link(text);
drop function if exists public.revoke_deal_share_links(uuid);
drop function if exists public.revoke_share_link(uuid);
drop function if exists public.create_share_link(uuid, integer, text);

-- 2. Helpers that use the table's row type, then the table.
drop function if exists private.purge_share_links();
drop function if exists private.share_link_for_change(uuid, uuid);
drop function if exists private.share_deal_for_link(uuid, uuid);
drop table if exists public.vault_share_links;

-- 3. The remaining helpers.
drop function if exists private.share_error(text);
drop function if exists private.share_limits(uuid, uuid);

notify pgrst, 'reload schema';

commit;
