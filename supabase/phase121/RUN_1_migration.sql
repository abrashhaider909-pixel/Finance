-- RUN 1: Phase 121 plan limits migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261129120000_phase121_plan_limits.sql (unchanged below).
-- It changes 4 function bodies only: private.vault_limits, private.share_limits, private.org_seat_limit, public.import_vault_deals.

-- Phase 121: the limits come from the plan. The three limit functions now read the
-- holder's plan (Phase 120 private.user_plan / private.org_plan) and its values (Phase 119
-- private.plan_limit / private.plan_switch) instead of fixed numbers.
-- Safe to run twice. Undo: supabase/phase121/undo.sql (run it BEFORE any Phase 120 or 119 undo)
-- Checks: supabase/phase121/verify.sql (read-only). Proof: supabase/phase121/RUN_2_proof.sql
--
-- The rule that holds: a person or organization with NO live subscription (everyone
-- today) gets the Free plan, and Free has exactly the old numbers, so every function
-- result and every error stays byte for byte the same:
--   private.vault_limits(any, any)  = (500, 2000, 262144)
--   private.share_limits(any, any)  = (true, 5, 50, 200, 100, 7, 30, {1,7,30})
--   private.org_seat_limit(org)     = organizations.seat_limit (NULL = no limit)
--
-- CHANGED (4 bodies; signatures, OUT columns, volatility, SECURITY DEFINER or not,
-- search_path, owner and grants all stay exactly as they were):
--   * private.vault_limits(p_user, p_org)  (Phase 117)
--       vl_user_deals  vault.personal_deals of the person's plan
--       vl_org_deals   vault.org_deals of the organization's plan
--       vl_deal_bytes  vault.deal_bytes of the deal's holder (the organization when p_org
--                      is given, else the person), never more than 262144 (D5): NULL
--                      would switch the size check off.
--   * private.share_limits(p_user, p_org)  (Phase 118)
--       sl_enabled, sl_links_per_deal, sl_max_days   the deal's holder (D2)
--       sl_open_per_user, sl_created_per_day         the PERSON's plan, also on an
--                      organization deal (D3): Team has no daily value of its own.
--       sl_open_per_org                              the organization's plan
--       sl_max_days    never more than 90 (D7, the table's own ceiling); unlimited = 90.
--       sl_day_choices 1, 7 and 30, keeping only those up to sl_max_days.
--       sl_default_days 7, or sl_max_days when that is lower.
--   * private.org_seat_limit(p_org)  (Phase 116)
--       organizations.seat_limit when set (the manual override wins, D8), else org.seats
--       of the organization's plan. No such organization: no row (NULL), as before.
--   * public.import_vault_deals(p_deals)  (Phase 117): ONE line. The per-call cap is
--       least(personal deal cap, 500) instead of the personal deal cap (D6), so an
--       unlimited plan never means an unlimited single request. Free: least(500, 500) = 500.
--       Nothing else in its body changes.
--
-- Unlimited = NULL (D4), as plan_limit and organizations.seat_limit already say. The
-- callers compare with "count >= limit", which is never true for NULL, so NULL means no
-- limit with no change to any caller. Free has no NULL anywhere except org.seats, which
-- is NULL today too.
-- Which plan: user_plan / org_plan (trialing, active, past_due up to 7 days after the
-- period end; anything else = free). A missing value fails closed (D9): plan_limit gives
-- 0, plan_switch gives false.
-- A limit lower than what someone already has deletes nothing: only new additions are
-- refused (D10), as Phase 116 does for seats.
--
-- Locks: the new reads are plain SELECTs on public.subscriptions and
-- public.plan_entitlements (no row locks, no advisory locks). They run where the old
-- constants were read, before the callers' advisory locks, as before (D11). They never
-- raise, so the first error a caller raises is the same as before.
--
-- NOT changed: every other function (create_vault_deal, update_vault_deal,
-- create_share_link, create_invitation, accept_invitation, get_org_seats, vault_problem,
-- vault_error, share_error, raise_error, open_share_link, plan_limit, plan_switch,
-- user_plan, org_plan, subscription_grants_plan, ...), every table, row, policy, trigger
-- and grant, the webhook, the licence endpoints and all app code. No new function.

begin;

-- 0. Phases 119 and 120 must be in place (this file calls their functions) -----------
do $phase121$
begin
  if to_regprocedure('private.plan_limit(text,text)') is null
     or to_regprocedure('private.plan_switch(text,text)') is null
     or to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.org_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.vault_limits(uuid,uuid)') is null
     or to_regprocedure('private.share_limits(uuid,uuid)') is null
     or to_regprocedure('private.org_seat_limit(uuid)') is null
     or to_regprocedure('public.import_vault_deals(jsonb)') is null then
    raise exception 'Phase 121: run the Phase 116-120 migrations first (a function it needs is missing).';
  end if;
end
$phase121$;

-- 1. Vault caps -----------------------------------------------------------------------
create or replace function private.vault_limits(p_user uuid, p_org uuid)
returns table (vl_user_deals integer, vl_org_deals integer, vl_deal_bytes integer)
language sql
stable
set search_path = ''
as $function$
  with p as (
    select private.user_plan(p_user) as up,
           private.org_plan(p_org)   as op
  )
  select private.plan_limit(p.up, 'vault.personal_deals'),
         private.plan_limit(p.op, 'vault.org_deals'),
         least(coalesce(private.plan_limit(case when p_org is null then p.up else p.op end,
                                           'vault.deal_bytes'),
                        262144),
               262144)
    from p;
$function$;

-- 2. Sharing caps -----------------------------------------------------------------------
create or replace function private.share_limits(p_user uuid, p_org uuid)
returns table (sl_enabled         boolean,
               sl_links_per_deal  integer,
               sl_open_per_user   integer,
               sl_open_per_org    integer,
               sl_created_per_day integer,
               sl_default_days    integer,
               sl_max_days        integer,
               sl_day_choices     integer[])
language sql
stable
set search_path = ''
as $function$
  with p as (
    select private.user_plan(p_user) as up,
           private.org_plan(p_org)   as op
  ),
  h as (
    select p.up, p.op,
           case when p_org is null then p.up else p.op end as dp
      from p
  ),
  m as (
    select h.up, h.op, h.dp,
           least(coalesce(private.plan_limit(h.dp, 'share.max_days'), 90), 90) as mx
      from h
  )
  select private.plan_switch(m.dp, 'share.enabled'),
         private.plan_limit(m.dp, 'share.links_per_deal'),
         private.plan_limit(m.up, 'share.open_personal'),
         private.plan_limit(m.op, 'share.open_org'),
         private.plan_limit(m.up, 'share.created_per_day'),
         least(7, m.mx),
         m.mx,
         array(select c.d from unnest(array[1, 7, 30]) as c(d) where c.d <= m.mx order by c.d)
    from m;
$function$;

-- 3. Seats ----------------------------------------------------------------------------
create or replace function private.org_seat_limit(p_org uuid)
returns integer
language sql
stable
set search_path = ''
as $function$
  select coalesce(o.seat_limit, private.plan_limit(private.org_plan(o.id), 'org.seats'))
    from public.organizations o
   where o.id = p_org;
$function$;

-- 4. import_vault_deals: the Phase 117 body with ONE line changed ------------------------
-- Imports deals saved in this browser into the caller's PERSONAL vault.
-- p_deals: a JSON array of deals in the browser's shape:
--   { "id" or "client_id", "calculator_type", "title", "inputs", "results",
--     "tags" (optional), "created_at" (optional) }   Anything else (share_token) is ignored.
-- Per deal: skipped if this person already has a deal with that id (so a second run
-- imports nothing twice), failed with a reason if it is not valid, too big, or the
-- vault is full. One bad deal never stops the others.
-- created_at is kept when it is a valid time no more than a day ahead, else now().
-- Phase 121: at most least(vl_user_deals, 500) deals per call (500 on Free, and on any
-- larger or unlimited plan), else import_too_big.
create or replace function public.import_vault_deals(p_deals jsonb)
returns table (imported_count integer, skipped_count integer, failed_count integer, failures jsonb)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid      uuid := private.require_uid();
  v_limits   record;
  v_count    integer;
  v_item     jsonb;
  v_index    integer;
  v_client   text;
  v_type     text;
  v_title    text;
  v_inputs   jsonb;
  v_results  jsonb;
  v_tags     text[];
  v_created  timestamptz;
  v_problem  text;
  v_imported integer := 0;
  v_skipped  integer := 0;
  v_failed   integer := 0;
  v_failures jsonb   := '[]'::jsonb;
begin
  if p_deals is null or jsonb_typeof(p_deals) <> 'array' then
    perform private.vault_error('invalid_deal');
  end if;
  select vl.* into v_limits from private.vault_limits(v_uid, null) vl;
  if jsonb_array_length(p_deals) > least(coalesce(v_limits.vl_user_deals, 500), 500) then
    perform private.vault_error('import_too_big');
  end if;

  perform private.vault_lock(v_uid, null);
  select count(*)::integer into v_count
    from public.vault_deals d
   where d.organization_id is null and d.created_by = v_uid;

  for v_item, v_index in
    select e.value, (e.ordinality - 1)::integer
      from jsonb_array_elements(p_deals) with ordinality as e(value, ordinality)
  loop
    v_problem := null;
    v_client  := null;

    if jsonb_typeof(v_item) is distinct from 'object' then
      v_problem := 'invalid_deal';
    else
      v_client := btrim(coalesce(v_item ->> 'client_id', v_item ->> 'id', ''));
      if char_length(v_client) not between 1 and 100 then
        v_problem := 'invalid_deal';
      end if;
    end if;

    if v_problem is null and exists (
      select 1 from public.vault_deals d
       where d.created_by = v_uid and d.client_id = v_client
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    if v_problem is null then
      v_type    := btrim(coalesce(v_item ->> 'calculator_type', ''));
      v_title   := btrim(coalesce(v_item ->> 'title', ''));
      v_inputs  := v_item -> 'inputs';
      v_results := v_item -> 'results';
      v_tags    := '{}'::text[];
      if coalesce(jsonb_typeof(v_item -> 'tags'), 'null') <> 'null' then
        if jsonb_typeof(v_item -> 'tags') <> 'array'
           or exists (select 1 from jsonb_array_elements(v_item -> 'tags') t
                       where jsonb_typeof(t) <> 'string') then
          v_problem := 'invalid_deal';
        else
          v_tags := private.vault_clean_tags(array(select jsonb_array_elements_text(v_item -> 'tags')));
        end if;
      end if;
    end if;

    if v_problem is null then
      v_problem := private.vault_problem(v_type, v_title, v_inputs, v_results, v_tags, v_limits.vl_deal_bytes);
    end if;
    if v_problem is null and v_count >= v_limits.vl_user_deals then
      v_problem := 'vault_full';
    end if;

    if v_problem is null then
      v_created := null;
      begin
        v_created := (v_item ->> 'created_at')::timestamptz;
      exception when others then
        v_created := null;
      end;
      if v_created is null or v_created > now() + interval '1 day' then
        v_created := now();
      end if;
      begin
        insert into public.vault_deals
          (organization_id, created_by, calculator_type, title, inputs, results, tags, client_id, created_at)
        values (null, v_uid, v_type, v_title, v_inputs, v_results, v_tags, v_client, v_created);
        v_imported := v_imported + 1;
        v_count    := v_count + 1;
      exception when others then
        v_problem := 'invalid_deal';
      end;
    end if;

    if v_problem is not null then
      v_failed   := v_failed + 1;
      v_failures := v_failures || jsonb_build_array(
                      jsonb_build_object('index', v_index, 'client_id', v_client, 'reason', v_problem));
    end if;
  end loop;

  imported_count := v_imported;
  skipped_count  := v_skipped;
  failed_count   := v_failed;
  failures       := v_failures;
  return next;
end;
$function$;

-- No grant changes: "create or replace" keeps each function's owner and privileges
-- (the three private functions: owner only; import_vault_deals: authenticated).

-- Tell the API to reload (sent on commit). The signatures are unchanged.
notify pgrst, 'reload schema';

commit;
