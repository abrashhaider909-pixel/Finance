-- Phase 116 undo for 20261128150000_phase116_team.sql.
-- Run only to roll back. Safe to run twice.
-- 1. Puts back the Phase 114 bodies of public.create_invitation and
--    public.accept_invitation (copied unchanged from
--    20261128130000_phase114_organizations.sql), with the same grants.
--    That removes the seat checks.
-- 2. Drops ONLY what Phase 116 added: public.get_org_seats,
--    private.org_seat_counts, private.org_seat_limit, the check constraint
--    organizations_seat_limit_check and the column organizations.seat_limit.
--    Any seat limits that were set are lost (with decision D1 there are none:
--    check first with
--      select count(*) from public.organizations where seat_limit is not null;).
-- No other table, row, policy, trigger or function is touched. Members and
-- invitations created while Phase 116 was live stay as they are (ordinary data).
-- Afterwards, BEFORE.sql should show the same rows as your first BEFORE run.

begin;

-- 1. Phase 114 create_invitation, unchanged.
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

revoke all on function public.create_invitation(uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_invitation(uuid, text, text) to authenticated;

-- 2. Phase 114 accept_invitation, unchanged.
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

revoke all on function public.accept_invitation(text) from public, anon, authenticated;
grant execute on function public.accept_invitation(text) to authenticated;

-- 3. What Phase 116 added (callers first, then the column).
drop function if exists public.get_org_seats(uuid);
drop function if exists private.org_seat_counts(uuid, text);
drop function if exists private.org_seat_limit(uuid);

alter table public.organizations drop constraint if exists organizations_seat_limit_check;
alter table public.organizations drop column if exists seat_limit;

notify pgrst, 'reload schema';

commit;
