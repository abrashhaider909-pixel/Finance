-- BEFORE picture for Phase 118. Run this BEFORE RUN_1_migration.sql and save the output.
-- Read-only: one SELECT, changes nothing. Paste all of it and click Run.
-- No secrets and no personal data: only names, settings, counts and hashes.
--
-- Expected before the migration:
--   row 1      postgres version (info)
--   row 2      (none)          the Phase 118 names are still free
--   row 3      public.deals (Phase 18): "missing" if Phase 117 dropped it (it was empty)
--   row 4      public.shared_links (Phase 18): "missing" if Phase 117 dropped it.
--              If it still exists, tell the developer before going on (Phase 118 does
--              not use that name, but it should be understood first).
--   row 5      functions in schema public that anon may EXECUTE (not part of an
--              extension): (none). After RUN_1: exactly public.open_share_link(text).
--   row 6      the same, for functions that belong to an extension (info only)
--   row 7      functions in schema private that anon may EXECUTE: (none)
--   row 8      schema private usage: anon=false authenticated=true
--   row 9      triggers on auth.users (Phase 118 adds none)
--   row 10     counts (info): organizations / memberships / vault_deals
--   rows 20-47 the 28 functions from Phases 108-116      } the SAME rows, the same
--   rows 60-64 the 5 tables from Phases 108-116          } way, as Phase 117's BEFORE.sql
--   row 90     the Phase 117 fingerprint over rows 20-47 and 60-64: must be the same
--              value your Phase 117 BEFORE.sql printed in its row 90.
--   rows 70-84 the 15 Phase 117 functions (14 new in 117, plus private.org_can)
--   row 85     public.vault_deals: RLS, md5 of columns, constraints and policies,
--              anon/authenticated grants, triggers
--   row 91     one md5 over rows 20-47, 60-64, 70-84 and 85 (everything Phases 108-117 made)
--
-- Run it again AFTER RUN_1: only rows 2 and 5 change (and row 10's counts may move
-- if people use the app in between). Rows 20-47, 60-64, 70-85, 90 and 91 must be IDENTICAL.
-- Run it again AFTER undo.sql: every row should match this first run.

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
    -- Phase 115 (org_can is in the Phase 117 list below)
    ('private.role_permissions()'),
    ('private.role_can(text,text)'),
    ('public.transfer_ownership(uuid,uuid)'),
    -- Phase 116
    ('private.org_seat_limit(uuid)'),
    ('private.org_seat_counts(uuid,text)'),
    ('public.get_org_seats(uuid)')
),
fn117(sig) as (
  values
    ('private.org_can(uuid,text)'),
    ('private.vault_limits(uuid,uuid)'),
    ('private.vault_tags_ok(text[])'),
    ('private.vault_clean_tags(text[])'),
    ('private.vault_problem(text,text,jsonb,jsonb,text[],integer)'),
    ('private.vault_error(text)'),
    ('private.vault_lock(uuid,uuid)'),
    ('private.vault_deal_for_change(uuid,uuid)'),
    ('private.vault_deals_set_updated_at()'),
    ('private.vault_delete_personal_deals()'),
    ('private.copy_saved_calculations_to_vault()'),
    ('public.create_vault_deal(uuid,text,text,jsonb,jsonb,text[])'),
    ('public.update_vault_deal(uuid,text,text[],jsonb,jsonb)'),
    ('public.delete_vault_deal(uuid)'),
    ('public.import_vault_deals(jsonb)')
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
fc117 as (
  select fn117.sig, to_regprocedure(fn117.sig) as oid from fn117
),
fd117 as (
  select fc117.sig,
         case when fc117.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', fc117.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', fc117.oid, 'EXECUTE')::text,
                          has_function_privilege('public', fc117.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from fc117 left join pg_proc p on p.oid = fc117.oid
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
-- public.vault_deals, described the same way as the 5 tables above.
vdd as (
  select case when x.oid is null then 'missing'
              else format('rls=%s columns=%s constraints=%s policies=%s anon=%s authenticated=%s triggers=%s',
                (select c.relrowsecurity::text from pg_class c where c.oid = x.oid),
                (select md5(string_agg(format('%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod), pa.attnotnull),
                                       ',' order by pa.attnum))
                   from pg_attribute pa where pa.attrelid = x.oid and pa.attnum > 0 and not pa.attisdropped),
                coalesce((select md5(string_agg(pc.conname || ':' || pg_get_constraintdef(pc.oid), ',' order by pc.conname))
                            from pg_constraint pc where pc.conrelid = x.oid), 'none'),
                coalesce((select md5(string_agg(format('%s:%s:%s:%s:%s', pl.policyname, pl.cmd, pl.roles::text,
                                                       coalesce(pl.qual, ''), coalesce(pl.with_check, '')),
                                                ',' order by pl.policyname))
                            from pg_policies pl where pl.schemaname = 'public' and pl.tablename = 'vault_deals'), 'none'),
                coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', x.oid, ap.p)), 'none'),
                coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', x.oid, ap.p)), 'none'),
                coalesce((select string_agg(tr.tgname, '+' order by tr.tgname)
                            from pg_trigger tr where tr.tgrelid = x.oid and not tr.tgisinternal), 'none'))
         end as detail
    from (select to_regclass('public.vault_deals') as oid) x
),
-- The two dead Phase 18 tables, which may be missing.
ot(name) as (
  values ('deals'), ('shared_links')
),
otc as (
  select ot.name, to_regclass('public.' || ot.name) as oid from ot
),
otd as (
  select otc.name,
         case when otc.oid is null then 'missing'
              else format('exists, rows=%s, rls=%s | anon=%s; authenticated=%s',
                          (xpath('/row/c/text()',
                                 query_to_xml(format('select count(*) as c from public.%I', otc.name), false, true, '')))[1]::text,
                          c.relrowsecurity::text,
                          coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                                     where has_table_privilege('anon', otc.oid, ap.p)), 'none'),
                          coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                                     where has_table_privilege('authenticated', otc.oid, ap.p)), 'none'))
         end as state
    from otc left join pg_class c on c.oid = otc.oid
),
-- Every function in public / private with whether anon may run it, and whether it
-- belongs to an extension. Printed as schema.name(argument types).
allfn as (
  select pn.nspname || '.' || pp.proname || '(' || oidvectortypes(pp.proargtypes) || ')' as sig,
         pn.nspname,
         has_function_privilege('anon', pp.oid, 'EXECUTE') as anon_can,
         exists (select 1 from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = pp.oid and d.deptype = 'e') as from_ext
    from pg_proc pp
    join pg_namespace pn on pn.oid = pp.pronamespace
   where pn.nspname in ('public', 'private')
)
select v.n, v.check_name, v.value
from (
  select 1 as n, 'postgres version'::text as check_name, current_setting('server_version')::text as value

  union all
  select 2, 'Phase 118 names already taken (functions, table)',
         coalesce((select string_agg(x.nm, ', ' order by x.nm) from (
                     select distinct pn.nspname || '.' || pp.proname as nm
                       from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace
                      where pn.nspname in ('public', 'private')
                        and pp.proname in ('share_limits', 'share_error', 'share_deal_for_link',
                                           'share_link_for_change', 'purge_share_links',
                                           'create_share_link', 'revoke_share_link',
                                           'revoke_deal_share_links', 'open_share_link')
                     union
                     select 'table public.vault_share_links' where to_regclass('public.vault_share_links') is not null
                   ) x), '(none)')

  union all
  select 3, 'public.deals (Phase 18): state | grants', (select otd.state from otd where otd.name = 'deals')

  union all
  select 4, 'public.shared_links (Phase 18): state | grants', (select otd.state from otd where otd.name = 'shared_links')

  union all
  select 5, 'functions in public that anon may execute (not from an extension)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig)
                     from allfn a where a.nspname = 'public' and a.anon_can and not a.from_ext), '(none)')

  union all
  select 6, 'functions in public that anon may execute, from extensions (info)',
         (select count(*)::text from allfn a where a.nspname = 'public' and a.anon_can and a.from_ext)

  union all
  select 7, 'functions in private that anon may execute',
         coalesce((select string_agg(a.sig, ', ' order by a.sig)
                     from allfn a where a.nspname = 'private' and a.anon_can), '(none)')

  union all
  select 8, 'schema private usage',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  select 9, 'triggers on auth.users',
         coalesce((select string_agg(tr.tgname, ', ' order by tr.tgname)
                     from pg_trigger tr
                    where tr.tgrelid = 'auth.users'::regclass and not tr.tgisinternal), 'none')

  union all
  select 10, 'organizations / memberships / vault_deals (info)',
         format('%s / %s / %s', (select count(*) from public.organizations), (select count(*) from public.memberships),
                case when to_regclass('public.vault_deals') is null then 'missing'
                     else (xpath('/row/c/text()',
                                 query_to_xml('select count(*) as c from public.vault_deals', false, true, '')))[1]::text end)

  union all
  select 19 + row_number() over (order by fd.sig)::int, 'unchanged function ' || fd.sig, fd.detail
    from fd

  union all
  select 59 + row_number() over (order by tbd.name)::int, 'unchanged table public.' || tbd.name, tbd.detail
    from tbd

  union all
  select 69 + row_number() over (order by fd117.sig)::int, 'unchanged function ' || fd117.sig, fd117.detail
    from fd117

  union all
  select 85, 'unchanged table public.vault_deals', (select vdd.detail from vdd)

  union all
  select 90, 'fingerprint of the 28 functions and 5 tables Phase 117 does not change',
         md5((select string_agg(fd.sig || ' ' || fd.detail, ' | ' order by fd.sig) from fd)
             || ' || ' ||
             (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd))

  union all
  select 91, 'fingerprint of everything Phases 108-117 made (rows 20-47, 60-64, 70-85)',
         md5((select string_agg(fd.sig || ' ' || fd.detail, ' | ' order by fd.sig) from fd)
             || ' || ' ||
             (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd)
             || ' || ' ||
             (select string_agg(fd117.sig || ' ' || fd117.detail, ' | ' order by fd117.sig) from fd117)
             || ' || vault_deals ' ||
             (select vdd.detail from vdd))
) as v
order by v.n;
