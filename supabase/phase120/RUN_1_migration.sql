-- RUN 1: Phase 120 subscriptions migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261129110000_phase120_subscriptions.sql (unchanged below).
-- It changes no existing object: it only adds the two subscription tables and their functions.

-- Phase 120: subscriptions. RECORDS ONLY: which person or organization holds which plan,
-- in what state, until when. Nothing reads them yet, so no feature changes (enforcement is
-- Phase 121). Nothing here depends on one payment provider.
-- Safe to run twice. Undo: supabase/phase120/undo.sql
-- Checks: supabase/phase120/verify.sql (read-only). Proof: supabase/phase120/RUN_2_proof.sql
--
-- NEW (additive only; no existing table, column, function, trigger, policy or grant
-- is changed):
--   * public.subscriptions         one row per subscription. The holder is a person
--              (user_id) OR an organization (organization_id), never both, never neither
--              (D2). The plan must fit the holder: plans.audience 'personal' for a person,
--              'organization' for an organization, 'both' for either (D4, checked by a
--              trigger when the row is written). Status words are our own (D5):
--              trialing, active, past_due, paused, canceled, expired. At most one LIVE
--              row (trialing, active, past_due, paused) per person and per organization
--              (D6). The holder and the provider never change after insert; a new holder
--              means a new row. Deleting the person or organization deletes their rows (D3).
--   * public.plan_provider_prices  a provider's price or variant id -> a plan id. Seeded
--              EMPTY (D15): the live webhook keeps using its env vars; Phase 125 seeds the
--              new provider's prices. Retire a price with is_active = false.
--   * private.subscription_grants_plan(status, period_end, at)  the ONE rule (D8, D9):
--              trialing, active or past_due, and either no end or before end + 7 days.
--   * private.user_plan(user, at)  the plan a person holds right now, else 'free' (D7).
--   * private.org_plan(org, at)    the plan an organization holds right now, else 'free'.
--              Personal and organization plans never mix (D10): user_plan reads only rows
--              with that user_id, org_plan only rows with that organization_id. Membership
--              is never read. A retired plan (is_active = false) is still returned.
--   * private.subscriptions_set_updated_at / subscriptions_check_audience /
--     subscriptions_keep_holder / plan_provider_prices_set_updated_at   triggers
--
-- Who may do what:
--   anon           nothing (no table privilege, no USAGE on schema private).
--   authenticated  SELECT on public.subscriptions only, every column EXCEPT
--                  provider_customer_id and provider_subscription_id (D11), and only:
--                  their own rows, and the rows of organizations where their role has
--                  view_billing (owner, admin; from private.role_permissions through
--                  private.org_can, which authenticated may already execute since Phase 117).
--                  Nothing on public.plan_provider_prices. No writes at all.
--   service_role   SELECT, INSERT, UPDATE on both tables. No DELETE (D12): a subscription
--                  ends by a status change. No TRUNCATE, REFERENCES or TRIGGER.
--   The 7 new functions are callable by nobody but the owner. Phase 121 will call
--   user_plan / org_plan from inside the existing SECURITY DEFINER limit functions.
--   No new function in schema public.
--
-- Refusals use Postgres's own SQLSTATEs and add no error key (D13): a plan that does
-- not fit the holder, or a change of holder or provider, is 23514 (check violation).
--
-- NOT changed (and checked by verify.sql): public.profiles, public.licenses,
-- public.noorfinance_licenses, the Phase 119 tables and their seed, private.plan_limit,
-- private.plan_switch, private.vault_limits, private.share_limits, private.org_seat_limit,
-- organizations.seat_limit, every Vault / share / organization function,
-- private.role_permissions, private.org_can, public.open_share_link, the webhook, the
-- licence endpoints, the pricing page and all app code.

begin;

