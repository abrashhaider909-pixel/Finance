-- Phase 127b undo: removes ONLY the 2 Polar SANDBOX product rows the migration added.
-- Nothing else is touched (the 2 production rows of Phase 126, provider 'polar', stay).
-- Run in the Supabase SQL editor (as postgres; service_role has no DELETE on this table by
-- design).
--
-- It refuses (and deletes nothing) if any subscription already points at one of these
-- sandbox products. In that case, retire the row instead:
--   update public.plan_provider_prices set is_active = false
--    where provider = 'polar_sandbox' and provider_price_id = '<the product id>';
--
-- Safe to run twice: the second run deletes 0 rows.

begin;

do $guard$
begin
  if exists (select 1
               from public.subscriptions s
              where s.provider_price_id in ('62b21d7d-19aa-4660-8ef1-28c9767558c9',
                                            'c31919a0-0c12-47ae-8cae-224dfe20bf33')) then
    raise exception 'Phase 127b undo: a subscription uses one of these Polar sandbox products. Nothing was deleted.';
  end if;
end
$guard$;

delete from public.plan_provider_prices pp
 where (pp.provider, pp.provider_price_id, pp.plan_id) in (
         ('polar_sandbox', '62b21d7d-19aa-4660-8ef1-28c9767558c9', 'basic'),
         ('polar_sandbox', 'c31919a0-0c12-47ae-8cae-224dfe20bf33', 'pro'));

commit;

-- After: this must return 0.
-- select count(*) from public.plan_provider_prices
--  where provider = 'polar_sandbox'
--    and provider_price_id in ('62b21d7d-19aa-4660-8ef1-28c9767558c9',
--                              'c31919a0-0c12-47ae-8cae-224dfe20bf33');
