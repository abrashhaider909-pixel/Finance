-- BEFORE picture: run this BEFORE RUN_1_migration.sql and save the output.
-- Read-only. undo.sql step 3 should match what this shows for profiles.
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('profiles', 'licenses', 'saved_calculations')
  and grantee in ('anon', 'authenticated', 'PUBLIC')
order by table_name, grantee, privilege_type;
