-- Phase 123 undo for 20261129170000_phase123_api_key_check.sql.
-- Run only to roll back. Safe to run twice.
--
-- After this undo the backend can no longer check keys: every request that sends
-- X-API-Key gets 503 (fail closed) until the function is back. Requests without the
-- header are not affected. Remove the backend's Supabase settings (or redeploy the
-- backend without Phase 123) if you undo for good.
--
-- ORDER: run THIS file BEFORE any Phase 122, 121, 120 or 119 undo. public.check_api_key
-- reads public.api_keys (Phase 122), private.user_plan (Phase 120) and
-- private.plan_switch (Phase 119). Postgres does not track those as dependencies, so an
-- older undo run first would succeed and leave a function that fails on every call.
--
-- What it does: drops public.check_api_key (its grants go with it). Nothing else is
-- touched: Phase 123 changed no existing function, table, policy, grant or trigger.
-- public.api_keys keeps every key and its last_used_at values.
-- The edits Phase 123 made to the older checks (phase120 verify / proof step 193,
-- phase121 verify section 5 / proof steps 156 and 157, phase122 verify sections 4 and 5 /
-- proof steps 102 and 103) only ALLOW public.check_api_key; they stay correct after this
-- undo too.
-- Afterwards: phase123/BEFORE.sql should show the same rows as your first run (row 3 back
-- to "(none)", rows 19, 20, 21 and 22 back to their old values).

begin;

drop function if exists public.check_api_key(text);

-- Check: nothing of Phase 123 is left.
do $phase123undo$
begin
  if to_regprocedure('public.check_api_key(text)') is not null then
    raise exception 'Phase 123 undo: public.check_api_key is still there. Nothing was changed.';
  end if;
end
$phase123undo$;

notify pgrst, 'reload schema';

commit;
