-- Phase 115 undo for 20261128140000_phase115_roles.sql.
-- Run only to roll back. Safe to run twice.
-- 1. Puts back the Phase 114 body of public.change_member_role (copied unchanged
--    from 20261128130000_phase114_organizations.sql), with the same grants.
--    That also removes the Phase 115 rules in it: admins manage Members only,
--    and the 10-owned cap when making someone an owner.
-- 2. Drops ONLY what Phase 115 added: public.transfer_ownership, private.org_can,
--    private.role_can, private.role_permissions.
-- No table, row, policy, trigger or other function is touched. Ownership that was
-- transferred while Phase 115 was live stays as it is (it is ordinary data).
-- The schema "private" is kept (Phase 114 objects live in it).
-- Afterwards, BEFORE.sql should show the same function rows as your first BEFORE run.

begin;

-- 1. Phase 114 change_member_role, unchanged.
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

revoke all on function public.change_member_role(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.change_member_role(uuid, uuid, text) to authenticated;

-- 2. What Phase 115 added (callers first).
drop function if exists public.transfer_ownership(uuid, uuid);
drop function if exists private.org_can(uuid, text);
drop function if exists private.role_can(text, text);
drop function if exists private.role_permissions();

notify pgrst, 'reload schema';

commit;
