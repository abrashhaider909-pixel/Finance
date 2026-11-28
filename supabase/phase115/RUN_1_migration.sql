-- RUN 1: Phase 115 roles migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261128140000_phase115_roles.sql (unchanged below).

-- Phase 115: roles. One table of "what each role may do", plus transfer of ownership.
-- Safe to run twice. Undo: supabase/phase115/undo.sql
-- Checks: supabase/phase115/verify.sql (read-only). Proof: supabase/phase115/RUN_2_proof.sql
--
-- Additive, with ONE approved exception:
--   * NEW      private.role_permissions()           the role table (the single source)
--   * NEW      private.role_can(role, action)       reads the role table
--   * NEW      private.org_can(org, action)         the caller's role in org -> role_can
--   * NEW      public.transfer_ownership(org, user) owner hands over, stays on as admin
--   * REPLACED public.change_member_role(...)       same signature and error keys;
--              admins may now only manage Members (approved tightening, see below),
--              and making someone an owner respects the 10-owned cap (org_limit).
-- No table, column, policy, trigger, index or other function is changed.
-- private.raise_error is NOT changed: only existing error keys are used.
--
-- Rule for people: to touch someone who holds role R (invite as R, remove an R,
-- change a role from X to Y) you need manage_R (for a change: manage_X AND manage_Y).
--   owner  - manage_owner, manage_admin, manage_member. All owners are equal:
--            an owner may demote or remove another owner.
--   admin  - manage_member only. So an admin can no longer promote a Member to
--            Admin or demote another Admin (in Phase 114 they could, which let an
--            admin demote and then remove another admin).
--   member - none.
-- Only an owner may change their own role, and the Phase 114 trigger still keeps
-- at least one owner in every organization.
--
-- Not yet enforced by any table (names fixed now so later phases reuse them):
--   view_vault, edit_vault, manage_vault, create_share_link, view_billing, manage_billing.
--
-- Phase 114 functions that keep their own inline checks (unchanged, and they agree
-- with the role table): rename_organization (rename_org), delete_organization
-- (delete_org), create_invitation (manage_member / manage_admin), remove_member
-- (manage_member / owner), revoke_invitation (revoke_invitation), the invitations
-- RLS policy (view_invitations).
--
-- org_can is SECURITY DEFINER and NOT executable by anon or authenticated yet. A
-- later phase that uses it inside an RLS policy must grant EXECUTE to authenticated
-- and call it as (select private.org_can(...)) so it runs once per query.

begin;

-- 1. The role table ----------------------------------------------------------
-- One action per line: action, owner, admin, member. Keep this exact layout:
-- the frontend test reads the lines between the START and END markers.
create or replace function private.role_permissions()
returns table (perm_action text, can_owner boolean, can_admin boolean, can_member boolean)
language sql
immutable
set search_path = ''
as $function$
  select t.perm_action, t.can_owner, t.can_admin, t.can_member
    from (values
      -- ROLE TABLE START
      ('view_org',          true,  true,  true ),
      ('view_members',      true,  true,  true ),
      ('leave_org',         true,  true,  true ),
      ('view_invitations',  true,  true,  false),
      ('revoke_invitation', true,  true,  false),
      ('manage_member',     true,  true,  false),
      ('manage_admin',      true,  false, false),
      ('manage_owner',      true,  false, false),
      ('rename_org',        true,  true,  false),
      ('delete_org',        true,  false, false),
      ('view_vault',        true,  true,  true ),
      ('edit_vault',        true,  true,  true ),
      ('manage_vault',      true,  true,  false),
      ('create_share_link', true,  true,  false),
      ('view_billing',      true,  true,  false),
      ('manage_billing',    true,  false, false)
      -- ROLE TABLE END
    ) as t(perm_action, can_owner, can_admin, can_member);
$function$;

