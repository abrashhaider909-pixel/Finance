-- Phase 128: the billing events notebook and the one function that may turn a Polar message
-- into a plan. DATABASE ONLY: no endpoint and no app code calls it yet (that is the next phase).
-- Design: docs/billing/PHASE128_BILLING_EVENTS.md
-- Safe to run twice. Undo: supabase/phase128/undo.sql. Checks: supabase/phase128/verify.sql
--
-- NEW (additive only; no existing table, column, function, trigger, policy, grant or row
-- is changed):
--   * public.billing_events       one row per message, unique on (provider, event_id), with what
--              we did about it. Never the message itself, never an email or a name.
--              It is also the memory for "which applied message is the newest".
--   * public.billing_test_users   EMPTY. Sandbox (test) messages can only change the plan of a
--              person listed here. Rows are added by hand.
--   * private.apply_billing_event(...)   records one message and, if every rule allows it, writes
--              the person's row in public.subscriptions. Returns: applied, duplicate,
--              ignored_sandbox, ignored_unhandled_type, ignored_unknown_user,
--              ignored_unknown_product, ignored_stale or rejected.
--
-- Who may do what (the same as public.plan_provider_prices, Phase 120):
--   anon, authenticated   nothing. RLS is on and there is no policy.
--   service_role          SELECT, INSERT, UPDATE on both tables (no DELETE); EXECUTE on the function.
--
-- No grace period and no renewal logic here: the status is stored as it is sent.
-- private.user_plan and public.my_plan are not changed.

begin;

-- 1. What we need must already be there -----------------------------------------------
do $check_before$
begin
  if to_regclass('public.subscriptions') is null
     or to_regclass('public.plan_provider_prices') is null
     or to_regclass('auth.users') is null
     or to_regnamespace('private') is null then
    raise exception 'Phase 128: run the Phase 114-127b migrations first. Nothing was changed.';
  end if;
end
$check_before$;

-- 2. Tables ------------------------------------------------------------------------
create table if not exists public.billing_events (
  provider                 text        not null,
  event_id                 text        not null,
  event_type               text        not null,
  received_at              timestamptz not null default now(),
  occurred_at              timestamptz not null,
  provider_subscription_id text        null,
  user_id                  uuid        null,
  status_applied           text        not null,
  note                     text        null,
  constraint billing_events_pkey primary key (provider, event_id),
  -- Deleting an account keeps the event but forgets the person.
  constraint billing_events_user_fkey
    foreign key (user_id) references auth.users (id)
    on update restrict on delete set null,
  constraint billing_events_provider_check
    check (provider in ('polar', 'polar_sandbox')),
  constraint billing_events_status_applied_check
    check (status_applied in ('applied', 'ignored_sandbox', 'ignored_stale', 'ignored_unknown_user',
                              'ignored_unknown_product', 'ignored_unhandled_type', 'rejected')),
  constraint billing_events_note_check
    check (note is null or char_length(note) <= 200)
);

-- For "is there a newer applied event for this subscription?".
create index if not exists billing_events_applied_idx
  on public.billing_events (provider, provider_subscription_id, occurred_at)
  where status_applied = 'applied';

-- For the foreign key.
create index if not exists billing_events_user_idx
  on public.billing_events (user_id)
  where user_id is not null;

create table if not exists public.billing_test_users (
  user_id  uuid        not null,
  added_at timestamptz not null default now(),
  constraint billing_test_users_pkey primary key (user_id),
  constraint billing_test_users_user_fkey
    foreign key (user_id) references auth.users (id)
    on update restrict on delete cascade
);

-- RLS on, and no policy: the browser reads and writes nothing here.
alter table public.billing_events enable row level security;
alter table public.billing_test_users enable row level security;

