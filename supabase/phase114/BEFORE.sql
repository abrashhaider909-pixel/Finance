-- BEFORE picture for Phase 114. Run this BEFORE RUN_1_migration.sql and save the output.
-- Read-only: one SELECT, changes nothing. Paste all of it and click Run.
-- Expected before the migration:
--   rows 3-5   false (the three tables do not exist yet)
--   row 6      false, or true with row 7 = 0 objects (then tell Claude: undo must keep the schema)
--   row 8      (none)
--   rows 11-12 true (the migration needs gen_random_uuid and sha256 in pg_catalog)
--   rows 13-14 true (the migration reads auth.users.email_confirmed_at and profiles.full_name)
-- Row 9 (where pgcrypto lives) is for information only: the migration does not use pgcrypto.
-- Row 16 never shows secrets: only the pgrst.db_schemas entry is read, if it is set there.

select v.n, v.check_name, v.value
from (values
  (1,  'postgres version',
       current_setting('server_version')),
  (2,  'postgres version number',
       current_setting('server_version_num')),
  (3,  'table public.organizations exists',
       (to_regclass('public.organizations') is not null)::text),
  (4,  'table public.memberships exists',
       (to_regclass('public.memberships') is not null)::text),
  (5,  'table public.invitations exists',
       (to_regclass('public.invitations') is not null)::text),
  (6,  'schema private exists',
       (exists (select 1 from pg_namespace where nspname = 'private'))::text),
  (7,  'objects already in schema private',
       ((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private')
      + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'))::text),
  (8,  'Phase 114 function names already taken in public/private',
       coalesce((select string_agg(distinct n.nspname || '.' || p.proname, ', ')
                   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private')
                    and p.proname in ('create_organization', 'rename_organization', 'delete_organization',
                                      'create_invitation', 'revoke_invitation', 'preview_invitation',
                                      'accept_invitation', 'change_member_role', 'remove_member',
                                      'leave_organization', 'list_org_members', 'raise_error',
                                      'require_uid', 'hash_token', 'lock_org', 'my_org_ids', 'org_role',
                                      'organizations_set_updated_at', 'memberships_keep_an_owner')),
                '(none)')),
  (9,  'pgcrypto schema (info only)',
       coalesce((select n.nspname::text from pg_extension e join pg_namespace n on n.oid = e.extnamespace
                  where e.extname = 'pgcrypto'), '(not installed)')),
  (10, 'pgcrypto version (info only)',
       coalesce((select e.extversion::text from pg_extension e where e.extname = 'pgcrypto'), '(not installed)')),
  (11, 'gen_random_uuid in pg_catalog',
       (exists (select 1 from pg_proc where proname = 'gen_random_uuid'
                 and pronamespace = 'pg_catalog'::regnamespace))::text),
  (12, 'sha256 in pg_catalog',
       (exists (select 1 from pg_proc where proname = 'sha256'
                 and pronamespace = 'pg_catalog'::regnamespace))::text),
  (13, 'auth.users.email_confirmed_at exists',
       (exists (select 1 from information_schema.columns
                where table_schema = 'auth' and table_name = 'users'
                  and column_name = 'email_confirmed_at'))::text),
  (14, 'public.profiles.full_name exists',
       (exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'profiles'
                  and column_name = 'full_name'))::text),
  (15, 'default privileges in schema public (info)',
       coalesce((select string_agg(format('%s %s: %s', pg_get_userbyid(d.defaclrole), d.defaclobjtype,
                                          d.defaclacl::text), ' | ' order by d.defaclrole, d.defaclobjtype)
                   from pg_default_acl d
                  where d.defaclnamespace = 'public'::regnamespace), '(none)')),
  (16, 'API exposed schemas set on authenticator role (info)',
       coalesce((select string_agg(c, '; ')
                   from pg_roles r, unnest(r.rolconfig) c
                  where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                '(not set here: check Settings > API > Exposed schemas)'))
) as v(n, check_name, value)
order by v.n;
