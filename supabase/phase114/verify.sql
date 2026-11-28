-- Phase 114 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- Row 0 is the summary: expect "N ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- The behaviour tests (who may do what) come in RUN_2_proof.sql (next step).

with
t(name) as (
  values ('organizations'), ('memberships'), ('invitations')
),
tc as (
  select t.name, to_regclass('public.' || t.name) as oid from t
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
fn(sig, want_definer, want_auth) as (
  values
    ('public.create_organization(text)',              true,  true),
    ('public.rename_organization(uuid,text)',         true,  true),
    ('public.delete_organization(uuid)',              true,  true),
    ('public.create_invitation(uuid,text,text)',      true,  true),
    ('public.revoke_invitation(uuid)',                true,  true),
    ('public.preview_invitation(text)',               true,  true),
    ('public.accept_invitation(text)',                true,  true),
    ('public.change_member_role(uuid,uuid,text)',     true,  true),
    ('public.remove_member(uuid,uuid)',               true,  true),
    ('public.leave_organization(uuid)',               true,  true),
    ('public.list_org_members(uuid)',                 true,  true),
    ('private.my_org_ids()',                          true,  true),
    ('private.org_role(uuid)',                        true,  true),
    ('private.memberships_keep_an_owner()',           true,  false),
    ('private.raise_error(text)',                     false, false),
    ('private.require_uid()',                         false, false),
    ('private.hash_token(text)',                      false, false),
    ('private.lock_org(uuid,uuid)',                   false, false),
    ('private.organizations_set_updated_at()',        false, false)
),
fc as (
  select fn.*, to_regprocedure(fn.sig) as oid from fn
),
checks(sec, item, expected, actual) as (
  -- 1. Tables exist, RLS on, FORCE RLS off (FORCE would make the helpers recurse).
  select 1, ('table ' || tc.name)::text, 'exists, rls on, force off'::text,
         case when tc.oid is null then 'missing'
              else format('exists, rls %s, force %s',
                          case when c.relrowsecurity then 'on' else 'off' end,
                          case when c.relforcerowsecurity then 'on' else 'off' end)
         end
    from tc left join pg_class c on c.oid = tc.oid

  union all
  -- 2. anon: no privileges at all (table or column level, direct or via PUBLIC).
  select 2, 'anon privileges on ' || tc.name, 'none',
         coalesce((select string_agg(a.p, ',' order by a.p) from all_privs a
                    where has_table_privilege('anon', tc.oid, a.p)
                       or (a.p in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
                           and has_any_column_privilege('anon', tc.oid, a.p))), 'none')
    from tc

  union all
  -- 3. authenticated: table-level SELECT only on organizations and memberships;
  --    nothing table-level on invitations (column SELECT only, see 4).
  select 3, 'authenticated table privileges on ' || tc.name,
         case tc.name when 'invitations' then 'none' else 'SELECT' end,
         coalesce((select string_agg(a.p, ',' order by a.p) from all_privs a
                    where has_table_privilege('authenticated', tc.oid, a.p)), 'none')
    from tc

  union all
  select 3, 'authenticated column INSERT/UPDATE/REFERENCES on ' || tc.name, 'none',
         coalesce((select string_agg(a.p, ',' order by a.p) from all_privs a
                    where a.p in ('INSERT', 'UPDATE', 'REFERENCES')
                      and has_any_column_privilege('authenticated', tc.oid, a.p)), 'none')
    from tc

  union all
  -- 4. invitations: every column readable except token_hash.
  select 4, 'invitations columns authenticated can read',
         'accepted_at,accepted_by,created_at,email,expires_at,id,invited_by,organization_id,revoked_at,role',
         coalesce((select string_agg(a.attname::text, ',' order by a.attname)
                     from pg_attribute a
                    where a.attrelid = to_regclass('public.invitations')
                      and a.attnum > 0 and not a.attisdropped
                      and has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT')), 'none')

  union all
  select 4, 'invitations.token_hash readable by authenticated', 'false',
         coalesce((select has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT')::text
                     from pg_attribute a
                    where a.attrelid = to_regclass('public.invitations') and a.attname = 'token_hash'),
                  'missing')

  union all
  -- 5. No grants to PUBLIC on the three tables.
  select 5, 'PUBLIC grants on the 3 tables', '0',
         (select count(*) from tc join pg_class c on c.oid = tc.oid
            cross join lateral aclexplode(c.relacl) x
           where x.grantee = 0)::text

  union all
  -- 6. Policies: exactly one SELECT policy for authenticated on each table.
  select 6, 'policies on ' || tc.name, '1 policy, cmd SELECT, roles authenticated',
         (select format('%s policy, cmd %s, roles %s', count(*),
                        coalesce(string_agg(distinct p.cmd, ','), '-'),
                        coalesce(string_agg(distinct array_to_string(p.roles, ','), ','), '-'))
            from pg_policies p
           where p.schemaname = 'public' and p.tablename = tc.name)
    from tc

  union all
  -- 7. Functions: definer where expected, search_path = '', anon never,
  --    authenticated only for the app functions and the two RLS helpers.
  select 7, 'function ' || fc.sig,
         format('definer=%s search_path=search_path="" anon=false authenticated=%s',
                fc.want_definer::text, fc.want_auth::text),
         case when fc.oid is null then 'missing'
              else format('definer=%s search_path=%s anon=%s authenticated=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', fc.oid, 'EXECUTE')::text)
         end
    from fc left join pg_proc p on p.oid = fc.oid

  union all
  -- 8. Schema private: usable by authenticated (for the RLS helpers), not by anon.
  select 8, 'schema private usage', 'anon=false authenticated=true',
         case when not exists (select 1 from pg_namespace where nspname = 'private') then 'missing'
              else format('anon=%s authenticated=%s',
                          has_schema_privilege('anon', 'private', 'USAGE')::text,
                          has_schema_privilege('authenticated', 'private', 'USAGE')::text)
         end

  union all
  -- 9. Triggers present and enabled.
  select 9, 'trigger ' || x.tg, 'enabled',
         coalesce((select case when tr.tgenabled <> 'D' then 'enabled' else 'disabled' end
                     from pg_trigger tr
                    where tr.tgname = x.tg and tr.tgrelid = to_regclass(x.tbl) and not tr.tgisinternal),
                  'missing')
    from (values ('organizations_set_updated_at', 'public.organizations'),
                 ('memberships_keep_an_owner',    'public.memberships')) as x(tg, tbl)

  union all
  -- 10. Indexes and unique constraints.
  select 10, 'index ' || x.ix, 'exists',
         case when exists (select 1 from pg_indexes i
                            where i.schemaname = 'public' and i.indexname = x.ix)
              then 'exists' else 'missing' end
    from (values ('memberships_pkey'), ('memberships_user_id_idx'), ('invitations_org_idx'),
                 ('invitations_open_email_uidx'), ('invitations_token_hash_key')) as x(ix)

  union all
  -- 11. Data health. Can become > 0 only if a last owner's auth account was deleted.
  select 11, 'organizations without an owner', '0',
         (select count(*) from public.organizations o
           where not exists (select 1 from public.memberships m
                              where m.organization_id = o.id and m.role = 'owner'))::text

  union all
  -- 12. Phase 108 is still in place (Phase 114 must not change existing tables).
  select 12, 'profiles: authenticated table privileges (unchanged)', 'SELECT',
         coalesce((select string_agg(a.p, ',' order by a.p) from all_privs a
                    where has_table_privilege('authenticated', 'public.profiles', a.p)), 'none')

  union all
  select 12, 'licenses: anon/authenticated privileges (unchanged)', 'none',
         coalesce((select string_agg(r.role_name || ' ' || a.p, ',' order by r.role_name, a.p)
                     from (values ('anon'), ('authenticated')) as r(role_name), all_privs a
                    where has_table_privilege(r.role_name, 'public.licenses', a.p)), 'none')
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- 13. The private schema must not be exposed through the API (info if not set here).
  select 13, 'schema private not exposed through the API', 'not exposed', s.v,
         s.v not like '%private%'
    from (select coalesce((select string_agg(c, '; ')
                             from pg_roles r, unnest(r.rolconfig) c
                            where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                          'not set here: check Settings > API > Exposed schemas') as v) s
)
select 0 as sec, 'SUMMARY' as item, 'all ok' as expected,
       format('%s ok, %s not ok', count(*) filter (where ok), count(*) filter (where not ok)) as actual,
       bool_and(ok) as ok
  from results
union all
select sec, item, expected, actual, ok from results
order by sec, item;
