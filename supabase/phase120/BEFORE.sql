-- BEFORE picture for Phase 120. Run this BEFORE RUN_1_migration.sql and save the output.
-- Read-only: one SELECT, changes nothing. Paste all of it and click Run.
-- No secrets and no personal data: only names, settings, counts and hashes. The licence
-- rows (129-148) are column NAMES and COUNTS only: no email, key, order id or customer id
-- is printed.
--
-- Expected before the migration:
--   row 1      postgres version (info)
--   row 2      (none)          the Phase 120 names are still free
--   rows 3-14  the SAME rows, the same way, as Phase 119's BEFORE.sql (row 2 there named
--              the Phase 119 names; here it names the Phase 120 ones):
--              row 5  functions in schema public that anon may EXECUTE (not part of an
--                     extension): exactly public.handle_new_user(), public.handle_user_email_change(),
--                     public.open_share_link(text), public.profiles_set_updated_at(),
--                     public.rls_auto_enable(). Phase 120 adds none.
--              row 7  functions in schema private that anon may EXECUTE: (none)
--              row 8  schema private usage: anon=false authenticated=true
--              row 14 protected functions whose body is NOT the repo's latest text: (none).
--                     Now 56 functions: the 52 from Phases 108-118 and the 4 from Phase 119.
--                     If a name shows here BEFORE RUN_1, the live body already differs from
--                     the repo: tell the developer before going on (not caused by Phase 120).
--   rows 20-47, 60-64, 70-85, 90-92, 100-109   the SAME rows as Phase 119's BEFORE.sql.
--              Row 92 must equal the value Phase 119's BEFORE.sql and verify.sql printed.
--   rows 110-113 the 4 Phase 119 functions
--   rows 115-117 the 3 Phase 119 tables (public.entitlements, public.plan_entitlements,
--                public.plans)
--   row 118      the Phase 119 catalogue content: an md5 over every plan, entitlement and
--                value. verify.sql prints the same md5 (it changes only if an admin edits
--                the catalogue).
--   row 119      public.noorfinance_licenses (the old licence table), described the same way
--   row 93       fingerprint over everything Phases 108-119 made (rows 20-47, 60-64, 70-85,
--                100-109, 110-117) and public.noorfinance_licenses (row 119).
--                verify.sql prints the same fingerprint for comparison.
--   row 129      the columns that really exist in public.licenses, public.profiles and
--                public.noorfinance_licenses (names only). The live tables do NOT have every
--                column the old migrations suggest, so this row is the truth.
--   rows 130-148 licence and profile data quality (info, for Phase 124). Counts only.
--                A row needing a column that is not there says "column missing: table.column"
--                (or "table missing: ...") instead of failing; rows 140, 147 and 148 say
--                "column missing" per column.
--
-- Run it again AFTER RUN_1: only row 2 changes (and the counts in rows 10 and 130-148 may
-- move if people use the app in between). Every other row must be IDENTICAL.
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
-- The 56 protected functions and the md5 of the body text of their LATEST version in
-- supabase/migrations (line endings ignored). Same list as verify.sql section 13.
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
    ('private.org_seat_limit(uuid)',                                '0a962cab583ae1303d189c6648f9af9b'),
    ('private.org_seat_counts(uuid,text)',                          '5f54515992e50ce620451f93818d3717'),
    ('public.get_org_seats(uuid)',                                  '4ffcf15fbed4f3c515c6947541861b1c'),
    ('private.org_can(uuid,text)',                                  '6c0f17558a0b73750a520cc7e051d185'),
    ('private.vault_limits(uuid,uuid)',                             'fd8aa74a46d0465370b25575dda21ff2'),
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
    ('public.import_vault_deals(jsonb)',                            '758d5d4b571201508567f98a9a647646'),
    ('private.share_limits(uuid,uuid)',                             'e3bb1f46f5734ff69108b0b86ac5d4e3'),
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
    ('private.plan_entitlements_set_updated_at()',                  '1c4318bee4240d4113d86fad7eb15623')
),
-- One description per function, exactly as Phase 119's BEFORE.sql writes it.
fd as (
  select x.sig,
         case when x.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', x.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', x.oid, 'EXECUTE')::text,
                          has_function_privilege('public', x.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from (select fn.sig, to_regprocedure(fn.sig) as oid from fn) x
    left join pg_proc p on p.oid = x.oid
),
fd117 as (
  select x.sig,
         case when x.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', x.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', x.oid, 'EXECUTE')::text,
                          has_function_privilege('public', x.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from (select fn117.sig, to_regprocedure(fn117.sig) as oid from fn117) x
    left join pg_proc p on p.oid = x.oid
),
fd118 as (
  select x.sig,
         case when x.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', x.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', x.oid, 'EXECUTE')::text,
                          has_function_privilege('public', x.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from (select fn118.sig, to_regprocedure(fn118.sig) as oid from fn118) x
    left join pg_proc p on p.oid = x.oid
),
fd119 as (
  select x.sig,
         case when x.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', x.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', x.oid, 'EXECUTE')::text,
                          has_function_privilege('public', x.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from (select fn119.sig, to_regprocedure(fn119.sig) as oid from fn119) x
    left join pg_proc p on p.oid = x.oid
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
-- grp 1: the 5 tables from Phases 108-116. grp 2: the Vault tables (117, 118).
-- grp 3: the Phase 119 catalogue. grp 4: the old licence table (never changed since 2026-10).
tb(name, grp) as (
  values ('profiles', 1), ('licenses', 1), ('organizations', 1), ('memberships', 1), ('invitations', 1),
         ('vault_deals', 2), ('vault_share_links', 2),
         ('plans', 3), ('entitlements', 3), ('plan_entitlements', 3),
         ('noorfinance_licenses', 4)
),
tbc as (
  select tb.name, tb.grp, to_regclass('public.' || tb.name) as oid from tb
),
-- One description per table, exactly as Phase 119's BEFORE.sql writes it.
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
         pn.nspname,
         has_function_privilege('anon', pp.oid, 'EXECUTE') as anon_can,
         exists (select 1 from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = pp.oid and d.deptype = 'e') as from_ext
    from pg_proc pp
    join pg_namespace pn on pn.oid = pp.pronamespace
   where pn.nspname in ('public', 'private')
),
-- The pieces of the fingerprints (rows 90-92: the same text as Phase 119's BEFORE.sql).
part as (
  select (select string_agg(fd.sig || ' ' || fd.detail, ' | ' order by fd.sig) from fd) as p_fd,
         (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd where tbd.grp = 1) as p_tb,
         (select string_agg(fd117.sig || ' ' || fd117.detail, ' | ' order by fd117.sig) from fd117) as p_fd117,
         (select tbd.detail from tbd where tbd.name = 'vault_deals') as p_vd,
         (select string_agg(fd118.sig || ' ' || fd118.detail, ' | ' order by fd118.sig) from fd118) as p_fd118,
         (select tbd.detail from tbd where tbd.name = 'vault_share_links') as p_sl,
         (select string_agg(fd119.sig || ' ' || fd119.detail, ' | ' order by fd119.sig) from fd119) as p_fd119,
         (select string_agg(tbd.name || ' ' || tbd.detail, ' | ' order by tbd.name) from tbd where tbd.grp = 3) as p_tb119,
         (select tbd.detail from tbd where tbd.name = 'noorfinance_licenses') as p_nfl
),
-- The Phase 119 catalogue as text (same as verify.sql section 12). Booleans as true/false.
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
-- ===== Data quality (rows 129-148) =====
-- The live licence and profile tables do NOT have every column the old migrations
-- suggest (for example licenses.claimed_by_email is missing), so nothing below names a
-- column directly. The columns that really exist come from information_schema.columns;
-- each count is a query in text, run through query_to_xml ONLY when every column it
-- needs exists. Otherwise the row says "column missing: table.column" (or "table missing").
-- Every query is read-only and returns one row with one column c: a count or a list of
-- counts. No email, key, order id or customer id is ever printed. Every column is cast
-- to text before it is compared, so an unexpected column type cannot break a query.
dq_cols as (
  select c.table_name::text as tbl, c.column_name::text as col, c.ordinal_position::int as pos
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name in ('licenses', 'profiles', 'noorfinance_licenses')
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
    (132, 'licenses: status values other than active / inactive (count)',
     array['licenses.status'],
     $q$select count(*)::text as c from public.licenses l
         where lower(btrim(coalesce(l.status::text, ''))) not in ('active', 'inactive')$q$),
    (133, 'licenses: plan values other than basic / pro / enterprise (count)',
     array['licenses.tier', 'licenses.plan'],
     $q$select count(*)::text as c from public.licenses l
         where coalesce(nullif(lower(btrim(l.tier::text)), ''), nullif(lower(btrim(l.plan::text)), ''), '(none)')
               not in ('basic', 'pro', 'enterprise')$q$),
    (134, 'licenses: plan and tier disagree (count, both set)',
     array['licenses.plan', 'licenses.tier'],
     $q$select count(*)::text as c from public.licenses l
         where nullif(btrim(l.plan::text), '') is not null and nullif(btrim(l.tier::text), '') is not null
           and lower(btrim(l.plan::text)) <> lower(btrim(l.tier::text))$q$),
    (135, 'licenses bound to a user: user_id set / user_id NULL / active with user_id NULL',
     array['licenses.user_id', 'licenses.status'],
     $q$select format('%s / %s / %s',
                      count(*) filter (where l.user_id is not null),
                      count(*) filter (where l.user_id is null),
                      count(*) filter (where l.user_id is null and lower(btrim(coalesce(l.status::text, ''))) = 'active')) as c
          from public.licenses l$q$),
    (136, 'licenses: user_id set to a user that no longer exists (count)',
     array['licenses.user_id'],
     $q$select count(*)::text as c from public.licenses l
         where l.user_id is not null
           and not exists (select 1 from auth.users u where u.id::text = l.user_id::text)$q$),
    (137, 'licenses: email NULL or blank / email matches no profile / matches more than one profile',
     array['licenses.email', 'profiles.email'],
     $q$select format('%s / %s / %s',
                      count(*) filter (where e.em = ''),
                      count(*) filter (where e.em <> '' and e.matches = 0),
                      count(*) filter (where e.em <> '' and e.matches > 1)) as c
          from (select lower(btrim(coalesce(l.email::text, ''))) as em,
                       (select count(*) from public.profiles p
                         where lower(btrim(coalesce(p.email::text, ''))) = lower(btrim(coalesce(l.email::text, '')))) as matches
                  from public.licenses l) e$q$),
    (138, 'licenses: user_id set but the user''s profile email differs from the licence email (count)',
     array['licenses.user_id', 'licenses.email', 'profiles.id', 'profiles.email'],
     $q$select count(*)::text as c
          from public.licenses l join public.profiles p on p.id::text = l.user_id::text
         where lower(btrim(coalesce(l.email::text, ''))) <> ''
           and lower(btrim(coalesce(p.email::text, ''))) <> lower(btrim(coalesce(l.email::text, '')))$q$),
    (139, 'licenses: no stable id (lemon_order_id and license_key both NULL)',
     array['licenses.lemon_order_id', 'licenses.license_key'],
     $q$select count(*)::text as c from public.licenses l
         where l.lemon_order_id is null and l.license_key is null$q$),
    (141, 'people (by licence email) with more than one ACTIVE licence (count of people)',
     array['licenses.email', 'licenses.status'],
     $q$select count(*)::text as c
          from (select lower(btrim(l.email::text)) as em from public.licenses l
                 where lower(btrim(coalesce(l.email::text, ''))) <> ''
                   and lower(btrim(coalesce(l.status::text, ''))) = 'active'
                 group by 1 having count(*) > 1) x$q$),
    (142, 'profiles by plan:tier:subscription_status',
     array['profiles.plan', 'profiles.tier', 'profiles.subscription_status'],
     $q$select coalesce(string_agg(x.k || '=' || x.n, ', ' order by x.k collate "C"), '(none)') as c
          from (select coalesce(nullif(lower(btrim(p.plan::text)), ''), '(none)') || ':'
                       || coalesce(nullif(lower(btrim(p.tier::text)), ''), '(none)') || ':'
                       || coalesce(nullif(lower(btrim(p.subscription_status::text)), ''), '(none)') as k,
                       count(*)::text as n
                  from public.profiles p group by 1) x$q$),
    (143, 'profiles with a paid plan or tier but no ACTIVE licence with their email (count)',
     array['profiles.email', 'profiles.plan', 'profiles.tier', 'licenses.email', 'licenses.status'],
     $q$select count(*)::text as c from public.profiles p
         where (lower(btrim(coalesce(p.plan::text, ''))) in ('basic', 'pro', 'enterprise')
                or lower(btrim(coalesce(p.tier::text, ''))) in ('basic', 'pro', 'enterprise'))
           and not exists (select 1 from public.licenses l
                            where lower(btrim(coalesce(l.status::text, ''))) = 'active'
                              and lower(btrim(coalesce(p.email::text, ''))) <> ''
                              and lower(btrim(coalesce(l.email::text, ''))) = lower(btrim(coalesce(p.email::text, ''))))$q$),
    (144, 'profiles on free whose email has an ACTIVE licence (count)',
     array['profiles.email', 'profiles.plan', 'profiles.tier', 'licenses.email', 'licenses.status'],
     $q$select count(*)::text as c from public.profiles p
         where lower(btrim(coalesce(p.plan::text, ''))) in ('free', '')
           and lower(btrim(coalesce(p.tier::text, ''))) in ('free', '')
           and lower(btrim(coalesce(p.email::text, ''))) <> ''
           and exists (select 1 from public.licenses l
                        where lower(btrim(coalesce(l.status::text, ''))) = 'active'
                          and lower(btrim(coalesce(l.email::text, ''))) = lower(btrim(coalesce(p.email::text, ''))))$q$),
    (145, 'public.noorfinance_licenses (old table): rows by status',
     array['noorfinance_licenses.status'],
     $q$select coalesce(string_agg(x.k || '=' || x.n, ', ' order by x.k collate "C"), '(none)') as c
          from (select coalesce(nullif(lower(btrim(n.status::text)), ''), '(none)') as k, count(*)::text as n
                  from public.noorfinance_licenses n group by 1) x$q$),
    (146, 'public.noorfinance_licenses: expired / no expiry date (counts)',
     array['noorfinance_licenses.expires_at'],
     $q$select format('%s expired / %s no expiry date',
                      count(*) filter (where n.expires_at is not null and n.expires_at <= now()),
                      count(*) filter (where n.expires_at is null)) as c
          from public.noorfinance_licenses n$q$)
),
dq_run as (
  select dq.n, dq.label,
         case when miss.what is not null then miss.what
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
-- Per column: how many rows have it set (not NULL), or "column missing".
dq_set(n, label, tbl, cols) as (
  values
    (140, 'licenses: rows where each column is set (not NULL)', 'licenses',
     array['email', 'plan', 'tier', 'status', 'user_id', 'claimed_by_email', 'activated_at',
           'lemon_order_id', 'license_key', 'subscription_id', 'lemon_customer_id', 'variant_id']),
    (147, 'profiles: rows where each billing column is set (not NULL)', 'profiles',
     array['email', 'plan', 'tier', 'is_pro', 'subscription_status', 'lemon_customer_id', 'license_key']),
    (148, 'public.noorfinance_licenses: rows where each column is set (not NULL)', 'noorfinance_licenses',
     array['user_email', 'status', 'expires_at', 'product_id', 'order_id', 'webhook_event_id'])
),
dq_set_run as (
  select s.n, s.label,
         case when not exists (select 1 from dq_cols where dq_cols.tbl = s.tbl)
              then 'table missing: public.' || s.tbl
              else
         (select string_agg(x.col || '=' ||
                   case when exists (select 1 from dq_cols where dq_cols.tbl = s.tbl and dq_cols.col = x.col)
                        then coalesce((xpath('/row/c/text()',
                                             query_to_xml(format('select count(*)::text as c from public.%I where %I is not null',
                                                                 s.tbl, x.col),
                                                          false, true, '')))[1]::text, '(null)')
                        else 'column missing' end,
                   ', ' order by x.ord)
            from unnest(s.cols) with ordinality as x(col, ord))
         end as value
    from dq_set s
)
select v.n, v.check_name, v.value
from (
  select 1 as n, 'postgres version'::text as check_name, current_setting('server_version')::text as value

  union all
  select 2, 'Phase 120 names already taken (functions, tables)',
         coalesce((select string_agg(x.nm, ', ' order by x.nm collate "C") from (
                     select distinct pn.nspname::text || '.' || pp.proname::text as nm
                       from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace
                      where pn.nspname in ('public', 'private')
                        and pp.proname in ('subscriptions_set_updated_at', 'subscriptions_check_audience',
                                           'subscriptions_keep_holder', 'plan_provider_prices_set_updated_at',
                                           'subscription_grants_plan', 'user_plan', 'org_plan')
                     union
                     select 'table public.' || t.name
                       from (values ('subscriptions'), ('plan_provider_prices')) as t(name)
                      where to_regclass('public.' || t.name) is not null
                   ) x), '(none)')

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
         format('%s / %s / %s / %s', (select count(*) from public.organizations), (select count(*) from public.memberships),
                case when to_regclass('public.vault_deals') is null then 'missing'
                     else (xpath('/row/c/text()',
                                 query_to_xml('select count(*) as c from public.vault_deals', false, true, '')))[1]::text end,
                case when to_regclass('public.vault_share_links') is null then 'missing'
                     else (xpath('/row/c/text()',
                                 query_to_xml('select count(*) as c from public.vault_share_links', false, true, '')))[1]::text end)

  union all
  select 11, 'organizations.seat_limit (organizations with a limit, md5 of every id:limit)',
         (select format('%s with a limit, md5=%s',
                        count(*) filter (where o.seat_limit is not null),
                        md5(coalesce(string_agg(o.id::text || ':' || coalesce(o.seat_limit::text, 'null'), ','
                                                order by o.id::text collate "C"), '')))
            from public.organizations o)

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
  select 14, 'protected functions whose body is not the repo''s latest text (expect (none))',
         coalesce((select string_agg(prot.sig, ', ' order by prot.sig collate "C")
                     from prot
                     left join pg_proc pp on pp.oid = to_regprocedure(prot.sig)
                    where pp.oid is null
                       or md5(replace(pp.prosrc, E'\r', '')) <> prot.want_md5), '(none)')

  union all
  select 19 + row_number() over (order by fd.sig)::int, 'unchanged function ' || fd.sig, fd.detail
    from fd

  union all
  select 59 + row_number() over (order by tbd.name)::int, 'unchanged table public.' || tbd.name, tbd.detail
    from tbd where tbd.grp = 1

  union all
  select 69 + row_number() over (order by fd117.sig)::int, 'unchanged function ' || fd117.sig, fd117.detail
    from fd117

  union all
  select 85, 'unchanged table public.vault_deals', (select part.p_vd from part)

  union all
  select 90, 'fingerprint of the 28 functions and 5 tables (same as Phase 119 BEFORE row 90)',
         (select md5(part.p_fd || ' || ' || part.p_tb) from part)

  union all
  select 91, 'fingerprint of everything Phases 108-117 made (same as Phase 119 BEFORE row 91)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd) from part)

  union all
  select 92, 'fingerprint of everything Phases 108-118 made (same as Phase 119 BEFORE row 92)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl) from part)

  union all
  select 93, 'fingerprint of everything Phases 108-119 made and public.noorfinance_licenses (rows 20-47, 60-64, 70-85, 100-119)',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl) from part)

  union all
  select 99 + row_number() over (order by fd118.sig)::int, 'unchanged function ' || fd118.sig, fd118.detail
    from fd118

  union all
  select 109, 'unchanged table public.vault_share_links', (select part.p_sl from part)

  union all
  select 109 + row_number() over (order by fd119.sig)::int, 'unchanged function ' || fd119.sig, fd119.detail
    from fd119

  union all
  select 114 + row_number() over (order by tbd.name)::int, 'unchanged table public.' || tbd.name, tbd.detail
    from tbd where tbd.grp = 3

  union all
  select 118, 'Phase 119 catalogue content (md5 of every plan, entitlement and value)', (select cat.v from cat)

  union all
  select 119, 'unchanged table public.noorfinance_licenses', (select part.p_nfl from part)

  -- ===== Licence and profile data quality (info, counts only, for Phase 124) =====
  -- Row 129: the columns that really exist (names only). Rows 130-148: the counts, each
  -- one "column missing: ..." when a column it needs is not in the live table.
  union all
  select 129, 'columns that exist (licenses | profiles | noorfinance_licenses)',
         (select string_agg(t.tbl || ': ' ||
                            coalesce((select string_agg(dq_cols.col, ',' order by dq_cols.pos)
                                        from dq_cols where dq_cols.tbl = t.tbl), 'table missing'),
                            ' | ' order by t.ord)
            from (values ('licenses', 1), ('profiles', 2), ('noorfinance_licenses', 3)) as t(tbl, ord))

  union all
  select dq_run.n, dq_run.label, dq_run.value from dq_run

  union all
  select dq_set_run.n, dq_set_run.label, dq_set_run.value from dq_set_run
) as v
order by v.n;
