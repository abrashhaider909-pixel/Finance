-- Phase 124 undo for 20261129190000_phase124_my_plan.sql. Run only to roll back.
-- Safe to run twice.
--
-- ORDER:
--   1. If RUN_3b_move.sql was run, run undo_move.sql FIRST. This file refuses to run while
--      private.licence_move_log still lists a moved subscription (it would lose the undo list).
--   2. Run THIS file BEFORE any Phase 123, 122, 121, 120 or 119 undo. public.my_plan reads
--      private.user_plan (Phase 120), private.plan_switch and public.plans (Phase 119).
--      Postgres does not track those as dependencies, so an older undo run first would
--      succeed and leave a function that answers Free to everyone.
--
-- What it does: drops public.my_plan (its grants go with it) and private.licence_move_log.
-- Nothing else is touched: Phase 124 changed no existing function, table, policy, grant or
-- trigger, and never changed public.licenses or public.profiles.
-- The edits Phase 124 made to the older checks (phase120 verify section 15 / proof step 193,
-- phase121 verify section 5 / proof steps 156 and 157, phase122 verify section 5 / proof
-- steps 102 and 103, phase123 verify section 5 / proof step 93) only ALLOW public.my_plan;
-- they stay correct after this undo too.
-- Once the app reads public.my_plan (stage C), undoing this makes the app show Free to
-- everyone (it fails closed) until the function is back.
-- Afterwards: phase124/BEFORE.sql should show the same rows as your first run (row 3 back
-- to "(none)", rows 19, 20, 21 and 22 back to their old values).

begin;

do $phase124undo$
begin
  if to_regclass('private.licence_move_log') is not null
     and exists (select 1 from private.licence_move_log) then
    raise exception 'Phase 124 undo: private.licence_move_log still lists a moved subscription. Run supabase/phase124/undo_move.sql first. Nothing was changed.';
  end if;
end
$phase124undo$;

drop function if exists public.my_plan();
drop table if exists private.licence_move_log;

-- Check: nothing of Phase 124 is left.
do $phase124undo$
begin
  if to_regprocedure('public.my_plan()') is not null
     or to_regclass('private.licence_move_log') is not null then
    raise exception 'Phase 124 undo: public.my_plan or private.licence_move_log is still there. Nothing was changed.';
  end if;
end
$phase124undo$;

notify pgrst, 'reload schema';

commit;
