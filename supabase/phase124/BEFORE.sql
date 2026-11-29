-- BEFORE picture for Phase 124 (stage A). Run this BEFORE RUN_1_migration.sql and save the output.
-- Then run it again AFTER RUN_1_migration.sql and compare.
-- Read-only: one SELECT, changes nothing. Paste all of it and click Run.
-- No secrets and no personal data: only names, settings, counts and hashes.
-- Defensive: nothing is assumed to exist. Tables and functions are looked up with
-- to_regclass / to_regprocedure, columns through information_schema, and everything
-- that reads plans or subscriptions runs through query_to_xml only when what it needs is
-- there (else the row says "skipped: missing ...").
--
-- Expected BEFORE the migration (and what changes after RUN_1):
--   row 1        postgres version (info)
--   row 2        all present      (the Phase 119-123 and auth objects Phase 124 builds on)
--   row 3        Phase 124 objects: (none)  -> after RUN_1: private.licence_move_log, public.my_plan()
--   row 4        anything ELSE, in any schema, named my_plan or licence_move_log: (none) before AND after
--   row 5        functions in schema public that anon may EXECUTE (not part of an
--                extension): exactly public.handle_new_user(), public.handle_user_email_change(),
--                public.open_share_link(text), public.profiles_set_updated_at(),
--                public.rls_auto_enable(). IDENTICAL after RUN_1.
--   row 6        the same from extensions (info, a count)
--   row 7        functions in schema private that anon may EXECUTE: (none)
--   row 8        schema private usage: anon=false authenticated=true
--   row 9        triggers on auth.users (names). IDENTICAL after RUN_1.
--   row 10       fingerprint of the triggers on auth.users (name, definition, enabled).
--                IDENTICAL after RUN_1.
--   row 11       event triggers (info). IDENTICAL after RUN_1.
--   row 12       schemas exposed through the API: must not contain "private"
--   row 13       MUST NOT CHANGE: of the 67 protected functions (all of Phases 108-123),
--                those whose body is NOT the repo's text: (none). Same before AND after.
--   row 14       protected functions found: 67
--   row 15       auth.users columns my_plan reads: banned_until,deleted_at
--   row 16       service_role privileges on public.subscriptions: INSERT,SELECT,UPDATE.
--                IDENTICAL after RUN_1 (Phase 124 changes no table grant).
--   row 17       switches in each plan (calculators.basic/calculators.pro/api.access):
--                basic=true/false/false, enterprise=true/true/true, free=false/false/false,
--                pro=true/true/true, team=true/true/true
--   row 18       public.subscriptions rows / live / giving a plan now (info, counts only):
--                "0 rows / 0 live / 0 giving a plan now" today. After RUN_3b_move.sql: 1 / 1 / 1.
--   row 19       functions (besides user_plan / org_plan) whose body names a Phase 120 table
--                or function: the 3 limit functions, check_api_key and create_api_key
--                -> after RUN_1 also public.my_plan()
--   row 20       functions (besides plan_limit / plan_switch) that call them: the same
--                -> after RUN_1 also public.my_plan()
--   row 21       functions in public that authenticated may execute but service_role may
--                NOT (not from an extension; info): after RUN_1 includes public.my_plan()
--   row 22       tables in schema private (info): after RUN_1 includes licence_move_log
--   row 90       the same fingerprint as Phase 123's BEFORE.sql row 90 (Phases 108-121).
--                IDENTICAL after this RUN_1.
--   row 91       the same fingerprint as Phase 123's BEFORE.sql row 91 (Phase 122).
--                IDENTICAL after RUN_1.
--   row 92       the same fingerprint as Phase 123's BEFORE.sql row 92 (EVERYTHING Phases
--                108-122 made, 66 functions, 14 tables). IDENTICAL after RUN_1.
--   row 93       NEW: fingerprint of what Phase 123 made (public.check_api_key).
--                IDENTICAL after RUN_1.
--   row 94       NEW: fingerprint of EVERYTHING Phases 108-123 made (67 functions,
--                14 tables). IDENTICAL after RUN_1. phase124/verify.sql prints it too.
--   rows 100-166 one row per protected function (definer, path, grants, md5). IDENTICAL.
--   rows 170-183 one row per table of Phases 108-122 (RLS, columns, constraints, policies,
--                grants, triggers). IDENTICAL.
--
-- Rows that CHANGE after RUN_1, and only these: 3, 19, 20, 21, 22 (as described above),
-- and the counts in row 18 if people use the app in between (or after RUN_3b_move.sql).

