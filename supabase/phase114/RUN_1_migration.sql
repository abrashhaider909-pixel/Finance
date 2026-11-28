-- RUN 1: Phase 114 organizations migration. Run once. Safe to run twice.
-- Copy of migrations/20261128130000_phase114_organizations.sql (unchanged below).

-- Phase 114: organizations, memberships and invitations.
-- Additive only: no existing table, column, function, trigger or policy is changed.
-- Safe to run twice. Undo: supabase/phase114/undo.sql
-- Checks: supabase/phase114/verify.sql (read-only)
--
-- Reads:  a signed-in member reads their own organizations and their co-members
--         through RLS. Owners and admins read their organization's invitations,
--         but never token_hash.
-- Writes: only through the SECURITY DEFINER functions in section 8. The browser has
--         no INSERT, UPDATE or DELETE on these tables. anon has no access at all.
-- Tokens: invite tokens are 64 hex characters from two gen_random_uuid() calls
--         (244 random bits, no pgcrypto needed). Only sha256(token) is stored.
-- Errors: every refusal carries a stable key in HINT (for example 'last_owner'),
--         so the app can show a friendly message. Keys are listed in section 4.
-- Rules:  owner  - everything, including delete and making other owners.
--         admin  - rename, invite members (not admins), revoke invites,
--                  change member <-> admin for non-owners other than themselves,
--                  remove members (not admins or owners).
--         member - read, leave.
--         An organization always keeps at least one owner, except when the last
--         owner's auth account is deleted (allowed by decision).
--         A user may own at most 10 organizations when creating a new one.

begin;

-- 1. Private schema for helpers (not exposed through the API) ---------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- 2. Tables -----------------------------------------------------------------
create table if not exists public.organizations (
  id         uuid        primary key default gen_random_uuid(),
  name       text        not null,
  created_by uuid        null references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_name_check
    check (name = btrim(name) and char_length(name) between 1 and 100)
);

create table if not exists public.memberships (
  organization_id uuid        not null references public.organizations (id) on delete cascade,
  user_id         uuid        not null references auth.users (id) on delete cascade,
  role            text        not null,
  created_at      timestamptz not null default now(),
  constraint memberships_pkey primary key (organization_id, user_id),
  constraint memberships_role_check check (role in ('owner', 'admin', 'member'))
);

create table if not exists public.invitations (
  id              uuid        primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id) on delete cascade,
  email           text        not null,
  role            text        not null,
  token_hash      bytea       not null,
  invited_by      uuid        null references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default (now() + interval '7 days'),
  accepted_at     timestamptz null,
  accepted_by     uuid        null references auth.users (id) on delete set null,
  revoked_at      timestamptz null,
  constraint invitations_token_hash_key unique (token_hash),
  constraint invitations_token_hash_check check (octet_length(token_hash) = 32),
  constraint invitations_email_check
    check (email = lower(btrim(email)) and char_length(email) between 3 and 320),
  constraint invitations_role_check check (role in ('admin', 'member')),
  constraint invitations_expiry_check
    check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  constraint invitations_accepted_or_revoked_check
    check (accepted_at is null or revoked_at is null)
);

-- 3. Indexes ----------------------------------------------------------------
-- memberships (organization_id, ...) is covered by the primary key.
create index if not exists memberships_user_id_idx on public.memberships (user_id);
create index if not exists invitations_org_idx on public.invitations (organization_id);
-- At most one open invitation per email per organization.
create unique index if not exists invitations_open_email_uidx
  on public.invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;

-- 4. Private helpers (internal: not executable by anon or authenticated) -----
create or replace function private.raise_error(p_key text)
returns void
language plpgsql
set search_path = ''
as $function$
declare
  v_msg  text;
  v_code text;