-- 1. Tables ------------------------------------------------------------------------
create table if not exists public.subscriptions (
  id                       uuid        primary key default gen_random_uuid(),
  user_id                  uuid        null,
  organization_id          uuid        null,
  plan_id                  text        not null,
  status                   text        not null,
  current_period_start     timestamptz null,
  current_period_end       timestamptz null,
  cancel_at_period_end     boolean     not null default false,
  provider                 text        not null,
  provider_customer_id     text        null,
  provider_subscription_id text        null,
  provider_price_id        text        null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint subscriptions_user_fkey
    foreign key (user_id) references auth.users (id)
    on update restrict on delete cascade,
  constraint subscriptions_organization_fkey
    foreign key (organization_id) references public.organizations (id)
    on update restrict on delete cascade,
  constraint subscriptions_plan_fkey
    foreign key (plan_id) references public.plans (id)
    on update restrict on delete restrict,
  -- Exactly one holder: a person or an organization.
  constraint subscriptions_one_holder_check
    check (num_nonnulls(user_id, organization_id) = 1),
  constraint subscriptions_status_check
    check (status in ('trialing', 'active', 'past_due', 'paused', 'canceled', 'expired')),
  constraint subscriptions_period_check
    check (current_period_start is null or current_period_end is null
           or current_period_end > current_period_start),
  -- A provider is a short lower-case name, not a fixed list (D14): a new provider
  -- needs no migration. 'manual' is an admin grant.
  constraint subscriptions_provider_check
    check (provider ~ '^[a-z][a-z0-9_]{1,31}$'),
  constraint subscriptions_provider_ids_check
    check ((provider_customer_id is null
            or (provider_customer_id = btrim(provider_customer_id)
                and char_length(provider_customer_id) between 1 and 255))
       and (provider_subscription_id is null
            or (provider_subscription_id = btrim(provider_subscription_id)
                and char_length(provider_subscription_id) between 1 and 255))
       and (provider_price_id is null
            or (provider_price_id = btrim(provider_price_id)
                and char_length(provider_price_id) between 1 and 255))),
  -- An admin grant has no provider customer or subscription.
  constraint subscriptions_manual_check
    check (provider <> 'manual'
           or (provider_customer_id is null and provider_subscription_id is null))
);

-- One LIVE subscription per person and per organization. 'paused' is live here (it can
-- resume) but does not give the plan (private.subscription_grants_plan).
create unique index if not exists subscriptions_live_user_uidx
  on public.subscriptions (user_id)
  where user_id is not null and status in ('trialing', 'active', 'past_due', 'paused');

create unique index if not exists subscriptions_live_org_uidx
  on public.subscriptions (organization_id)
  where organization_id is not null and status in ('trialing', 'active', 'past_due', 'paused');

-- One provider subscription maps to one row.
create unique index if not exists subscriptions_provider_sub_uidx
  on public.subscriptions (provider, provider_subscription_id)
  where provider_subscription_id is not null;

-- For the foreign keys (cascades), the read policies and the plan functions.
create index if not exists subscriptions_user_idx
  on public.subscriptions (user_id)
  where user_id is not null;

create index if not exists subscriptions_org_idx
  on public.subscriptions (organization_id)
  where organization_id is not null;

create index if not exists subscriptions_plan_idx
  on public.subscriptions (plan_id);

create table if not exists public.plan_provider_prices (
  provider          text        not null,
  provider_price_id text        not null,
  plan_id           text        not null,
  billing_interval  text        null,
  is_active         boolean     not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint plan_provider_prices_pkey primary key (provider, provider_price_id),
  constraint plan_provider_prices_plan_fkey
    foreign key (plan_id) references public.plans (id)
    on update restrict on delete restrict,
  constraint plan_provider_prices_provider_check
    check (provider ~ '^[a-z][a-z0-9_]{1,31}$'),
  constraint plan_provider_prices_price_id_check
    check (provider_price_id = btrim(provider_price_id)
           and char_length(provider_price_id) between 1 and 255),
  constraint plan_provider_prices_interval_check
    check (billing_interval is null or billing_interval in ('month', 'year', 'once'))
);

-- The primary key covers provider; this covers the plan foreign key.
create index if not exists plan_provider_prices_plan_idx
  on public.plan_provider_prices (plan_id);

-- 2. Triggers ------------------------------------------------------------------------
-- updated_at is set by the database on every update.
create or replace function private.subscriptions_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

-- The plan must fit the holder (D4). An unknown plan is left to the foreign key (23503);
-- a missing or double holder is left to subscriptions_one_holder_check (23514).
create or replace function private.subscriptions_check_audience()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_audience text;
begin
  select p.audience into v_audience
    from public.plans p
   where p.id = new.plan_id;
  if not found then
    return new;
  end if;
  if (new.user_id is not null and v_audience not in ('personal', 'both'))
     or (new.organization_id is not null and v_audience not in ('organization', 'both')) then
    raise exception using
      errcode = '23514',
      message = format('Plan %s cannot be held by %s.', new.plan_id,
                       case when new.user_id is not null then 'a person' else 'an organization' end);
  end if;
  return new;
end;
$function$;

