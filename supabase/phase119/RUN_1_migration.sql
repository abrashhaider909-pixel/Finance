-- RUN 1: Phase 119 plans and entitlements migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261129100000_phase119_plans.sql (unchanged below).
-- It changes no existing object: it only adds the three catalogue tables and their functions.

-- Phase 119: plans and entitlements. The catalogue ONLY: it defines and stores plans
-- and their limits. Nothing reads it yet, so no feature changes (enforcement is Phase 121).
-- Safe to run twice. Undo: supabase/phase119/undo.sql
-- Checks: supabase/phase119/verify.sql (read-only). Proof: supabase/phase119/RUN_2_proof.sql
--
-- NEW (additive only; no existing table, column, function, trigger, policy or grant
-- is changed):
--   * public.plans              one row per plan: free, basic (hidden, legacy licences),
--              pro, team, enterprise. A plan says who may hold it (audience): a person,
--              an organization, or both (decision D2). No price, currency or payment
--              provider id is stored here (D13): Phase 120 maps a provider's prices to
--              plan ids, so nothing depends on one provider. Plans are retired with
--              is_active = false, never deleted (D15).
--   * public.entitlements       one row per limit or switch, with its kind ('limit' or
--              'switch'), unit, and scope (which account it applies to).
--   * public.plan_entitlements  the value of one entitlement in one plan. A limit has
--              either a number (0 or more) or unlimited = true (D7); a switch has
--              true/false. A plan has a row only for the entitlements whose scope fits
--              its audience. The (entitlement_key, kind) foreign key makes a row's kind
--              always match its entitlement.
--   * private.plan_limit(plan, key)   the number, NULL = unlimited (same rule as
--              organizations.seat_limit). Unknown plan, unknown key, a switch key or a
--              missing row: 0 (fail closed, D8). A retired plan (is_active = false) still
--              answers, so people on it keep their limits.
--   * private.plan_switch(plan, key)  true/false. Unknown plan, key or row: false (D8).
--   * private.plans_set_updated_at / private.plan_entitlements_set_updated_at  triggers
--
-- Who may do what:
--   anon           nothing (no table privilege, no USAGE on schema private).
--   authenticated  SELECT only (D6): every entitlement, the PUBLIC plans, and the values
--                  of the public plans. The hidden 'basic' plan is not visible.
--                  Nobody in the browser may INSERT, UPDATE, DELETE or TRUNCATE.
--   service_role   SELECT, INSERT, UPDATE, DELETE (the admin edits values in the SQL
--                  editor as postgres, which owns the tables).
--   The two helpers are callable by nobody but the owner. Phase 121 will call them
--   from inside the existing limit functions, which run inside SECURITY DEFINER callers.
--
-- Free has EXACTLY today's values (D3), so switching on enforcement later changes
-- nothing for anyone: 500 personal deals, 2000 per organization, 262144 bytes per deal,
-- sharing on, 5 open links per deal, 50 per person, 200 per organization, 100 new links
-- per person per day, links up to 30 days, seats unlimited. Paid values are placeholders
-- (D4) and are read by nothing in Phase 119.
--
-- NOT changed (and checked by verify.sql): private.vault_limits, private.share_limits,
-- private.org_seat_limit, private.org_seat_counts, every Vault / share / organization
-- function, private.raise_error, private.share_error, private.role_permissions,
-- private.org_can, public.open_share_link, organizations.seat_limit (still a manual
-- override, D14), public.profiles, public.licenses, the webhook and all app code.

begin;

-- 1. Tables ------------------------------------------------------------------------
create table if not exists public.plans (
  id          text        primary key,
  name        text        not null,
  description text        null,
  audience    text        not null,
  is_public   boolean     not null default true,
  is_active   boolean     not null default true,
  sort_order  integer     not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint plans_id_check
    check (id ~ '^[a-z][a-z0-9_]{1,31}$'),
  constraint plans_name_check
    check (name = btrim(name) and char_length(name) between 1 and 50),
  constraint plans_description_check
    check (description is null or char_length(description) <= 500),
  constraint plans_audience_check
    check (audience in ('personal', 'organization', 'both'))
);