begin
  case p_key
    when 'not_signed_in'       then v_msg := 'Please sign in first.';                                  v_code := '42501';
    when 'email_not_confirmed' then v_msg := 'Please confirm your email address first.';               v_code := '42501';
    when 'not_allowed'         then v_msg := 'You do not have permission to do that.';                 v_code := '42501';
    when 'not_found'           then v_msg := 'Organization not found.';                                v_code := 'P0002';
    when 'not_member'          then v_msg := 'That person is not a member of this organization.';      v_code := 'P0002';
    when 'invalid_name'        then v_msg := 'Organization names must be 1 to 100 characters.';        v_code := '22023';
    when 'invalid_email'       then v_msg := 'Please enter a valid email address.';                    v_code := '22023';
    when 'invalid_role'        then v_msg := 'That role is not available.';                            v_code := '22023';
    when 'org_limit'           then v_msg := 'You can own up to 10 organizations.';                    v_code := 'P0001';
    when 'invite_limit'        then v_msg := 'This organization has too many open invitations.';       v_code := 'P0001';
    when 'last_owner'          then v_msg := 'An organization must keep at least one owner.';          v_code := 'P0001';
    when 'already_member'      then v_msg := 'This person is already a member.';                       v_code := 'P0001';
    when 'invite_invalid'      then v_msg := 'This invitation link is not valid.';                     v_code := 'P0001';
    when 'invite_expired'      then v_msg := 'This invitation has expired.';                           v_code := 'P0001';
    when 'invite_used'         then v_msg := 'This invitation has already been used.';                 v_code := 'P0001';
    when 'invite_revoked'      then v_msg := 'This invitation was cancelled.';                         v_code := 'P0001';
    when 'invite_wrong_email'  then v_msg := 'This invitation is for a different email address.';      v_code := '42501';
    else                            v_msg := 'Something went wrong.';                                  v_code := 'P0001';
  end case;
  raise exception using message = v_msg, errcode = v_code, hint = p_key;
end;
$function$;

create or replace function private.require_uid()
returns uuid
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    perform private.raise_error('not_signed_in');
  end if;
  return v_uid;
end;
$function$;

create or replace function private.hash_token(p_token text)
returns bytea
language sql
immutable
set search_path = ''
as $function$
  select sha256(convert_to(p_token, 'UTF8'));
$function$;

-- Locks the organization row (so concurrent membership changes run one at a
-- time) and returns the caller's role. Non-members get 'not_found'.
create or replace function private.lock_org(p_org uuid, p_uid uuid)
returns text
language plpgsql
set search_path = ''
as $function$
declare
  v_role text;
begin
  perform 1 from public.organizations o where o.id = p_org for update;
  if not found then
    perform private.raise_error('not_found');
  end if;
  select m.role into v_role
    from public.memberships m
   where m.organization_id = p_org and m.user_id = p_uid;
  if v_role is null then
    perform private.raise_error('not_found');
  end if;
  return v_role;
end;
$function$;

-- 5. RLS helpers (executable by authenticated, used by the policies) ---------
-- SECURITY DEFINER: they read memberships as the table owner, which skips RLS,
-- so the memberships policy can use them without recursing into itself.
create or replace function private.my_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select m.organization_id
    from public.memberships m
   where m.user_id = (select auth.uid());
$function$;

create or replace function private.org_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select m.role
    from public.memberships m
   where m.organization_id = p_org
     and m.user_id = (select auth.uid());
$function$;

-- 6. RLS and read policies ----------------------------------------------------
alter table public.organizations enable row level security;
alter table public.memberships   enable row level security;
alter table public.invitations   enable row level security;

drop policy if exists "Members can view their organizations" on public.organizations;
create policy "Members can view their organizations"
  on public.organizations
  for select
  to authenticated
  using (id in (select private.my_org_ids()));

drop policy if exists "Members can view co-members" on public.memberships;
create policy "Members can view co-members"
  on public.memberships
  for select
  to authenticated
  using (organization_id in (select private.my_org_ids()));

drop policy if exists "Owners and admins can view invitations" on public.invitations;
create policy "Owners and admins can view invitations"
  on public.invitations
  for select
  to authenticated
  using (private.org_role(organization_id) in ('owner', 'admin'));

-- 7. Triggers -----------------------------------------------------------------
create or replace function private.organizations_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists organizations_set_updated_at on public.organizations;
create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function private.organizations_set_updated_at();

-- Keeps at least one owner per organization. Allows the two cascades:
-- the organization itself is being deleted, or the auth user is being deleted.
create or replace function private.memberships_keep_an_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE' then
    if old.role <> 'owner'
       or (new.role = 'owner' and new.organization_id = old.organization_id) then
      return new;
    end if;
  elsif old.role <> 'owner' then
    return old;
  end if;

  -- Cascade from delete_organization: the organization row is already gone.
  if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  -- Cascade from deleting the auth user (allowed, even for the last owner).
  if tg_op = 'DELETE'
     and not exists (select 1 from auth.users u where u.id = old.user_id) then
    return old;
  end if;

  if not exists (
    select 1
      from public.memberships m
     where m.organization_id = old.organization_id
       and m.role = 'owner'
       and m.user_id <> old.user_id
  ) then
    perform private.raise_error('last_owner');
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

