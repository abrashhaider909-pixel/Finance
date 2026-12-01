-- Phase 126: the two Polar PRODUCTION products -> our plans. DATA ONLY.
-- Design: docs/billing/PHASE126_POLAR_PRODUCTS.md
-- Safe to run twice. Undo: supabase/phase126/undo.sql
-- Checks: supabase/phase126/verify.sql (read-only).
--
-- Adds 2 rows to public.plan_provider_prices (Phase 120), and nothing else:
--   provider 'polar' (production, polar.sh), product 91975944-... -> basic, month
--   provider 'polar' (production, polar.sh), product fcd758c4-... -> pro,   month
-- The Polar PRODUCT id is stored in the provider_price_id column (see the design, section 2).
-- Sandbox products will use provider 'polar_sandbox' (none yet).
-- Enterprise, free and team get no row: they are not sold through Polar.
--
-- NOT changed: no table, column, constraint, index, trigger, function, policy or grant;
-- no row of public.plans, public.entitlements, public.plan_entitlements, public.subscriptions,
-- public.profiles, public.licenses or any other table.
--
-- Never overwrites: a row that already exists is left alone (on conflict do nothing). If it
-- exists with a DIFFERENT plan or interval, the check at the end stops with an error and the
-- whole transaction is rolled back.

begin;

-- 1. What we need must already be there (Phases 119 and 120).
do $check_before$
begin
  if to_regclass('public.plan_provider_prices') is null then
    raise exception 'Phase 126: public.plan_provider_prices does not exist. Run Phase 120 first.';
  end if;
  if (select count(*) from public.plans p where p.id in ('basic', 'pro')) <> 2 then
    raise exception 'Phase 126: plans basic and pro must exist (Phase 119). Nothing was changed.';
  end if;
end
$check_before$;

-- 2. The two rows.
insert into public.plan_provider_prices (provider, provider_price_id, plan_id, billing_interval, is_active)
values
  ('polar', '91975944-394a-4261-b617-ff04996532ee', 'basic', 'month', true),
  ('polar', 'fcd758c4-4c64-4197-9de2-db35404aa72f', 'pro',   'month', true)
on conflict (provider, provider_price_id) do nothing;

-- 3. Both rows must now map to exactly the right plan and interval.
do $check_after$
declare
  v_ok integer;
begin
  select count(*) into v_ok
    from public.plan_provider_prices pp
   where (pp.provider, pp.provider_price_id, pp.plan_id, pp.billing_interval) in (
           ('polar', '91975944-394a-4261-b617-ff04996532ee', 'basic', 'month'),
           ('polar', 'fcd758c4-4c64-4197-9de2-db35404aa72f', 'pro',   'month'));
  if v_ok <> 2 then
    raise exception 'Phase 126: a Polar product row already exists with a different plan or interval. Nothing was changed.';
  end if;
end
$check_after$;

commit;
