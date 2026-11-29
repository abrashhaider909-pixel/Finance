-- Phase 120 undo for 20261129110000_phase120_subscriptions.sql.
-- Run only to roll back. Safe to run twice.
--
-- ORDER: run THIS file BEFORE the Phase 119 undo (the usual rule: undo the newest phase
-- first). public.subscriptions and public.plan_provider_prices point at public.plans, so
-- the Phase 119 undo cannot drop plans while they exist.
--
-- WARNING: this deletes every subscription and every provider price mapping, including
-- rows written after RUN_1. Nothing in the app reads them in Phase 120, so no feature
-- changes. Check first:
--   select count(*) from public.subscriptions;
--   select count(*) from public.plan_provider_prices;
--
-- What it does: drops the three plan functions, the two tables (their policies, triggers,
-- indexes, constraints and grants go with them) and the four trigger functions.
-- Phase 120 changed nothing else, so nothing else needs putting back: no other table,
-- row, policy, trigger, grant or function is touched.
-- Afterwards, BEFORE.sql should show the same rows as your first run (row 2 back to
-- "(none)").

begin;

-- 1. The plan functions (they read public.subscriptions).
drop function if exists private.org_plan(uuid, timestamptz);
drop function if exists private.user_plan(uuid, timestamptz);
drop function if exists private.subscription_grants_plan(text, timestamptz, timestamptz);

-- 2. The tables.
drop table if exists public.plan_provider_prices;
drop table if exists public.subscriptions;

-- 3. The trigger functions (their triggers went with the tables).
drop function if exists private.plan_provider_prices_set_updated_at();
drop function if exists private.subscriptions_set_updated_at();
drop function if exists private.subscriptions_check_audience();
drop function if exists private.subscriptions_keep_holder();

notify pgrst, 'reload schema';

commit;
