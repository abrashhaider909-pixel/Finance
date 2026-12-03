-- Phase 129: the service-only door to private.apply_billing_event (Phase 128).
-- The Supabase API cannot reach schema private, so the webhook endpoint
-- (frontend/api/billing/polar-webhook.js) calls this function instead.
-- Design: docs/billing/PHASE129_POLAR_WEBHOOK.md
-- Safe to run twice. Undo: supabase/phase129/undo.sql. Checks: supabase/phase129/verify.sql
--
-- NEW (additive only; no existing table, column, function, trigger, policy, grant or row
-- is changed):
--   * public.billing_apply_event(...)   same inputs and same text answer as
--              private.apply_billing_event. It has no rules of its own.
--
-- Who may call it: service_role only. anon and authenticated are refused (42501).

begin;

-- 1. What we need must already be there -----------------------------------------------
do $check_before$
begin
  if to_regprocedure('private.apply_billing_event(text,text,text,timestamptz,text,uuid,text,text,timestamptz,boolean)') is null then
    raise exception 'Phase 129: run the Phase 128 migration first. Nothing was changed.';
  end if;
end
$check_before$;

-- 2. The function --------------------------------------------------------------------
create or replace function public.billing_apply_event(
  p_provider                 text,
  p_event_id                 text,
  p_event_type               text,
  p_occurred_at              timestamptz,
  p_provider_subscription_id text,
  p_user_id                  uuid,
  p_polar_product_id         text,
  p_status                   text,
  p_current_period_end       timestamptz,
  p_cancel_at_period_end     boolean
)
returns text
language sql
volatile
security definer
set search_path = ''
as $function$
  select private.apply_billing_event(
    p_provider, p_event_id, p_event_type, p_occurred_at, p_provider_subscription_id,
    p_user_id, p_polar_product_id, p_status, p_current_period_end, p_cancel_at_period_end);
$function$;

-- 3. Grants ------------------------------------------------------------------------
-- New functions get default privileges, so everything is revoked first.
revoke all on function public.billing_apply_event(text, text, text, timestamptz, text, uuid, text, text, timestamptz, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_apply_event(text, text, text, timestamptz, text, uuid, text, text, timestamptz, boolean)
  to service_role;

-- Tell the API to pick up the new function (sent on commit).
notify pgrst, 'reload schema';

commit;