-- 3. The function --------------------------------------------------------------------
create or replace function private.apply_billing_event(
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
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_known_user boolean;
  v_plan       text;
  v_result     text;
  v_note       text;
  v_sub        public.subscriptions%rowtype;
  v_constraint text;
begin
  -- A call without these is a bug in the caller, not a message: nothing is recorded.
  if p_provider is null or p_provider not in ('polar', 'polar_sandbox')
     or coalesce(btrim(p_event_id), '') = '' or coalesce(btrim(p_event_type), '') = ''
     or p_occurred_at is null then
    raise exception using
      errcode = '22023',
      message = 'apply_billing_event needs a known provider, an event id, an event type and the event time.';
  end if;

  v_known_user := exists (select 1 from auth.users u where u.id = p_user_id);

  -- Record the message first. 'rejected' is only a placeholder: the real outcome is written
  -- at the end, in the same transaction. A second copy of the message stops here.
  insert into public.billing_events (provider, event_id, event_type, occurred_at,
                                     provider_subscription_id, user_id, status_applied)
  values (p_provider, p_event_id, p_event_type, p_occurred_at,
          p_provider_subscription_id, case when v_known_user then p_user_id end, 'rejected')
  on conflict (provider, event_id) do nothing;
  if not found then
    return 'duplicate';
  end if;

  -- The plan comes only from our own table, never from the message.
  select pp.plan_id into v_plan
    from public.plan_provider_prices pp
   where pp.provider = p_provider
     and pp.provider_price_id = p_polar_product_id
     and pp.is_active;

  if p_provider = 'polar_sandbox'
     and not exists (select 1 from public.billing_test_users t where t.user_id = p_user_id) then
    v_result := 'ignored_sandbox';
  elsif p_event_type not in ('subscription.created', 'subscription.active', 'subscription.updated',
                             'subscription.canceled', 'subscription.uncanceled', 'subscription.past_due',
                             'subscription.revoked', 'subscription.paused', 'subscription.resumed',
                             'subscription.cycled') then
    v_result := 'ignored_unhandled_type';
  elsif not v_known_user then
    v_result := 'ignored_unknown_user';
  elsif v_plan is null then
    v_result := 'ignored_unknown_product';
  elsif coalesce(btrim(p_provider_subscription_id), '') = '' then
    v_result := 'rejected';
    v_note   := 'no subscription id';
  elsif p_status is null
     or p_status not in ('trialing', 'active', 'past_due', 'paused', 'canceled', 'expired') then
    v_result := 'rejected';
    v_note   := left('status not known here: ' || coalesce(p_status, '(none)'), 200);
  elsif p_status in ('trialing', 'active', 'past_due') and p_current_period_end is null then
    -- A live row without an end date would give the plan forever.
    v_result := 'rejected';
    v_note   := 'live status without a period end';
  else
    -- One message at a time per subscription, so "newest" cannot be raced.
    perform pg_advisory_xact_lock(hashtextextended(p_provider || ':' || p_provider_subscription_id, 0));

    if exists (select 1
                 from public.billing_events e
                where e.provider = p_provider
                  and e.provider_subscription_id = p_provider_subscription_id
                  and e.status_applied = 'applied'
                  and e.occurred_at > p_occurred_at) then
      v_result := 'ignored_stale';
    else
      select s.* into v_sub
        from public.subscriptions s
       where s.provider = p_provider
         and s.provider_subscription_id = p_provider_subscription_id
         for update;

      if found and v_sub.user_id is distinct from p_user_id then
        v_result := 'rejected';
        v_note   := 'this subscription belongs to someone else';
      else
        begin
          if v_sub.id is null then
            insert into public.subscriptions (user_id, plan_id, status, current_period_end,
                                              cancel_at_period_end, provider,
                                              provider_subscription_id, provider_price_id)
            values (p_user_id, v_plan, p_status, p_current_period_end,
                    coalesce(p_cancel_at_period_end, false), p_provider,
                    p_provider_subscription_id, p_polar_product_id);
          else
            update public.subscriptions s
               set plan_id              = v_plan,
                   status               = p_status,
                   current_period_end   = coalesce(p_current_period_end, s.current_period_end),
                   cancel_at_period_end = coalesce(p_cancel_at_period_end, s.cancel_at_period_end),
                   provider_price_id    = p_polar_product_id
             where s.id = v_sub.id;
          end if;
          v_result := 'applied';
        exception when unique_violation or check_violation then
          -- An existing rule of public.subscriptions said no. The write above is undone.
          get stacked diagnostics v_constraint = constraint_name;
          v_result := 'rejected';
          v_note   := case when v_constraint = 'subscriptions_live_user_uidx'
                           then 'this person already has another live subscription'
                           else left('refused by a subscriptions rule: ' || coalesce(nullif(v_constraint, ''), 'trigger'), 200)
                      end;
        end;
      end if;
    end if;
  end if;

  update public.billing_events e
     set status_applied = v_result,
         note           = v_note
   where e.provider = p_provider
     and e.event_id = p_event_id;

  return v_result;
end;
$function$;

-- 4. Grants ------------------------------------------------------------------------
-- New tables and functions get default privileges, so everything is revoked first.
revoke all on table public.billing_events, public.billing_test_users
  from public, anon, authenticated, service_role;
grant select, insert, update on table public.billing_events, public.billing_test_users
  to service_role;

revoke all on function private.apply_billing_event(text, text, text, timestamptz, text, uuid, text, text, timestamptz, boolean)
  from public, anon, authenticated, service_role;
grant execute on function private.apply_billing_event(text, text, text, timestamptz, text, uuid, text, text, timestamptz, boolean)
  to service_role;

-- Tell the API to pick up the new tables (sent on commit).
notify pgrst, 'reload schema';

commit;
