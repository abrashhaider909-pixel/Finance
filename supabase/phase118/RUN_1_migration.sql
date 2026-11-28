-- RUN 1: Phase 118 share links migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261128170000_phase118_share_links.sql (unchanged below).
-- It changes no existing object: it only adds the share-links table and its functions.

-- Phase 118: share links for Vault deals. A link shows a read-only SNAPSHOT of a
-- deal (taken when the link is made) to anyone who has the link, signed in or not.
-- Safe to run twice. Undo: supabase/phase118/undo.sql (run it BEFORE any Phase 117 undo)
-- Checks: supabase/phase118/verify.sql (read-only). Proof: supabase/phase118/RUN_2_proof.sql
--
-- NEW (additive only; no existing table, column, function, trigger, policy or grant
-- is changed):
--   * public.vault_share_links                   one row per link. Stores only
--              sha256(token), never the token. Holds a snapshot of the deal's
--              calculator, title (or the sharer's title override), inputs and results.
--              Deal deleted / organization deleted -> its links are deleted (cascade).
--              Creator's account deleted -> created_by becomes null; their personal
--              deals (and so those links) are already deleted by the Phase 117 trigger.
--              Hard ceiling: a link can never live longer than 90 days (CHECK).
--   * private.share_limits(user, org)           the ONLY place the caps are read:
--              sharing on, 5 open links per deal, 50 open personal links per person,
--              200 open links per organization, 100 links created per person per day,
--              expiry 1, 7 or 30 days, default 7, plan maximum 30.
--              Plans change only this body later.
--   * private.share_error(key)                  refusals for sharing (key in HINT):
--              share_limit, invalid_expiry, invalid_title, sharing_off.
--              not_found / not_allowed come from the Phase 117 private.vault_error.
--   * private.share_deal_for_link / share_link_for_change    who may share / revoke
--   * private.purge_share_links()               admin only (SQL editor): deletes links
--              that expired or were revoked more than 30 days ago.
--   * public.create_share_link(deal, days, title)  returns the plain token ONCE
--   * public.revoke_share_link(link)
--   * public.revoke_deal_share_links(deal)      revokes every link of one deal
--   * public.open_share_link(token)             THE ONLY function anon may call.
--              Returns at most one row: calculator_type, title, inputs, results,
--              shared_at, expires_at. A malformed, unknown, expired or revoked token,
--              or a deleted deal, organization or account, all give the same answer:
--              zero rows, never an error.
--              Counts views approximately: at most one view per link per minute.
--              Stores nothing about the viewer (no IP, no user id).
--
-- Who may do what (from the Phase 115 role table, through private.org_can):
--   personal deal      only its owner may share it, see its links and revoke them.
--                      Anyone else gets not_found.
--   organization deal  create_share_link (owner, admin): share any deal of the
--                      organization, see ALL its links (whoever made them), revoke any.
--                      A member: not_allowed. Not a member: not_found.
--   A creator who leaves the organization: their links stay (owners and admins
--   can still see and revoke them).
--
-- Reading links: RLS (SELECT only, signed-in users) plus column grants. token_hash and
-- the snap_* columns can NOT be read by the browser. anon can not read the table.
-- Error keys (HINT): not_signed_in, not_found, not_allowed, share_limit,
--   invalid_expiry, invalid_title, sharing_off.

begin;

-- 1. The caps: the ONLY place they are read -------------------------------------
create or replace function private.share_limits(p_user uuid, p_org uuid)
returns table (sl_enabled         boolean,
               sl_links_per_deal  integer,
               sl_open_per_user   integer,
               sl_open_per_org    integer,
               sl_created_per_day integer,
               sl_default_days    integer,
               sl_max_days        integer,
               sl_day_choices     integer[])
language sql
stable
set search_path = ''
as $function$
  select true, 5, 50, 200, 100, 7, 30, array[1, 7, 30];
$function$;

-- 2. Sharing refusals. Same shape as private.vault_error: the key goes in HINT.
create or replace function private.share_error(p_key text)
returns void
language plpgsql
set search_path = ''
as $function$
declare
  v_msg  text;
  v_code text;
begin
  case p_key
    when 'share_limit'    then v_msg := 'Too many share links. Revoke some links first.';    v_code := 'P0001';
    when 'invalid_expiry' then v_msg := 'Choose how long the link works: 1, 7 or 30 days.';  v_code := '22023';
    when 'invalid_title'  then v_msg := 'Shared titles must be 1 to 200 characters.';        v_code := '22023';
    when 'sharing_off'    then v_msg := 'Sharing is not available on this plan.';            v_code := 'P0001';
    else                       v_msg := 'Something went wrong.';                             v_code := 'P0001';
  end case;
  raise exception using message = v_msg, errcode = v_code, hint = p_key;
end;
$function$;

-- 3. The table ------------------------------------------------------------------------
create table if not exists public.vault_share_links (
  id                   uuid        primary key default gen_random_uuid(),
  deal_id              uuid        not null references public.vault_deals (id) on delete cascade,
  organization_id      uuid        null references public.organizations (id) on delete cascade,
  created_by           uuid        null references auth.users (id) on delete set null,
  token_hash           bytea       not null,
  snap_calculator_type text        not null,
  snap_title           text        not null,
  snap_inputs          jsonb       not null,
  snap_results         jsonb       not null,
  created_at           timestamptz not null default now(),
  expires_at           timestamptz not null,
  revoked_at           timestamptz null,
  view_count           integer     not null default 0,
  last_viewed_at       timestamptz null,
  constraint vault_share_links_token_hash_key unique (token_hash),
  constraint vault_share_links_token_hash_check check (octet_length(token_hash) = 32),
  constraint vault_share_links_owner_check
    check ((organization_id is null and created_by is not null) or organization_id is not null),
  constraint vault_share_links_expiry_check
    check (expires_at > created_at and expires_at <= created_at + interval '90 days'),
  constraint vault_share_links_revoked_check
    check (revoked_at is null or revoked_at >= created_at),
  constraint vault_share_links_calculator_type_check
    check (snap_calculator_type = btrim(snap_calculator_type) and char_length(snap_calculator_type) between 1 and 100),
  constraint vault_share_links_title_check
    check (snap_title = btrim(snap_title) and char_length(snap_title) between 1 and 200),
  constraint vault_share_links_inputs_check  check (jsonb_typeof(snap_inputs) = 'object'),
  constraint vault_share_links_results_check check (jsonb_typeof(snap_results) = 'object'),
  constraint vault_share_links_view_count_check check (view_count >= 0)
);

create index if not exists vault_share_links_deal_idx
  on public.vault_share_links (deal_id);
create index if not exists vault_share_links_org_idx
  on public.vault_share_links (organization_id)
  where organization_id is not null;
create index if not exists vault_share_links_created_by_idx
  on public.vault_share_links (created_by, created_at desc);

-- 4. Read access: RLS (the browser gets SELECT on some columns only) ----------------
alter table public.vault_share_links enable row level security;

drop policy if exists "Deal owners can view their personal share links" on public.vault_share_links;
create policy "Deal owners can view their personal share links"
  on public.vault_share_links
  for select
  to authenticated
  using (organization_id is null and created_by = (select auth.uid()));

drop policy if exists "Owners and admins can view organization share links" on public.vault_share_links;
create policy "Owners and admins can view organization share links"
  on public.vault_share_links
  for select
  to authenticated
  using (organization_id is not null
         and (select private.org_can(organization_id, 'create_share_link')));

-- 5. Who may share this deal? ----------------------------------------------------------
-- Locks the organization row (FOR SHARE, organization first, as in Phases 114 and 117)
-- and then the deal (FOR SHARE: an edit or delete of the deal waits until the snapshot
-- is taken). Returns the deal, or refuses:
--   not_found   no such deal, someone else's personal deal, or not a member
--   not_allowed a member of the organization without create_share_link
create or replace function private.share_deal_for_link(p_deal_id uuid, p_uid uuid)
returns public.vault_deals
language plpgsql
set search_path = ''
as $function$
declare
  v_org  uuid;
  v_deal public.vault_deals;
begin
  select d.organization_id into v_org
    from public.vault_deals d
   where d.id = p_deal_id;
  if not found then
    perform private.vault_error('not_found');
  end if;
  if v_org is not null then
    perform 1 from public.organizations o where o.id = v_org for share;
  end if;

  select d.* into v_deal
    from public.vault_deals d
   where d.id = p_deal_id
     for share;
  if not found then
    perform private.vault_error('not_found');
  end if;

  if v_deal.organization_id is null then
    if v_deal.created_by is distinct from p_uid then
      perform private.vault_error('not_found');
    end if;
  elsif private.org_role(v_deal.organization_id) is null then
    perform private.vault_error('not_found');
  elsif not coalesce(private.org_can(v_deal.organization_id, 'create_share_link'), false) then
    perform private.vault_error('not_allowed');
  end if;
  return v_deal;
end;
$function$;

-- 6. Who may revoke this link? Same rules, on the link. Locks organization, then link.
create or replace function private.share_link_for_change(p_link_id uuid, p_uid uuid)
returns public.vault_share_links
language plpgsql
set search_path = ''
as $function$
declare
  v_org  uuid;
  v_link public.vault_share_links;
begin
  select s.organization_id into v_org
    from public.vault_share_links s
   where s.id = p_link_id;
  if not found then
    perform private.vault_error('not_found');
  end if;
  if v_org is not null then
    perform 1 from public.organizations o where o.id = v_org for share;
  end if;

  select s.* into v_link
    from public.vault_share_links s
   where s.id = p_link_id
     for update;
  if not found then
    perform private.vault_error('not_found');
  end if;

  if v_link.organization_id is null then
    if v_link.created_by is distinct from p_uid then
      perform private.vault_error('not_found');
    end if;
  elsif private.org_role(v_link.organization_id) is null then
    perform private.vault_error('not_found');
  elsif not coalesce(private.org_can(v_link.organization_id, 'create_share_link'), false) then
    perform private.vault_error('not_allowed');
  end if;
  return v_link;
end;
$function$;

-- 7. App functions ----------------------------------------------------------------------

-- Makes a link. p_days null = the default (7). p_title null = the deal's own title;
-- otherwise it is trimmed and saved ONLY on the snapshot (the deal keeps its title).
-- The plain token is returned once and never stored.
-- Caps, checked in this order: open links of this deal, open personal links of this
-- person (personal deal) or open links of the organization (organization deal),
-- links this person made in the last 24 hours. Revoked and expired links are not open.
create or replace function public.create_share_link(
  p_deal_id uuid,
  p_days    integer default null,
  p_title   text    default null)
returns table (link_id uuid, share_token text, link_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid     uuid := private.require_uid();
  v_deal    public.vault_deals;
  v_limits  record;
  v_days    integer;
  v_title   text;
  v_count   integer;
  v_token   text;
  v_id      uuid;
  v_expires timestamptz;
begin
  v_deal := private.share_deal_for_link(p_deal_id, v_uid);

  select sl.* into v_limits from private.share_limits(v_uid, v_deal.organization_id) sl;
  if not coalesce(v_limits.sl_enabled, false) then
    perform private.share_error('sharing_off');
  end if;

  v_days := coalesce(p_days, v_limits.sl_default_days);
  if v_days is null
     or not coalesce(v_days = any (v_limits.sl_day_choices), false)
     or v_days > v_limits.sl_max_days then
    perform private.share_error('invalid_expiry');
  end if;

  v_title := case when p_title is null then v_deal.title else btrim(p_title) end;
  if v_title is null or char_length(v_title) not between 1 and 200 then
    perform private.share_error('invalid_title');
  end if;

  -- One writer at a time per person (daily cap) and per organization (organization cap).
  -- Always the person first, then the organization.
  perform private.vault_lock(v_uid, null);
  if v_deal.organization_id is not null then
    perform private.vault_lock(v_uid, v_deal.organization_id);
  end if;

  select count(*)::integer into v_count
    from public.vault_share_links s
   where s.deal_id = v_deal.id
     and s.revoked_at is null
     and s.expires_at > now();
  if v_count >= v_limits.sl_links_per_deal then
    perform private.share_error('share_limit');
  end if;

  if v_deal.organization_id is null then
    select count(*)::integer into v_count
      from public.vault_share_links s
     where s.organization_id is null
       and s.created_by = v_uid
       and s.revoked_at is null
       and s.expires_at > now();
    if v_count >= v_limits.sl_open_per_user then
      perform private.share_error('share_limit');
    end if;
  else
    select count(*)::integer into v_count
      from public.vault_share_links s
     where s.organization_id = v_deal.organization_id
       and s.revoked_at is null
       and s.expires_at > now();
    if v_count >= v_limits.sl_open_per_org then
      perform private.share_error('share_limit');
    end if;
  end if;

  select count(*)::integer into v_count
    from public.vault_share_links s
   where s.created_by = v_uid
     and s.created_at > now() - interval '1 day';
  if v_count >= v_limits.sl_created_per_day then
    perform private.share_error('share_limit');
  end if;

  -- 64 hex characters from two random UUIDs (244 random bits), as Phase 114 invites.
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.vault_share_links as s
    (deal_id, organization_id, created_by, token_hash,
     snap_calculator_type, snap_title, snap_inputs, snap_results, expires_at)
  values
    (v_deal.id, v_deal.organization_id, v_uid, private.hash_token(v_token),
     v_deal.calculator_type, v_title, v_deal.inputs, v_deal.results,
     now() + make_interval(days => v_days))
  returning s.id, s.expires_at into v_id, v_expires;

  link_id         := v_id;
  share_token     := v_token;
  link_expires_at := v_expires;
  return next;
end;
$function$;

-- Revokes one link. Revoking a link that is already revoked changes nothing.
create or replace function public.revoke_share_link(p_link_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid  uuid := private.require_uid();
  v_link public.vault_share_links;
begin
  v_link := private.share_link_for_change(p_link_id, v_uid);
  if v_link.revoked_at is null then
    update public.vault_share_links s
       set revoked_at = now()
     where s.id = v_link.id;
  end if;
end;
$function$;

-- Revokes every link of one deal that is not revoked yet. Returns how many.
-- Same rules as create_share_link (personal: the owner; organization: create_share_link).
create or replace function public.revoke_deal_share_links(p_deal_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid  uuid := private.require_uid();
  v_deal public.vault_deals;
  v_n    integer;
begin
  v_deal := private.share_deal_for_link(p_deal_id, v_uid);
  update public.vault_share_links s
     set revoked_at = now()
   where s.deal_id = v_deal.id
     and s.revoked_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

-- The public read. Callable by anon and by signed-in users. Reads ONE table, only the
-- snapshot columns, by the token's hash. Zero rows for anything that is not an open link.
-- The view count goes up by one at most once a minute per link (approximate on purpose).
create or replace function public.open_share_link(p_token text)
returns table (calculator_type text,
               title           text,
               inputs          jsonb,
               results         jsonb,
               shared_at       timestamptz,
               expires_at      timestamptz)
language sql
volatile
security definer
set search_path = ''
as $function$
  with t as (
    select private.hash_token(lower(btrim(p_token))) as h
     where lower(btrim(coalesce(p_token, ''))) ~ '^[0-9a-f]{64}$'
  ),
  l as (
    select s.id, s.snap_calculator_type, s.snap_title, s.snap_inputs, s.snap_results,
           s.created_at, s.expires_at
      from public.vault_share_links s
      join t on s.token_hash = t.h
     where s.revoked_at is null
       and s.expires_at > now()
  ),
  bump as (
    update public.vault_share_links s
       set view_count     = s.view_count + 1,
           last_viewed_at = now()
      from l
     where s.id = l.id
       and (s.last_viewed_at is null or s.last_viewed_at < now() - interval '1 minute')
    returning s.id
  )
  select l.snap_calculator_type, l.snap_title, l.snap_inputs, l.snap_results,
         l.created_at, l.expires_at
    from l;
$function$;

-- 8. Housekeeping (admin only, SQL editor) ------------------------------------------
-- select private.purge_share_links();   returns how many links were deleted.
create or replace function private.purge_share_links()
returns integer
language plpgsql
set search_path = ''
as $function$
declare
  v_n integer;
begin
  delete from public.vault_share_links s
   where (s.revoked_at is not null and s.revoked_at < now() - interval '30 days')
      or s.expires_at < now() - interval '30 days';
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

-- 9. Grants ------------------------------------------------------------------------
-- New tables and functions get default privileges, so everything is revoked first.
revoke all on table public.vault_share_links from public, anon, authenticated, service_role;
-- Every column except token_hash and the snapshot (snap_*).
grant select (id, deal_id, organization_id, created_by, created_at,
              expires_at, revoked_at, view_count, last_viewed_at)
  on table public.vault_share_links to authenticated;
grant select, insert, update, delete on table public.vault_share_links to service_role;

revoke all on function
  private.share_limits(uuid, uuid),
  private.share_error(text),
  private.share_deal_for_link(uuid, uuid),
  private.share_link_for_change(uuid, uuid),
  private.purge_share_links()
  from public, anon, authenticated;

revoke all on function
  public.create_share_link(uuid, integer, text),
  public.revoke_share_link(uuid),
  public.revoke_deal_share_links(uuid),
  public.open_share_link(text)
  from public, anon, authenticated;
grant execute on function
  public.create_share_link(uuid, integer, text),
  public.revoke_share_link(uuid),
  public.revoke_deal_share_links(uuid)
  to authenticated;
-- The only function in the Vault area that anon may call.
grant execute on function public.open_share_link(text) to anon, authenticated;

-- Tell the API to pick up the new table and functions (sent on commit).
notify pgrst, 'reload schema';

commit;
