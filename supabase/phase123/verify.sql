-- Phase 123 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- The LAST row is the summary: expect "37 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "function public.check_api_key(text) does not exist" or "relation
-- public.api_keys does not exist", RUN_1_migration.sql (or an earlier phase) has not been run.
-- The behaviour tests (good key, unknown, revoked, expired, banned, plan lost,
-- last_used_at once a minute, anon / authenticated refused) are in RUN_2_proof.sql.
--
-- The 3 calls of public.check_api_key in section 3 use inputs that can never match a key
-- (not hex, null, 64 zeros), so they return 'invalid' straight away and write nothing.
--
-- Booleans are always printed as the words true / false and functions always with their
-- schema, so expected and actual are written the same way.
--
-- Rows that can be "not ok" for a reason that is NOT a bug in this migration:
--   * 6 "api.access in each plan": if an admin has changed the Phase 119 catalogue.
--   * 4 "MUST NOT CHANGE ... body is not the repo's text": if phase123/BEFORE.sql row 13
--     already showed the same names, the drift was there before Phase 123.
-- Rows marked "info" are always ok: compare them by eye with phase123/BEFORE.sql
-- (rows 10, 11, 90, 91 and 92 must be the SAME value).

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
-- The 4 functions Phase 121 replaced (only used to rebuild Phase 121's rows 94 and 95).
p121(sig) as (
  values
    ('private.org_seat_limit(uuid)'),
    ('private.vault_limits(uuid,uuid)'),
    ('public.import_vault_deals(jsonb)'),
    ('private.share_limits(uuid,uuid)')
),
-- MUST NOT CHANGE: all 66 functions of Phases 108-122, with the md5 of their LATEST body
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
    ('public.revoke_api_key(uuid)',                                 '88f3b115563e40d9a994ac01539dca9d')
),
-- Every function with its group: 1 = Phases 108-116, 2 = 117, 3 = 118, 4 = 119, 5 = 120, 6 = 122.
allsig(sig, grp) as (
  select fn.sig, 1 from fn
  union all select fn117.sig, 2 from fn117
  union all select fn118.sig, 3 from fn118
  union all select fn119.sig, 4 from fn119
  union all select fn120.sig, 5 from fn120
  union all select fn122.sig, 6 from fn122
),
-- One description per function, exactly as Phase 121's and Phase 122's BEFORE.sql write it.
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
-- One description per table, exactly as Phase 121's and Phase 122's BEFORE.sql write it.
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
-- The pieces of the fingerprints, the same text as Phase 122's BEFORE.sql.
-- p_fd122 / p_tb122 are new: the 3 Phase 122 functions and public.api_keys.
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
         (select tbd.detail from tbd where tbd.name = 'api_keys') as p_tb122
),
-- ===== The new function =====
ck as (
  select to_regprocedure('public.check_api_key(text)') as oid
),
ckp as (
  select pp.oid, pp.prosrc, pp.prosecdef, pp.provolatile, pp.proconfig, pp.proowner, pp.prolang
    from pg_proc pp join ck on pp.oid = ck.oid
),
ak as (
  select to_regclass('public.api_keys') as oid
),
akcol as (
  select pa.attnum, pa.attname::text as attname,
         has_column_privilege('authenticated', ak.oid, pa.attname::text, 'SELECT') as auth_select
    from ak
    join pg_attribute pa on pa.attrelid = ak.oid and pa.attnum > 0 and not pa.attisdropped
),
-- Calls with inputs that can never match a key: they return at once and write nothing.
probe(o, input) as (
  values (1, 'not-a-hash'::text), (2, null::text), (3, repeat('0', 64)),
         (4, upper('a890998c584386dd16baaf0a8ee54f7f86395a4e1dbaea3a9756e4d7833c3805'))
),
probe_run as (
  select probe.o, r.status, r.key_id, r.user_id, r.plan_id, r.key_expires_at
    from probe cross join lateral public.check_api_key(probe.input) r
),
checks(sec, item, expected, actual) as (
  -- 1. The new function: shape, definer, search_path, owner, body.
  select 1, 'function public.check_api_key(text)'::text,
         ('args=p_key_hash text '
          || 'result=TABLE(status text, key_id uuid, user_id uuid, plan_id text, key_expires_at timestamp with time zone) '
          || 'lang=plpgsql definer=true volatile path=search_path="" owner=postgres body=repo')::text,
         coalesce((select format('args=%s result=%s lang=%s definer=%s %s path=%s owner=%s body=%s',
                                 pg_get_function_arguments(ckp.oid),
                                 pg_get_function_result(ckp.oid),
                                 (select l.lanname::text from pg_language l where l.oid = ckp.prolang),
                                 ckp.prosecdef::text,
                                 case ckp.provolatile::text when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                                 coalesce(array_to_string(ckp.proconfig, ','), 'unset'),
                                 pg_get_userbyid(ckp.proowner)::text,
                                 case when md5(replace(ckp.prosrc, E'\r', '')) = '2d252cfa7a1ecf735d8ce8af6b458fb3'
                                      then 'repo' else 'differs' end)
                     from ckp), 'missing')

  union all
  select 1, 'functions in ANY schema named check_api_key (no second version)',
         'public.check_api_key(text)',
         coalesce((select string_agg(pn.nspname::text || '.' || pp.proname::text || '(' || oidvectortypes(pp.proargtypes) || ')',
                                     ', ' order by pn.nspname::text collate "C")
                     from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace
                    where pp.proname = 'check_api_key'), '(none)')

  union all
  select 1, 'the body takes a hash, never a key (decode(p_key_hash, ''hex''), no hash_token, no nfk_)', 'true',
         coalesce((select (ckp.prosrc like '%decode(p_key_hash, ''hex'')%'
                           and ckp.prosrc like '%''^[0-9a-f]{64}$''%'
                           and ckp.prosrc not like '%hash_token%'
                           and strpos(ckp.prosrc, 'nfk_') = 0)::text from ckp), 'missing')

  union all
  select 1, 'one query refuses unknown / revoked / expired / banned / soft-deleted', 'true',
         coalesce((select (ckp.prosrc like '%k.revoked_at is null%'
                           and ckp.prosrc like '%k.expires_at > now()%'
                           and ckp.prosrc like '%u.banned_until is null or u.banned_until <= now()%'
                           and ckp.prosrc like '%u.deleted_at is null%')::text from ckp), 'missing')

  union all
  select 1, 'the person''s OWN plan, on every call (user_plan + api.access, never org_plan)', 'true',
         coalesce((select (ckp.prosrc like '%private.user_plan(v_user)%'
                           and ckp.prosrc like '%private.plan_switch(v_plan, ''api.access'')%'
                           and ckp.prosrc not like '%org_plan%')::text from ckp), 'missing')

  union all
  select 1, 'the only write: last_used_at, at most once a minute (1 update, no insert, no delete)', 'true',
         coalesce((select (ckp.prosrc like '%set last_used_at = now()%'
                           and ckp.prosrc like '%k.last_used_at < now() - interval ''1 minute''%'
                           and (select count(*) from regexp_matches(ckp.prosrc, '\mupdate\M', 'gi')) = 1
                           and ckp.prosrc !~* '\m(insert|delete|truncate)\M')::text from ckp), 'missing')

  union all
  -- 2. Who may run it.
  select 2, 'EXECUTE on public.check_api_key: anon / PUBLIC / authenticated / service_role',
         'anon=false public=false authenticated=false service_role=true',
         coalesce((select format('anon=%s public=%s authenticated=%s service_role=%s',
                                 has_function_privilege('anon', ck.oid, 'EXECUTE')::text,
                                 has_function_privilege('public', ck.oid, 'EXECUTE')::text,
                                 has_function_privilege('authenticated', ck.oid, 'EXECUTE')::text,
                                 has_function_privilege('service_role', ck.oid, 'EXECUTE')::text)
                     from ck where ck.oid is not null), 'missing')

  union all
  select 2, 'every role (besides the owner) holding EXECUTE on public.check_api_key', 'service_role',
         coalesce((select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee)::text end,
                                              ',' order by case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee)::text end collate "C"),
                                   '(none)')
                     from pg_proc pp
                     join ck on pp.oid = ck.oid
                     left join lateral aclexplode(pp.proacl) x
                       on x.privilege_type = 'EXECUTE' and x.grantee <> pp.proowner
                    group by pp.oid), 'missing')

  union all
  select 2, 'functions in public that anon may execute (not from an extension)',
         'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), '
         || 'public.profiles_set_updated_at(), public.rls_auto_enable()',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'public' and a.anon_can and not a.from_ext), '(none)')

  union all
  select 2, 'functions in private that anon may execute', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'private' and a.anon_can), '(none)')

  union all
  select 2, 'schema private usage', 'anon=false authenticated=true',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  select 2, 'public.api_keys grants unchanged (anon / authenticated table level / service_role)',
         'anon=none authenticated=none service_role=DELETE,INSERT,SELECT,UPDATE',
         coalesce((select format('anon=%s authenticated=%s service_role=%s',
                                 coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                                            where has_table_privilege('anon', ak.oid, ap.p)), 'none'),
                                 coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                                            where has_table_privilege('authenticated', ak.oid, ap.p)), 'none'),
                                 coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                                            where has_table_privilege('service_role', ak.oid, ap.p)), 'none'))
                     from ak where ak.oid is not null), 'missing')

  union all
  select 2, 'public.api_keys columns authenticated may NOT select (still only key_hash)', 'key_hash',
         coalesce((select string_agg(akcol.attname, ',' order by akcol.attnum) from akcol where not akcol.auth_select), 'none')

  union all
  -- 3. Inputs that can never match a key give 'invalid' and nothing else.
  select 3, 'check_api_key(not hex / null / 64 zeros / UPPER-case hex): status, and are the other 4 columns null',
         'invalid:true, invalid:true, invalid:true, invalid:true',
         coalesce((select string_agg(pr.status || ':' || (pr.key_id is null and pr.user_id is null and pr.plan_id is null
                                                          and pr.key_expires_at is null)::text,
                                     ', ' order by pr.o)
                     from probe_run pr), '(none)')

  union all
  select 3, 'each call returns exactly one row', '4',
         (select count(*)::text from probe_run)

  union all
  select 3, 'the backend''s hash rule: sha256 of a fixed test key, as hex (same vector as the backend tests)',
         'a890998c584386dd16baaf0a8ee54f7f86395a4e1dbaea3a9756e4d7833c3805',
         encode(sha256(convert_to('nfk_' || repeat('0123456789abcdef', 4), 'UTF8')), 'hex')

  union all
  select 3, 'private.hash_token gives the same bytes as the backend''s hash (decode of the hex)', 'true',
         (private.hash_token('nfk_' || repeat('0123456789abcdef', 4))
            = decode('a890998c584386dd16baaf0a8ee54f7f86395a4e1dbaea3a9756e4d7833c3805', 'hex'))::text

  union all
  -- 4. MUST NOT CHANGE: all 66 functions of Phases 108-122.
  select 4, 'MUST NOT CHANGE: protected functions that are missing', '(none)',
         coalesce((select string_agg(prot.sig, ', ' order by prot.sig collate "C")
                     from prot where to_regprocedure(prot.sig) is null), '(none)')

  union all
  select 4, 'MUST NOT CHANGE: protected functions whose body is not the repo''s text', '(none)',
         coalesce((select string_agg(prot.sig, ', ' order by prot.sig collate "C")
                     from prot join pg_proc pp on pp.oid = to_regprocedure(prot.sig)
                    where md5(replace(pp.prosrc, E'\r', '')) <> prot.want_md5), '(none)')

  union all
  select 4, 'MUST NOT CHANGE: protected functions checked', '66',
         (select count(*)::text from prot where to_regprocedure(prot.sig) is not null)

  union all
  select 4, 'Phase 122 grants unchanged (anon/PUBLIC/authenticated): create_api_key, revoke_api_key = false/false/true; api_key_error = false/false/false',
         'false/false/true/false/false/true/false/false/false',
         coalesce((select string_agg(has_function_privilege(r.r::name, w.f, 'EXECUTE')::text, '/' order by w.o, r.o)
                     from (values (1, to_regprocedure('public.create_api_key(text,integer)')),
                                  (2, to_regprocedure('public.revoke_api_key(uuid)')),
                                  (3, to_regprocedure('private.api_key_error(text)'))) as w(o, f)
                     cross join (values (1, 'anon'), (2, 'public'), (3, 'authenticated')) as r(o, r)
                    where w.f is not null), 'missing')

  union all
  -- 5. Who reads keys and plans now (the older checks were edited to allow check_api_key).
  select 5, 'functions whose body names public.api_keys (the 2 Phase 122 app functions and check_api_key)',
         'public.check_api_key(text), public.create_api_key(text, integer), public.revoke_api_key(uuid)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where not a.from_ext and a.prosrc ~* '\mapi_keys\M'), '(none)')

  union all
  select 5, 'functions (besides user_plan / org_plan and Phase 124 public.my_plan) whose body names a Phase 120 table or function',
         -- Since Phase 128 (updated in Phase 133) private.apply_billing_event is expected here too.
         'private.apply_billing_event(text, text, text, timestamp with time zone, text, uuid, text, text, timestamp with time zone, boolean), '
         || 'private.org_seat_limit(uuid), private.share_limits(uuid, uuid), private.vault_limits(uuid, uuid), '
         || 'public.check_api_key(text), public.create_api_key(text, integer)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('user_plan', 'org_plan')
                      and a.sig <> 'public.my_plan()'
                      and a.prosrc ~* '\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M'), '(none)')

  union all
  select 5, 'functions (besides plan_limit / plan_switch and Phase 124 public.my_plan) whose body calls plan_limit / plan_switch',
         'private.org_seat_limit(uuid), private.share_limits(uuid, uuid), private.vault_limits(uuid, uuid), '
         || 'public.check_api_key(text), public.create_api_key(text, integer)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('plan_limit', 'plan_switch')
                      and a.sig <> 'public.my_plan()'
                      and a.prosrc ~* '\m(plan_limit|plan_switch)\M'), '(none)')

  union all
  select 5, 'functions in schema private whose name starts with plan (the same 5; Phase 123 adds none)',
         'private.plan_entitlements_set_updated_at(), private.plan_limit(text, text), '
         || 'private.plan_provider_prices_set_updated_at(), '
         || 'private.plan_switch(text, text), private.plans_set_updated_at()',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'private' and a.proname like 'plan%'), '(none)')

  union all
  select 5, 'triggers anywhere that run check_api_key', '(none)',
         coalesce((select string_agg(tc.relname::text || '.' || tr.tgname::text, ', ' order by tr.tgname::text collate "C")
                     from pg_trigger tr
                     join pg_class tc on tc.oid = tr.tgrelid
                     join pg_proc fp on fp.oid = tr.tgfoid
                    where fp.proname = 'check_api_key'), '(none)')

  union all
  select 5, 'triggers on public.api_keys', 'none',
         coalesce((select string_agg(tr.tgname::text, ', ' order by tr.tgname::text collate "C")
                     from pg_trigger tr, ak where tr.tgrelid = ak.oid and not tr.tgisinternal), 'none')

  union all
  -- 6. What the check reads.
  select 6, 'api.access in each plan', 'basic=false, enterprise=true, free=false, pro=true, team=true',
         coalesce((select string_agg(p.id || '=' || coalesce(private.plan_switch(p.id, 'api.access')::text, 'null'),
                                     ', ' order by p.id collate "C")
                     from public.plans p), '(none)')

  union all
  select 6, 'auth.users columns the check reads', 'banned_until,deleted_at',
         coalesce((select string_agg(c.column_name::text, ',' order by c.column_name::text collate "C")
                     from information_schema.columns c
                    where c.table_schema = 'auth' and c.table_name = 'users'
                      and c.column_name in ('banned_until', 'deleted_at')), 'none')

  union all
  select 6, 'index used for the lookup: api_keys_key_hash_key unique (key_hash)', 'true',
         coalesce((select (ix.indisunique
                           and (select string_agg(a.attname::text, ',') from pg_attribute a
                                 where a.attrelid = ix.indrelid and a.attnum = any (ix.indkey::int2[])) = 'key_hash')::text
                     from pg_index ix join pg_class ic on ic.oid = ix.indexrelid, ak
                    where ix.indrelid = ak.oid and ic.relname = 'api_keys_key_hash_key'), 'missing')
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  select 2, 'schema private not exposed through the API', 'not exposed', s.v,
         s.v not like '%private%'
    from (select coalesce((select string_agg(c, '; ')
                             from pg_roles r, unnest(r.rolconfig) c
                            where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                          'not set here: check Settings > API > Exposed schemas') as v) s
  union all
  -- Information only (always ok): compare by eye with phase123/BEFORE.sql.
  select 9, 'info: fingerprint of EVERYTHING Phases 108-121 made (must EQUAL BEFORE.sql row 90)', 'info',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120) from part),
         true
  union all
  select 9, 'info: fingerprint of what Phase 122 made (must EQUAL BEFORE.sql row 91)', 'info',
         (select md5(part.p_fd122 || ' || api_keys ' || part.p_tb122) from part),
         true
  union all
  select 9, 'info: fingerprint of EVERYTHING Phases 108-122 made (must EQUAL BEFORE.sql row 92)', 'info',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120
                     || ' || ' || part.p_fd122 || ' || api_keys ' || part.p_tb122) from part),
         true
  union all
  select 9, 'info: fingerprint of the triggers on auth.users (must EQUAL BEFORE.sql row 10)', 'info',
         md5(coalesce((select string_agg(tr.tgname::text || ':' || pg_get_triggerdef(tr.oid) || ':' || tr.tgenabled::text,
                                         ' | ' order by tr.tgname::text collate "C")
                         from pg_trigger tr
                        where tr.tgrelid = to_regclass('auth.users') and not tr.tgisinternal), 'none')),
         true
  union all
  select 9, 'info: event triggers (must EQUAL BEFORE.sql row 11)', 'info',
         coalesce((select string_agg(et.evtname::text || ':' || et.evtevent::text || ':' || et.evtenabled::text, ', '
                                     order by et.evtname::text collate "C")
                     from pg_event_trigger et), 'none'),
         true
  union all
  select 9, 'info: public.api_keys rows / open / used at least once', 'info',
         (select format('%s rows / %s open / %s used', count(*),
                        count(*) filter (where k.revoked_at is null and k.expires_at > now()),
                        count(*) filter (where k.last_used_at is not null))
            from public.api_keys k),
         true
)
select sec, item, expected, actual, ok::text as ok from results
union all
select 99 as sec, 'SUMMARY' as item,
       format('%s ok, 0 not ok', count(*)) as expected,
       format('%s ok, %s not ok', count(*) filter (where ok), count(*) filter (where not ok)) as actual,
       bool_and(ok)::text as ok
  from results
order by sec, item;
