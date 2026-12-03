-- Phase 131: does a subscription behave correctly from start to end? LEAVES NOTHING BEHIND.
-- Paste ALL of it (down to the last word, rollback) into the Supabase SQL editor and click Run.
-- Needs: the Phase 128 and 129 migrations, and your test account in public.billing_test_users.
--
-- The answer is ONE row of JSON. Good means:
--   "summary"           says "28 ok, 0 not ok"
--   "nothing_left"      is true ("before" and "after" are the same, no test message is left)
-- If not, look in "scenarios" for "ok": false.
--
-- It plays made-up messages (ids p131-test-...) for ONE person from billing_test_users who has
-- never had a manual or live-Polar subscription. "Later" is pretended by asking for the plan at
-- a later date. Everything is undone twice: inside the script, and by the rollback at the end.
-- If a real message arrives while this runs, "before" and "after" can differ: run it again.

begin;

do $p131$
declare
  v_user     uuid;
  v_t        timestamptz := now();
  v_out      jsonb := '[]'::jsonb;
  v_before   jsonb;
  v_after    jsonb;
  v_step     record;
  v_scenario text := '';
  v_result   text;
  v_row      text;
  v_live     bigint;
  v_expected text;
  v_actual   text;
  v_left     bigint;
begin
  select jsonb_build_object(
           'billing_events', (select count(*) from public.billing_events),
           'billing_test_users', (select count(*) from public.billing_test_users),
           'subscriptions', (select count(*) from public.subscriptions),
           'subscriptions_md5', (select md5(string_agg(s::text, '|' order by s.id)) from public.subscriptions s))
    into v_before;

  select t.user_id into v_user
    from public.billing_test_users t
   where not exists (select 1 from public.subscriptions s
                      where s.user_id = t.user_id and s.provider <> 'polar_sandbox')
   order by t.added_at, t.user_id
   limit 1;

  if v_user is null then
    v_out := jsonb_build_array(jsonb_build_object(
      'scenario', 'setup', 'ok', false,
      'expected', 'a test person in billing_test_users without a manual or live-Polar subscription',
      'actual', 'none found, so nothing was tested'));
  else
    begin
      -- One line per message. "minute" orders the messages. "end_day" is the end date we store.
      -- "ask_day" is the day on which the plan is asked for. Status is what the webhook stores.
      for v_step in
        select * from (values
          ('a1', 'bought',                                   'e1', 'active',     0, 's1', 'basic', 'active',   30, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('a2', 'cancels: keeps the plan until the end',    'e2', 'canceled',   1, 's1', 'basic', 'active',   30, true,  29, 'applied',         'active, cancel true',    'basic', 1),
          ('a3', 'last message lost: free 8 days after end', 'e3', 'updated',    1, 's1', 'basic', 'active',   30, true,  38, 'applied',         'active, cancel true',    'free',  1),
          ('a4', 'period over, revoked',                     'e4', 'revoked',    2, 's1', 'basic', 'canceled', 30, true,  30, 'applied',         'canceled, cancel true',  'free',  0),
          ('b1', 'bought',                                   'e1', 'active',     0, 's1', 'basic', 'active',   30, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('b2', 'payment fails on day 30: plan on day 36',  'e2', 'past_due',   1, 's1', 'basic', 'past_due', 30, false, 36, 'applied',         'past_due, cancel false', 'basic', 1),
          ('b3', 'still unpaid: free on day 38',             'e3', 'updated',    2, 's1', 'basic', 'past_due', 30, false, 38, 'applied',         'past_due, cancel false', 'free',  1),
          ('b4', 'pays after all: plan is back',             'e4', 'active',     3, 's1', 'basic', 'active',   60, false, 38, 'applied',         'active, cancel false',   'basic', 1),
          ('c1', 'payment failed',                           'e1', 'past_due',   0, 's1', 'basic', 'past_due',  0, false,  1, 'applied',         'past_due, cancel false', 'basic', 1),
          ('c2', 'unpaid (stored as canceled)',              'e2', 'updated',    1, 's1', 'basic', 'canceled', 30, false,  1, 'applied',         'canceled, cancel false', 'free',  0),
          ('d1', 'bought',                                   'e1', 'active',     0, 's1', 'basic', 'active',   30, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('d2', 'revoked at once: free at once',            'e2', 'revoked',    1, 's1', 'basic', 'canceled', 30, false,  0, 'applied',         'canceled, cancel false', 'free',  0),
          ('e1', 'bought',                                   'e1', 'active',     0, 's1', 'basic', 'active',   30, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('e2', 'cancels',                                  'e2', 'canceled',   1, 's1', 'basic', 'active',   30, true,   0, 'applied',         'active, cancel true',    'basic', 1),
          ('e3', 'changes their mind',                       'e3', 'uncanceled', 2, 's1', 'basic', 'active',   30, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('f1', 'bought',                                   'e1', 'active',    10, 's1', 'basic', 'active',   30, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('f2', 'older message arrives late: ignored',      'e2', 'revoked',    5, 's1', 'basic', 'canceled', 30, false,  0, 'ignored_stale',   'active, cancel false',   'basic', 1),
          ('f3', 'same event id again: ignored',             'e1', 'revoked',   20, 's1', 'basic', 'canceled', 30, false,  0, 'duplicate',       'active, cancel false',   'basic', 1),
          ('f4', 'newer revoke',                             'e4', 'revoked',   20, 's1', 'basic', 'canceled', 30, false,  0, 'applied',         'canceled, cancel false', 'free',  0),
          ('f5', 'older active cannot give the plan back',   'e5', 'updated',   15, 's1', 'basic', 'active',   30, false,  0, 'ignored_stale',   'canceled, cancel false', 'free',  0),
          ('g1', 'bought',                                   'e1', 'active',     0, 's1', 'basic', 'active',   30, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('g2', 'paused: free',                             'e2', 'updated',    1, 's1', 'basic', 'paused',   30, false,  0, 'applied',         'paused, cancel false',   'free',  1),
          ('g3', 'resumed: plan is back',                    'e3', 'updated',    2, 's1', 'basic', 'active',   60, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('h1', 'bought',                                   'e1', 'active',     0, 's1', 'basic', 'active',   30, false,  0, 'applied',         'active, cancel false',   'basic', 1),
          ('h2', 'second subscription: refused',             'e2', 'active',     1, 's2', 'pro',   'active',   30, false,  0, 'rejected',        'no row',                 'basic', 1),
          ('h3', 'first one ends',                           'e3', 'revoked',    2, 's1', 'basic', 'canceled', 30, false,  0, 'applied',         'canceled, cancel false', 'free',  0),
          ('h4', 'next message of the second one: accepted', 'e4', 'updated',    3, 's2', 'pro',   'active',   30, false,  0, 'applied',         'active, cancel false',   'pro',   1),
          ('i1', 'not in billing_test_users: no plan',       'e1', 'active',     0, 's1', 'basic', 'active',   30, false,  0, 'ignored_sandbox', 'no row',                 'free',  0)
        ) x(no, name, event_id, event_type, minute, sub, product, status, end_day, cancel, ask_day,
            want_result, want_row, want_plan, want_live)
        order by x.no
      loop
        -- A new scenario starts without a live subscription.
        if left(v_step.no, 1) <> v_scenario then
          v_scenario := left(v_step.no, 1);
          update public.subscriptions s
             set status = 'canceled'
           where s.user_id = v_user
             and s.provider = 'polar_sandbox'
             and s.status in ('trialing', 'active', 'past_due', 'paused');
          if v_scenario = 'i' then
            delete from public.billing_test_users t where t.user_id = v_user;
          end if;
        end if;

        v_result := public.billing_apply_event(
          'polar_sandbox',
          format('p131-test-%s-%s', v_scenario, v_step.event_id),
          'subscription.' || v_step.event_type,
          v_t + make_interval(mins => v_step.minute),
          format('p131-test-%s-%s', v_scenario, v_step.sub),
          v_user,
          case v_step.product when 'basic' then '62b21d7d-19aa-4660-8ef1-28c9767558c9'
                              else 'c31919a0-0c12-47ae-8cae-224dfe20bf33' end,
          v_step.status,
          v_t + make_interval(days => v_step.end_day),
          v_step.cancel);

        select format('%s, cancel %s', s.status, s.cancel_at_period_end::text) into v_row
          from public.subscriptions s
         where s.provider = 'polar_sandbox'
           and s.provider_subscription_id = format('p131-test-%s-%s', v_scenario, v_step.sub);
        select count(*) into v_live
          from public.subscriptions s
         where s.user_id = v_user
           and s.status in ('trialing', 'active', 'past_due', 'paused');

        v_expected := format('%s; %s; plan %s; live rows %s',
                             v_step.want_result, v_step.want_row, v_step.want_plan, v_step.want_live);
        v_actual   := format('%s; %s; plan %s; live rows %s',
                             v_result, coalesce(v_row, 'no row'),
                             private.user_plan(v_user, v_t + make_interval(days => v_step.ask_day)), v_live);
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'scenario', v_step.no || ' ' || v_step.name,
          'expected', v_expected, 'actual', v_actual, 'ok', v_expected = v_actual));
      end loop;

      -- Undo everything above, right now. The results in v_out survive.
      raise exception 'phase131_undo_tests';
    exception when others then
      if sqlerrm <> 'phase131_undo_tests' then
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'scenario', 'script error', 'expected', 'none', 'actual', sqlstate || ' ' || sqlerrm, 'ok', false));
      end if;
    end;
  end if;

  select jsonb_build_object(
           'billing_events', (select count(*) from public.billing_events),
           'billing_test_users', (select count(*) from public.billing_test_users),
           'subscriptions', (select count(*) from public.subscriptions),
           'subscriptions_md5', (select md5(string_agg(s::text, '|' order by s.id)) from public.subscriptions s))
    into v_after;
  select (select count(*) from public.billing_events e where e.event_id like 'p131-test-%')
       + (select count(*) from public.subscriptions s where s.provider_subscription_id like 'p131-test-%')
    into v_left;

  perform set_config('phase131.results', json_build_object(
    'summary', (select format('%s ok, %s not ok',
                              count(*) filter (where (r.item ->> 'ok')::boolean),
                              count(*) filter (where not (r.item ->> 'ok')::boolean))
                  from jsonb_array_elements(v_out) r(item)),
    'nothing_left', v_before = v_after and v_left = 0,
    'before', v_before,
    'after', v_after,
    'scenarios', v_out)::text, true);
end
$p131$;

select current_setting('phase131.results')::json as phase131_result;

rollback;