-- The holder and the provider never change. A new holder means a new row.
create or replace function private.subscriptions_keep_holder()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.user_id is distinct from old.user_id
     or new.organization_id is distinct from old.organization_id
     or new.provider is distinct from old.provider then
    raise exception using
      errcode = '23514',
      message = 'The holder and provider of a subscription cannot change. Add a new subscription instead.';
  end if;
  return new;
end;
$function$;

drop trigger if exists subscriptions_check_audience on public.subscriptions;
create trigger subscriptions_check_audience
  before insert or update of plan_id, user_id, organization_id on public.subscriptions
  for each row execute function private.subscriptions_check_audience();

drop trigger if exists subscriptions_keep_holder on public.subscriptions;
create trigger subscriptions_keep_holder
  before update on public.subscriptions
  for each row execute function private.subscriptions_keep_holder();

drop trigger if exists subscriptions_set_updated_at on public.subscriptions;
create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function private.subscriptions_set_updated_at();

create or replace function private.plan_provider_prices_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists plan_provider_prices_set_updated_at on public.plan_provider_prices;
create trigger plan_provider_prices_set_updated_at
  before update on public.plan_provider_prices
  for each row execute function private.plan_provider_prices_set_updated_at();

-- 3. Read access: RLS (the browser gets SELECT on some columns only) ----------------
alter table public.subscriptions enable row level security;
alter table public.plan_provider_prices enable row level security;

drop policy if exists "People can view their own subscriptions" on public.subscriptions;
create policy "People can view their own subscriptions"
  on public.subscriptions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Billing viewers can view organization subscriptions" on public.subscriptions;
create policy "Billing viewers can view organization subscriptions"
  on public.subscriptions
  for select
  to authenticated
  using (organization_id is not null
         and (select private.org_can(organization_id, 'view_billing')));

-- public.plan_provider_prices has no policy: the browser reads nothing there.

-- 4. Which plan a holder has right now (internal: nobody but the owner may call them) --
-- The one rule (D8, D9). Fails closed: anything unknown or NULL gives false.
-- STABLE, not IMMUTABLE: adding an interval to a timestamptz depends on the time zone.
create or replace function private.subscription_grants_plan(p_status text, p_period_end timestamptz, p_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $function$
  select coalesce(
    p_at is not null
    and p_status in ('trialing', 'active', 'past_due')
    and (p_period_end is null or p_at < p_period_end + interval '7 days'),
    false);
$function$;

-- A person's plan. No row, or a row that gives nothing: 'free'.
create or replace function private.user_plan(p_user uuid, p_at timestamptz default now())
returns text
language sql
stable
set search_path = ''
as $function$
  select coalesce(
    (select s.plan_id
       from public.subscriptions s
      where p_user is not null
        and s.user_id = p_user
        and s.status in ('trialing', 'active', 'past_due', 'paused')
        and private.subscription_grants_plan(s.status, s.current_period_end, p_at)
      order by s.created_at desc, s.id
      limit 1),
    'free');
$function$;

-- An organization's plan. No row, or a row that gives nothing: 'free'.
create or replace function private.org_plan(p_org uuid, p_at timestamptz default now())
returns text
language sql
stable
set search_path = ''
as $function$
  select coalesce(
    (select s.plan_id
       from public.subscriptions s
      where p_org is not null
        and s.organization_id = p_org
        and s.status in ('trialing', 'active', 'past_due', 'paused')
        and private.subscription_grants_plan(s.status, s.current_period_end, p_at)
      order by s.created_at desc, s.id
      limit 1),
    'free');
$function$;

-- 5. Grants ------------------------------------------------------------------------
-- New tables and functions get default privileges, so everything is revoked first.
-- Nobody gets DELETE, TRUNCATE, REFERENCES or TRIGGER.
revoke all on table public.subscriptions, public.plan_provider_prices
  from public, anon, authenticated, service_role;

-- Every column except the provider's customer and subscription ids (D11).
grant select (id, user_id, organization_id, plan_id, status,
              current_period_start, current_period_end, cancel_at_period_end,
              provider, provider_price_id, created_at, updated_at)
  on table public.subscriptions to authenticated;

grant select, insert, update on table public.subscriptions, public.plan_provider_prices
  to service_role;

revoke all on function
  private.subscriptions_set_updated_at(),
  private.subscriptions_check_audience(),
  private.subscriptions_keep_holder(),
  private.plan_provider_prices_set_updated_at(),
  private.subscription_grants_plan(text, timestamptz, timestamptz),
  private.user_plan(uuid, timestamptz),
  private.org_plan(uuid, timestamptz)
  from public, anon, authenticated;

-- Tell the API to pick up the new tables (sent on commit).
notify pgrst, 'reload schema';

commit;
