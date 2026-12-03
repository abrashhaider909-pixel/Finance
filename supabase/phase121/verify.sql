-- Phase 121 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- The LAST row is the summary: expect "40 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "function private.user_plan(...) does not exist" or similar, Phase 120
-- (or 119) is not installed; run those first.
-- The behaviour tests (each plan's values, unlimited, grace, lower limits, a Free person
-- in a Team organization) are in RUN_2_proof.sql.
--
-- Booleans are always printed as the words true / false, functions always with their
-- schema, and NULL limits as the word "unlimited", so expected and actual are written
-- the same way.
--
-- Rows that can be "not ok" for a reason that is NOT a bug in this migration:
--   * 4 "Free's 13 values" / "rows in public.entitlements / public.plan_entitlements" /
--     "plans": if an admin has changed the Phase 119 catalogue. Then the Free rows of
--     section 3 may change too: Free is read from the catalogue since Phase 121.
--   * 2 "MUST NOT CHANGE ... body is not the repo's text": if phase121/BEFORE.sql row 14
--     already showed the same names, the drift was there before Phase 121.
-- Rows 3 and 7 are written for people and organizations ON FREE only, so a paid
-- subscription never makes them "not ok".
-- Rows marked "info" are always ok: compare them by eye with phase121/BEFORE.sql
-- (rows 11, 94, 95, 118, 159, 162 and 163). Row 94 must be the SAME value; row 95 must
-- DIFFER (the 4 functions changed); the others must be the same while nobody has a
-- live subscription.

