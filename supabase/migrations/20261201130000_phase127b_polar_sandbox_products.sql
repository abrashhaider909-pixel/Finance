-- Phase 127b: the two Polar SANDBOX (test) products -> our plans. DATA ONLY.
-- Design: docs/billing/PHASE127B_POLAR_SANDBOX_PRODUCTS.md (builds on PHASE126_POLAR_PRODUCTS.md)
-- Safe to run twice. Undo: supabase/phase127b/undo.sql
-- Checks: supabase/phase127b/verify.sql (read-only).
--
-- Adds 2 rows to public.plan_provider_prices (Phase 120), and nothing else:
--   provider 'polar_sandbox' (sandbox.polar.sh), product 62b21d7d-... -> basic, month
--   provider 'polar_sandbox' (sandbox.polar.sh), product c31919a0-... -> pro,   month
-- These are TEST products: private, monthly, PKR (2,499 / 5,499), on the Polar sandbox only.
-- They can only ever match when the server runs with POLAR_SERVER=sandbox.
-- The Polar PRODUCT id is stored in the provider_price_id column (Phase 126 design, section 2).
--
-- NOT changed: the 2 production rows of Phase 126 (provider 'polar'); no table, column,
-- constraint, index, trigger, function, policy or grant; no row of public.plans,
-- public.entitlements, public.plan_entitlements, public.subscriptions, public.profiles,
-- public.licenses or any other table.
--
-- Never overwrites: a row that already exists is left alone (on conflict do nothing). If it
-- exists with a DIFFERENT plan or interval, the check at the end stops with an error and the
-- whole transaction is rolled back. It also stops, before inserting, if either sandbox id is
-- already stored under any other provider (for example 'polar').

begin;

-- 1. What we need must already be there (Phases 119 and 120), and the sandbox ids must not
--    already be used by another provider.
do $check_before$
begin
  if to_regclass('public.plan_provider_prices') is null then
    raise exception 'Phase 127b: public.plan_provider_prices does not exist. Run Phase 120 first.';
  end if;
  if (select count(*) from public.plans p where p.id in ('basic', 'pro')) <> 2 then
    raise exception 'Phase 127b: plans basic and pro must exist (Phase 119). Nothing was changed.';
  end if;
  if exists (select 1
               from public.plan_provider_prices pp
              where pp.provider <> 'polar_sandbox'
                and pp.provider_price_id in ('62b21d7d-19aa-4660-8ef1-28c9767558c9',
                                             'c31919a0-0c12-47ae-8cae-224dfe20bf33')) then
    raise exception 'Phase 127b: a sandbox product id is already stored under another provider. Nothing was changed.';
  end if;
end
$check_before$;

-- 2. The two rows.
insert into public.plan_provider_prices (provider, provider_price_id, plan_id, billing_interval, is_active)
values
  ('polar_sandbox', '62b21d7d-19aa-4660-8ef1-28c9767558c9', 'basic', 'month', true),
  ('polar_sandbox', 'c31919a0-0c12-47ae-8cae-224dfe20bf33', 'pro',   'month', true)
on conflict (provider, provider_price_id) do nothing;

-- 3. Both rows must now map to exactly the right plan and interval.
do $check_after$
declare
  v_ok integer;
begin
  select count(*) into v_ok
    from public.plan_provider_prices pp
   where (pp.provider, pp.provider_price_id, pp.plan_id, pp.billing_interval) in (
           ('polar_sandbox', '62b21d7d-19aa-4660-8ef1-28c9767558c9', 'basic', 'month'),
           ('polar_sandbox', 'c31919a0-0c12-47ae-8cae-224dfe20bf33', 'pro',   'month'));
  if v_ok <> 2 then
    raise exception 'Phase 127b: a Polar sandbox product row already exists with a different plan or interval. Nothing was changed.';
  end if;
end
$check_after$;

commit;