with
-- ===== The functions, by phase (same lists as Phase 121's BEFORE.sql) =====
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
fn118(sig) as (
  values
    ('private.share_limits(uuid,uuid)'),
    ('private.share_error(text)'),
    ('private.share_deal_for_link(uuid,uuid)'),
    ('private.share_link_for_change(uuid,uuid)'),
    ('private.purge_share_links()'),
    ('public.create_share_link(uuid,integer,text)'),
    ('public.revoke_share_link(uuid)'),
    ('public.revoke_deal_share_links(uuid)'),
    ('public.open_share_link(text)')
),
fn119(sig) as (
  values
    ('private.plan_limit(text,text)'),
    ('private.plan_switch(text,text)'),
    ('private.plans_set_updated_at()'),
    ('private.plan_entitlements_set_updated_at()')
),
fn120(sig) as (
  values
    ('private.subscription_grants_plan(text,timestamptz,timestamptz)'),
    ('private.user_plan(uuid,timestamptz)'),
    ('private.org_plan(uuid,timestamptz)'),
    ('private.subscriptions_set_updated_at()'),
    ('private.subscriptions_check_audience()'),
    ('private.subscriptions_keep_holder()'),
    ('private.plan_provider_prices_set_updated_at()')
),
fn122(sig) as (
  values
    ('private.api_key_error(text)'),
    ('public.create_api_key(text,integer)'),
    ('public.revoke_api_key(uuid)')
),
fn123(sig) as (
  values
    ('public.check_api_key(text)')
),
-- The 4 functions Phase 121 replaced (only used to rebuild Phase 121's rows 94 and 95).
p121(sig) as (
  values
    ('private.org_seat_limit(uuid)'),
    ('private.vault_limits(uuid,uuid)'),
    ('public.import_vault_deals(jsonb)'),
    ('private.share_limits(uuid,uuid)')
),
-- MUST NOT CHANGE: all 67 functions of Phases 108-123, with the md5 of their LATEST body
-- text in supabase/migrations (line endings ignored). Same list as verify.sql section 4.
prot(sig, want_md5) as (
  values
    ('public.handle_new_user()',                                    'ff192c46a773299446456f875a46cfad'),
    ('public.handle_user_email_change()',                           '0cb31734abebc3350ef288609aacd31a'),
    ('public.profiles_set_updated_at()',                            '1c4318bee4240d4113d86fad7eb15623'),
    ('public.create_organization(text)',                            '064f8fb4f966855f88550f9add3d1d9b'),
    ('public.rename_organization(uuid,text)',                       'd94aec195b5e7a89a18a05efc81bd041'),
    ('public.delete_organization(uuid)',                            '8e8a569fb28edcedecd8d74d42139ac0'),
    ('public.create_invitation(uuid,text,text)',                    '4c25e111dba8307f9fb3d90e041f2eb2'),
    ('public.revoke_invitation(uuid)',                              '49efafa9d70017a88d77ed4e858637ef'),
    ('public.preview_invitation(text)',                             'ead6f4616a3e99541461563e31e31046'),
    ('public.accept_invitation(text)',                              'c7844287206949c160baa266da2b89c0'),
    ('public.change_member_role(uuid,uuid,text)',                   '65e02bf6d890c0ad0c52374ac86f78f9'),
    ('public.remove_member(uuid,uuid)',                             'de41e997af465fae7d2823297078a2e1'),
    ('public.leave_organization(uuid)',                             '7cac471e141518efdf40d52ec0d2df1c'),
    ('public.list_org_members(uuid)',                               '10e1cc8922ffc8febbb6c6bb000cb310'),
    ('private.raise_error(text)',                                   'a851eca5c8b1d148be02d1ef7d3fed07'),
    ('private.require_uid()',                                       '9a8a7a5535cb3f98cc47076b037d1d32'),
    ('private.hash_token(text)',                                    '34b6ccba314e47bf588501c184202baa'),
    ('private.lock_org(uuid,uuid)',                                 'fcef1c4b8d551262b5d70ad7f36f5720'),
    ('private.my_org_ids()',                                        'f7f74b3167e65dadb02ed3bc84db7d9f'),
    ('private.org_role(uuid)',                                      '4093f9b88c1d2d8fc032f7c7bb97c945'),
    ('private.organizations_set_updated_at()',                      '1c4318bee4240d4113d86fad7eb15623'),
    ('private.memberships_keep_an_owner()',                         '4fcd9f8bf58c23b19f92993cf1b10f5e'),
    ('private.role_permissions()',                                  '7f75d357feddb1b1c58076de73877f3c'),
    ('private.role_can(text,text)',                                 '77319af9444c135151263c739571a6cf'),
    ('public.transfer_ownership(uuid,uuid)',                        '388d7947203e03be14882c2059481edc'),
    ('private.org_seat_limit(uuid)',                                'fe24a3451ba179124dba99478d3e2285'),
    ('private.org_seat_counts(uuid,text)',                          '5f54515992e50ce620451f93818d3717'),
    ('public.get_org_seats(uuid)',                                  '4ffcf15fbed4f3c515c6947541861b1c'),
    ('private.org_can(uuid,text)',                                  '6c0f17558a0b73750a520cc7e051d185'),
    ('private.vault_limits(uuid,uuid)',                             'fb5d73c62dc91811d3cb67ad4fe83c3e'),
    ('private.vault_tags_ok(text[])',                               'a02704b46e21bc99bac1e8414e8eb846'),
    ('private.vault_clean_tags(text[])',                            '9509cbe93517f631ac5ea329c731b864'),
    ('private.vault_problem(text,text,jsonb,jsonb,text[],integer)', '82742c41841205ab5adf8d46a555abb2'),
    ('private.vault_error(text)',                                   '09844ccf2625743ca1450cabcdc2bc49'),
    ('private.vault_lock(uuid,uuid)',                               '58fa3169344bb6b12447d7a9eba20a76'),
    ('private.vault_deal_for_change(uuid,uuid)',                    '29d180659fac26b55202865c04563f95'),
    ('private.vault_deals_set_updated_at()',                        '1c4318bee4240d4113d86fad7eb15623'),
    ('private.vault_delete_personal_deals()',                       '5aae8a4f442d37dadca831db257bb7ba'),
    ('private.copy_saved_calculations_to_vault()',                  'c6f411d6cef8453d39a7e11a6b567f29'),
    ('public.create_vault_deal(uuid,text,text,jsonb,jsonb,text[])', '379ea6f72e9f38a244f34e044ae173f1'),
    ('public.update_vault_deal(uuid,text,text[],jsonb,jsonb)',      '246a4a2f9bec3bb057840a44e38c0784'),
    ('public.delete_vault_deal(uuid)',                              'c6a48c25a8edca501bab6a66a1ff6c57'),
    ('public.import_vault_deals(jsonb)',                            'f7ad913f26599f00d53216e79276ef63'),
    ('private.share_limits(uuid,uuid)',                             '2602e2ced426e8ce5abe060c2e7d938c'),
    ('private.share_error(text)',                                   '441e609807abb5b3aba5a688216f01d4'),
    ('private.share_deal_for_link(uuid,uuid)',                      '3d69549ab2d7594ef5f4939d42392f35'),
    ('private.share_link_for_change(uuid,uuid)',                    'c832dc49e2161e7bbe0a2b69c6718d45'),
    ('private.purge_share_links()',                                 '4c3e0036e92139b8ac82be612668bc6e'),
    ('public.create_share_link(uuid,integer,text)',                 '9ca7abb8f21dd1f40008fe4a3c53a471'),
    ('public.revoke_share_link(uuid)',                              '0c9c75d77a07d1d1b311ee743aed6814'),
    ('public.revoke_deal_share_links(uuid)',                        '2e449b5ace79a79c6c3fdca064c00b8d'),
    ('public.open_share_link(text)',                                '8229e466baaa5227fae94593f3d90f24'),
    ('private.plan_limit(text,text)',                               'c7dc3c48e802b658a532a847743f79b7'),
    ('private.plan_switch(text,text)',                              '443dd1074c1262f901c2fd1652637a13'),
    ('private.plans_set_updated_at()',                              '1c4318bee4240d4113d86fad7eb15623'),
    ('private.plan_entitlements_set_updated_at()',                  '1c4318bee4240d4113d86fad7eb15623'),
    ('private.subscription_grants_plan(text,timestamptz,timestamptz)', '1b3e0ea3ca4994a3f90df2233d3f8caa'),
    ('private.user_plan(uuid,timestamptz)',                         'c49f4eafe2ccb339fa580da5c2aa7a90'),
    ('private.org_plan(uuid,timestamptz)',                          '1dd41d1bf1146a15c7a71aab37134a8d'),
    ('private.subscriptions_set_updated_at()',                      '1c4318bee4240d4113d86fad7eb15623'),
    ('private.subscriptions_check_audience()',                      '5e4d0bce93543b3c5881532dcfd7c634'),
    ('private.subscriptions_keep_holder()',                         'aa72b668c7d4717545a74e28729de148'),
    ('private.plan_provider_prices_set_updated_at()',               '1c4318bee4240d4113d86fad7eb15623'),
    ('private.api_key_error(text)',                                 '9fe1d3990fc5e2ee9bb232974337d31d'),
    ('public.create_api_key(text,integer)',                         'fa414a15c3f3d7cc217874397c015dde'),
    ('public.revoke_api_key(uuid)',                                 '88f3b115563e40d9a994ac01539dca9d'),
    ('public.check_api_key(text)',                                  '2d252cfa7a1ecf735d8ce8af6b458fb3')
),
-- Every function with its group: 1 = Phases 108-116, 2 = 117, 3 = 118, 4 = 119, 5 = 120, 6 = 122,
-- 7 = 123.
allsig(sig, grp) as (
  select fn.sig, 1 from fn
  union all select fn117.sig, 2 from fn117
  union all select fn118.sig, 3 from fn118
  union all select fn119.sig, 4 from fn119
  union all select fn120.sig, 5 from fn120
  union all select fn122.sig, 6 from fn122
  union all select fn123.sig, 7 from fn123
),
-- One description per function, exactly as Phase 121's, 122's and 123's BEFORE.sql write it.
fdd as (
  select x.sig, x.grp, (x.sig in (select p121.sig from p121)) as is_121,
         case when x.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', x.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', x.oid, 'EXECUTE')::text,
                          has_function_privilege('public', x.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from (select allsig.sig, allsig.grp, to_regprocedure(allsig.sig) as oid from allsig) x
    left join pg_proc p on p.oid = x.oid
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
-- grp 1: the 5 tables from Phases 108-116. grp 2: the Vault tables (117, 118).
-- grp 3: the Phase 119 catalogue. grp 4: the old licence table. grp 5: the Phase 120 tables.
-- grp 6: the Phase 122 table.
tb(name, grp) as (
  values ('profiles', 1), ('licenses', 1), ('organizations', 1), ('memberships', 1), ('invitations', 1),
         ('vault_deals', 2), ('vault_share_links', 2),
         ('plans', 3), ('entitlements', 3), ('plan_entitlements', 3),
         ('noorfinance_licenses', 4),
         ('subscriptions', 5), ('plan_provider_prices', 5),
         ('api_keys', 6)
),
tbc as (
  select tb.name, tb.grp, to_regclass('public.' || tb.name) as oid from tb
),
-- One description per table, exactly as Phase 121's, 122's and 123's BEFORE.sql write it.
tbd as (
  select tbc.name, tbc.grp,
         case when tbc.oid is null then 'missing'
              else format('rls=%s columns=%s constraints=%s policies=%s anon=%s authenticated=%s triggers=%s',
                (select c.relrowsecurity::text from pg_class c where c.oid = tbc.oid),
                (select md5(string_agg(format('%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod), pa.attnotnull),
                                       ',' order by pa.attnum))
                   from pg_attribute pa where pa.attrelid = tbc.oid and pa.attnum > 0 and not pa.attisdropped),
                coalesce((select md5(string_agg(pc.conname::text || ':' || pg_get_constraintdef(pc.oid), ',' order by pc.conname))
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
-- Every function in public / private, printed as schema.name(argument types).
allfn as (
  select pn.nspname::text || '.' || pp.proname::text || '(' || oidvectortypes(pp.proargtypes) || ')' as sig,
         pn.nspname::text as nspname,
         pp.proname::text as proname,
         pp.oid,
         pp.prosrc,
         has_function_privilege('anon', pp.oid, 'EXECUTE') as anon_can,
         exists (select 1 from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = pp.oid and d.deptype = 'e') as from_ext
    from pg_proc pp
    join pg_namespace pn on pn.oid = pp.pronamespace
   where pn.nspname in ('public', 'private')
),
-- The pieces of the fingerprints, the same text as Phase 123's BEFORE.sql.
-- p_fd122 / p_tb122: the 3 Phase 122 functions and public.api_keys.
-- p_fd123 is new: the Phase 123 function public.check_api_key.
part as (
  select (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 1) as p_fd,
         (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd where tbd.grp = 1) as p_tb,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 2) as p_fd117,
         (select tbd.detail from tbd where tbd.name = 'vault_deals') as p_vd,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 3) as p_fd118,
         (select tbd.detail from tbd where tbd.name = 'vault_share_links') as p_sl,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 4) as p_fd119,
         (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd where tbd.grp = 3) as p_tb119,
         (select tbd.detail from tbd where tbd.name = 'noorfinance_licenses') as p_nfl,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 5) as p_fd120,
         (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd where tbd.grp = 5) as p_tb120,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 1 and not fdd.is_121) as p_fd_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 2 and not fdd.is_121) as p_fd117_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 3 and not fdd.is_121) as p_fd118_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.is_121) as p_121,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 6) as p_fd122,
         (select tbd.detail from tbd where tbd.name = 'api_keys') as p_tb122,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 7) as p_fd123
),
-- ===== What Phase 124 builds on (row 2) =====
need(kind, name) as (
  values ('table', 'auth.users'),
         ('table', 'public.plans'), ('table', 'public.entitlements'), ('table', 'public.plan_entitlements'),
         ('table', 'public.subscriptions'), ('table', 'public.licenses'), ('table', 'public.profiles'),
         ('function', 'auth.uid()'),
         ('function', 'private.user_plan(uuid,timestamptz)'), ('function', 'private.plan_switch(text,text)'),
         ('function', 'public.check_api_key(text)')
),
pre as (
  select string_agg(need.name, ', ' order by need.name collate "C") as missing
    from need
   where (need.kind = 'table' and to_regclass(need.name) is null)
      or (need.kind = 'function' and to_regprocedure(need.name) is null)
),
-- Queries that read plans or subscriptions. Run only when row 2 says "all present".
-- Each returns one row with one column c.
qq(n, label, q) as (
  values
    (17, 'switches in each plan: calculators.basic/calculators.pro/api.access (from the catalogue)',
     $q$select coalesce(string_agg(p.id || '='
                                   || coalesce(private.plan_switch(p.id, 'calculators.basic')::text, 'null') || '/'
                                   || coalesce(private.plan_switch(p.id, 'calculators.pro')::text, 'null') || '/'
                                   || coalesce(private.plan_switch(p.id, 'api.access')::text, 'null'),
                                   ', ' order by p.id collate "C"), '(none)') as c
          from public.plans p$q$),
    (18, 'public.subscriptions rows / live / giving a plan now (info, counts only)',
     $q$select format('%s rows / %s live / %s giving a plan now', count(*),
                      count(*) filter (where s.status in ('trialing', 'active', 'past_due', 'paused')),
                      count(*) filter (where s.status in ('trialing', 'active', 'past_due')
                                         and (s.current_period_end is null or now() < s.current_period_end + interval '7 days'))) as c
          from public.subscriptions s$q$)
),
qq_run as (
  select qq.n, qq.label,
         case when pre.missing is not null then 'skipped: missing ' || pre.missing
              else coalesce((xpath('/row/c/text()', query_to_xml(qq.q, false, true, '')))[1]::text, '(null)')
         end as value
    from qq cross join pre
)
select v.n, v.check_name, v.value
from (
  select 1 as n, 'postgres version'::text as check_name, current_setting('server_version')::text as value

  union all
  select 2, 'Phase 119-123 and auth objects Phase 124 builds on (expect all present)',
         coalesce((select 'missing: ' || pre.missing from pre where pre.missing is not null), 'all present')

  union all
  select 3, 'Phase 124 objects (before: (none); after RUN_1: private.licence_move_log, public.my_plan())',
         coalesce((select string_agg(x.name, ', ' order by x.name collate "C")
                     from (select 'private.licence_move_log'::text as name where to_regclass('private.licence_move_log') is not null
                           union all
                           select 'public.my_plan()'::text where to_regprocedure('public.my_plan()') is not null) x), '(none)')

  union all
  select 4, 'other functions named my_plan, or relations named licence_move_log, in any schema (expect (none))',
         coalesce((select string_agg(x.name, ', ' order by x.name collate "C")
                     from (select pn.nspname::text || '.' || pp.proname::text || '(' || oidvectortypes(pp.proargtypes) || ')' as name
                             from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace
                            where pp.proname = 'my_plan'
                              and pp.oid is distinct from to_regprocedure('public.my_plan()')
                           union all
                           select rn.nspname::text || '.' || rc.relname::text
                             from pg_class rc join pg_namespace rn on rn.oid = rc.relnamespace
                            where rc.relname = 'licence_move_log'
                              and rc.oid is distinct from to_regclass('private.licence_move_log')) x), '(none)')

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
         case when to_regnamespace('private') is null then 'schema missing'
              else format('anon=%s authenticated=%s',
                          has_schema_privilege('anon', 'private', 'USAGE')::text,
                          has_schema_privilege('authenticated', 'private', 'USAGE')::text) end

  union all
  select 9, 'triggers on auth.users (names)',
         coalesce((select string_agg(tr.tgname::text, ', ' order by tr.tgname::text collate "C")
                     from pg_trigger tr
                    where tr.tgrelid = to_regclass('auth.users') and not tr.tgisinternal), 'none')

  union all
  select 10, 'fingerprint of the triggers on auth.users (name, definition, enabled)',
         md5(coalesce((select string_agg(tr.tgname::text || ':' || pg_get_triggerdef(tr.oid) || ':' || tr.tgenabled::text,
                                         ' | ' order by tr.tgname::text collate "C")
                         from pg_trigger tr
                        where tr.tgrelid = to_regclass('auth.users') and not tr.tgisinternal), 'none'))

  union all
  select 11, 'event triggers (info)',
         coalesce((select string_agg(et.evtname::text || ':' || et.evtevent::text || ':' || et.evtenabled::text, ', '
                                     order by et.evtname::text collate "C")
                     from pg_event_trigger et), 'none')

  union all
  select 12, 'schemas exposed through the API (pgrst.db_schemas)',
         coalesce((select string_agg(c, '; ')
                     from pg_roles r, unnest(r.rolconfig) c
                    where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                  'not set here: check Settings > API > Exposed schemas')

  union all
  select 13, 'MUST NOT CHANGE: protected functions (67) whose body is not the repo''s text (expect (none), before and after RUN_1)',
         coalesce((select string_agg(prot.sig, ', ' order by prot.sig collate "C")
                     from prot
                     left join pg_proc pp on pp.oid = to_regprocedure(prot.sig)
                    where pp.oid is null
                       or md5(replace(pp.prosrc, E'\r', '')) <> prot.want_md5), '(none)')

  union all
  select 14, 'protected functions found (expect 67)',
         (select count(*)::text from prot where to_regprocedure(prot.sig) is not null)

  union all
  select 15, 'auth.users columns my_plan reads (expect banned_until,deleted_at)',
         coalesce((select string_agg(c.column_name::text, ',' order by c.column_name::text collate "C")
                     from information_schema.columns c
                    where c.table_schema = 'auth' and c.table_name = 'users'
                      and c.column_name in ('banned_until', 'deleted_at')), 'none')

  union all
  select 16, 'service_role privileges on public.subscriptions (expect INSERT,SELECT,UPDATE)',
         case when to_regclass('public.subscriptions') is null then 'missing'
              else coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                              where has_table_privilege('service_role', to_regclass('public.subscriptions'), ap.p)), 'none') end

  union all
  select qq_run.n, qq_run.label, qq_run.value from qq_run

  union all
  select 19, 'functions (besides user_plan / org_plan) whose body names a Phase 120 table or function',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('user_plan', 'org_plan')
                      and a.prosrc ~* '\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M'), '(none)')

  union all
  select 20, 'functions (besides plan_limit / plan_switch) whose body calls plan_limit / plan_switch',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('plan_limit', 'plan_switch')
                      and a.prosrc ~* '\m(plan_limit|plan_switch)\M'), '(none)')

  union all
  select 21, 'functions in public that authenticated may execute but service_role may NOT (info)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where a.nspname = 'public' and not a.from_ext
                      and has_function_privilege('authenticated', a.oid, 'EXECUTE')
                      and not has_function_privilege('service_role', a.oid, 'EXECUTE')), '(none)')

  union all
  select 22, 'tables in schema private (info)',
         coalesce((select string_agg(rc.relname::text, ', ' order by rc.relname::text collate "C")
                     from pg_class rc join pg_namespace rn on rn.oid = rc.relnamespace
                    where rn.nspname = 'private' and rc.relkind in ('r', 'p')), '(none)')

  -- ===== Fingerprints =====
  union all
  select 90, 'fingerprint of EVERYTHING Phases 108-121 made (same text as Phase 123 BEFORE row 90)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120) from part)

  union all
  select 91, 'fingerprint of what Phase 122 made: 3 functions and public.api_keys (same text as Phase 123 BEFORE row 91)',
         (select md5(part.p_fd122 || ' || api_keys ' || part.p_tb122) from part)

  union all
  select 92, 'fingerprint of EVERYTHING Phases 108-122 made: 66 functions, 14 tables (same text as Phase 123 BEFORE row 92)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120
                     || ' || ' || part.p_fd122 || ' || api_keys ' || part.p_tb122) from part)

  union all
  select 93, 'fingerprint of what Phase 123 made: public.check_api_key (IDENTICAL after RUN_1)',
         (select md5(coalesce(part.p_fd123, 'missing')) from part)

  union all
  select 94, 'fingerprint of EVERYTHING Phases 108-123 made: 67 functions, 14 tables (IDENTICAL after RUN_1)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120
                     || ' || ' || part.p_fd122 || ' || api_keys ' || part.p_tb122
                     || ' || ' || coalesce(part.p_fd123, 'missing')) from part)

  -- ===== One row per protected function, one row per table =====
  union all
  select 99 + row_number() over (order by fdd.grp, fdd.sig)::int, 'unchanged function ' || fdd.sig, fdd.detail
    from fdd

  union all
  select 169 + row_number() over (order by tbd.grp, tbd.name)::int, 'unchanged table public.' || tbd.name, tbd.detail
    from tbd
) as v
order by v.n;