with
-- The 4 functions Phase 121 replaced: what each must look like now.
-- want_md5 = md5 of the body text in the Phase 121 migration (line endings ignored).
chg(sig, want, want_md5) as (
  values
    ('private.vault_limits(uuid,uuid)',
     'args=p_user uuid, p_org uuid result=TABLE(vl_user_deals integer, vl_org_deals integer, vl_deal_bytes integer) '
     || 'lang=sql definer=false stable path=search_path="" anon=false public=false authenticated=false owner=postgres body=phase121',
     'fb5d73c62dc91811d3cb67ad4fe83c3e'),
    ('private.share_limits(uuid,uuid)',
     'args=p_user uuid, p_org uuid result=TABLE(sl_enabled boolean, sl_links_per_deal integer, sl_open_per_user integer, '
     || 'sl_open_per_org integer, sl_created_per_day integer, sl_default_days integer, sl_max_days integer, sl_day_choices integer[]) '
     || 'lang=sql definer=false stable path=search_path="" anon=false public=false authenticated=false owner=postgres body=phase121',
     '2602e2ced426e8ce5abe060c2e7d938c'),
    ('private.org_seat_limit(uuid)',
     'args=p_org uuid result=integer '
     || 'lang=sql definer=false stable path=search_path="" anon=false public=false authenticated=false owner=postgres body=phase121',
     'fe24a3451ba179124dba99478d3e2285'),
    ('public.import_vault_deals(jsonb)',
     'args=p_deals jsonb result=TABLE(imported_count integer, skipped_count integer, failed_count integer, failures jsonb) '
     || 'lang=plpgsql definer=true volatile path=search_path="" anon=false public=false authenticated=true owner=postgres body=phase121',
     'f7ad913f26599f00d53216e79276ef63')
),
chgc as (
  select chg.*, to_regprocedure(chg.sig) as oid from chg
),
-- MUST NOT CHANGE: the 52 functions of Phases 108-119 that Phase 121 does not touch and
-- the 7 of Phase 120, with the md5 of their body text in supabase/migrations.
-- Same list as phase121/BEFORE.sql row 14.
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
    ('private.org_seat_counts(uuid,text)',                          '5f54515992e50ce620451f93818d3717'),
    ('public.get_org_seats(uuid)',                                  '4ffcf15fbed4f3c515c6947541861b1c'),
    ('private.org_can(uuid,text)',                                  '6c0f17558a0b73750a520cc7e051d185'),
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
    ('private.plan_provider_prices_set_updated_at()',               '1c4318bee4240d4113d86fad7eb15623')
),
protc as (
  select prot.*, to_regprocedure(prot.sig) as oid from prot
),
-- ===== The same fingerprint pieces as phase121/BEFORE.sql (rows 94 and 95) =====
fn(sig, grp) as (
  values
    ('public.handle_new_user()', 1), ('public.handle_user_email_change()', 1), ('public.profiles_set_updated_at()', 1),
    ('public.create_organization(text)', 1), ('public.rename_organization(uuid,text)', 1), ('public.delete_organization(uuid)', 1),
    ('public.create_invitation(uuid,text,text)', 1), ('public.revoke_invitation(uuid)', 1), ('public.preview_invitation(text)', 1),
    ('public.accept_invitation(text)', 1), ('public.change_member_role(uuid,uuid,text)', 1), ('public.remove_member(uuid,uuid)', 1),
    ('public.leave_organization(uuid)', 1), ('public.list_org_members(uuid)', 1), ('private.raise_error(text)', 1),
    ('private.require_uid()', 1), ('private.hash_token(text)', 1), ('private.lock_org(uuid,uuid)', 1),
    ('private.my_org_ids()', 1), ('private.org_role(uuid)', 1), ('private.organizations_set_updated_at()', 1),
    ('private.memberships_keep_an_owner()', 1), ('private.role_permissions()', 1), ('private.role_can(text,text)', 1),
    ('public.transfer_ownership(uuid,uuid)', 1), ('private.org_seat_limit(uuid)', 1), ('private.org_seat_counts(uuid,text)', 1),
    ('public.get_org_seats(uuid)', 1),
    ('private.org_can(uuid,text)', 2), ('private.vault_limits(uuid,uuid)', 2), ('private.vault_tags_ok(text[])', 2),
    ('private.vault_clean_tags(text[])', 2), ('private.vault_problem(text,text,jsonb,jsonb,text[],integer)', 2),
    ('private.vault_error(text)', 2), ('private.vault_lock(uuid,uuid)', 2), ('private.vault_deal_for_change(uuid,uuid)', 2),
    ('private.vault_deals_set_updated_at()', 2), ('private.vault_delete_personal_deals()', 2),
    ('private.copy_saved_calculations_to_vault()', 2), ('public.create_vault_deal(uuid,text,text,jsonb,jsonb,text[])', 2),
    ('public.update_vault_deal(uuid,text,text[],jsonb,jsonb)', 2), ('public.delete_vault_deal(uuid)', 2),
    ('public.import_vault_deals(jsonb)', 2),
    ('private.share_limits(uuid,uuid)', 3), ('private.share_error(text)', 3), ('private.share_deal_for_link(uuid,uuid)', 3),
    ('private.share_link_for_change(uuid,uuid)', 3), ('private.purge_share_links()', 3),
    ('public.create_share_link(uuid,integer,text)', 3), ('public.revoke_share_link(uuid)', 3),
    ('public.revoke_deal_share_links(uuid)', 3), ('public.open_share_link(text)', 3),
    ('private.plan_limit(text,text)', 4), ('private.plan_switch(text,text)', 4), ('private.plans_set_updated_at()', 4),
    ('private.plan_entitlements_set_updated_at()', 4),
    ('private.subscription_grants_plan(text,timestamptz,timestamptz)', 5), ('private.user_plan(uuid,timestamptz)', 5),
    ('private.org_plan(uuid,timestamptz)', 5), ('private.subscriptions_set_updated_at()', 5),
    ('private.subscriptions_check_audience()', 5), ('private.subscriptions_keep_holder()', 5),
    ('private.plan_provider_prices_set_updated_at()', 5)
),
fdd as (
  select x.sig, x.grp, (x.sig in (select chg.sig from chg)) as is_will,
         case when x.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', x.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', x.oid, 'EXECUTE')::text,
                          has_function_privilege('public', x.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from (select fn.sig, fn.grp, to_regprocedure(fn.sig) as oid from fn) x
    left join pg_proc p on p.oid = x.oid
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
tb(name, grp) as (
  values ('profiles', 1), ('licenses', 1), ('organizations', 1), ('memberships', 1), ('invitations', 1),
         ('vault_deals', 2), ('vault_share_links', 2),
         ('plans', 3), ('entitlements', 3), ('plan_entitlements', 3),
         ('noorfinance_licenses', 4),
         ('subscriptions', 5), ('plan_provider_prices', 5)
),
tbc as (
  select tb.name, tb.grp, to_regclass('public.' || tb.name) as oid from tb
),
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
part as (
  select (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd where tbd.grp = 1) as p_tb,
         (select tbd.detail from tbd where tbd.name = 'vault_deals') as p_vd,
         (select tbd.detail from tbd where tbd.name = 'vault_share_links') as p_sl,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 4) as p_fd119,
         (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd where tbd.grp = 3) as p_tb119,
         (select tbd.detail from tbd where tbd.name = 'noorfinance_licenses') as p_nfl,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 5) as p_fd120,
         (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd where tbd.grp = 5) as p_tb120,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 1 and not fdd.is_will) as p_fd_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 2 and not fdd.is_will) as p_fd117_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 3 and not fdd.is_will) as p_fd118_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.is_will) as p_will
),
cat as (
  select md5(
           coalesce((select string_agg(format('%s:%s:%s:%s:%s:%s:%s', p.id, p.name, coalesce(p.description, '-'),
                                              p.audience, p.is_public::text, p.is_active::text, p.sort_order::text),
                                       ',' order by p.id collate "C")
                       from public.plans p), '')
           || ' || ' ||
           coalesce((select string_agg(format('%s:%s:%s:%s:%s', e.key, e.kind, coalesce(e.unit, '-'), e.scope, e.description),
                                       ',' order by e.key collate "C")
                       from public.entitlements e), '')
           || ' || ' ||
           coalesce((select string_agg(format('%s:%s:%s:%s:%s:%s', pe.plan_id, pe.entitlement_key, pe.kind,
                                              coalesce(pe.limit_value::text, 'null'), pe.unlimited::text,
                                              coalesce(pe.switch_value::text, 'null')),
                                       ',' order by pe.plan_id collate "C", pe.entitlement_key collate "C")
                       from public.plan_entitlements pe), '')) as v
),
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
-- Limits as text: NULL = "unlimited" (concat_ws would drop a NULL silently).
vl_free(v) as (values ('500/2000/262144')),
sl_free(v) as (values ('true/5/50/200/100/7/30/{1,7,30}')),
checks(sec, item, expected, actual) as (
  -- 1. The 4 replaced functions: same signature, result, language, security, search_path,
  --    owner and grants as before; the Phase 121 body.
  select 1, ('function ' || chgc.sig)::text, chgc.want::text,
         case when chgc.oid is null then 'missing'
              else format('args=%s result=%s lang=%s definer=%s %s path=%s anon=%s public=%s authenticated=%s owner=%s body=%s',
                          pg_get_function_arguments(chgc.oid),
                          pg_get_function_result(chgc.oid),
                          (select l.lanname::text from pg_language l where l.oid = pp.prolang),
                          pp.prosecdef::text,
                          case pp.provolatile::text when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                          coalesce(array_to_string(pp.proconfig, ','), 'unset'),
                          has_function_privilege('anon', chgc.oid, 'EXECUTE')::text,
                          has_function_privilege('public', chgc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', chgc.oid, 'EXECUTE')::text,
                          pg_get_userbyid(pp.proowner)::text,
                          case when md5(replace(pp.prosrc, E'\r', '')) = chgc.want_md5 then 'phase121' else 'differs' end)
         end
    from chgc left join pg_proc pp on pp.oid = chgc.oid

  union all
  select 1, 'public.import_vault_deals = the Phase 117 body with only the batch-cap line changed', 'true',
         coalesce((select (md5(replace(replace(pp.prosrc, E'\r', ''),
                                       'least(coalesce(v_limits.vl_user_deals, 500), 500)', 'v_limits.vl_user_deals'))
                           = '758d5d4b571201508567f98a9a647646')::text
                     from pg_proc pp where pp.oid = to_regprocedure('public.import_vault_deals(jsonb)')), 'missing')

  union all
  select 1, 'functions named vault_limits / share_limits / org_seat_limit / import_vault_deals (no second version)',
         'private.org_seat_limit(uuid), private.share_limits(uuid, uuid), private.vault_limits(uuid, uuid), public.import_vault_deals(jsonb)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where a.proname in ('vault_limits', 'share_limits', 'org_seat_limit', 'import_vault_deals')), '(none)')

  union all
  -- 2. MUST NOT CHANGE: the other 59 protected functions.
  select 2, 'MUST NOT CHANGE: protected functions that are missing', '(none)',
         coalesce((select string_agg(protc.sig, ', ' order by protc.sig collate "C")
                     from protc where protc.oid is null), '(none)')

  union all
  select 2, 'MUST NOT CHANGE: protected functions whose body is not the repo''s text', '(none)',
         coalesce((select string_agg(protc.sig, ', ' order by protc.sig collate "C")
                     from protc join pg_proc pp on pp.oid = protc.oid
                    where md5(replace(pp.prosrc, E'\r', '')) <> protc.want_md5), '(none)')

  union all
  select 2, 'MUST NOT CHANGE: protected functions checked', '59',
         (select count(*)::text from protc where protc.oid is not null)

  union all
  -- 3. Free: exactly today's limits.
  select 3, 'vault_limits(a person and an organization with no subscription) (personal / organization / bytes)',
         (select v from vl_free),
         (select coalesce(x.vl_user_deals::text, 'unlimited') || '/' || coalesce(x.vl_org_deals::text, 'unlimited')
                 || '/' || coalesce(x.vl_deal_bytes::text, 'unlimited')
            from private.vault_limits(gen_random_uuid(), gen_random_uuid()) x)

  union all
  select 3, 'vault_limits(none, none)', (select v from vl_free),
         (select coalesce(x.vl_user_deals::text, 'unlimited') || '/' || coalesce(x.vl_org_deals::text, 'unlimited')
                 || '/' || coalesce(x.vl_deal_bytes::text, 'unlimited')
            from private.vault_limits(null, null) x)

  union all
  select 3, 'share_limits(a person and an organization with no subscription) (on/per deal/per person/per organization/per day/default days/max days/choices)',
         (select v from sl_free),
         (select coalesce(x.sl_enabled::text, 'null') || '/' || coalesce(x.sl_links_per_deal::text, 'unlimited')
                 || '/' || coalesce(x.sl_open_per_user::text, 'unlimited') || '/' || coalesce(x.sl_open_per_org::text, 'unlimited')
                 || '/' || coalesce(x.sl_created_per_day::text, 'unlimited') || '/' || coalesce(x.sl_default_days::text, 'unlimited')
                 || '/' || coalesce(x.sl_max_days::text, 'unlimited') || '/' || coalesce(x.sl_day_choices::text, 'null')
            from private.share_limits(gen_random_uuid(), gen_random_uuid()) x)

  union all
  select 3, 'share_limits(none, none)', (select v from sl_free),
         (select coalesce(x.sl_enabled::text, 'null') || '/' || coalesce(x.sl_links_per_deal::text, 'unlimited')
                 || '/' || coalesce(x.sl_open_per_user::text, 'unlimited') || '/' || coalesce(x.sl_open_per_org::text, 'unlimited')
                 || '/' || coalesce(x.sl_created_per_day::text, 'unlimited') || '/' || coalesce(x.sl_default_days::text, 'unlimited')
                 || '/' || coalesce(x.sl_max_days::text, 'unlimited') || '/' || coalesce(x.sl_day_choices::text, 'null')
            from private.share_limits(null, null) x)

  union all
  select 3, 'org_seat_limit of an organization that does not exist (no row, as before)', 'unlimited',
         coalesce(private.org_seat_limit(gen_random_uuid())::text, 'unlimited')

  union all
  select 3, 'every person on Free: vault_limits(person, none)', (select v from vl_free),
         coalesce((select string_agg(y.v, ', ' order by y.v collate "C")
                     from (select distinct coalesce(x.vl_user_deals::text, 'unlimited') || '/' || coalesce(x.vl_org_deals::text, 'unlimited')
                                           || '/' || coalesce(x.vl_deal_bytes::text, 'unlimited') as v
                             from auth.users u cross join lateral private.vault_limits(u.id, null) x
                            where private.user_plan(u.id) = 'free') y), (select v from vl_free))

  union all
  select 3, 'every person on Free: share_limits(person, none)', (select v from sl_free),
         coalesce((select string_agg(y.v, ', ' order by y.v collate "C")
                     from (select distinct coalesce(x.sl_enabled::text, 'null') || '/' || coalesce(x.sl_links_per_deal::text, 'unlimited')
                                           || '/' || coalesce(x.sl_open_per_user::text, 'unlimited') || '/' || coalesce(x.sl_open_per_org::text, 'unlimited')
                                           || '/' || coalesce(x.sl_created_per_day::text, 'unlimited') || '/' || coalesce(x.sl_default_days::text, 'unlimited')
                                           || '/' || coalesce(x.sl_max_days::text, 'unlimited') || '/' || coalesce(x.sl_day_choices::text, 'null') as v
                             from auth.users u cross join lateral private.share_limits(u.id, null) x
                            where private.user_plan(u.id) = 'free') y), (select v from sl_free))

  union all
  select 3, 'every organization on Free: vault_limits(none, organization)', (select v from vl_free),
         coalesce((select string_agg(y.v, ', ' order by y.v collate "C")
                     from (select distinct coalesce(x.vl_user_deals::text, 'unlimited') || '/' || coalesce(x.vl_org_deals::text, 'unlimited')
                                           || '/' || coalesce(x.vl_deal_bytes::text, 'unlimited') as v
                             from public.organizations o cross join lateral private.vault_limits(null, o.id) x
                            where private.org_plan(o.id) = 'free') y), (select v from vl_free))

  union all
  select 3, 'every membership with person and organization on Free: share_limits(person, organization)', (select v from sl_free),
         coalesce((select string_agg(y.v, ', ' order by y.v collate "C")
                     from (select distinct coalesce(x.sl_enabled::text, 'null') || '/' || coalesce(x.sl_links_per_deal::text, 'unlimited')
                                           || '/' || coalesce(x.sl_open_per_user::text, 'unlimited') || '/' || coalesce(x.sl_open_per_org::text, 'unlimited')
                                           || '/' || coalesce(x.sl_created_per_day::text, 'unlimited') || '/' || coalesce(x.sl_default_days::text, 'unlimited')
                                           || '/' || coalesce(x.sl_max_days::text, 'unlimited') || '/' || coalesce(x.sl_day_choices::text, 'null') as v
                             from public.memberships m cross join lateral private.share_limits(m.user_id, m.organization_id) x
                            where private.user_plan(m.user_id) = 'free' and private.org_plan(m.organization_id) = 'free') y),
                  (select v from sl_free))

  union all
  select 3, 'organizations on Free whose org_seat_limit differs from organizations.seat_limit', '0',
         (select count(*)::text from public.organizations o
           where private.org_plan(o.id) = 'free'
             and private.org_seat_limit(o.id) is distinct from o.seat_limit)

  union all
  -- 4. The catalogue Free is read from.
  select 4, 'Free''s 13 values',
         'api.access=false, calculators.basic=false, calculators.pro=false, org.seats=unlimited, '
         || 'share.created_per_day=100, share.enabled=true, share.links_per_deal=5, share.max_days=30, '
         || 'share.open_org=200, share.open_personal=50, vault.deal_bytes=262144, vault.org_deals=2000, '
         || 'vault.personal_deals=500',
         coalesce((select string_agg(pe.entitlement_key || '=' ||
                                     case when pe.kind = 'limit'
                                          then case when pe.unlimited then 'unlimited' else coalesce(pe.limit_value::text, 'null') end
                                          else coalesce(pe.switch_value::text, 'null') end,
                                     ', ' order by pe.entitlement_key collate "C")
                     from public.plan_entitlements pe where pe.plan_id = 'free'), '(none)')

  union all
  select 4, 'plan values missing for an entitlement that fits the plan''s audience (D9: a missing value fails closed)', '(none)',
         coalesce((select string_agg(p.id || ':' || e.key, ', ' order by p.id collate "C", e.key collate "C")
                     from public.plans p
                     join public.entitlements e on (p.audience = 'both' or e.scope = 'both' or e.scope = p.audience)
                    where not exists (select 1 from public.plan_entitlements pe
                                       where pe.plan_id = p.id and pe.entitlement_key = e.key)), '(none)')

  union all
  select 4, 'plans (id:audience:public:active:sort, by sort order)',
         'free:both:public=true:active=true:sort=10, basic:personal:public=false:active=true:sort=20, '
         || 'pro:personal:public=true:active=true:sort=30, team:organization:public=true:active=true:sort=40, '
         || 'enterprise:both:public=true:active=true:sort=50',
         coalesce((select string_agg(format('%s:%s:public=%s:active=%s:sort=%s', p.id, p.audience,
                                            p.is_public::text, p.is_active::text, p.sort_order::text),
                                     ', ' order by p.sort_order, p.id collate "C")
                     from public.plans p), 'none')

  union all
  select 4, 'rows in public.entitlements / public.plan_entitlements', '13/56',
         (select count(*)::text from public.entitlements) || '/' || (select count(*)::text from public.plan_entitlements)

  union all
  -- 5. Who reads the plans now: the 3 limit functions, and nothing else.
  select 5, 'functions (besides user_plan / org_plan, Phase 122 public.create_api_key, Phase 123 public.check_api_key and Phase 124 public.my_plan) whose body names a Phase 120 table or function',
         -- Since Phase 128 (updated in Phase 133) private.apply_billing_event is expected here too.
         'private.apply_billing_event(text, text, text, timestamp with time zone, text, uuid, text, text, timestamp with time zone, boolean), '
         || 'private.org_seat_limit(uuid), private.share_limits(uuid, uuid), private.vault_limits(uuid, uuid)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('user_plan', 'org_plan')
                      and a.sig not in ('public.create_api_key(text, integer)', 'public.check_api_key(text)', 'public.my_plan()')
                      and a.prosrc ~* '\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M'), '(none)')

  union all
  select 5, 'functions (besides plan_limit / plan_switch, Phase 122 public.create_api_key, Phase 123 public.check_api_key and Phase 124 public.my_plan) whose body calls plan_limit / plan_switch',
         'private.org_seat_limit(uuid), private.share_limits(uuid, uuid), private.vault_limits(uuid, uuid)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('plan_limit', 'plan_switch')
                      and a.sig not in ('public.create_api_key(text, integer)', 'public.check_api_key(text)', 'public.my_plan()')
                      and a.prosrc ~* '\m(plan_limit|plan_switch)\M'), '(none)')

  union all
  -- 6. What the browser can reach: exactly what it could after Phase 120.
  select 6, 'functions in public that anon may execute (not from an extension)',
         'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), '
         || 'public.profiles_set_updated_at(), public.rls_auto_enable()',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'public' and a.anon_can and not a.from_ext), '(none)')

  union all
  select 6, 'functions in private that anon may execute', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'private' and a.anon_can), '(none)')

  union all
  select 6, 'schema private usage', 'anon=false authenticated=true',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  select 6, 'limit or plan function names in schema public', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where a.nspname = 'public'
                      and a.proname in ('vault_limits', 'share_limits', 'org_seat_limit', 'plan_limit', 'plan_switch',
                                        'user_plan', 'org_plan', 'subscription_grants_plan')), '(none)')

  union all
  select 6, 'signed-in users still cannot read the provider ids of a subscription', 'customer=false subscription=false',
         format('customer=%s subscription=%s',
                has_column_privilege('authenticated', 'public.subscriptions', 'provider_customer_id', 'SELECT')::text,
                has_column_privilege('authenticated', 'public.subscriptions', 'provider_subscription_id', 'SELECT')::text)

  union all
  select 6, 'browser privileges on public.plan_provider_prices', 'anon=none authenticated=none',
         format('anon=%s authenticated=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.plan_provider_prices', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.plan_provider_prices', ap.p)), 'none'))
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- 7. The existing licences have no subscription, so they get Free. The live licences
  --    table may lack columns the old migrations suggest: "column missing" is ok too.
  select 7, 'licences whose user (by user_id) holds a plan through a subscription now', '0 (or the column is missing)', l.v,
         l.v = '0' or l.v like 'column missing%' or l.v like 'table missing%'
    from (select case when to_regclass('public.licenses') is null then 'table missing: public.licenses'
                      when not exists (select 1 from information_schema.columns c
                                        where c.table_schema = 'public' and c.table_name = 'licenses' and c.column_name = 'user_id')
                        then 'column missing: licenses.user_id'
                      else coalesce((xpath('/row/c/text()', query_to_xml(
                             $q$select count(*)::text as c from public.licenses l
                                 where l.user_id is not null
                                   and exists (select 1 from public.subscriptions s
                                                where s.user_id::text = l.user_id::text
                                                  and private.subscription_grants_plan(s.status, s.current_period_end, now()))$q$,
                             false, true, '')))[1]::text, '(null)')
                 end as v) l
  union all
  select 6, 'schema private not exposed through the API', 'not exposed', s.v,
         s.v not like '%private%'
    from (select coalesce((select string_agg(c, '; ')
                             from pg_roles r, unnest(r.rolconfig) c
                            where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                          'not set here: check Settings > API > Exposed schemas') as v) s
  union all
  -- Information only (always ok): compare by eye with phase121/BEFORE.sql.
  select 8, 'info: fingerprint of everything Phases 108-120 made except the 4 replaced functions (must EQUAL BEFORE.sql row 94)', 'info',
         (select md5(part.p_fd_x || ' || ' || part.p_tb || ' || ' || part.p_fd117_x || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118_x || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120) from part),
         true
  union all
  select 8, 'info: fingerprint of the 4 replaced functions (must DIFFER from BEFORE.sql row 95)', 'info',
         (select md5(part.p_will) from part),
         true
  union all
  select 8, 'info: Phase 119 catalogue content (must equal BEFORE.sql row 118)', 'info',
         (select cat.v from cat),
         true
  union all
  select 8, 'info: organizations.seat_limit (must equal BEFORE.sql row 11)', 'info',
         (select format('%s with a limit, md5=%s',
                        count(*) filter (where o.seat_limit is not null),
                        md5(coalesce(string_agg(o.id::text || ':' || coalesce(o.seat_limit::text, 'null'), ','
                                                order by o.id::text collate "C"), '')))
            from public.organizations o),
         true
  union all
  select 8, 'info: org_seat_limit of every organization (must equal BEFORE.sql row 159 while no organization holds a plan)', 'info',
         (select format('%s with a limit, md5=%s',
                        count(*) filter (where z.l is not null),
                        md5(coalesce(string_agg(z.id::text || ':' || coalesce(z.l::text, 'null'), ','
                                                order by z.id::text collate "C"), '')))
            from (select o.id, private.org_seat_limit(o.id) as l from public.organizations o) z),
         true
  union all
  select 8, 'info: public.subscriptions rows / live / giving a plan now (compare with BEFORE.sql row 162)', 'info',
         (select format('%s rows / %s live / %s give a plan now',
                        count(*),
                        count(*) filter (where s.status in ('trialing', 'active', 'past_due', 'paused')),
                        count(*) filter (where private.subscription_grants_plan(s.status, s.current_period_end, now())))
            from public.subscriptions s),
         true
  union all
  select 8, 'info: plans held now, by holder kind (compare with BEFORE.sql row 163)', 'info',
         coalesce((select string_agg(y.k || '=' || y.n, ', ' order by y.k collate "C")
                     from (select case when s.user_id is not null then 'person:' else 'organization:' end || s.plan_id as k,
                                  count(*)::text as n
                             from public.subscriptions s
                            where private.subscription_grants_plan(s.status, s.current_period_end, now())
                            group by 1) y), '(none)'),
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
