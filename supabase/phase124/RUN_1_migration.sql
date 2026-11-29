-- RUN 1: Phase 124 (stage A) migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261129190000_phase124_my_plan.sql (unchanged below).
-- It adds 1 function (public.my_plan, authenticated only) and 1 table (private.licence_move_log,
-- nobody may touch it); it changes nothing that exists and moves no licence.
-- Expected result: "Success. No rows returned".

-- Phase 124 (stage A): the signed-in person can read their OWN plan, and the old licence
-- holder can be moved to a subscription once. Database only: no app code changes here.
-- Safe to run twice. Undo: supabase/phase124/undo.sql (run supabase/phase124/undo_move.sql
-- first if RUN_3b_move.sql has been run). Checks: supabase/phase124/verify.sql (read-only).
-- Proof: supabase/phase124/RUN_2_proof.sql
--
-- NEW (additive only; no existing table, column, function, trigger, policy or grant
-- is changed):
--   * public.my_plan()   NO arguments, so it can only ever answer for the person who calls
--       it (auth.uid()). Always returns exactly ONE row:
--         (plan_id text, calculators_basic boolean, calculators_pro boolean, api_access boolean)
--       plan_id            private.user_plan(auth.uid()): the person's OWN plan (an
--                          organization's plan never counts; Phase 120 D10).
--       the 3 switches     private.plan_switch(plan, 'calculators.basic' / 'calculators.pro' /
--                          'api.access'), each coalesced to false.
--       Fails closed, never an error, never a paid plan by mistake: no signed-in person,
--       a 'sub' that is not a uuid, a banned account (auth.users.banned_until in the future),
--       a soft-deleted account (auth.users.deleted_at set), an account that no longer exists,
--       a plan that is not in public.plans, or ANY error inside -> ('free', false, false, false).
--       A missing switch row -> false (plan_switch already says so).
--       SECURITY DEFINER, search_path '', owner postgres, STABLE (it writes nothing).
--   * private.licence_move_log   one row per subscription that supabase/phase124/RUN_3b_move.sql
--       created from the old licences (subscription_id, user_id, plan_id, licences_seen,
--       moved_at). It is the undo list for supabase/phase124/undo_move.sql. RLS on, no
--       policy, no privilege for anyone (only the owner, postgres, in the SQL editor).
--       No foreign keys on purpose: Phase 120's verify.sql requires that no other table
--       has a foreign key to public.subscriptions.
--
-- Who may do what:
--   authenticated   EXECUTE on public.my_plan() only.
--   anon, PUBLIC, service_role   may NOT execute public.my_plan (revoked explicitly).
--   The anon list stays exactly: handle_new_user, handle_user_email_change,
--   open_share_link(text), profiles_set_updated_at, rls_auto_enable.
--   Nobody but the owner may touch private.licence_move_log. Schema private stays unexposed.
--
-- NOT changed (and checked by verify.sql): every function of Phases 108-123 (including
-- private.user_plan, private.org_plan, private.plan_switch, public.check_api_key), every
-- table, row, policy and grant, the triggers on auth.users, public.licenses, public.profiles,
-- the webhook, the licence endpoints and all app code. This file moves no licence: that is
-- supabase/phase124/RUN_3b_move.sql, run by hand after the proof.

begin;

-- 0. What this file needs must be in place ---------------------------------------------
do $phase124$
begin
  if to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.plan_switch(text,text)') is null
     or to_regclass('public.plans') is null
     or to_regclass('public.subscriptions') is null
     or to_regclass('auth.users') is null
     or to_regprocedure('auth.uid()') is null
     or to_regnamespace('private') is null then
    raise exception 'Phase 124: run the Phase 114-123 migrations first (a function, table or schema it needs is missing).';
  end if;
  if (select count(*) from information_schema.columns c
       where c.table_schema = 'auth' and c.table_name = 'users'
         and c.column_name in ('banned_until', 'deleted_at')) <> 2 then
    raise exception 'Phase 124: auth.users has no banned_until / deleted_at column. Nothing was changed.';
  end if;
  if (select count(*) from public.entitlements e
       where e.key in ('calculators.basic', 'calculators.pro', 'api.access') and e.kind = 'switch') <> 3 then
    raise exception 'Phase 124: the switches calculators.basic, calculators.pro and api.access are not all in public.entitlements. Nothing was changed.';
  end if;
end
$phase124$;

-- 1. The person's own plan ---------------------------------------------------------------
create or replace function public.my_plan()
returns table (plan_id text, calculators_basic boolean, calculators_pro boolean, api_access boolean)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid  uuid;
  v_plan text;
begin
  plan_id           := 'free';
  calculators_basic := false;
  calculators_pro   := false;
  api_access        := false;

  begin
    v_uid := auth.uid();

    -- Only a live account counts: banned, soft-deleted or missing gives Free.
    if v_uid is not null and exists (
         select 1
           from auth.users u
          where u.id = v_uid
            and (u.banned_until is null or u.banned_until <= now())
            and u.deleted_at is null) then
      v_plan := private.user_plan(v_uid);
    end if;

    -- A plan that is not in the catalogue gives Free.
    if v_plan is not null and exists (select 1 from public.plans p where p.id = v_plan) then
      plan_id           := v_plan;
      calculators_basic := coalesce(private.plan_switch(v_plan, 'calculators.basic'), false);
      calculators_pro   := coalesce(private.plan_switch(v_plan, 'calculators.pro'), false);
      api_access        := coalesce(private.plan_switch(v_plan, 'api.access'), false);
    end if;
  exception when others then
    plan_id           := 'free';
    calculators_basic := false;
    calculators_pro   := false;
    api_access        := false;
  end;

  return next;
end;
$function$;

-- 2. The undo list for the one-time licence move -------------------------------------------
create table if not exists private.licence_move_log (
  subscription_id uuid        primary key,
  user_id         uuid        not null,
  plan_id         text        not null,
  licences_seen   integer     not null,
  moved_at        timestamptz not null default now(),
  constraint licence_move_log_user_key unique (user_id),
  constraint licence_move_log_licences_seen_check check (licences_seen >= 1)
);

alter table private.licence_move_log enable row level security;

-- 3. Grants ------------------------------------------------------------------------
-- New functions and tables get default privileges (PUBLIC, and on Supabase anon /
-- authenticated / service_role), so everything is revoked first.
revoke all on function public.my_plan() from public, anon, authenticated, service_role;
grant execute on function public.my_plan() to authenticated;

revoke all on table private.licence_move_log from public, anon, authenticated, service_role;

-- Tell the API to pick up the new function (sent on commit).
notify pgrst, 'reload schema';

commit;