create table if not exists public.entitlements (
  key         text        primary key,
  kind        text        not null,
  unit        text        null,
  scope       text        not null,
  description text        not null,
  created_at  timestamptz not null default now(),
  constraint entitlements_key_check
    check (char_length(key) <= 64 and key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  constraint entitlements_kind_check
    check (kind in ('limit', 'switch')),
  constraint entitlements_unit_check
    check ((kind = 'limit' and unit is not null and unit in ('count', 'bytes', 'days'))
        or (kind = 'switch' and unit is null)),
  constraint entitlements_scope_check
    check (scope in ('personal', 'organization', 'both')),
  constraint entitlements_description_check
    check (description = btrim(description) and char_length(description) between 1 and 300),
  -- Target of the (entitlement_key, kind) foreign key below.
  constraint entitlements_key_kind_key unique (key, kind)
);

create table if not exists public.plan_entitlements (
  plan_id         text        not null,
  entitlement_key text        not null,
  kind            text        not null,
  limit_value     integer     null,
  unlimited       boolean     not null default false,
  switch_value    boolean     null,
  updated_at      timestamptz not null default now(),
  constraint plan_entitlements_pkey primary key (plan_id, entitlement_key),
  constraint plan_entitlements_plan_fkey
    foreign key (plan_id) references public.plans (id)
    on update restrict on delete restrict,
  constraint plan_entitlements_entitlement_fkey
    foreign key (entitlement_key, kind) references public.entitlements (key, kind)
    on update restrict on delete restrict,
  constraint plan_entitlements_limit_value_check
    check (limit_value is null or limit_value >= 0),
  -- A limit: a number XOR unlimited, never a switch value.
  -- A switch: true/false, never a number, never unlimited.
  constraint plan_entitlements_value_check
    check ((kind = 'limit' and switch_value is null and ((limit_value is not null) <> unlimited))
        or (kind = 'switch' and limit_value is null and not unlimited and switch_value is not null))
);

-- The primary key covers plan_id; this covers the entitlement foreign key.
create index if not exists plan_entitlements_entitlement_idx
  on public.plan_entitlements (entitlement_key, kind);

-- 2. updated_at is set by the database on every update ------------------------------
create or replace function private.plans_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists plans_set_updated_at on public.plans;
create trigger plans_set_updated_at
  before update on public.plans
  for each row execute function private.plans_set_updated_at();

create or replace function private.plan_entitlements_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists plan_entitlements_set_updated_at on public.plan_entitlements;
create trigger plan_entitlements_set_updated_at
  before update on public.plan_entitlements
  for each row execute function private.plan_entitlements_set_updated_at();

-- 3. Read access: RLS (the browser gets SELECT only) ----------------------------------
alter table public.plans enable row level security;
alter table public.entitlements enable row level security;
alter table public.plan_entitlements enable row level security;

drop policy if exists "Signed-in users can view public plans" on public.plans;
create policy "Signed-in users can view public plans"
  on public.plans
  for select
  to authenticated
  using (is_public);

drop policy if exists "Signed-in users can view entitlements" on public.entitlements;
create policy "Signed-in users can view entitlements"
  on public.entitlements
  for select
  to authenticated
  using (true);

drop policy if exists "Signed-in users can view entitlements of public plans" on public.plan_entitlements;
create policy "Signed-in users can view entitlements of public plans"
  on public.plan_entitlements
  for select
  to authenticated
  using (exists (select 1
                   from public.plans p
                  where p.id = plan_entitlements.plan_id
                    and p.is_public));

-- 4. Helpers (internal: nobody but the owner may call them) ---------------------------
-- The number for one limit of one plan. NULL = unlimited. Anything unknown: 0.
create or replace function private.plan_limit(p_plan text, p_key text)
returns integer
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_limit     integer;
  v_unlimited boolean;
begin
  select pe.limit_value, pe.unlimited
    into v_limit, v_unlimited
    from public.plan_entitlements pe
   where pe.plan_id = p_plan
     and pe.entitlement_key = p_key
     and pe.kind = 'limit';
  if not found then
    return 0;
  end if;
  if v_unlimited then
    return null;
  end if;
  return coalesce(v_limit, 0);
end;
$function$;

-- One switch of one plan. Anything unknown: false.
create or replace function private.plan_switch(p_plan text, p_key text)
returns boolean
language sql
stable
set search_path = ''
as $function$
  select coalesce(
    (select pe.switch_value
       from public.plan_entitlements pe
      where pe.plan_id = p_plan
        and pe.entitlement_key = p_key
        and pe.kind = 'switch'),
    false);
$function$;

-- 5. The seed ------------------------------------------------------------------------
-- Inserts only what is missing; never changes a row an admin has edited.
-- plan_entitlements value: a number, 'unlimited', or 'true' / 'false' for a switch.
-- A key with no entitlement makes the insert fail (kind would be null), so a typo
-- cannot be skipped silently.
-- PLAN SEED START
insert into public.plans (id, name, description, audience, is_public, is_active, sort_order) values
  ('free',       'Free',       'Everyone starts here.',                                       'both',         true,  true, 10),
  ('basic',      'Basic',      'Older paid plan sold with licence keys. Hidden; kept so those licences can move to plans.', 'personal', false, true, 20),
  ('pro',        'Pro',        'For one person.',                                             'personal',     true,  true, 30),
  ('team',       'Team',       'For an organization.',                                        'organization', true,  true, 40),
  ('enterprise', 'Enterprise', 'For banks and large organizations.',                          'both',         true,  true, 50)
on conflict (id) do nothing;

insert into public.entitlements (key, kind, unit, scope, description) values
  ('vault.personal_deals',  'limit',  'count', 'personal',     'Deals in a person''s personal vault.'),
  ('vault.org_deals',       'limit',  'count', 'organization', 'Deals in an organization''s vault.'),
  ('vault.deal_bytes',      'limit',  'bytes', 'both',         'Size of one deal: inputs and results together.'),
  ('share.enabled',         'switch', null,    'both',         'Share links can be made.'),
  ('share.links_per_deal',  'limit',  'count', 'both',         'Open share links per deal.'),
  ('share.open_personal',   'limit',  'count', 'personal',     'Open share links for one person''s personal deals.'),
  ('share.open_org',        'limit',  'count', 'organization', 'Open share links per organization.'),
  ('share.created_per_day', 'limit',  'count', 'personal',     'New share links one person may make per day.'),
  ('share.max_days',        'limit',  'days',  'both',         'Longest a share link may last, in days.'),
  ('org.seats',             'limit',  'count', 'organization', 'Seats: members plus open invitations.'),
  ('api.access',            'switch', null,    'both',         'May use the API (from Phase 122).'),
  ('calculators.basic',     'switch', null,    'both',         'Basic calculators without the free-run limit.'),
  ('calculators.pro',       'switch', null,    'both',         'Pro calculators and Pro analysis.')
on conflict (key) do nothing;

insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value)
select s.plan_id,
       s.entitlement_key,
       e.kind,
       case when e.kind = 'limit' and s.v <> 'unlimited' then s.v::integer end,
       (e.kind = 'limit' and s.v = 'unlimited'),
       case when e.kind = 'switch' then s.v::boolean end
  from (values
    -- free (both): today's values exactly
    ('free',       'vault.personal_deals',  '500'),
    ('free',       'vault.org_deals',       '2000'),
    ('free',       'vault.deal_bytes',      '262144'),
    ('free',       'share.enabled',         'true'),
    ('free',       'share.links_per_deal',  '5'),
    ('free',       'share.open_personal',   '50'),
    ('free',       'share.open_org',        '200'),
    ('free',       'share.created_per_day', '100'),
    ('free',       'share.max_days',        '30'),
    ('free',       'org.seats',             'unlimited'),
    ('free',       'api.access',            'false'),
    ('free',       'calculators.basic',     'false'),
    ('free',       'calculators.pro',       'false'),
    -- basic (personal, hidden)
    ('basic',      'vault.personal_deals',  '500'),
    ('basic',      'vault.deal_bytes',      '262144'),
    ('basic',      'share.enabled',         'true'),
    ('basic',      'share.links_per_deal',  '5'),
    ('basic',      'share.open_personal',   '50'),
    ('basic',      'share.created_per_day', '100'),
    ('basic',      'share.max_days',        '30'),
    ('basic',      'api.access',            'false'),
    ('basic',      'calculators.basic',     'true'),
    ('basic',      'calculators.pro',       'false'),
    -- pro (personal)
    ('pro',        'vault.personal_deals',  '5000'),
    ('pro',        'vault.deal_bytes',      '262144'),
    ('pro',        'share.enabled',         'true'),
    ('pro',        'share.links_per_deal',  '10'),
    ('pro',        'share.open_personal',   '200'),
    ('pro',        'share.created_per_day', '200'),
    ('pro',        'share.max_days',        '30'),
    ('pro',        'api.access',            'true'),
    ('pro',        'calculators.basic',     'true'),
    ('pro',        'calculators.pro',       'true'),
    -- team (organization)
    ('team',       'vault.org_deals',       '10000'),
    ('team',       'vault.deal_bytes',      '262144'),
    ('team',       'share.enabled',         'true'),
    ('team',       'share.links_per_deal',  '10'),
    ('team',       'share.open_org',        '1000'),
    ('team',       'share.max_days',        '30'),
    ('team',       'org.seats',             '10'),
    ('team',       'api.access',            'true'),
    ('team',       'calculators.basic',     'true'),
    ('team',       'calculators.pro',       'true'),
    -- enterprise (both)
    ('enterprise', 'vault.personal_deals',  'unlimited'),
    ('enterprise', 'vault.org_deals',       'unlimited'),
    ('enterprise', 'vault.deal_bytes',      '262144'),
    ('enterprise', 'share.enabled',         'true'),
    ('enterprise', 'share.links_per_deal',  'unlimited'),
    ('enterprise', 'share.open_personal',   'unlimited'),
    ('enterprise', 'share.open_org',        'unlimited'),
    ('enterprise', 'share.created_per_day', '1000'),
    ('enterprise', 'share.max_days',        '30'),
    ('enterprise', 'org.seats',             'unlimited'),
    ('enterprise', 'api.access',            'true'),
    ('enterprise', 'calculators.basic',     'true'),
    ('enterprise', 'calculators.pro',       'true')
  ) as s(plan_id, entitlement_key, v)
  left join public.entitlements e on e.key = s.entitlement_key
on conflict (plan_id, entitlement_key) do nothing;
-- PLAN SEED END

-- 6. Grants ------------------------------------------------------------------------
-- New tables and functions get default privileges, so everything is revoked first.
-- Nobody gets TRUNCATE, REFERENCES or TRIGGER.
revoke all on table public.plans, public.entitlements, public.plan_entitlements
  from public, anon, authenticated, service_role;
grant select on table public.plans, public.entitlements, public.plan_entitlements
  to authenticated;
grant select, insert, update, delete on table public.plans, public.entitlements, public.plan_entitlements
  to service_role;

revoke all on function
  private.plan_limit(text, text),
  private.plan_switch(text, text),
  private.plans_set_updated_at(),
  private.plan_entitlements_set_updated_at()
  from public, anon, authenticated;

-- Tell the API to pick up the new tables (sent on commit).
notify pgrst, 'reload schema';

commit;
