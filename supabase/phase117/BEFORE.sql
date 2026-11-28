-- BEFORE picture for Phase 117. Run this BEFORE RUN_1_migration.sql and save the output.
-- Read-only: one SELECT, changes nothing. Paste all of it and click Run.
-- No secrets and no personal data: only names, settings, counts and hashes.
--
-- Expected before the migration:
--   row 2      (none)          the Phase 117 names are still free
--   rows 3-6   saved_calculations: exists, row count, RLS, columns, policies, grants.
--              Row 6 today is expected to show ALL privileges for anon and
--              authenticated (including TRUNCATE): that is what Phase 117 closes.
--   rows 7-9   the dead Phase 18 tables deals and shared_links: exists, rows, RLS,
--              grants, and anything else that depends on them. Phase 117 drops a
--              table ONLY if its row count here is 0.
--   row 10     private.org_can: authenticated=false (Phase 117 sets it to true)
--   row 11     triggers on auth.users (Phase 117 adds vault_delete_personal_deals)
--   row 12     organizations / memberships (info)
--   rows 20-47 the 28 functions from Phases 108-116 that Phase 117 does NOT change
--   rows 60-64 the 5 tables from Phases 108-116 (profiles, licenses, organizations,
--              memberships, invitations): RLS, md5 of columns, constraints and
--              policies, anon/authenticated grants, triggers
--   row 90     one md5 over rows 20-47 and 60-64
--
-- Run it again AFTER RUN_1: rows 2, 6, 10 and 11 change; rows 7-9 show "missing" for a
-- table that was empty and dropped. Rows 20-47, 60-64 and 90 must be IDENTICAL.
-- (Row 3's row count may move if people use the app in between.)
-- Run it again AFTER undo.sql: rows 2, 6, 10 and 11 should match this first run.
-- A Phase 18 table that was dropped stays "missing" (undo does not recreate it).

with
fn(sig) as (
  values
    -- Phase 108
    ('public.handle_new_user()'),
    ('public.handle_user_email_change()'),
    ('public.profiles_set_updated_at()'),
    -- Phase 114
    ('public.create_organization(text)'),
    ('public.rename_organization(uuid,text)'),
    ('public.delete_organization(uuid)'),
    ('public.create_invitation(uuid,text,text)'),
    ('public.revoke_invitation(uuid)'),
    ('public.preview_invitation(text)'),
    ('public.accept_invitation(text)'),
    ('public.change_member_role(uuid,uuid,text)'),
    ('public.remove_member(uuid,uuid)'),
    ('public.leave_organization(uuid)'),
    ('public.list_org_members(uuid)'),
    ('private.raise_error(text)'),
    ('private.require_uid()'),
    ('private.hash_token(text)'),
    ('private.lock_org(uuid,uuid)'),
    ('private.my_org_ids()'),
    ('private.org_role(uuid)'),
    ('private.organizations_set_updated_at()'),
    ('private.memberships_keep_an_owner()'),
    -- Phase 115 (org_can is shown in row 10: its grant changes)
    ('private.role_permissions()'),
    ('private.role_can(text,text)'),
    ('public.transfer_ownership(uuid,uuid)'),
    -- Phase 116
    ('private.org_seat_limit(uuid)'),
    ('private.org_seat_counts(uuid,text)'),
    ('public.get_org_seats(uuid)')
),
fc as (
  select fn.sig, to_regprocedure(fn.sig) as oid from fn
),
fd as (
  select fc.sig,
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
),
tb(name) as (
  values ('profiles'), ('licenses'), ('organizations'), ('memberships'), ('invitations')
),
tbc as (
  select tb.name, to_regclass('public.' || tb.name) as oid from tb
),
tbd as (
  select tbc.name,
         case when tbc.oid is null then 'missing'
              else format('rls=%s columns=%s constraints=%s policies=%s anon=%s authenticated=%s triggers=%s',
                (select c.relrowsecurity::text from pg_class c where c.oid = tbc.oid),
                (select md5(string_agg(format('%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod), pa.attnotnull),
                                       ',' order by pa.attnum))
                   from pg_attribute pa where pa.attrelid = tbc.oid and pa.attnum > 0 and not pa.attisdropped),
                coalesce((select md5(string_agg(pc.conname || ':' || pg_get_constraintdef(pc.oid), ',' order by pc.conname))
                            from pg_constraint pc where pc.conrelid = tbc.oid), 'none'),
                coalesce((select md5(string_agg(format('%s:%s:%s:%s:%s', pl.policyname, pl.cmd, pl.roles::text,
                                                       coalesce(pl.qual, ''), coalesce(pl.with_check, '')),
                                                ',' order by pl.policyname))
                            from pg_policies pl where pl.schemaname = 'public' and pl.tablename = tbc.name), 'none'),
                coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', tbc.oid, ap.p)), 'none'),
                coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', tbc.oid, ap.p)), 'none'),
                coalesce((select string_agg(tr.tgname, '+' order by tr.tgname)
                            from pg_trigger tr where tr.tgrelid = tbc.oid and not tr.tgisinternal), 'none'))
         end as detail
    from tbc
),
-- The three tables Phase 117 touches, which may be missing.
ot(name) as (
  values ('saved_calculations'), ('deals'), ('shared_links')
),
otc as (
  select ot.name, to_regclass('public.' || ot.name) as oid from ot
),
otd as (
  select otc.name, otc.oid,
         case when otc.oid is null then 'missing'
              else format('exists, rows=%s, rls=%s, rls_forced=%s',
                          (xpath('/row/c/text()',
                                 query_to_xml(format('select count(*) as c from public.%I', otc.name), false, true, '')))[1]::text,
                          c.relrowsecurity::text, c.relforcerowsecurity::text)
         end as state,
         case when otc.oid is null then 'missing'
              else format('anon=%s; authenticated=%s; public=%s; service_role=%s',
                          coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                                     where has_table_privilege('anon', otc.oid, ap.p)), 'none'),
                          coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                                     where has_table_privilege('authenticated', otc.oid, ap.p)), 'none'),
                          coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                                     where has_table_privilege('public', otc.oid, ap.p)), 'none'),
                          coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                                     where has_table_privilege('service_role', otc.oid, ap.p)), 'none'))
         end as grants
    from otc left join pg_class c on c.oid = otc.oid
)
select v.n, v.check_name, v.value
from (
  select 1 as n, 'postgres version'::text as check_name, current_setting('server_version')::text as value

  union all
  select 2, 'Phase 117 names already taken (functions, table, trigger)',
         coalesce((select string_agg(x.nm, ', ' order by x.nm) from (
                     select distinct pn.nspname || '.' || pp.proname as nm
                       from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace
                      where pn.nspname in ('public', 'private')
                        and pp.proname in ('vault_limits', 'vault_tags_ok', 'vault_clean_tags', 'vault_problem',
                                           'vault_error', 'vault_lock', 'vault_deal_for_change',
                                           'vault_deals_set_updated_at', 'vault_delete_personal_deals',
                                           'copy_saved_calculations_to_vault', 'create_vault_deal',
                                           'update_vault_deal', 'delete_vault_deal', 'import_vault_deals')
                     union
                     select 'table public.vault_deals' where to_regclass('public.vault_deals') is not null
                     union
                     select 'trigger vault_delete_personal_deals'
                      where exists (select 1 from pg_trigger tr where tr.tgname = 'vault_delete_personal_deals')
                   ) x), '(none)')

  union all
  select 3, 'saved_calculations: state', (select otd.state from otd where otd.name = 'saved_calculations')

  union all
  select 4, 'saved_calculations: columns (name:type:nullable)',
         coalesce((select string_agg(format('%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod),
                                            case when pa.attnotnull then 'not null' else 'null' end),
                                     ', ' order by pa.attnum)
                     from pg_attribute pa
                    where pa.attrelid = to_regclass('public.saved_calculations')
                      and pa.attnum > 0 and not pa.attisdropped), 'missing')

  union all
  select 5, 'saved_calculations: policies (name [cmd] roles using / check)',
         coalesce((select string_agg(format('%s [%s] %s using(%s) check(%s)', pl.policyname, pl.cmd,
                                            array_to_string(pl.roles, ','), coalesce(pl.qual, '-'),
                                            coalesce(pl.with_check, '-')),
                                     ' | ' order by pl.policyname)
                     from pg_policies pl
                    where pl.schemaname = 'public' and pl.tablename = 'saved_calculations'), 'none')

  union all
  select 6, 'saved_calculations: grants', (select otd.grants from otd where otd.name = 'saved_calculations')

  union all
  select 7, 'deals (Phase 18): state | grants',
         (select otd.state || ' | ' || otd.grants from otd where otd.name = 'deals')

  union all
  select 8, 'shared_links (Phase 18): state | grants',
         (select otd.state || ' | ' || otd.grants from otd where otd.name = 'shared_links')

  union all
  select 9, 'other objects that depend on deals / shared_links (views, foreign keys)',
         coalesce((select string_agg(distinct x.dep, ', ')
                     from (select case when r.oid is not null then 'view ' || r.ev_class::regclass::text
                                       else 'foreign key ' || pc.conname || ' on ' || pc.conrelid::regclass::text
                                  end as dep
                             from pg_depend d
                             left join pg_rewrite r
                               on d.classid = 'pg_rewrite'::regclass and r.oid = d.objid
                             left join pg_constraint pc
                               on d.classid = 'pg_constraint'::regclass and pc.oid = d.objid
                            where d.refclassid = 'pg_class'::regclass
                              and d.refobjid in (select otc.oid from otc
                                                  where otc.name in ('deals', 'shared_links') and otc.oid is not null)
                              and ((r.oid is not null
                                    and r.ev_class not in (select otc.oid from otc
                                                            where otc.name in ('deals', 'shared_links') and otc.oid is not null))
                                   or (pc.contype = 'f'
                                       and pc.conrelid not in (select otc.oid from otc
                                                                where otc.name in ('deals', 'shared_links') and otc.oid is not null)))
                          ) x), '(none)')

  union all
  select 10, 'private.org_can (Phase 117 grants EXECUTE to authenticated)',
         coalesce((select format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                                 p.prosecdef::text,
                                 coalesce(array_to_string(p.proconfig, ','), 'unset'),
                                 has_function_privilege('anon', p.oid, 'EXECUTE')::text,
                                 has_function_privilege('authenticated', p.oid, 'EXECUTE')::text,
                                 has_function_privilege('public', p.oid, 'EXECUTE')::text,
                                 md5(p.prosrc))
                     from pg_proc p where p.oid = to_regprocedure('private.org_can(uuid,text)')), 'missing')

  union all
  select 11, 'triggers on auth.users',
         coalesce((select string_agg(tr.tgname, ', ' order by tr.tgname)
                     from pg_trigger tr
                    where tr.tgrelid = 'auth.users'::regclass and not tr.tgisinternal), 'none')

  union all
  select 12, 'organizations / memberships (info)',
         format('%s / %s', (select count(*) from public.organizations), (select count(*) from public.memberships))

  union all
  select 19 + row_number() over (order by fd.sig)::int, 'unchanged function ' || fd.sig, fd.detail
    from fd

  union all
  select 59 + row_number() over (order by tbd.name)::int, 'unchanged table public.' || tbd.name, tbd.detail
    from tbd

  union all
  select 90, 'fingerprint of the 28 functions and 5 tables Phase 117 does not change',
         md5((select string_agg(fd.sig || ' ' || fd.detail, ' | ' order by fd.sig) from fd)
             || ' || ' ||
             (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd))
) as v
order by v.n;
