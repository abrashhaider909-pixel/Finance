-- BEFORE picture for Phase 116. Run this BEFORE RUN_1_migration.sql and save the output.
-- Read-only: one SELECT, changes nothing. Paste all of it and click Run.
-- No secrets and no personal data: only names, settings, counts and hashes.
--
-- Expected before the migration:
--   row 2      (none)          the Phase 116 function names are still free
--   row 3      no              organizations has no seat_limit column yet
--   row 4      23 of 23        every Phase 114 and Phase 115 function is in place
--   row 5      the organizations columns, in order (name:type:nullable)
--   row 6      SELECT          authenticated may only read organizations
--   row 7      0               no organization without an owner
--   rows 10-11 the 2 functions Phase 116 replaces (accept_invitation, create_invitation):
--              definer, search_path, who may execute it, and md5 of its body
--   rows 20-40 the 21 functions Phase 116 does NOT change, one row each
--   row 50     one md5 over those 21 rows
--
-- Run it again AFTER RUN_1: rows 2, 3 and 5 change (new names, new column) and the md5
-- in rows 10-11 changes. Rows 4, 6, 7, 20-40 and 50 must be identical.
-- Run it again AFTER undo.sql: every row should match this first run (if an md5 in
-- rows 10-11 differs, the SQL editor changed whitespace or line endings: compare the
-- other fields, they must match).

with
fn(sig, is_changed) as (
  values
    -- Phase 114
    ('public.create_organization(text)',          false),
    ('public.rename_organization(uuid,text)',     false),
    ('public.delete_organization(uuid)',          false),
    ('public.create_invitation(uuid,text,text)',  true),
    ('public.revoke_invitation(uuid)',            false),
    ('public.preview_invitation(text)',           false),
    ('public.accept_invitation(text)',            true),
    ('public.change_member_role(uuid,uuid,text)', false),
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
    ('private.memberships_keep_an_owner()',       false),
    -- Phase 115
    ('private.role_permissions()',                false),
    ('private.role_can(text,text)',               false),
    ('private.org_can(uuid,text)',                false),
    ('public.transfer_ownership(uuid,uuid)',      false)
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
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
)
select v.n, v.check_name, v.value
from (
  select 1 as n, 'postgres version'::text as check_name, current_setting('server_version')::text as value

  union all
  select 2, 'Phase 116 function names already taken in public/private',
         coalesce((select string_agg(distinct pn.nspname || '.' || pp.proname, ', ')
                     from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace
                    where pn.nspname in ('public', 'private')
                      and pp.proname in ('org_seat_limit', 'org_seat_counts', 'get_org_seats')),
                  '(none)')

  union all
  select 3, 'organizations.seat_limit column present',
         case when exists (select 1 from pg_attribute pa
                            where pa.attrelid = to_regclass('public.organizations')
                              and pa.attname = 'seat_limit' and not pa.attisdropped)
              then 'yes' else 'no' end

  union all
  select 4, 'Phase 114 and 115 functions present',
         format('%s of %s', (select count(*) from fc where fc.oid is not null), (select count(*) from fc))

  union all
  select 5, 'organizations columns (name:type:nullable)',
         (select string_agg(format('%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod),
                                   case when pa.attnotnull then 'not null' else 'null' end),
                            ', ' order by pa.attnum)
            from pg_attribute pa
           where pa.attrelid = to_regclass('public.organizations')
             and pa.attnum > 0 and not pa.attisdropped)

  union all
  select 6, 'authenticated table privileges on organizations',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                    where has_table_privilege('authenticated', to_regclass('public.organizations'), ap.p)), 'none')

  union all
  select 7, 'organizations without an owner',
         (select count(*) from public.organizations o
           where not exists (select 1 from public.memberships m
                              where m.organization_id = o.id and m.role = 'owner'))::text

  union all
  select 8, 'organizations / memberships / open invitations (info)',
         format('%s / %s / %s',
                (select count(*) from public.organizations),
                (select count(*) from public.memberships),
                (select count(*) from public.invitations i
                  where i.accepted_at is null and i.revoked_at is null and i.expires_at > now()))

  union all
  select 9 + row_number() over (order by fd.sig)::int, 'replaced function ' || fd.sig, fd.detail
    from fd
   where fd.is_changed

  union all
  select 19 + row_number() over (order by fd.sig)::int, 'unchanged function ' || fd.sig, fd.detail
    from fd
   where not fd.is_changed

  union all
  select 50, 'fingerprint of the 21 functions Phase 116 does not change',
         md5(string_agg(fd.sig || ' ' || fd.detail, ' | ' order by fd.sig))
    from fd
   where not fd.is_changed
) as v
order by v.n;
