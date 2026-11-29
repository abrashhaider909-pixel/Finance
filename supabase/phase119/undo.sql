-- Phase 119 undo for 20261129100000_phase119_plans.sql.
-- Run only to roll back. Safe to run twice.
--
-- ORDER: run THIS file BEFORE any Phase 118 or Phase 117 undo (the usual rule: undo
-- the newest phase first). Phase 119 depends on nothing those undos drop, but keeping
-- the order makes the BEFORE.sql comparisons line up.
--
-- WARNING: this deletes the plan catalogue (every plan, entitlement and value, including
-- any value an admin edited after RUN_1). Nothing in the app reads it in Phase 119, so
-- no feature changes. Check first:
--   select count(*) from public.plan_entitlements;
--
-- What it does: drops the two helpers, the three tables (their policies, triggers,
-- indexes, constraints and grants go with them) and the two trigger functions.
-- Phase 119 changed nothing else, so nothing else needs putting back: no other table,
-- row, policy, trigger, grant or function is touched.
-- Afterwards, BEFORE.sql should show the same rows as your first run (row 2 back to
-- "(none)").

begin;

-- 1. The helpers (they read plan_entitlements).
drop function if exists private.plan_switch(text, text);
drop function if exists private.plan_limit(text, text);

-- 2. The tables, children first (plan_entitlements points at the other two).
drop table if exists public.plan_entitlements;
drop table if exists public.entitlements;
drop table if exists public.plans;

-- 3. The trigger functions (their triggers went with the tables).
drop function if exists private.plan_entitlements_set_updated_at();
drop function if exists private.plans_set_updated_at();

notify pgrst, 'reload schema';

commit;
