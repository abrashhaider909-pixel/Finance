-- BEFORE picture for Phase 121. Run this BEFORE RUN_1_migration.sql and save the output.
-- Read-only: one SELECT, changes nothing. Paste all of it and click Run.
-- No secrets and no personal data: only names, settings, counts, limit values and hashes.
-- The licence rows (129-134) are column NAMES and COUNTS only: no email, key, order id
-- or customer id is printed.
-- Defensive: everything Phase 119-121 specific (plans, subscriptions, the plan and
-- limit functions) is read through query_to_xml, and only when row 2 says every object
-- it needs is there; licence rows only when the columns they need exist (row 129).
--
-- Expected before the migration:
--   row 1        postgres version (info)
--   row 2        all present      (the Phase 116-120 objects Phase 121 builds on)
--   rows 3-13    the SAME rows, the same way, as Phase 120's BEFORE.sql:
--                row 5  functions in schema public that anon may EXECUTE (not part of an
--                       extension): exactly public.handle_new_user(), public.handle_user_email_change(),
--                       public.open_share_link(text), public.profiles_set_updated_at(),
--                       public.rls_auto_enable(). Phase 121 adds none.
--                row 7  functions in schema private that anon may EXECUTE: (none)
--                row 8  schema private usage: anon=false authenticated=true
--   row 14       MUST NOT CHANGE: of the 59 protected functions (the 52 of Phases 108-119
--                that Phase 121 does not touch, and the 7 of Phase 120), those whose body is
--                NOT the repo's text: (none). Same before AND after RUN_1.
--   row 15       WILL CHANGE: the 4 functions Phase 121 replaces and which text they have:
--                before RUN_1 all "old" (Phase 116 / 117 / 118), after RUN_1 all "phase121",
--                after undo.sql all "old" again.
--   rows 20-47, 60-64, 70-85, 100-109, 110-119   the SAME rows as Phase 120's BEFORE.sql.
--   rows 120-126 the 7 Phase 120 functions, rows 127-128 the 2 Phase 120 tables.
--   rows 90-93   the SAME fingerprints as Phase 120's BEFORE.sql rows 90-93 (same text,
--                same meaning). They include the 4 functions, so they CHANGE after RUN_1.
--   row 94       NEW: fingerprint of everything Phases 108-120 made EXCEPT the 4 functions
--                Phase 121 replaces. IDENTICAL after RUN_1. verify.sql prints it too.
--   row 95       NEW: fingerprint of the 4 functions alone. CHANGES after RUN_1, and is
--                back to this value after undo.sql.
--   rows 129-134 licences (info, counts only), and how many licence holders hold a live
--                plan (expect 0: the 2 licences have no subscription, so they get Free).
--   rows 150-163 the limits today, as text (NULL printed as "unlimited"):
--                150, 151  vault_limits  = 500/2000/262144
--                152, 153  share_limits  = true/5/50/200/100/7/30/{1,7,30}
--                154       org_seat_limit of an organization that does not exist = unlimited
--                155-158   every person / organization / membership on Free: one value each,
--                          the same as 150 and 152
--                159       org_seat_limit of every organization: must EQUAL row 11
--                160       Free's 13 values, exact text
--                161       plan values missing for an entitlement of the plan's audience: (none)
--                162       subscriptions: rows / live / giving a plan now (expect ... / 0 / 0)
--                163       plans held now (expect (none))
--
-- Rows that CHANGE after RUN_1 (and come back after undo.sql), and only these:
--   15, 90, 91, 92, 93, 95, and the description rows of the 4 functions:
--   private.org_seat_limit(uuid)       in rows 20-47
--   private.vault_limits(uuid,uuid) and public.import_vault_deals(jsonb)   in rows 70-84
--   private.share_limits(uuid,uuid)    in rows 100-108
-- Every other row must be IDENTICAL after RUN_1 (counts in rows 10 and 129-134 may move
-- if people use the app in between). Rows 150-163 stay identical because nobody has a
-- live subscription: that is the Phase 121 promise.