drop trigger if exists memberships_keep_an_owner on public.memberships;
create trigger memberships_keep_an_owner
  before update or delete on public.memberships
  for each row execute function private.memberships_keep_an_owner();

-- 8. Write functions (the only way the app changes these tables) ------------

-- Any signed-in user with a confirmed email. Creator becomes the owner.
create or replace function public.create_organization(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid  uuid := private.require_uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_org  uuid;
begin
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    perform private.raise_error('email_not_confirmed');
  end if;
  if char_length(v_name) not between 1 and 100 then
    perform private.raise_error('invalid_name');
  end if;

  -- One creation at a time per user, so two quick clicks cannot pass the cap together.
  perform pg_advisory_xact_lock(hashtextextended('phase114_create_org:' || v_uid::text, 0));
  if (select count(*) from public.memberships m where m.user_id = v_uid and m.role = 'owner') >= 10 then
    perform private.raise_error('org_limit');
  end if;

  insert into public.organizations (name, created_by)
  values (v_name, v_uid)
  returning id into v_org;

  insert into public.memberships (organization_id, user_id, role)
  values (v_org, v_uid, 'owner');

  return v_org;
end;
$function$;

-- Owner or admin.
create or replace function public.rename_organization(p_org uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid  uuid := private.require_uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_role text;
begin
  v_role := private.lock_org(p_org, v_uid);
  if v_role not in ('owner', 'admin') then
    perform private.raise_error('not_allowed');
  end if;
  if char_length(v_name) not between 1 and 100 then
    perform private.raise_error('invalid_name');
  end if;
  update public.organizations o
     set name = v_name
   where o.id = p_org
     and o.name is distinct from v_name;
end;
$function$;

-- Owner only. Memberships and invitations go with it (cascade).
create or replace function public.delete_organization(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid  uuid := private.require_uid();
  v_role text;
begin
  v_role := private.lock_org(p_org, v_uid);
  if v_role <> 'owner' then
    perform private.raise_error('not_allowed');
  end if;
  delete from public.organizations o where o.id = p_org;
end;
$function$;

-- Owner: admin or member. Admin: member only. Returns the plain token ONCE.
-- A new invitation for the same email replaces (revokes) the old open one.
create or replace function public.create_invitation(p_org uuid, p_email text, p_role text default 'member')
returns table (invitation_id uuid, invite_token text, invite_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid      uuid := private.require_uid();
  v_role     text;
  v_email    text := lower(btrim(coalesce(p_email, '')));
  v_new_role text := coalesce(p_role, 'member');
  v_token    text;
  v_id       uuid;
  v_expires  timestamptz;
begin
  v_role := private.lock_org(p_org, v_uid);
  if v_role not in ('owner', 'admin') then
    perform private.raise_error('not_allowed');
  end if;
  if v_new_role not in ('admin', 'member') then
    perform private.raise_error('invalid_role');
  end if;
  if v_role = 'admin' and v_new_role <> 'member' then
    perform private.raise_error('not_allowed');
  end if;
  if char_length(v_email) not between 3 and 320
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    perform private.raise_error('invalid_email');
  end if;
  if exists (
    select 1
      from public.memberships m
      join auth.users u on u.id = m.user_id
     where m.organization_id = p_org
       and lower(u.email) = v_email
  ) then
    perform private.raise_error('already_member');
  end if;
  if (
    select count(*)
      from public.invitations i
     where i.organization_id = p_org
       and i.accepted_at is null
       and i.revoked_at is null
       and i.expires_at > now()
       and i.email <> v_email
  ) >= 50 then
    perform private.raise_error('invite_limit');
  end if;

  update public.invitations i
     set revoked_at = now()
   where i.organization_id = p_org
     and i.email = v_email
     and i.accepted_at is null
     and i.revoked_at is null;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.invitations (organization_id, email, role, token_hash, invited_by)
  values (p_org, v_email, v_new_role, private.hash_token(v_token), v_uid)
  returning id, expires_at into v_id, v_expires;

  invitation_id     := v_id;
  invite_token      := v_token;
  invite_expires_at := v_expires;
  return next;
end;
$function$;

-- Owner or admin.
create or replace function public.revoke_invitation(p_invitation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid      uuid := private.require_uid();
  v_org      uuid;
  v_role     text;
  v_accepted timestamptz;
begin
  select i.organization_id into v_org from public.invitations i where i.id = p_invitation;
  if v_org is null then
    perform private.raise_error('not_found');
  end if;
  v_role := private.lock_org(v_org, v_uid);
  if v_role not in ('owner', 'admin') then
    perform private.raise_error('not_allowed');
  end if;
  select i.accepted_at into v_accepted
    from public.invitations i
   where i.id = p_invitation
     for update;
  if v_accepted is not null then
    perform private.raise_error('invite_used');
  end if;
  update public.invitations i
     set revoked_at = now()
   where i.id = p_invitation
     and i.revoked_at is null;
end;
$function$;

-- Signed-in user. The organization name is shown only when the invitation is
-- for this user's email. Status: valid, invalid, wrong_email, revoked, used,
-- expired, email_not_confirmed, already_member.
create or replace function public.preview_invitation(p_token text)
returns table (org_id uuid, org_name text, invite_role text, invite_status text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid       uuid := private.require_uid();
  v_token     text := lower(btrim(coalesce(p_token, '')));
  v_inv       record;
  v_email     text;
  v_confirmed timestamptz;
begin
  if v_token !~ '^[0-9a-f]{64}$' then
    invite_status := 'invalid';
    return next;
    return;
  end if;

  select i.organization_id, i.email, i.role, i.expires_at, i.accepted_at, i.revoked_at, o.name as oname
    into v_inv
    from public.invitations i
    join public.organizations o on o.id = i.organization_id
   where i.token_hash = private.hash_token(v_token);
  if not found then
    invite_status := 'invalid';
    return next;
    return;
  end if;

  select lower(u.email), u.email_confirmed_at into v_email, v_confirmed
    from auth.users u
   where u.id = v_uid;
  if v_inv.email is distinct from v_email then
    invite_status := 'wrong_email';
    return next;
    return;
  end if;

  org_id      := v_inv.organization_id;
  org_name    := v_inv.oname;
  invite_role := v_inv.role;
  invite_status := case
    when v_inv.revoked_at is not null then 'revoked'
    when v_inv.accepted_at is not null then 'used'
    when v_inv.expires_at <= now() then 'expired'
    when v_confirmed is null then 'email_not_confirmed'
    when exists (select 1 from public.memberships m
                  where m.organization_id = v_inv.organization_id and m.user_id = v_uid) then 'already_member'
    else 'valid'
  end;
  return next;
end;
$function$;

-- Signed-in user whose confirmed email matches the invitation. Works once.
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid       uuid := private.require_uid();
  v_token     text := lower(btrim(coalesce(p_token, '')));
  v_hash      bytea;
  v_org       uuid;
  v_inv       record;
  v_email     text;
  v_confirmed timestamptz;
begin
  if v_token !~ '^[0-9a-f]{64}$' then
    perform private.raise_error('invite_invalid');
  end if;
  v_hash := private.hash_token(v_token);

  select i.organization_id into v_org from public.invitations i where i.token_hash = v_hash;
  if v_org is null then
    perform private.raise_error('invite_invalid');
  end if;

  -- Same lock order as every other function: organization first, then invitation.
  perform 1 from public.organizations o where o.id = v_org for update;
  select i.id, i.email, i.role, i.expires_at, i.accepted_at, i.revoked_at
    into v_inv
    from public.invitations i
   where i.token_hash = v_hash
     for update;
  if not found then
    perform private.raise_error('invite_invalid');
  end if;

  select lower(u.email), u.email_confirmed_at into v_email, v_confirmed
    from auth.users u
   where u.id = v_uid;
  if v_inv.email is distinct from v_email then
    perform private.raise_error('invite_wrong_email');
  end if;
  if v_inv.revoked_at is not null then
    perform private.raise_error('invite_revoked');
  end if;
  if v_inv.accepted_at is not null then
    perform private.raise_error('invite_used');
  end if;
  if v_inv.expires_at <= now() then
    perform private.raise_error('invite_expired');
  end if;
  if v_confirmed is null then
    perform private.raise_error('email_not_confirmed');
  end if;
  if exists (select 1 from public.memberships m where m.organization_id = v_org and m.user_id = v_uid) then
    perform private.raise_error('already_member');
  end if;

  insert into public.memberships (organization_id, user_id, role)
  values (v_org, v_uid, v_inv.role);

  update public.invitations i
     set accepted_at = now(),
         accepted_by = v_uid
   where i.id = v_inv.id;

  return v_org;
end;
$function$;

-- Owner: any change (the trigger keeps one owner).
-- Admin: member <-> admin only, never for an owner, never their own role.
create or replace function public.change_member_role(p_org uuid, p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid    uuid := private.require_uid();
  v_role   text;
  v_target text;
begin
  v_role := private.lock_org(p_org, v_uid);
  if p_role is null or p_role not in ('owner', 'admin', 'member') then
    perform private.raise_error('invalid_role');
  end if;
  select m.role into v_target
    from public.memberships m
   where m.organization_id = p_org and m.user_id = p_user;
  if v_target is null then
    perform private.raise_error('not_member');
  end if;

  if v_role = 'owner' then
    null;
  elsif v_role = 'admin' then
    if p_user = v_uid or v_target = 'owner' or p_role = 'owner' then
      perform private.raise_error('not_allowed');
    end if;
  else
    perform private.raise_error('not_allowed');
  end if;

  if v_target = p_role then
    return;
  end if;

  update public.memberships m
     set role = p_role
   where m.organization_id = p_org and m.user_id = p_user;
end;
$function$;

-- Owner: anyone. Admin: members only. Removing yourself is the same as leaving.
create or replace function public.remove_member(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid    uuid := private.require_uid();
  v_role   text;
  v_target text;
begin
  v_role := private.lock_org(p_org, v_uid);
  if p_user = v_uid then
    delete from public.memberships m where m.organization_id = p_org and m.user_id = v_uid;
    return;
  end if;
  select m.role into v_target
    from public.memberships m
   where m.organization_id = p_org and m.user_id = p_user;
  if v_target is null then
    perform private.raise_error('not_member');
  end if;
  if not (v_role = 'owner' or (v_role = 'admin' and v_target = 'member')) then
    perform private.raise_error('not_allowed');
  end if;
  delete from public.memberships m where m.organization_id = p_org and m.user_id = p_user;
end;
$function$;

-- Any member. The last owner is refused by the trigger ('last_owner').
create or replace function public.leave_organization(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.lock_org(p_org, v_uid);
  delete from public.memberships m where m.organization_id = p_org and m.user_id = v_uid;
end;
$function$;

-- Any member. Needed because profiles RLS shows a user only their own row.
create or replace function public.list_org_members(p_org uuid)
returns table (member_id uuid, member_email text, member_name text, member_role text, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := private.require_uid();
begin
  if not exists (select 1 from public.memberships m where m.organization_id = p_org and m.user_id = v_uid) then
    perform private.raise_error('not_found');
  end if;
  return query
    select m.user_id, u.email::text, p.full_name::text, m.role, m.created_at
      from public.memberships m
      join auth.users u on u.id = m.user_id
      left join public.profiles p on p.id = m.user_id
     where m.organization_id = p_org
     order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, m.created_at, m.user_id;
end;
$function$;

-- 9. Grants -------------------------------------------------------------------
-- Supabase gives anon/authenticated rights on new tables and functions by
-- default, so everything is revoked first and only what is needed is granted.
revoke all on table public.organizations, public.memberships, public.invitations
  from public, anon, authenticated;
grant select on table public.organizations, public.memberships to authenticated;
-- Every invitations column except token_hash.
grant select (id, organization_id, email, role, invited_by, created_at,
              expires_at, accepted_at, accepted_by, revoked_at)
  on table public.invitations to authenticated;
grant all on table public.organizations, public.memberships, public.invitations to service_role;

revoke all on function
  private.raise_error(text),
  private.require_uid(),
  private.hash_token(text),
  private.lock_org(uuid, uuid),
  private.my_org_ids(),
  private.org_role(uuid),
  private.organizations_set_updated_at(),
  private.memberships_keep_an_owner()
  from public, anon, authenticated;
grant execute on function private.my_org_ids(), private.org_role(uuid) to authenticated;

revoke all on function
  public.create_organization(text),
  public.rename_organization(uuid, text),
  public.delete_organization(uuid),
  public.create_invitation(uuid, text, text),
  public.revoke_invitation(uuid),
  public.preview_invitation(text),
  public.accept_invitation(text),
  public.change_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid),
  public.leave_organization(uuid),
  public.list_org_members(uuid)
  from public, anon, authenticated;
grant execute on function
  public.create_organization(text),
  public.rename_organization(uuid, text),
  public.delete_organization(uuid),
  public.create_invitation(uuid, text, text),
  public.revoke_invitation(uuid),
  public.preview_invitation(text),
  public.accept_invitation(text),
  public.change_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid),
  public.leave_organization(uuid),
  public.list_org_members(uuid)
  to authenticated;

-- Tell the API to pick up the new tables and functions (sent on commit).
notify pgrst, 'reload schema';

commit;
