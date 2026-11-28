-- Phase 115 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- Row 0 is the summary: expect "52 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "function private.role_can(...) does not exist", RUN_1 has not run.
-- The behaviour tests (who may do what) come in RUN_2_proof.sql (next step).

with
fn(sig, want_definer, want_volatility, want_auth) as (
  values
    -- Phase 115: new or replaced.
    ('private.role_permissions()',                   false, 'immutable', false),
    ('private.role_can(text,text)',                  false, 'immutable', false),
    ('private.org_can(uuid,text)',                   true,  'stable',    true),  -- authenticated since Phase 117
    ('public.transfer_ownership(uuid,uuid)',         true,  'volatile',  true),
    ('public.change_member_role(uuid,uuid,text)',    true,  'volatile',  true),
    -- Phase 114: must be unchanged.
    ('public.create_organization(text)',             true,  'volatile',  true),
    ('public.rename_organization(uuid,text)',        true,  'volatile',  true),
    ('public.delete_organization(uuid)',             true,  'volatile',  true),
    ('public.create_invitation(uuid,text,text)',     true,  'volatile',  true),
    ('public.revoke_invitation(uuid)',               true,  'volatile',  true),
    ('public.preview_invitation(text)',              true,  'stable',    true),
    ('public.accept_invitation(text)',               true,  'volatile',  true),
    ('public.remove_member(uuid,uuid)',              true,  'volatile',  true),
    ('public.leave_organization(uuid)',              true,  'volatile',  true),
    ('public.list_org_members(uuid)',                true,  'stable',    true),
    ('private.my_org_ids()',                         true,  'stable',    true),
    ('private.org_role(uuid)',                       true,  'stable',    true),
    ('private.memberships_keep_an_owner()',          true,  'volatile',  false),
    ('private.raise_error(text)',                    false, 'volatile',  false),
    ('private.require_uid()',                        false, 'stable',    false),
    ('private.hash_token(text)',                     false, 'immutable', false),
    ('private.lock_org(uuid,uuid)',                  false, 'volatile',  false),
    ('private.organizations_set_updated_at()',       false, 'volatile',  false)
),
fc as (
  select fn.*, to_regprocedure(fn.sig) as oid from fn
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
t(name) as (
  values ('organizations'), ('memberships'), ('invitations')
),
tc as (
  select t.name, to_regclass('public.' || t.name) as oid from t
),
checks(sec, item, expected, actual) as (
  -- 1. Every function: definer, volatility, search_path = '', anon never,
  --    PUBLIC never, authenticated only where expected.
  select 1, ('function ' || fc.sig)::text,
         format('definer=%s %s search_path=search_path="" anon=false public=false authenticated=%s',
                fc.want_definer::text, fc.want_volatility, fc.want_auth::text)::text,
         case when fc.oid is null then 'missing'
              else format('definer=%s %s search_path=%s anon=%s public=%s authenticated=%s',
                          p.prosecdef::text,
                          case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('public', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', fc.oid, 'EXECUTE')::text)
         end
    from fc left join pg_proc p on p.oid = fc.oid

  union all
  -- 2. The replaced and new functions use the role table.
  select 2, 'change_member_role checks manage_<old role> and manage_<new role>', 'true',
         coalesce((select (position('private.role_can(v_role, ''manage_'' || v_target)' in p.prosrc) > 0
                       and position('private.role_can(v_role, ''manage_'' || p_role)' in p.prosrc) > 0)::text
                     from pg_proc p where p.oid = to_regprocedure('public.change_member_role(uuid,uuid,text)')),
                  'missing')

  union all
  select 2, 'change_member_role takes the same cap lock as create_organization', 'true',
         coalesce((select (position('phase114_create_org:' in p.prosrc) > 0
                       and position('org_limit' in p.prosrc) > 0)::text
                     from pg_proc p where p.oid = to_regprocedure('public.change_member_role(uuid,uuid,text)')),
                  'missing')

  union all
  select 2, 'transfer_ownership checks manage_owner', 'true',
         coalesce((select (position('private.role_can(v_role, ''manage_owner'')' in p.prosrc) > 0)::text
                     from pg_proc p where p.oid = to_regprocedure('public.transfer_ownership(uuid,uuid)')),
                  'missing')

  union all
  select 2, 'transfer_ownership takes the same cap lock as create_organization', 'true',
         coalesce((select (position('phase114_create_org:' in p.prosrc) > 0)::text
                     from pg_proc p where p.oid = to_regprocedure('public.transfer_ownership(uuid,uuid)')),
                  'missing')

  union all
  -- 3. The role table: 16 actions, no duplicates, no empty cells, tidy names.
  --    (Every cell is checked one by one in RUN_2_proof.sql.)
  select 3, 'role table', '16 rows, 16 distinct actions, 0 empty cells, 0 bad names',
         case when to_regprocedure('private.role_permissions()') is null then 'missing'
              else (select format('%s rows, %s distinct actions, %s empty cells, %s bad names',
                                  count(*), count(distinct rp.perm_action),
                                  count(*) filter (where rp.perm_action is null or rp.can_owner is null
                                                      or rp.can_admin is null or rp.can_member is null),
                                  count(*) filter (where rp.perm_action !~ '^[a-z_]+$'))
                      from private.role_permissions() rp)
         end

  union all
  -- 4. Spot checks of role_can (the full table is in the proof).
  select 4, 'role_can ' || x.label, x.want,
         case when to_regprocedure('private.role_can(text,text)') is null then 'missing'
              else private.role_can(x.r, x.a)::text end
    from (values
      ('owner manage_owner',      'owner',     'manage_owner',   'true'),
      ('admin manage_member',     'admin',     'manage_member',  'true'),
      ('admin manage_admin',      'admin',     'manage_admin',   'false'),
      ('admin delete_org',        'admin',     'delete_org',     'false'),
      ('admin rename_org',        'admin',     'rename_org',     'true'),
      ('member manage_member',    'member',    'manage_member',  'false'),
      ('owner unknown action',    'owner',     'no_such_action', 'false'),
      ('unknown role view_org',   'superuser', 'view_org',       'false'),
      ('null role view_org',      null,        'view_org',       'false')
    ) as x(label, r, a, want)

  union all
  -- 5. org_can with nobody signed in (as this SQL editor session) is false.
  select 5, 'org_can for a random org with nobody signed in', 'false',
         case when to_regprocedure('private.org_can(uuid,text)') is null then 'missing'
              else private.org_can(gen_random_uuid(), 'view_org')::text end

  union all
  -- 6. Phase 114 tables unchanged: privileges, policies, triggers.
  select 6, 'authenticated table privileges on ' || tc.name,
         case tc.name when 'invitations' then 'none' else 'SELECT' end,
         coalesce((select string_agg(a.p, ',' order by a.p) from all_privs a
                    where has_table_privilege('authenticated', tc.oid, a.p)), 'none')
    from tc

  union all
  select 6, 'anon privileges on ' || tc.name, 'none',
         coalesce((select string_agg(a.p, ',' order by a.p) from all_privs a
                    where has_table_privilege('anon', tc.oid, a.p)), 'none')
    from tc

  union all
  select 6, 'policies on ' || tc.name, '1 policy, cmd SELECT, roles authenticated',
         (select format('%s policy, cmd %s, roles %s', count(*),
                        coalesce(string_agg(distinct p.cmd, ','), '-'),
                        coalesce(string_agg(distinct array_to_string(p.roles, ','), ','), '-'))
            from pg_policies p
           where p.schemaname = 'public' and p.tablename = tc.name)
    from tc

  union all
  select 6, 'trigger ' || x.tg, 'enabled',
         coalesce((select case when tr.tgenabled <> 'D' then 'enabled' else 'disabled' end
                     from pg_trigger tr
                    where tr.tgname = x.tg and tr.tgrelid = to_regclass(x.tbl) and not tr.tgisinternal),
                  'missing')
    from (values ('organizations_set_updated_at', 'public.organizations'),
                 ('memberships_keep_an_owner',    'public.memberships')) as x(tg, tbl)

  union all
  -- 7. Schema private: usable by authenticated (for the RLS helpers), not by anon.
  select 7, 'schema private usage', 'anon=false authenticated=true',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  -- 8. Data health. Can become > 0 only if a last owner's auth account was deleted.
  select 8, 'organizations without an owner', '0',
         (select count(*) from public.organizations o
           where not exists (select 1 from public.memberships m
                              where m.organization_id = o.id and m.role = 'owner'))::text
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- 9. The private schema must not be exposed through the API (info if not set here).
  select 9, 'schema private not exposed through the API', 'not exposed', s.v,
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
