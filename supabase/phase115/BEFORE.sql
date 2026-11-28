-- BEFORE picture for Phase 115. Run this BEFORE RUN_1_migration.sql and save the output.
-- Read-only: one SELECT, changes nothing. Paste all of it and click Run.
-- No secrets and no personal data: only names, settings, counts and hashes.
--
-- Expected before the migration:
--   row 2      (none)          the Phase 115 names are still free
--   row 3      19 of 19        every Phase 114 function is in place
--   row 4      0               no organization without an owner
--   rows 10-28 one row per Phase 114 function: definer, search_path, who may
--              execute it, and md5 of its body
--   row 29     one md5 over the 18 functions that Phase 115 does NOT change
--
-- Run it again AFTER RUN_1: only row 2 (now lists the 4 new names) and the
-- change_member_role row should differ. Row 29 must be identical.
-- Run it again AFTER undo.sql: every function row should match this first run
-- (if the change_member_role md5 differs, the SQL editor changed whitespace or
-- line endings: compare the other fields, they must match).

with
fn(sig, is_changed) as (
  values
    ('public.create_organization(text)',          false),
    ('public.rename_organization(uuid,text)',     false),
    ('public.delete_organization(uuid)',          false),
    ('public.create_invitation(uuid,text,text)',  false),
    ('public.revoke_invitation(uuid)',            false),
    ('public.preview_invitation(text)',           false),
    ('public.accept_invitation(text)',            false),
    ('public.change_member_role(uuid,uuid,text)', true),
    ('public.remove_member(uuid,uuid)',           false),
    ('public.leave_organization(uuid)',           false),
    ('public.list_org_members(uuid)',             false),
    ('private.raise_error(text)',                 false),
    ('private.require_uid()',                     false),
    ('private.hash_token(text)',                  false),
    ('private.lock_org(uuid,uuid)',               false),
    ('private.my_org_ids()',                      false),
    ('private.org_role(uuid)',                    false),
    ('private.organizations_set_updated_at()',    false),
    ('private.memberships_keep_an_owner()',       false)
),
fc as (
  select fn.sig, fn.is_changed, to_regprocedure(fn.sig) as oid from fn
),
fd as (
  select fc.sig, fc.is_changed,
         case when fc.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('public', fc.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from fc left join pg_proc p on p.oid = fc.oid
)
select v.n, v.check_name, v.value
from (
  select 1 as n, 'postgres version'::text as check_name, current_setting('server_version')::text as value

  union all
  select 2, 'Phase 115 function names already taken in public/private',
         coalesce((select string_agg(distinct n.nspname || '.' || p.proname, ', ')
                     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname in ('public', 'private')
                      and p.proname in ('role_permissions', 'role_can', 'org_can', 'transfer_ownership')),
                  '(none)')

  union all
  select 3, 'Phase 114 functions present',
         format('%s of %s', (select count(*) from fc where fc.oid is not null), (select count(*) from fc))

  union all
  select 4, 'organizations without an owner',
         (select count(*) from public.organizations o
           where not exists (select 1 from public.memberships m
                              where m.organization_id = o.id and m.role = 'owner'))::text

  union all
  select 5, 'memberships by role (info)',
         coalesce((select string_agg(format('%s=%s', r.role, r.n), ', ' order by r.role)
                     from (select m.role, count(*) as n from public.memberships m group by m.role) r),
                  '(none)')

  union all
  select 6, 'organizations (info)', (select count(*) from public.organizations)::text

  union all
  select 9 + row_number() over (order by fd.sig)::int, 'function ' || fd.sig, fd.detail
    from fd

  union all
  select 29, 'fingerprint of the 18 functions Phase 115 does not change',
         md5(string_agg(fd.sig || ' ' || fd.detail, ' | ' order by fd.sig))
    from fd
   where not fd.is_changed
) as v
order by v.n;
