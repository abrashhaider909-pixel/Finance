-- Phase 122 undo for 20261129150000_phase122_api_keys.sql.
-- Run only to roll back. Safe to run twice.
--
-- WARNING: this DELETES every API key (the whole public.api_keys table). Keys cannot be
-- shown again, so after a redo everyone has to create new keys.
--
-- ORDER: run THIS file BEFORE any Phase 121, 120 or 119 undo. public.create_api_key calls
-- private.user_plan (Phase 120) and private.plan_switch (Phase 119). Postgres does not
-- track those calls as dependencies, so an older undo run first would succeed and then
-- every create_api_key call would fail with "function ... does not exist".
--
-- What it does: drops the 2 app functions, the error function and the table (its policy,
-- index, constraints and grants go with it). Nothing else is touched: Phase 122 changed
-- no existing function, table, policy, grant or trigger.
-- The edits Phase 122 made to the older checks (phase120/verify.sql row "other functions
-- whose body names a Phase 120 table ...", phase121/verify.sql section 5, phase120 proof
-- step 193, phase121 proof steps 156 and 157) only ALLOW public.create_api_key; they stay
-- correct after this undo too.
-- Afterwards: phase122/BEFORE.sql should show the same rows as your first run (row 3 back
-- to "(none)", rows 11, 21 and 22 back to their old values).

begin;

drop function if exists public.create_api_key(text, integer);
drop function if exists public.revoke_api_key(uuid);
drop function if exists private.api_key_error(text);
drop table if exists public.api_keys;

-- Check: nothing of Phase 122 is left.
do $phase122undo$
begin
  if to_regclass('public.api_keys') is not null
     or to_regprocedure('public.create_api_key(text,integer)') is not null
     or to_regprocedure('public.revoke_api_key(uuid)') is not null
     or to_regprocedure('private.api_key_error(text)') is not null then
    raise exception 'Phase 122 undo: something of Phase 122 is still there. Nothing was changed.';
  end if;
end
$phase122undo$;

notify pgrst, 'reload schema';

commit;