with
-- ===== The functions, by phase (same lists as Phase 120's BEFORE.sql) =====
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
-- WILL CHANGE: the 4 functions Phase 121 replaces. old_md5 = the Phase 116 / 117 / 118
-- body, new_md5 = the Phase 121 body (line endings ignored).
will(sig, old_md5, new_md5) as (
  values
    ('private.org_seat_limit(uuid)',     '0a962cab583ae1303d189c6648f9af9b', 'fe24a3451ba179124dba99478d3e2285'),
    ('private.vault_limits(uuid,uuid)',  'fd8aa74a46d0465370b25575dda21ff2', 'fb5d73c62dc91811d3cb67ad4fe83c3e'),
    ('public.import_vault_deals(jsonb)', '758d5d4b571201508567f98a9a647646', 'f7ad913f26599f00d53216e79276ef63'),
    ('private.share_limits(uuid,uuid)',  'e3bb1f46f5734ff69108b0b86ac5d4e3', '2602e2ced426e8ce5abe060c2e7d938c')
),
-- MUST NOT CHANGE: the 52 functions of Phases 108-119 that Phase 121 does not touch and
-- the 7 of Phase 120, with the md5 of their body text in supabase/migrations.
-- Same list as verify.sql section 2.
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
-- Every function with its group: 1 = Phases 108-116, 2 = 117, 3 = 118, 4 = 119, 5 = 120.
allsig(sig, grp) as (
  select fn.sig, 1 from fn
  union all select fn117.sig, 2 from fn117
  union all select fn118.sig, 3 from fn118
  union all select fn119.sig, 4 from fn119
  union all select fn120.sig, 5 from fn120
),
-- One description per function, exactly as Phase 120's BEFORE.sql writes it.
fdd as (
  select x.sig, x.grp, (x.sig in (select will.sig from will)) as is_will,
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
-- One description per table, exactly as Phase 120's BEFORE.sql writes it.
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
-- Every function in public / private with whether anon may run it, and whether it
-- belongs to an extension. Printed as schema.name(argument types).
allfn as (
  select pn.nspname::text || '.' || pp.proname::text || '(' || oidvectortypes(pp.proargtypes) || ')' as sig,
         pn.nspname::text as nspname,
         has_function_privilege('anon', pp.oid, 'EXECUTE') as anon_can,
         exists (select 1 from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = pp.oid and d.deptype = 'e') as from_ext
    from pg_proc pp
    join pg_namespace pn on pn.oid = pp.pronamespace
   where pn.nspname in ('public', 'private')
),
-- The pieces of the fingerprints. p_fd .. p_nfl: the same text as Phase 120's BEFORE.sql.
-- The *_x pieces leave out the 4 WILL CHANGE functions (row 94).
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
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 1 and not fdd.is_will) as p_fd_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 2 and not fdd.is_will) as p_fd117_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.grp = 3 and not fdd.is_will) as p_fd118_x,
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.is_will) as p_will
),
-- ===== Phase 119-121 objects this file reads (row 2) =====
need(kind, name) as (
  values ('table', 'public.plans'), ('table', 'public.entitlements'), ('table', 'public.plan_entitlements'),
         ('table', 'public.subscriptions'), ('table', 'public.organizations'), ('table', 'public.memberships'),
         ('function', 'private.plan_limit(text,text)'), ('function', 'private.plan_switch(text,text)'),
         ('function', 'private.user_plan(uuid,timestamptz)'), ('function', 'private.org_plan(uuid,timestamptz)'),
         ('function', 'private.subscription_grants_plan(text,timestamptz,timestamptz)'),
         ('function', 'private.vault_limits(uuid,uuid)'), ('function', 'private.share_limits(uuid,uuid)'),
         ('function', 'private.org_seat_limit(uuid)'), ('function', 'public.import_vault_deals(jsonb)')
),
pre as (
  select string_agg(need.name, ', ' order by need.name collate "C") as missing
    from need
   where (need.kind = 'table' and to_regclass(need.name) is null)
      or (need.kind = 'function' and to_regprocedure(need.name) is null)
),
-- ===== The limits today (rows 150-163), run only when row 2 says "all present" =====
-- Each query returns one row with one column c. NULL limits are printed as "unlimited".
lim(n, label, q) as (
  values
    (150, 'vault_limits(a person with no subscription, an organization with no subscription) (personal / organization / bytes)',
     $q$select coalesce(x.vl_user_deals::text, 'unlimited') || '/' || coalesce(x.vl_org_deals::text, 'unlimited') || '/' || coalesce(x.vl_deal_bytes::text, 'unlimited') as c
          from private.vault_limits(gen_random_uuid(), gen_random_uuid()) x$q$),
    (151, 'vault_limits(none, none)',
     $q$select coalesce(x.vl_user_deals::text, 'unlimited') || '/' || coalesce(x.vl_org_deals::text, 'unlimited') || '/' || coalesce(x.vl_deal_bytes::text, 'unlimited') as c
          from private.vault_limits(null, null) x$q$),
    (152, 'share_limits(a person with no subscription, an organization with no subscription) (on/per deal/per person/per organization/per day/default days/max days/choices)',
     $q$select coalesce(x.sl_enabled::text, 'null') || '/' || coalesce(x.sl_links_per_deal::text, 'unlimited') || '/' || coalesce(x.sl_open_per_user::text, 'unlimited') || '/' || coalesce(x.sl_open_per_org::text, 'unlimited') || '/' || coalesce(x.sl_created_per_day::text, 'unlimited') || '/' || coalesce(x.sl_default_days::text, 'unlimited') || '/' || coalesce(x.sl_max_days::text, 'unlimited') || '/' || coalesce(x.sl_day_choices::text, 'null') as c
          from private.share_limits(gen_random_uuid(), gen_random_uuid()) x$q$),
    (153, 'share_limits(none, none)',
     $q$select coalesce(x.sl_enabled::text, 'null') || '/' || coalesce(x.sl_links_per_deal::text, 'unlimited') || '/' || coalesce(x.sl_open_per_user::text, 'unlimited') || '/' || coalesce(x.sl_open_per_org::text, 'unlimited') || '/' || coalesce(x.sl_created_per_day::text, 'unlimited') || '/' || coalesce(x.sl_default_days::text, 'unlimited') || '/' || coalesce(x.sl_max_days::text, 'unlimited') || '/' || coalesce(x.sl_day_choices::text, 'null') as c
          from private.share_limits(null, null) x$q$),
    (154, 'org_seat_limit(an organization that does not exist)',
     $q$select coalesce(private.org_seat_limit(gen_random_uuid())::text, 'unlimited') as c$q$),
    (155, 'every person on Free: vault_limits(person, none), distinct values',
     $q$select coalesce(string_agg(y.v, ', ' order by y.v collate "C"), '(nobody)') as c
          from (select distinct coalesce(x.vl_user_deals::text, 'unlimited') || '/' || coalesce(x.vl_org_deals::text, 'unlimited') || '/' || coalesce(x.vl_deal_bytes::text, 'unlimited') as v
                  from auth.users u cross join lateral private.vault_limits(u.id, null) x
                 where private.user_plan(u.id) = 'free') y$q$),
    (156, 'every person on Free: share_limits(person, none), distinct values',
     $q$select coalesce(string_agg(y.v, ', ' order by y.v collate "C"), '(nobody)') as c
          from (select distinct coalesce(x.sl_enabled::text, 'null') || '/' || coalesce(x.sl_links_per_deal::text, 'unlimited') || '/' || coalesce(x.sl_open_per_user::text, 'unlimited') || '/' || coalesce(x.sl_open_per_org::text, 'unlimited') || '/' || coalesce(x.sl_created_per_day::text, 'unlimited') || '/' || coalesce(x.sl_default_days::text, 'unlimited') || '/' || coalesce(x.sl_max_days::text, 'unlimited') || '/' || coalesce(x.sl_day_choices::text, 'null') as v
                  from auth.users u cross join lateral private.share_limits(u.id, null) x
                 where private.user_plan(u.id) = 'free') y$q$),
    (157, 'every organization on Free: vault_limits(none, organization), distinct values',
     $q$select coalesce(string_agg(y.v, ', ' order by y.v collate "C"), '(none)') as c
          from (select distinct coalesce(x.vl_user_deals::text, 'unlimited') || '/' || coalesce(x.vl_org_deals::text, 'unlimited') || '/' || coalesce(x.vl_deal_bytes::text, 'unlimited') as v
                  from public.organizations o cross join lateral private.vault_limits(null, o.id) x
                 where private.org_plan(o.id) = 'free') y$q$),
    (158, 'every membership (person and organization on Free): share_limits(person, organization), distinct values',
     $q$select coalesce(string_agg(y.v, ', ' order by y.v collate "C"), '(none)') as c
          from (select distinct coalesce(x.sl_enabled::text, 'null') || '/' || coalesce(x.sl_links_per_deal::text, 'unlimited') || '/' || coalesce(x.sl_open_per_user::text, 'unlimited') || '/' || coalesce(x.sl_open_per_org::text, 'unlimited') || '/' || coalesce(x.sl_created_per_day::text, 'unlimited') || '/' || coalesce(x.sl_default_days::text, 'unlimited') || '/' || coalesce(x.sl_max_days::text, 'unlimited') || '/' || coalesce(x.sl_day_choices::text, 'null') as v
                  from public.memberships m cross join lateral private.share_limits(m.user_id, m.organization_id) x
                 where private.user_plan(m.user_id) = 'free' and private.org_plan(m.organization_id) = 'free') y$q$),
    (159, 'org_seat_limit of every organization (with a limit, md5 of every id:limit): must EQUAL row 11',
     $q$select format('%s with a limit, md5=%s',
                      count(*) filter (where z.l is not null),
                      md5(coalesce(string_agg(z.id::text || ':' || coalesce(z.l::text, 'null'), ','
                                              order by z.id::text collate "C"), ''))) as c
          from (select o.id, private.org_seat_limit(o.id) as l from public.organizations o) z$q$),
    (160, 'Free''s 13 values (exact text)',
     $q$select coalesce(string_agg(pe.entitlement_key || '=' ||
                                   case when pe.kind = 'limit'
                                        then case when pe.unlimited then 'unlimited' else coalesce(pe.limit_value::text, 'null') end
                                        else coalesce(pe.switch_value::text, 'null') end,
                                   ', ' order by pe.entitlement_key collate "C"), '(none)') as c
          from public.plan_entitlements pe where pe.plan_id = 'free'$q$),
    (161, 'plan values missing for an entitlement that fits the plan''s audience (expect (none))',
     $q$select coalesce(string_agg(p.id || ':' || e.key, ', ' order by p.id collate "C", e.key collate "C"), '(none)') as c
          from public.plans p
          join public.entitlements e on (p.audience = 'both' or e.scope = 'both' or e.scope = p.audience)
         where not exists (select 1 from public.plan_entitlements pe
                            where pe.plan_id = p.id and pe.entitlement_key = e.key)$q$),
    (162, 'public.subscriptions: rows / live (trialing, active, past_due, paused) / giving a plan now (expect ... / 0 / 0)',
     $q$select format('%s rows / %s live / %s give a plan now',
                      count(*),
                      count(*) filter (where s.status in ('trialing', 'active', 'past_due', 'paused')),
                      count(*) filter (where private.subscription_grants_plan(s.status, s.current_period_end, now()))) as c
          from public.subscriptions s$q$),
    (163, 'plans held now, by holder kind (expect (none))',
     $q$select coalesce(string_agg(y.k || '=' || y.n, ', ' order by y.k collate "C"), '(none)') as c
          from (select case when s.user_id is not null then 'person:' else 'organization:' end || s.plan_id as k,
                       count(*)::text as n
                  from public.subscriptions s
                 where private.subscription_grants_plan(s.status, s.current_period_end, now())
                 group by 1) y$q$)
),
lim_run as (
  select lim.n, lim.label,
         case when pre.missing is not null then 'skipped: missing ' || pre.missing
              else coalesce((xpath('/row/c/text()', query_to_xml(lim.q, false, true, '')))[1]::text, '(null)')
         end as value
    from lim cross join pre
),
-- ===== Licences (rows 129-134): counts only, and only with the columns that exist =====
dq_cols as (
  select c.table_name::text as tbl, c.column_name::text as col, c.ordinal_position::int as pos
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name in ('licenses', 'profiles', 'noorfinance_licenses', 'subscriptions')
),
-- n, label, the columns it needs ('table.column', or 'table.*' = only the table), query.
dq(n, label, need, q) as (
  values
    (130, 'licenses: rows',
     array['licenses.*'],
     $q$select count(*)::text as c from public.licenses$q$),
    (131, 'licenses by status:plan (plan = tier, else plan)',
     array['licenses.status', 'licenses.tier', 'licenses.plan'],
     $q$select coalesce(string_agg(x.k || '=' || x.n, ', ' order by x.k collate "C"), '(none)') as c
          from (select coalesce(nullif(lower(btrim(l.status::text)), ''), '(none)') || ':'
                       || coalesce(nullif(lower(btrim(l.tier::text)), ''), nullif(lower(btrim(l.plan::text)), ''), '(none)') as k,
                       count(*)::text as n
                  from public.licenses l group by 1) x$q$),
    (132, 'licenses bound to a user: user_id set / user_id NULL',
     array['licenses.user_id'],
     $q$select format('%s / %s',
                      count(*) filter (where l.user_id is not null),
                      count(*) filter (where l.user_id is null)) as c
          from public.licenses l$q$),
    (133, 'licenses whose user (by user_id) holds a plan through a subscription now (expect 0)',
     array['licenses.user_id', 'subscriptions.user_id', 'subscriptions.status', 'subscriptions.current_period_end'],
     $q$select count(*)::text as c from public.licenses l
         where l.user_id is not null
           and exists (select 1 from public.subscriptions s
                        where s.user_id::text = l.user_id::text
                          and private.subscription_grants_plan(s.status, s.current_period_end, now()))$q$),
    (134, 'licenses whose email belongs to a user who holds a plan through a subscription now (expect 0)',
     array['licenses.email', 'subscriptions.user_id', 'subscriptions.status', 'subscriptions.current_period_end'],
     $q$select count(*)::text as c from public.licenses l
         where lower(btrim(coalesce(l.email::text, ''))) <> ''
           and exists (select 1 from public.subscriptions s join auth.users u on u.id = s.user_id
                        where lower(btrim(coalesce(u.email::text, ''))) = lower(btrim(coalesce(l.email::text, '')))
                          and private.subscription_grants_plan(s.status, s.current_period_end, now()))$q$)
),
dq_run as (
  select dq.n, dq.label,
         case when miss.what is not null then miss.what
              when dq.n in (133, 134) and to_regprocedure('private.subscription_grants_plan(text,timestamptz,timestamptz)') is null
                then 'function missing: private.subscription_grants_plan'
              else coalesce((xpath('/row/c/text()', query_to_xml(dq.q, false, true, '')))[1]::text, '(null)')
         end as value
    from dq
    cross join lateral (
      select string_agg(case when split_part(nd.item, '.', 2) = '*'
                             then 'table missing: public.' || split_part(nd.item, '.', 1)
                             else 'column missing: ' || nd.item end,
                        '; ' order by nd.ord) as what
        from unnest(dq.need) with ordinality as nd(item, ord)
       where not exists (select 1 from dq_cols
                          where dq_cols.tbl = split_part(nd.item, '.', 1)
                            and (split_part(nd.item, '.', 2) = '*' or dq_cols.col = split_part(nd.item, '.', 2)))
    ) miss
),
-- The Phase 119 catalogue as text (same as Phase 120's BEFORE.sql row 118), run only
-- when its 3 tables exist.
cat_q(q) as (
  values ($q$select md5(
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
                       from public.plan_entitlements pe), '')) as c$q$)
)
select v.n, v.check_name, v.value
from (
  select 1 as n, 'postgres version'::text as check_name, current_setting('server_version')::text as value

  union all
  select 2, 'Phase 116-120 objects Phase 121 builds on (expect all present)',
         coalesce((select 'missing: ' || pre.missing from pre where pre.missing is not null), 'all present')

  union all
  select 3, 'public.handle_new_user_profile() (old sign-up function, info)',
         case when to_regprocedure('public.handle_new_user_profile()') is null then 'missing'
              else (select format('exists: definer=%s path=%s anon=%s authenticated=%s md5=%s | used by triggers: %s',
                                  p.prosecdef::text,
                                  coalesce(array_to_string(p.proconfig, ','), 'unset'),
                                  has_function_privilege('anon', p.oid, 'EXECUTE')::text,
                                  has_function_privilege('authenticated', p.oid, 'EXECUTE')::text,
                                  md5(p.prosrc),
                                  coalesce((select string_agg(tn.nspname::text || '.' || tc.relname::text || ':' || tr.tgname::text, ', '
                                                              order by tn.nspname, tc.relname, tr.tgname)
                                              from pg_trigger tr
                                              join pg_class tc on tc.oid = tr.tgrelid
                                              join pg_namespace tn on tn.oid = tc.relnamespace
                                             where tr.tgfoid = p.oid and not tr.tgisinternal), 'none'))
                      from pg_proc p where p.oid = to_regprocedure('public.handle_new_user_profile()'))
         end

  union all
  select 4, 'public.deals / public.shared_links (Phase 18, info)',
         format('deals=%s shared_links=%s',
                case when to_regclass('public.deals') is null then 'missing' else 'exists' end,
                case when to_regclass('public.shared_links') is null then 'missing' else 'exists' end)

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
  select 10, 'organizations / memberships / vault_deals / vault_share_links (info)',
         format('%s / %s / %s / %s',
                case when to_regclass('public.organizations') is null then 'missing'
                     else (xpath('/row/c/text()',
                                 query_to_xml('select count(*) as c from public.organizations', false, true, '')))[1]::text end,
                case when to_regclass('public.memberships') is null then 'missing'
                     else (xpath('/row/c/text()',
                                 query_to_xml('select count(*) as c from public.memberships', false, true, '')))[1]::text end,
                case when to_regclass('public.vault_deals') is null then 'missing'
                     else (xpath('/row/c/text()',
                                 query_to_xml('select count(*) as c from public.vault_deals', false, true, '')))[1]::text end,
                case when to_regclass('public.vault_share_links') is null then 'missing'
                     else (xpath('/row/c/text()',
                                 query_to_xml('select count(*) as c from public.vault_share_links', false, true, '')))[1]::text end)

  union all
  select 11, 'organizations.seat_limit (organizations with a limit, md5 of every id:limit)',
         case when not exists (select 1 from information_schema.columns c
                                where c.table_schema = 'public' and c.table_name = 'organizations' and c.column_name = 'seat_limit')
              then 'column missing: organizations.seat_limit'
              else (xpath('/row/c/text()', query_to_xml(
                     $q$select format('%s with a limit, md5=%s',
                                      count(*) filter (where o.seat_limit is not null),
                                      md5(coalesce(string_agg(o.id::text || ':' || coalesce(o.seat_limit::text, 'null'), ','
                                                              order by o.id::text collate "C"), ''))) as c
                          from public.organizations o$q$, false, true, '')))[1]::text
         end

  union all
  select 12, 'event triggers (info)',
         coalesce((select string_agg(et.evtname::text || ':' || et.evtevent::text || ':' || et.evtenabled::text, ', '
                                     order by et.evtname::text collate "C")
                     from pg_event_trigger et), 'none')

  union all
  select 13, 'schemas exposed through the API (pgrst.db_schemas)',
         coalesce((select string_agg(c, '; ')
                     from pg_roles r, unnest(r.rolconfig) c
                    where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                  'not set here: check Settings > API > Exposed schemas')

  union all
  select 14, 'MUST NOT CHANGE: protected functions (59) whose body is not the repo''s text (expect (none), before and after RUN_1)',
         coalesce((select string_agg(prot.sig, ', ' order by prot.sig collate "C")
                     from prot
                     left join pg_proc pp on pp.oid = to_regprocedure(prot.sig)
                    where pp.oid is null
                       or md5(replace(pp.prosrc, E'\r', '')) <> prot.want_md5), '(none)')

  union all
  select 15, 'WILL CHANGE: the 4 functions Phase 121 replaces (before: old, after RUN_1: phase121)',
         (select string_agg(will.sig || '=' ||
                            case when pp.oid is null then 'missing'
                                 when md5(replace(pp.prosrc, E'\r', '')) = will.old_md5 then 'old'
                                 when md5(replace(pp.prosrc, E'\r', '')) = will.new_md5 then 'phase121'
                                 else 'other md5=' || md5(replace(pp.prosrc, E'\r', '')) end,
                            ', ' order by will.sig collate "C")
            from will left join pg_proc pp on pp.oid = to_regprocedure(will.sig))

  union all
  select 19 + row_number() over (order by fdd.sig)::int,
         case when fdd.is_will then 'WILL CHANGE function ' else 'unchanged function ' end || fdd.sig, fdd.detail
    from fdd where fdd.grp = 1

  union all
  select 59 + row_number() over (order by tbd.name)::int, 'unchanged table public.' || tbd.name, tbd.detail
    from tbd where tbd.grp = 1

  union all
  select 69 + row_number() over (order by fdd.sig)::int,
         case when fdd.is_will then 'WILL CHANGE function ' else 'unchanged function ' end || fdd.sig, fdd.detail
    from fdd where fdd.grp = 2

  union all
  select 85, 'unchanged table public.vault_deals', (select part.p_vd from part)

  union all
  select 90, 'fingerprint of the 28 functions and 5 tables (same as Phase 120 BEFORE row 90; CHANGES after RUN_1)',
         (select md5(part.p_fd || ' || ' || part.p_tb) from part)

  union all
  select 91, 'fingerprint of everything Phases 108-117 made (same as Phase 120 BEFORE row 91; CHANGES after RUN_1)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd) from part)

  union all
  select 92, 'fingerprint of everything Phases 108-118 made (same as Phase 120 BEFORE row 92; CHANGES after RUN_1)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl) from part)

  union all
  select 93, 'fingerprint of everything Phases 108-119 made and public.noorfinance_licenses (same as Phase 120 BEFORE row 93; CHANGES after RUN_1)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl) from part)

  union all
  select 94, 'fingerprint of everything Phases 108-120 made EXCEPT the 4 WILL CHANGE functions (IDENTICAL after RUN_1)',
         (select md5(part.p_fd_x || ' || ' || part.p_tb || ' || ' || part.p_fd117_x || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118_x || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120) from part)

  union all
  select 95, 'fingerprint of the 4 WILL CHANGE functions alone (CHANGES after RUN_1, back after undo.sql)',
         (select md5(part.p_will) from part)

  union all
  select 99 + row_number() over (order by fdd.sig)::int,
         case when fdd.is_will then 'WILL CHANGE function ' else 'unchanged function ' end || fdd.sig, fdd.detail
    from fdd where fdd.grp = 3

  union all
  select 109, 'unchanged table public.vault_share_links', (select part.p_sl from part)

  union all
  select 109 + row_number() over (order by fdd.sig)::int, 'unchanged function ' || fdd.sig, fdd.detail
    from fdd where fdd.grp = 4

  union all
  select 114 + row_number() over (order by tbd.name)::int, 'unchanged table public.' || tbd.name, tbd.detail
    from tbd where tbd.grp = 3

  union all
  select 118, 'Phase 119 catalogue content (md5 of every plan, entitlement and value)',
         case when to_regclass('public.plans') is null or to_regclass('public.entitlements') is null
                   or to_regclass('public.plan_entitlements') is null then 'missing'
              else (select (xpath('/row/c/text()', query_to_xml(cat_q.q, false, true, '')))[1]::text from cat_q)
         end

  union all
  select 119, 'unchanged table public.noorfinance_licenses', (select part.p_nfl from part)

  union all
  select 119 + row_number() over (order by fdd.sig)::int, 'unchanged function ' || fdd.sig, fdd.detail
    from fdd where fdd.grp = 5

  union all
  select 126 + row_number() over (order by tbd.name)::int, 'unchanged table public.' || tbd.name, tbd.detail
    from tbd where tbd.grp = 5

  -- ===== Licences (info, counts only) =====
  union all
  select 129, 'columns that exist (licenses | profiles | noorfinance_licenses)',
         (select string_agg(t.tbl || ': ' ||
                            coalesce((select string_agg(dq_cols.col, ',' order by dq_cols.pos)
                                        from dq_cols where dq_cols.tbl = t.tbl), 'table missing'),
                            ' | ' order by t.ord)
            from (values ('licenses', 1), ('profiles', 2), ('noorfinance_licenses', 3)) as t(tbl, ord))

  union all
  select dq_run.n, dq_run.label, dq_run.value from dq_run

  -- ===== The limits today =====
  union all
  select lim_run.n, lim_run.label, lim_run.value from lim_run
) as v
order by v.n;
