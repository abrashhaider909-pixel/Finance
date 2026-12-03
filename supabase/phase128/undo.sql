-- Phase 128 undo: removes ONLY what the Phase 128 migration added: the function
-- private.apply_billing_event and the tables public.billing_events and public.billing_test_users
-- (with their rows). Nothing else is touched. Run in the Supabase SQL editor.
--
-- It refuses (and removes nothing) if any event was already applied to a subscription, because
-- that history would be lost. Rows in public.subscriptions are never removed by this file.
-- To undo anyway, first keep a copy:
--   create table private.billing_events_backup as select * from public.billing_events;
-- and then run this file without the "do $guard$ ... $guard$;" block.
--
-- If the webhook endpoint (next phase) is live, switch it off first.
-- Safe to run twice: the second run removes nothing.

begin;

do $guard$
declare
  v_applied bigint := 0;
begin
  if to_regclass('public.billing_events') is not null then
    execute 'select count(*) from public.billing_events where status_applied = ''applied''' into v_applied;
  end if;
  if v_applied > 0 then
    raise exception 'Phase 128 undo: % event(s) were already applied to subscriptions. Nothing was removed.', v_applied;
  end if;
end
$guard$;

drop function if exists private.apply_billing_event(text, text, text, timestamptz, text, uuid, text, text, timestamptz, boolean);
drop table if exists public.billing_events;
drop table if exists public.billing_test_users;

notify pgrst, 'reload schema';

commit;

-- After: both must be null.
-- select to_regclass('public.billing_events'), to_regclass('public.billing_test_users');
