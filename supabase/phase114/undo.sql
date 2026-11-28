-- Phase 114 undo for 20261128130000_phase114_organizations.sql.
-- Run only to roll back. Safe to run twice.
-- Removes ONLY what Phase 114 added. No existing table, function or policy is touched.
--
-- WARNING: this deletes every organization, membership and invitation (the
-- three tables are dropped). Their policies, triggers and indexes go with them.
--
-- The schema "private" is dropped only if it is empty afterwards. If BEFORE.sql
-- showed that "private" already existed before Phase 114, delete step 4.

begin;

-- 1. App functions.
drop function if exists public.create_organization(text);
drop function if exists public.rename_organization(uuid, text);
drop function if exists public.delete_organization(uuid);
drop function if exists public.create_invitation(uuid, text, text);
drop function if exists public.revoke_invitation(uuid);
drop function if exists public.preview_invitation(text);
drop function if exists public.accept_invitation(text);
drop function if exists public.change_member_role(uuid, uuid, text);
drop function if exists public.remove_member(uuid, uuid);
drop function if exists public.leave_organization(uuid);
drop function if exists public.list_org_members(uuid);

-- 2. Tables (children first). Policies, triggers and indexes are dropped with them.
drop table if exists public.invitations;
drop table if exists public.memberships;
drop table if exists public.organizations;

-- 3. Private helpers and trigger functions.
drop function if exists private.memberships_keep_an_owner();
drop function if exists private.organizations_set_updated_at();
drop function if exists private.org_role(uuid);
drop function if exists private.my_org_ids();
drop function if exists private.lock_org(uuid, uuid);
drop function if exists private.hash_token(text);
drop function if exists private.require_uid();
drop function if exists private.raise_error(text);

-- 4. The private schema, only if nothing else lives in it.
do $$
begin
  drop schema if exists private;
exception when dependent_objects_still_exist then
  raise notice 'schema private still holds other objects, so it was kept';
end
$$;

notify pgrst, 'reload schema';

commit;
