-- Phase 126 undo: removes ONLY the 2 Polar product rows the migration added.
-- Nothing else is touched. Run in the Supabase SQL editor (as postgres; service_role has
-- no DELETE on this table by design).
--
-- It refuses (and deletes nothing) if any subscription already points at one of these
-- products: removing the row would make the future webhook refuse that customer's renewals.
-- In that case, retire the row instead:
--   update public.plan_provider_prices set is_active = false
--    where provider = 'polar' and provider_price_id = '<the product id>';
--
-- Safe to run twice: the second run deletes 0 rows.

begin;

do $guard$
begin
  if exists (select 1
               from public.subscriptions s
              where s.provider = 'polar'
                and s.provider_price_id in ('91975944-394a-4261-b617-ff04996532ee',
                                            'fcd758c4-4c64-4197-9de2-db35404aa72f')) then
    raise exception 'Phase 126 undo: a subscription uses one of these Polar products. Nothing was deleted.';
  end if;
end
$guard$;

delete from public.plan_provider_prices pp
 where (pp.provider, pp.provider_price_id, pp.plan_id) in (
         ('polar', '91975944-394a-4261-b617-ff04996532ee', 'basic'),
         ('polar', 'fcd758c4-4c64-4197-9de2-db35404aa72f', 'pro'));

commit;

-- After: this must return 0.
-- select count(*) from public.plan_provider_prices
--  where provider = 'polar'
--    and provider_price_id in ('91975944-394a-4261-b617-ff04996532ee',
--                              'fcd758c4-4c64-4197-9de2-db35404aa72f');