-- 2. role_can: true only for a known role and a known action ------------------
create or replace function private.role_can(p_role text, p_action text)
returns boolean
language sql
immutable
set search_path = ''
as $function$
  select coalesce(
    (select case p_role
              when 'owner'  then rp.can_owner
              when 'admin'  then rp.can_admin
              when 'member' then rp.can_member
            end
       from private.role_permissions() rp
      where rp.perm_action = p_action),
    false);
$function$;

-- 3. org_can: may the signed-in caller do this in this organization? -------------
-- Not a member, not signed in, unknown action: false.
create or replace function private.org_can(p_org uuid, p_action text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.role_can(private.org_role(p_org), p_action);
$function$;

-- 4. change_member_role (REPLACED: approved tightening) -----------------------
-- Same signature, same error keys as Phase 114; the Phase 114 checks run in the
-- same order, and the cap check is added at the end.
-- Owner: any change (the trigger keeps one owner).
-- Admin: Members only, so in practice no change of role at all.
-- Member: nothing.
-- Making someone an owner is refused with org_limit if they already own 10
-- organizations (same cap and lock as create_organization and transfer_ownership).
-- Setting an existing owner to owner is a no-op and is never refused.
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

  if not (private.role_can(v_role, 'manage_' || v_target)
          and private.role_can(v_role, 'manage_' || p_role))
     or (p_user = v_uid and v_role <> 'owner') then
    perform private.raise_error('not_allowed');
  end if;

  if v_target = p_role then
    return;
  end if;

  if p_role = 'owner' then
    perform pg_advisory_xact_lock(hashtextextended('phase114_create_org:' || p_user::text, 0));
    if (select count(*) from public.memberships m where m.user_id = p_user and m.role = 'owner') >= 10 then
      perform private.raise_error('org_limit');
    end if;
  end if;

  update public.memberships m
     set role = p_role
   where m.organization_id = p_org and m.user_id = p_user;
end;
$function$;

-- 5. transfer_ownership (NEW) ---------------------------------------------------
-- Owner only. The target must be a member who is not already an owner, and must
-- own fewer than 10 organizations. The target becomes owner and the caller becomes
-- admin, in one step. Error keys: not_found, not_allowed, not_member, org_limit.
create or replace function public.transfer_ownership(p_org uuid, p_user uuid)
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
  if not private.role_can(v_role, 'manage_owner') then
    perform private.raise_error('not_allowed');
  end if;
  if p_user = v_uid then
    perform private.raise_error('not_allowed');
  end if;
  select m.role into v_target
    from public.memberships m
   where m.organization_id = p_org and m.user_id = p_user;
  if v_target is null then
    perform private.raise_error('not_member');
  end if;
  if v_target = 'owner' then
    perform private.raise_error('not_allowed');
  end if;

  -- Same lock as create_organization and change_member_role, so a transfer, a
  -- promotion and a new organization for the same person cannot pass the
  -- 10-owned cap together.
  perform pg_advisory_xact_lock(hashtextextended('phase114_create_org:' || p_user::text, 0));
  if (select count(*) from public.memberships m where m.user_id = p_user and m.role = 'owner') >= 10 then
    perform private.raise_error('org_limit');
  end if;

  -- Target first, so the organization is never without an owner.
  update public.memberships m
     set role = 'owner'
   where m.organization_id = p_org and m.user_id = p_user;
  update public.memberships m
     set role = 'admin'
   where m.organization_id = p_org and m.user_id = v_uid;
end;
$function$;

-- 6. Grants -------------------------------------------------------------------
-- New functions get EXECUTE for PUBLIC by default, so revoke first.
revoke all on function
  private.role_permissions(),
  private.role_can(text, text),
  private.org_can(uuid, text)
  from public, anon, authenticated;

revoke all on function
  public.change_member_role(uuid, uuid, text),
  public.transfer_ownership(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.change_member_role(uuid, uuid, text),
  public.transfer_ownership(uuid, uuid)
  to authenticated;

-- Tell the API to pick up the new function (sent on commit).
notify pgrst, 'reload schema';

commit;
