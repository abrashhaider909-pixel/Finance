-- RUN 1: Phase 116 team seats migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261128150000_phase116_team.sql (unchanged below).

-- Phase 116: team seats. A per-organization seat limit, ready for plans later.
-- Safe to run twice. Undo: supabase/phase116/undo.sql
-- Checks: supabase/phase116/verify.sql (read-only). Proof: supabase/phase116/RUN_2_proof.sql
--
-- Additive, with TWO approved replacements:
--   * NEW      public.organizations.seat_limit       integer, null = no limit (the default
--              for every organization, existing and new). 1 to 1000 when set.
--              Readable by members (table SELECT, as before). Nobody writes it from the
--              browser: authenticated and anon have no INSERT or UPDATE on the table.
--              Set by an admin in the SQL editor, or later by the plans code (service_role).
--   * NEW      private.org_seat_limit(org)          the ONLY place the limit is read.
--              Phases 119-124 change only this body (for example: the override column,
--              else the plan's seats). The invite and accept functions stay as they are.
--   * NEW      private.org_seat_counts(org, email)  members, and open invitations (not
--              accepted, not cancelled, not expired), leaving out one email if given.
--   * NEW      public.get_org_seats(org)            any member: limit, member count,
--              open-invitation count. Non-members get not_found.
--   * REPLACED public.create_invitation(...)        Phase 114 body unchanged, plus one
--              seat check added LAST, after every existing check and before any write.
--   * REPLACED public.accept_invitation(...)        Phase 114 body unchanged, plus one
--              seat check added LAST, after every existing check and before any write.
-- No other table, column, function, trigger, index, policy or grant is changed.
-- private.raise_error is NOT changed (decision D3): raise_error('seat_limit') falls into
-- its "else" branch, which still sends HINT = 'seat_limit'. The app shows the friendly text.
--
-- What a seat is (decision D2): every member, owner included, plus every open invitation.
--   Inviting:  refused with seat_limit when members + open invitations for OTHER emails
--              + 1 would be more than the limit. A new invitation for an email that
--              already has an open one replaces it, so it is not counted twice.
--   Accepting: refused with seat_limit when members + 1 would be more than the limit
--              (the invitation being accepted already held its seat; this catches a
--              limit lowered after the invitation was sent).
--   Members are never removed automatically. An organization over its limit keeps
--   everyone, but cannot invite or accept until it is under the limit again.
--   Both functions already lock the organization row first (FOR UPDATE), so two
--   invitations or acceptances at the same moment cannot pass the limit together.
--
-- Error keys: all Phase 114 keys, plus seat_limit (hint only).

begin;

-- 1. The column ----------------------------------------------------------------
alter table public.organizations
  add column if not exists seat_limit integer null;

alter table public.organizations drop constraint if exists organizations_seat_limit_check;
alter table public.organizations
  add constraint organizations_seat_limit_check
  check (seat_limit is null or seat_limit between 1 and 1000);

-- 2. Private helpers (internal: not executable by anon or authenticated) ---------
-- Called from SECURITY DEFINER functions, so they read the tables as the owner.
create or replace function private.org_seat_limit(p_org uuid)
returns integer
language sql
stable
set search_path = ''
as $function$
  select o.seat_limit
    from public.organizations o
   where o.id = p_org;
$function$;

create or replace function private.org_seat_counts(p_org uuid, p_except_email text default null)
returns table (sc_members integer, sc_open_invites integer)
language sql
stable
set search_path = ''
as $function$
  select
    (select count(*)::integer
       from public.memberships m
      where m.organization_id = p_org),
    (select count(*)::integer
       from public.invitations i
      where i.organization_id = p_org
        and i.accepted_at is null
        and i.revoked_at is null
        and i.expires_at > now()
        and i.email is distinct from p_except_email);
$function$;

-- 3. create_invitation (REPLACED: seat check added last) -------------------------
-- Owner: admin or member. Admin: member only. Returns the plain token ONCE.
-- A new invitation for the same email replaces (revokes) the old open one.
-- Phase 116: refused with seat_limit when the organization has no free seat.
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
  v_limit    integer;
  v_used     integer;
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

  -- Phase 116 seat check (last check, before any write). The open invitation for
  -- this same email is about to be replaced, so it is not counted.
  v_limit := private.org_seat_limit(p_org);
  if v_limit is not null then
    select sc.sc_members + sc.sc_open_invites into v_used
      from private.org_seat_counts(p_org, v_email) sc;
    if v_used + 1 > v_limit then
      perform private.raise_error('seat_limit');
    end if;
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

-- 4. accept_invitation (REPLACED: seat check added last) -------------------------
-- Signed-in user whose confirmed email matches the invitation. Works once.
-- Phase 116: refused with seat_limit when one more member would pass the limit.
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
  v_limit     integer;
  v_members   integer;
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

  -- Phase 116 seat check (last check, before any write). Members only: this
  -- invitation already held its seat, so only a lowered limit can refuse here.
  v_limit := private.org_seat_limit(v_org);
  if v_limit is not null then
    select sc.sc_members into v_members
      from private.org_seat_counts(v_org, null) sc;
    if v_members + 1 > v_limit then
      perform private.raise_error('seat_limit');
    end if;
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

-- 5. get_org_seats (NEW) -----------------------------------------------------------
-- Any member. seat_limit null means no limit. Non-members get not_found.
create or replace function public.get_org_seats(p_org uuid)
returns table (seat_limit integer, member_count integer, open_invite_count integer)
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
    select private.org_seat_limit(p_org), sc.sc_members, sc.sc_open_invites
      from private.org_seat_counts(p_org, null) sc;
end;
$function$;

-- 6. Grants -------------------------------------------------------------------
-- New functions get EXECUTE for PUBLIC by default, so revoke first.
-- No table grant changes: authenticated keeps SELECT only on organizations (which
-- covers the new column for reading), anon keeps nothing.
revoke all on function
  private.org_seat_limit(uuid),
  private.org_seat_counts(uuid, text)
  from public, anon, authenticated;

revoke all on function
  public.create_invitation(uuid, text, text),
  public.accept_invitation(text),
  public.get_org_seats(uuid)
  from public, anon, authenticated;
grant execute on function
  public.create_invitation(uuid, text, text),
  public.accept_invitation(text),
  public.get_org_seats(uuid)
  to authenticated;

-- Tell the API to pick up the new column and function (sent on commit).
notify pgrst, 'reload schema';

commit;
