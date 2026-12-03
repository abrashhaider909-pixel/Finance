-- Phase 120 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- The LAST row is the summary: expect "81 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "relation public.subscriptions does not exist" or
-- "function private.user_plan(...) does not exist", RUN_1 has not run.
-- The behaviour tests (who may read and write, the plan rule, the constraints, and that
-- nothing reads the subscriptions yet) are in RUN_2_proof.sql.
--
-- Booleans are always printed as the words true / false, and tables and functions
-- always with their schema (public.x, private.y), so expected and actual are written
-- the same way. Status lists are read out of the constraint and index text one word at
-- a time, so they are compared exactly, in order.
--
-- Rows that can be "not ok" for a reason that is NOT a bug in this migration:
--   * 10 "rows in public.subscriptions ...": 2 since 2026-12-03 (it was 0 right after RUN_1).
--     Rows made by a recorded Polar message (test purchases, real customers) are not counted, so
--     they may come and go. A plan given or removed by hand changes the number: check it is yours.
--   * 10 "rows in public.plan_provider_prices": 4 since Phase 127b (it was 0 right after RUN_1).
-- Since Phase 133 this file needs the Phase 128 table public.billing_events.
--   * 12 "plans ..." / "rows in public.plan_entitlements": if an admin has changed the
--     Phase 119 catalogue since Phase 119's RUN_1.
--   * 13 "protected functions whose body is not the repo's latest text": if BEFORE.sql
--     row 14 already showed the same names, the drift was there before Phase 120.
--     Since Phase 121 the md5 list below names the Phase 121 bodies of
--     private.org_seat_limit, private.vault_limits, public.import_vault_deals and
--     private.share_limits (their latest text in supabase/migrations). Run before Phase
--     121, or after phase121/undo.sql, this row lists exactly those 4: that is expected.
--   * 15 "other functions whose body names a Phase 120 table or function": since Phase
--     121 the 3 limit functions read user_plan / org_plan on purpose and are left out
--     by name. Any other function there is a finding.
-- Rows marked "info" are always ok: compare them by eye with BEFORE.sql
-- (rows 11, 93 and 118) - they must be the same value.
-- Since Phase 121 the row 93 fingerprint differs from Phase 120's BEFORE.sql: it
-- includes the 4 function bodies Phase 121 replaced (see phase121/BEFORE.sql rows 94, 95).

with
tb(name) as (
  values ('subscriptions'), ('plan_provider_prices')
),
tbc as (
  select tb.name, to_regclass('public.' || tb.name) as oid from tb
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
-- The 7 new functions: none is SECURITY DEFINER, nobody but the owner may run them.
-- want_md5 = md5 of the body text in the migration (line endings ignored).
fn(sig, want_volatility, want_md5) as (
  values
    ('private.subscription_grants_plan(text,timestamptz,timestamptz)', 'stable',   '1b3e0ea3ca4994a3f90df2233d3f8caa'),
    ('private.user_plan(uuid,timestamptz)',                            'stable',   'c49f4eafe2ccb339fa580da5c2aa7a90'),
    ('private.org_plan(uuid,timestamptz)',                             'stable',   '1dd41d1bf1146a15c7a71aab37134a8d'),
    ('private.subscriptions_set_updated_at()',                         'volatile', '1c4318bee4240d4113d86fad7eb15623'),
    ('private.subscriptions_check_audience()',                         'volatile', '5e4d0bce93543b3c5881532dcfd7c634'),
    ('private.subscriptions_keep_holder()',                            'volatile', 'aa72b668c7d4717545a74e28729de148'),
    ('private.plan_provider_prices_set_updated_at()',                  'volatile', '1c4318bee4240d4113d86fad7eb15623')
),
fc as (
  select fn.*, to_regprocedure(fn.sig) as oid from fn
),
-- The 56 protected functions (Phases 108-119) and the md5 of the body text of their
-- LATEST version in supabase/migrations (line endings ignored).
-- grp 1, 2, 3, 4 = BEFORE.sql rows 20-47, 70-84, 100-108 and 110-113.
prot(sig, grp, want_md5) as (
  values
    ('public.handle_new_user()',                                    1, 'ff192c46a773299446456f875a46cfad'),
    ('public.handle_user_email_change()',                           1, '0cb31734abebc3350ef288609aacd31a'),
    ('public.profiles_set_updated_at()',                            1, '1c4318bee4240d4113d86fad7eb15623'),
    ('public.create_organization(text)',                            1, '064f8fb4f966855f88550f9add3d1d9b'),
    ('public.rename_organization(uuid,text)',                       1, 'd94aec195b5e7a89a18a05efc81bd041'),
    ('public.delete_organization(uuid)',                            1, '8e8a569fb28edcedecd8d74d42139ac0'),
    ('public.create_invitation(uuid,text,text)',                    1, '4c25e111dba8307f9fb3d90e041f2eb2'),
    ('public.revoke_invitation(uuid)',                              1, '49efafa9d70017a88d77ed4e858637ef'),
    ('public.preview_invitation(text)',                             1, 'ead6f4616a3e99541461563e31e31046'),
    ('public.accept_invitation(text)',                              1, 'c7844287206949c160baa266da2b89c0'),
    ('public.change_member_role(uuid,uuid,text)',                   1, '65e02bf6d890c0ad0c52374ac86f78f9'),
    ('public.remove_member(uuid,uuid)',                             1, 'de41e997af465fae7d2823297078a2e1'),
    ('public.leave_organization(uuid)',                             1, '7cac471e141518efdf40d52ec0d2df1c'),
    ('public.list_org_members(uuid)',                               1, '10e1cc8922ffc8febbb6c6bb000cb310'),
    ('private.raise_error(text)',                                   1, 'a851eca5c8b1d148be02d1ef7d3fed07'),
    ('private.require_uid()',                                       1, '9a8a7a5535cb3f98cc47076b037d1d32'),
    ('private.hash_token(text)',                                    1, '34b6ccba314e47bf588501c184202baa'),
    ('private.lock_org(uuid,uuid)',                                 1, 'fcef1c4b8d551262b5d70ad7f36f5720'),
    ('private.my_org_ids()',                                        1, 'f7f74b3167e65dadb02ed3bc84db7d9f'),
    ('private.org_role(uuid)',                                      1, '4093f9b88c1d2d8fc032f7c7bb97c945'),
    ('private.organizations_set_updated_at()',                      1, '1c4318bee4240d4113d86fad7eb15623'),
    ('private.memberships_keep_an_owner()',                         1, '4fcd9f8bf58c23b19f92993cf1b10f5e'),
    ('private.role_permissions()',                                  1, '7f75d357feddb1b1c58076de73877f3c'),
    ('private.role_can(text,text)',                                 1, '77319af9444c135151263c739571a6cf'),
    ('public.transfer_ownership(uuid,uuid)',                        1, '388d7947203e03be14882c2059481edc'),
    ('private.org_seat_limit(uuid)',                                1, 'fe24a3451ba179124dba99478d3e2285'),
    ('private.org_seat_counts(uuid,text)',                          1, '5f54515992e50ce620451f93818d3717'),
    ('public.get_org_seats(uuid)',                                  1, '4ffcf15fbed4f3c515c6947541861b1c'),
    ('private.org_can(uuid,text)',                                  2, '6c0f17558a0b73750a520cc7e051d185'),
    ('private.vault_limits(uuid,uuid)',                             2, 'fb5d73c62dc91811d3cb67ad4fe83c3e'),
    ('private.vault_tags_ok(text[])',                               2, 'a02704b46e21bc99bac1e8414e8eb846'),
    ('private.vault_clean_tags(text[])',                            2, '9509cbe93517f631ac5ea329c731b864'),
    ('private.vault_problem(text,text,jsonb,jsonb,text[],integer)', 2, '82742c41841205ab5adf8d46a555abb2'),
    ('private.vault_error(text)',                                   2, '09844ccf2625743ca1450cabcdc2bc49'),
    ('private.vault_lock(uuid,uuid)',                               2, '58fa3169344bb6b12447d7a9eba20a76'),
    ('private.vault_deal_for_change(uuid,uuid)',                    2, '29d180659fac26b55202865c04563f95'),
    ('private.vault_deals_set_updated_at()',                        2, '1c4318bee4240d4113d86fad7eb15623'),
    ('private.vault_delete_personal_deals()',                       2, '5aae8a4f442d37dadca831db257bb7ba'),
    ('private.copy_saved_calculations_to_vault()',                  2, 'c6f411d6cef8453d39a7e11a6b567f29'),
    ('public.create_vault_deal(uuid,text,text,jsonb,jsonb,text[])', 2, '379ea6f72e9f38a244f34e044ae173f1'),
    ('public.update_vault_deal(uuid,text,text[],jsonb,jsonb)',      2, '246a4a2f9bec3bb057840a44e38c0784'),
    ('public.delete_vault_deal(uuid)',                              2, 'c6a48c25a8edca501bab6a66a1ff6c57'),
    ('public.import_vault_deals(jsonb)',                            2, 'f7ad913f26599f00d53216e79276ef63'),
    ('private.share_limits(uuid,uuid)',                             3, '2602e2ced426e8ce5abe060c2e7d938c'),
    ('private.share_error(text)',                                   3, '441e609807abb5b3aba5a688216f01d4'),
    ('private.share_deal_for_link(uuid,uuid)',                      3, '3d69549ab2d7594ef5f4939d42392f35'),
    ('private.share_link_for_change(uuid,uuid)',                    3, 'c832dc49e2161e7bbe0a2b69c6718d45'),
    ('private.purge_share_links()',                                 3, '4c3e0036e92139b8ac82be612668bc6e'),
    ('public.create_share_link(uuid,integer,text)',                 3, '9ca7abb8f21dd1f40008fe4a3c53a471'),
    ('public.revoke_share_link(uuid)',                              3, '0c9c75d77a07d1d1b311ee743aed6814'),
    ('public.revoke_deal_share_links(uuid)',                        3, '2e449b5ace79a79c6c3fdca064c00b8d'),
    ('public.open_share_link(text)',                                3, '8229e466baaa5227fae94593f3d90f24'),
    ('private.plan_limit(text,text)',                               4, 'c7dc3c48e802b658a532a847743f79b7'),
    ('private.plan_switch(text,text)',                              4, '443dd1074c1262f901c2fd1652637a13'),
    ('private.plans_set_updated_at()',                              4, '1c4318bee4240d4113d86fad7eb15623'),
    ('private.plan_entitlements_set_updated_at()',                  4, '1c4318bee4240d4113d86fad7eb15623')
),
protc as (
  select prot.*, to_regprocedure(prot.sig) as oid from prot
),
-- Each protected function described exactly as BEFORE.sql does (for the row 93 fingerprint).
pd as (
  select protc.sig, protc.grp,
         case when protc.oid is null then 'missing'
              else format('definer=%s path=%s anon=%s authenticated=%s public=%s md5=%s',
                          p.prosecdef::text,
                          coalesce(array_to_string(p.proconfig, ','), 'unset'),
                          has_function_privilege('anon', protc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', protc.oid, 'EXECUTE')::text,
                          has_function_privilege('public', protc.oid, 'EXECUTE')::text,
                          md5(p.prosrc))
         end as detail
    from protc left join pg_proc p on p.oid = protc.oid
),
-- The 11 older tables described exactly as BEFORE.sql does.
otb(name, grp) as (
  values ('profiles', 1), ('licenses', 1), ('organizations', 1), ('memberships', 1), ('invitations', 1),
         ('vault_deals', 2), ('vault_share_links', 2),
         ('plans', 3), ('entitlements', 3), ('plan_entitlements', 3),
         ('noorfinance_licenses', 4)
),
otbc as (
  select otb.name, otb.grp, to_regclass('public.' || otb.name) as oid from otb
),
otbd as (
  select otbc.name, otbc.grp,
         case when otbc.oid is null then 'missing'
              else format('rls=%s columns=%s constraints=%s policies=%s anon=%s authenticated=%s triggers=%s',
                (select c.relrowsecurity::text from pg_class c where c.oid = otbc.oid),
                (select md5(string_agg(format('%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod), pa.attnotnull),
                                       ',' order by pa.attnum))
                   from pg_attribute pa where pa.attrelid = otbc.oid and pa.attnum > 0 and not pa.attisdropped),
                coalesce((select md5(string_agg(pc.conname::text || ':' || pg_get_constraintdef(pc.oid), ',' order by pc.conname))
                            from pg_constraint pc where pc.conrelid = otbc.oid), 'none'),
                coalesce((select md5(string_agg(format('%s:%s:%s:%s:%s', pl.policyname, pl.cmd, pl.roles::text,
                                                       coalesce(pl.qual, ''), coalesce(pl.with_check, '')),
                                                ',' order by pl.policyname))
                            from pg_policies pl where pl.schemaname = 'public' and pl.tablename = otbc.name), 'none'),
                coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', otbc.oid, ap.p)), 'none'),
                coalesce((select string_agg(ap.p, '+' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', otbc.oid, ap.p)), 'none'),
                coalesce((select string_agg(tr.tgname, '+' order by tr.tgname)
                            from pg_trigger tr where tr.tgrelid = otbc.oid and not tr.tgisinternal), 'none'))
         end as detail
    from otbc
),
part as (
  select (select string_agg(pd.sig || ' ' || pd.detail, ' | ' order by pd.sig) from pd where pd.grp = 1) as p_fd,
         (select string_agg(otbd.name || ' ' || otbd.detail, ' | ' order by otbd.name) from otbd where otbd.grp = 1) as p_tb,
         (select string_agg(pd.sig || ' ' || pd.detail, ' | ' order by pd.sig) from pd where pd.grp = 2) as p_fd117,
         (select otbd.detail from otbd where otbd.name = 'vault_deals') as p_vd,
         (select string_agg(pd.sig || ' ' || pd.detail, ' | ' order by pd.sig) from pd where pd.grp = 3) as p_fd118,
         (select otbd.detail from otbd where otbd.name = 'vault_share_links') as p_sl,
         (select string_agg(pd.sig || ' ' || pd.detail, ' | ' order by pd.sig) from pd where pd.grp = 4) as p_fd119,
         (select string_agg(otbd.name || ' ' || otbd.detail, ' | ' order by otbd.name) from otbd where otbd.grp = 3) as p_tb119,
         (select otbd.detail from otbd where otbd.name = 'noorfinance_licenses') as p_nfl
),
-- The Phase 119 catalogue as text, exactly as BEFORE.sql row 118.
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
-- Constraints of the 2 new tables (NOT NULL constraints of newer Postgres left out).
-- lits = the quoted words in the definition, in order (for exact status lists).
con as (
  select c.relname::text as tbl, pc.conname::text as conname, pc.contype::text as contype,
         pg_get_constraintdef(pc.oid) as def,
         coalesce((select string_agg(m.w[1], ',' order by m.ord)
                     from regexp_matches(pg_get_constraintdef(pc.oid), '''([a-z_]+)''::text', 'g')
                          with ordinality as m(w, ord)), '') as lits
    from pg_constraint pc
    join pg_class c on c.oid = pc.conrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('subscriptions', 'plan_provider_prices')
     and pc.contype in ('c', 'p', 'u', 'f')
),
-- Foreign keys of the new tables, written from the catalog (not search_path dependent).
fk as (
  select pc.conname::text as conname,
         format('(%s) -> %s.%s(%s) on update %s on delete %s',
                (select string_agg(a.attname::text, ',' order by k.ord)
                   from unnest(pc.conkey) with ordinality as k(attnum, ord)
                   join pg_attribute a on a.attrelid = pc.conrelid and a.attnum = k.attnum),
                rn.nspname::text, rc.relname::text,
                (select string_agg(a.attname::text, ',' order by k.ord)
                   from unnest(pc.confkey) with ordinality as k(attnum, ord)
                   join pg_attribute a on a.attrelid = pc.confrelid and a.attnum = k.attnum),
                case pc.confupdtype::text when 'r' then 'restrict' when 'a' then 'no action' when 'c' then 'cascade'
                                          when 'n' then 'set null' when 'd' then 'set default' else pc.confupdtype::text end,
                case pc.confdeltype::text when 'r' then 'restrict' when 'a' then 'no action' when 'c' then 'cascade'
                                          when 'n' then 'set null' when 'd' then 'set default' else pc.confdeltype::text end) as target
    from pg_constraint pc
    join pg_class rc on rc.oid = pc.confrelid
    join pg_namespace rn on rn.oid = rc.relnamespace
   where pc.conrelid in (select tbc.oid from tbc) and pc.contype = 'f'
),
-- Columns: name:type:nullable:default.
col as (
  select c.relname::text as tbl,
         string_agg(format('%s:%s:%s:%s', pa.attname::text, format_type(pa.atttypid, pa.atttypmod),
                           case when pa.attnotnull then 'not null' else 'null' end,
                           coalesce(pg_get_expr(ad.adbin, ad.adrelid), '-')),
                    ', ' order by pa.attnum) as cols
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute pa on pa.attrelid = c.oid and pa.attnum > 0 and not pa.attisdropped
    left join pg_attrdef ad on ad.adrelid = c.oid and ad.adnum = pa.attnum
   where n.nspname = 'public' and c.relname in ('subscriptions', 'plan_provider_prices')
   group by c.relname
),
-- Indexes of the new tables (besides the primary keys): columns, unique, predicate.
idx as (
  select tc.relname::text as tbl, ic.relname::text as iname, ix.indisunique as uniq,
         (select string_agg(a.attname::text, ',' order by k.ord)
            from unnest(ix.indkey::int2[]) with ordinality as k(attnum, ord)
            join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.attnum) as cols,
         coalesce(pg_get_expr(ix.indpred, ix.indrelid), '') as pred,
         coalesce((select string_agg(m.w[1], ',' order by m.ord)
                     from regexp_matches(coalesce(pg_get_expr(ix.indpred, ix.indrelid), ''), '''([a-z_]+)''::text', 'g')
                          with ordinality as m(w, ord)), '') as lits
    from pg_index ix
    join pg_class ic on ic.oid = ix.indexrelid
    join pg_class tc on tc.oid = ix.indrelid
   where ix.indrelid in (select tbc.oid from tbc) and not ix.indisprimary
),
pol as (
  select pl.tablename::text as tbl, pl.policyname::text as policyname, pl.cmd::text as cmd, pl.roles,
         coalesce(pl.qual, '') as qual, coalesce(pl.with_check, '') as with_check
    from pg_policies pl
   where pl.schemaname = 'public' and pl.tablename in ('subscriptions', 'plan_provider_prices')
),
-- The columns of public.subscriptions the browser may read.
subcol as (
  select pa.attnum, pa.attname::text as attname,
         has_column_privilege('authenticated', 'public.subscriptions', pa.attname::text, 'SELECT') as auth_select,
         has_column_privilege('authenticated', 'public.subscriptions', pa.attname::text, 'INSERT') as auth_insert,
         has_column_privilege('authenticated', 'public.subscriptions', pa.attname::text, 'UPDATE') as auth_update
    from pg_attribute pa
   where pa.attrelid = to_regclass('public.subscriptions') and pa.attnum > 0 and not pa.attisdropped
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
checks(sec, item, expected, actual) as (
  -- 1. The 2 tables exist, RLS is on, postgres owns them.
  select 1, ('table public.' || tbc.name || ': exists, RLS, owner')::text,
         'exists rls=true owner=postgres'::text,
         case when tbc.oid is null then 'missing'
              else (select format('exists rls=%s owner=%s', c.relrowsecurity::text, pg_get_userbyid(c.relowner)::text)
                      from pg_class c where c.oid = tbc.oid) end
    from tbc

  union all
  -- 2. Columns: name:type:nullable:default.
  select 2, 'public.subscriptions columns (name:type:nullable:default)',
         'id:uuid:not null:gen_random_uuid(), user_id:uuid:null:-, organization_id:uuid:null:-, '
         || 'plan_id:text:not null:-, status:text:not null:-, '
         || 'current_period_start:timestamp with time zone:null:-, current_period_end:timestamp with time zone:null:-, '
         || 'cancel_at_period_end:boolean:not null:false, provider:text:not null:-, '
         || 'provider_customer_id:text:null:-, provider_subscription_id:text:null:-, provider_price_id:text:null:-, '
         || 'created_at:timestamp with time zone:not null:now(), updated_at:timestamp with time zone:not null:now()',
         coalesce((select col.cols from col where col.tbl = 'subscriptions'), 'missing')

  union all
  select 2, 'public.plan_provider_prices columns (name:type:nullable:default)',
         'provider:text:not null:-, provider_price_id:text:not null:-, plan_id:text:not null:-, '
         || 'billing_interval:text:null:-, is_active:boolean:not null:true, '
         || 'created_at:timestamp with time zone:not null:now(), updated_at:timestamp with time zone:not null:now()',
         coalesce((select col.cols from col where col.tbl = 'plan_provider_prices'), 'missing')

  union all
  -- 3. Constraints.
  select 3, 'public.subscriptions constraints (c = check, p = primary key, f = foreign key)',
         'subscriptions_manual_check(c),subscriptions_one_holder_check(c),subscriptions_organization_fkey(f),'
         || 'subscriptions_period_check(c),subscriptions_pkey(p),subscriptions_plan_fkey(f),'
         || 'subscriptions_provider_check(c),subscriptions_provider_ids_check(c),subscriptions_status_check(c),'
         || 'subscriptions_user_fkey(f)',
         coalesce((select string_agg(con.conname || '(' || con.contype || ')', ',' order by con.conname collate "C")
                     from con where con.tbl = 'subscriptions'), 'none')

  union all
  select 3, 'public.plan_provider_prices constraints (c = check, p = primary key, f = foreign key)',
         'plan_provider_prices_interval_check(c),plan_provider_prices_pkey(p),plan_provider_prices_plan_fkey(f),'
         || 'plan_provider_prices_price_id_check(c),plan_provider_prices_provider_check(c)',
         coalesce((select string_agg(con.conname || '(' || con.contype || ')', ',' order by con.conname collate "C")
                     from con where con.tbl = 'plan_provider_prices'), 'none')

  union all
  select 3, 'primary keys',
         'plan_provider_prices PRIMARY KEY (provider, provider_price_id) | subscriptions PRIMARY KEY (id)',
         coalesce((select string_agg(con.tbl || ' ' || con.def, ' | ' order by con.tbl collate "C")
                     from con where con.contype = 'p'), 'none')

  union all
  select 3, 'foreign key subscriptions_user_fkey (deleting the person deletes their rows, D3)',
         '(user_id) -> auth.users(id) on update restrict on delete cascade',
         coalesce((select fk.target from fk where fk.conname = 'subscriptions_user_fkey'), 'missing')

  union all
  select 3, 'foreign key subscriptions_organization_fkey (deleting the organization deletes its rows, D3)',
         '(organization_id) -> public.organizations(id) on update restrict on delete cascade',
         coalesce((select fk.target from fk where fk.conname = 'subscriptions_organization_fkey'), 'missing')

  union all
  select 3, 'foreign key subscriptions_plan_fkey (a plan in use cannot be deleted)',
         '(plan_id) -> public.plans(id) on update restrict on delete restrict',
         coalesce((select fk.target from fk where fk.conname = 'subscriptions_plan_fkey'), 'missing')

  union all
  select 3, 'foreign key plan_provider_prices_plan_fkey',
         '(plan_id) -> public.plans(id) on update restrict on delete restrict',
         coalesce((select fk.target from fk where fk.conname = 'plan_provider_prices_plan_fkey'), 'missing')

  union all
  select 3, 'foreign keys on the 2 new tables (count)', '4', (select count(*)::text from fk)

  union all
  select 3, 'subscriptions_one_holder_check: exactly one of user_id / organization_id (D2)', 'true',
         coalesce((select (con.def like '%num_nonnulls(user_id, organization_id) = 1%')::text
                     from con where con.conname = 'subscriptions_one_holder_check'), 'missing')

  union all
  select 3, 'subscriptions_status_check: the 6 status words, in order (D5)',
         'trialing,active,past_due,paused,canceled,expired',
         coalesce((select con.lits from con where con.conname = 'subscriptions_status_check'), 'missing')

  union all
  select 3, 'subscriptions_period_check: the end is after the start', 'true',
         coalesce((select (con.def like '%current_period_start IS NULL%'
                       and con.def like '%current_period_end IS NULL%'
                       and con.def like '%current_period_end > current_period_start%')::text
                     from con where con.conname = 'subscriptions_period_check'), 'missing')

  union all
  select 3, 'provider checks: a lower-case name of 2 to 32 characters on both tables (D14)', 'true/true',
         coalesce((select (position('^[a-z][a-z0-9_]{1,31}$' in con.def) > 0)::text
                     from con where con.conname = 'subscriptions_provider_check'), 'missing')
         || '/' ||
         coalesce((select (position('^[a-z][a-z0-9_]{1,31}$' in con.def) > 0)::text
                     from con where con.conname = 'plan_provider_prices_provider_check'), 'missing')

  union all
  select 3, 'subscriptions_provider_ids_check: each provider id trimmed, 1 to 255 characters', 'true',
         coalesce((select (con.def like '%btrim(provider_customer_id)%'
                       and con.def like '%btrim(provider_subscription_id)%'
                       and con.def like '%btrim(provider_price_id)%'
                       and con.def like '%char_length(provider_customer_id) >= 1%'
                       and con.def like '%char_length(provider_subscription_id) <= 255%'
                       and con.def like '%char_length(provider_price_id) <= 255%')::text
                     from con where con.conname = 'subscriptions_provider_ids_check'), 'missing')

  union all
  select 3, 'subscriptions_manual_check: an admin grant has no provider customer or subscription', 'true',
         coalesce((select (con.def like '%provider <> ''manual''::text%'
                       and con.def like '%provider_customer_id IS NULL%'
                       and con.def like '%provider_subscription_id IS NULL%')::text
                     from con where con.conname = 'subscriptions_manual_check'), 'missing')

  union all
  select 3, 'plan_provider_prices_price_id_check: trimmed, 1 to 255 characters', 'true',
         coalesce((select (con.def like '%btrim(provider_price_id)%'
                       and con.def like '%char_length(provider_price_id) >= 1%'
                       and con.def like '%char_length(provider_price_id) <= 255%')::text
                     from con where con.conname = 'plan_provider_prices_price_id_check'), 'missing')

  union all
  select 3, 'plan_provider_prices_interval_check: month, year or once (or none)', 'month,year,once',
         coalesce((select con.lits from con where con.conname = 'plan_provider_prices_interval_check'), 'missing')

  union all
  -- 4. Indexes.
  select 4, 'indexes on the 2 tables (besides the primary keys)',
         'plan_provider_prices.plan_provider_prices_plan_idx(plan_id), '
         || 'subscriptions.subscriptions_live_org_uidx(organization_id) unique, '
         || 'subscriptions.subscriptions_live_user_uidx(user_id) unique, '
         || 'subscriptions.subscriptions_org_idx(organization_id), '
         || 'subscriptions.subscriptions_plan_idx(plan_id), '
         || 'subscriptions.subscriptions_provider_sub_uidx(provider,provider_subscription_id) unique, '
         || 'subscriptions.subscriptions_user_idx(user_id)',
         coalesce((select string_agg(idx.tbl || '.' || idx.iname || '(' || idx.cols || ')'
                                     || case when idx.uniq then ' unique' else '' end,
                                     ', ' order by idx.tbl collate "C", idx.iname collate "C")
                     from idx), 'none')

  union all
  select 4, 'subscriptions_live_user_uidx: one LIVE row per person (D6)',
         'user_id_not_null=true live=trialing,active,past_due,paused',
         coalesce((select format('user_id_not_null=%s live=%s', (idx.pred like '%user_id IS NOT NULL%')::text, idx.lits)
                     from idx where idx.iname = 'subscriptions_live_user_uidx'), 'missing')

  union all
  select 4, 'subscriptions_live_org_uidx: one LIVE row per organization (D6)',
         'organization_id_not_null=true live=trialing,active,past_due,paused',
         coalesce((select format('organization_id_not_null=%s live=%s',
                                 (idx.pred like '%organization_id IS NOT NULL%')::text, idx.lits)
                     from idx where idx.iname = 'subscriptions_live_org_uidx'), 'missing')

  union all
  select 4, 'subscriptions_provider_sub_uidx: one row per provider subscription (when there is an id)', 'true',
         coalesce((select (idx.pred like '%provider_subscription_id IS NOT NULL%' and idx.lits = '')::text
                     from idx where idx.iname = 'subscriptions_provider_sub_uidx'), 'missing')

  union all
  select 4, 'subscriptions_user_idx / subscriptions_org_idx / subscriptions_plan_idx predicates',
         'user_id_not_null=true organization_id_not_null=true plan_idx_predicate=none',
         format('user_id_not_null=%s organization_id_not_null=%s plan_idx_predicate=%s',
                coalesce((select (idx.pred like '%user_id IS NOT NULL%' and idx.lits = '')::text
                            from idx where idx.iname = 'subscriptions_user_idx'), 'missing'),
                coalesce((select (idx.pred like '%organization_id IS NOT NULL%' and idx.lits = '')::text
                            from idx where idx.iname = 'subscriptions_org_idx'), 'missing'),
                coalesce((select case when idx.pred = '' then 'none' else idx.pred end
                            from idx where idx.iname = 'subscriptions_plan_idx'), 'missing'))

  union all
  -- 5. anon and PUBLIC: nothing at all.
  select 5, 'anon privileges on the 2 tables', 'subscriptions=none plan_provider_prices=none',
         format('subscriptions=%s plan_provider_prices=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.subscriptions', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.plan_provider_prices', ap.p)), 'none'))

  union all
  select 5, 'anon has no column-level privilege on the 2 tables', 'select=false insert=false update=false',
         format('select=%s insert=%s update=%s',
                (has_any_column_privilege('anon', 'public.subscriptions', 'SELECT')
                 or has_any_column_privilege('anon', 'public.plan_provider_prices', 'SELECT'))::text,
                (has_any_column_privilege('anon', 'public.subscriptions', 'INSERT')
                 or has_any_column_privilege('anon', 'public.plan_provider_prices', 'INSERT'))::text,
                (has_any_column_privilege('anon', 'public.subscriptions', 'UPDATE')
                 or has_any_column_privilege('anon', 'public.plan_provider_prices', 'UPDATE'))::text)

  union all
  select 5, 'PUBLIC privileges on the 2 tables', 'subscriptions=none plan_provider_prices=none',
         format('subscriptions=%s plan_provider_prices=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('public', 'public.subscriptions', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('public', 'public.plan_provider_prices', ap.p)), 'none'))

  union all
  -- 6. authenticated: SELECT on some columns of subscriptions only (D11); nothing else.
  select 6, 'authenticated table-level privileges on the 2 tables (column grants only)',
         'subscriptions=none plan_provider_prices=none',
         format('subscriptions=%s plan_provider_prices=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.subscriptions', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.plan_provider_prices', ap.p)), 'none'))

  union all
  select 6, 'public.subscriptions columns authenticated may SELECT',
         'id,user_id,organization_id,plan_id,status,current_period_start,current_period_end,'
         || 'cancel_at_period_end,provider,provider_price_id,created_at,updated_at',
         coalesce((select string_agg(subcol.attname, ',' order by subcol.attnum) from subcol where subcol.auth_select), 'none')

  union all
  select 6, 'public.subscriptions columns authenticated may NOT select (the provider ids, D11)',
         'provider_customer_id,provider_subscription_id',
         coalesce((select string_agg(subcol.attname, ',' order by subcol.attnum) from subcol where not subcol.auth_select), 'none')

  union all
  select 6, 'authenticated has no column-level write on the 2 tables', 'insert=false update=false',
         format('insert=%s update=%s',
                (has_any_column_privilege('authenticated', 'public.subscriptions', 'INSERT')
                 or has_any_column_privilege('authenticated', 'public.plan_provider_prices', 'INSERT'))::text,
                (has_any_column_privilege('authenticated', 'public.subscriptions', 'UPDATE')
                 or has_any_column_privilege('authenticated', 'public.plan_provider_prices', 'UPDATE'))::text)

  union all
  select 6, 'authenticated has no column-level privilege on public.plan_provider_prices', 'false',
         (has_any_column_privilege('authenticated', 'public.plan_provider_prices', 'SELECT')
          or has_any_column_privilege('authenticated', 'public.plan_provider_prices', 'INSERT')
          or has_any_column_privilege('authenticated', 'public.plan_provider_prices', 'UPDATE'))::text

  union all
  -- 7. service_role: read, add and change rows; no DELETE (D12), TRUNCATE, REFERENCES, TRIGGER.
  select 7, 'service_role privileges on the 2 tables',
         'subscriptions=INSERT,SELECT,UPDATE plan_provider_prices=INSERT,SELECT,UPDATE',
         format('subscriptions=%s plan_provider_prices=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('service_role', 'public.subscriptions', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('service_role', 'public.plan_provider_prices', ap.p)), 'none'))

  union all
  -- 8. Policies: two SELECT policies on subscriptions, for authenticated; none on prices.
  select 8, 'policies on the 2 tables (table: name [cmd] roles)',
         'subscriptions: Billing viewers can view organization subscriptions [SELECT] authenticated | '
         || 'subscriptions: People can view their own subscriptions [SELECT] authenticated',
         coalesce((select string_agg(format('%s: %s [%s] %s', pol.tbl, pol.policyname, pol.cmd,
                                            array_to_string(pol.roles::text[], ',')),
                                     ' | ' order by pol.tbl collate "C", pol.policyname collate "C")
                     from pol), 'none')

  union all
  select 8, 'own-rows policy: user_id = (select auth.uid())', 'true',
         coalesce((select (pol.qual like '%user_id = %' and pol.qual like '%SELECT auth.uid()%')::text
                     from pol where pol.policyname = 'People can view their own subscriptions'), 'missing')

  union all
  select 8, 'organization policy: an organization row, and org_can(organization_id, view_billing)', 'true',
         coalesce((select (pol.qual like '%organization_id IS NOT NULL%'
                       and pol.qual like '%SELECT private.org_can(subscriptions.organization_id, ''view_billing''::text)%'
                        or pol.qual like '%organization_id IS NOT NULL%'
                       and pol.qual like '%SELECT private.org_can(organization_id, ''view_billing''::text)%')::text
                     from pol where pol.policyname = 'Billing viewers can view organization subscriptions'), 'missing')

  union all
  select 8, 'policies that are not SELECT, or have a WITH CHECK', '0',
         (select count(*)::text from pol where pol.cmd <> 'SELECT' or pol.with_check <> '')

  union all
  select 8, 'view_billing in the Phase 115 role table (owner / admin / member)', 'true/true/false',
         coalesce((select format('%s/%s/%s', rp.can_owner::text, rp.can_admin::text, rp.can_member::text)
                     from private.role_permissions() rp where rp.perm_action = 'view_billing'), 'missing')

  union all
  select 8, 'private.org_can(uuid, text): authenticated may still execute it (Phase 117), anon may not',
         'authenticated=true anon=false',
         format('authenticated=%s anon=%s',
                has_function_privilege('authenticated', 'private.org_can(uuid,text)', 'EXECUTE')::text,
                has_function_privilege('anon', 'private.org_can(uuid,text)', 'EXECUTE')::text)

  union all
  -- 9. The 7 new functions, their owner, their text and the 4 triggers.
  select 9, ('function ' || fc.sig)::text,
         format('definer=false %s search_path=search_path="" anon=false public=false authenticated=false body=repo',
                fc.want_volatility)::text,
         case when fc.oid is null then 'missing'
              else format('definer=%s %s search_path=%s anon=%s public=%s authenticated=%s body=%s',
                          pp.prosecdef::text,
                          case pp.provolatile::text when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                          coalesce(array_to_string(pp.proconfig, ','), 'unset'),
                          has_function_privilege('anon', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('public', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', fc.oid, 'EXECUTE')::text,
                          case when md5(replace(pp.prosrc, E'\r', '')) = fc.want_md5 then 'repo' else 'differs' end)
         end
    from fc left join pg_proc pp on pp.oid = fc.oid

  union all
  select 9, 'owner of the 7 new functions', 'postgres,postgres,postgres,postgres,postgres,postgres,postgres',
         (select string_agg(coalesce(pg_get_userbyid(pp.proowner)::text, 'missing'), ',' order by fc.sig collate "C")
            from fc left join pg_proc pp on pp.oid = fc.oid)

  union all
  select 9, 'user_plan / org_plan: p_at defaults to now()', 'now()/now()',
         coalesce(pg_get_function_arg_default(to_regprocedure('private.user_plan(uuid,timestamptz)'), 2), 'missing')
         || '/' ||
         coalesce(pg_get_function_arg_default(to_regprocedure('private.org_plan(uuid,timestamptz)'), 2), 'missing')

  union all
  -- tgtype 19 = BEFORE UPDATE, FOR EACH ROW; 23 = BEFORE INSERT OR UPDATE, FOR EACH ROW.
  -- enabled O = on.
  select 9, 'triggers on the 2 tables',
         'public.plan_provider_prices plan_provider_prices_set_updated_at type=19 enabled=O -> private.plan_provider_prices_set_updated_at | '
         || 'public.subscriptions subscriptions_check_audience type=23 enabled=O -> private.subscriptions_check_audience | '
         || 'public.subscriptions subscriptions_keep_holder type=19 enabled=O -> private.subscriptions_keep_holder | '
         || 'public.subscriptions subscriptions_set_updated_at type=19 enabled=O -> private.subscriptions_set_updated_at',
         coalesce((select string_agg(format('%s.%s %s type=%s enabled=%s -> %s.%s',
                                            tn.nspname::text, tc.relname::text, tr.tgname::text, tr.tgtype::text,
                                            tr.tgenabled::text, fns.nspname::text, fp.proname::text),
                                     ' | ' order by tc.relname::text collate "C", tr.tgname::text collate "C")
                     from pg_trigger tr
                     join pg_class tc on tc.oid = tr.tgrelid
                     join pg_namespace tn on tn.oid = tc.relnamespace
                     join pg_proc fp on fp.oid = tr.tgfoid
                     join pg_namespace fns on fns.oid = fp.pronamespace
                    where tr.tgrelid in (select tbc.oid from tbc) and not tr.tgisinternal), 'none')

  union all
  select 9, 'subscriptions_check_audience runs on UPDATE OF these columns only (sorted)',
         'organization_id,plan_id,user_id',
         coalesce((select string_agg(a.attname::text, ',' order by a.attname::text collate "C")
                     from pg_trigger tr
                     cross join unnest(tr.tgattr::int2[]) as k(attnum)
                     join pg_attribute a on a.attrelid = tr.tgrelid and a.attnum = k.attnum
                    where tr.tgrelid = to_regclass('public.subscriptions')
                      and tr.tgname = 'subscriptions_check_audience'), 'none')

  union all
  -- 10. Data.
  -- A row counts as made by Polar only if public.billing_events has an applied message for the
  -- same subscription AND the same person. A row nobody can explain is still counted.
  select 10, 'rows in public.subscriptions that no recorded Polar message made', '2',
         (select count(*)::text from public.subscriptions s
           where not exists (select 1 from public.billing_events e
                              where e.provider = s.provider
                                and e.provider_subscription_id = s.provider_subscription_id
                                and e.user_id = s.user_id
                                and e.status_applied = 'applied'))

  union all
  select 10, 'rows in public.plan_provider_prices (2 of Phase 126 + 2 of Phase 127b)', '4',
         (select count(*)::text from public.plan_provider_prices)

  union all
  select 10, 'subscriptions whose plan does not fit the holder (plan:holder)', '(none)',
         coalesce((select string_agg(s.plan_id || ':' || case when s.user_id is not null then 'person' else 'organization' end,
                                     ', ' order by s.plan_id collate "C")
                     from public.subscriptions s
                     join public.plans p on p.id = s.plan_id
                    where (s.user_id is not null and p.audience not in ('personal', 'both'))
                       or (s.organization_id is not null and p.audience not in ('organization', 'both'))), '(none)')

  union all
  -- 11. Free is still today's values: the limit functions are unchanged and read nothing new.
  select 11, 'private.vault_limits still returns (personal / organization / bytes)', '500/2000/262144',
         (select concat_ws('/', x.vl_user_deals, x.vl_org_deals, x.vl_deal_bytes)
            from private.vault_limits(null, null) x)

  union all
  select 11, 'private.share_limits still returns (on/per deal/per person/per organization/per day/default days/max days/choices)',
         'true/5/50/200/100/7/30/{1,7,30}',
         (select concat_ws('/', x.sl_enabled::text, x.sl_links_per_deal, x.sl_open_per_user, x.sl_open_per_org,
                           x.sl_created_per_day, x.sl_default_days, x.sl_max_days, x.sl_day_choices::text)
            from private.share_limits(null, null) x)

  union all
  -- 12. The Phase 119 catalogue is unchanged.
  select 12, 'plans (id:audience:public:active:sort, by sort order)',
         'free:both:public=true:active=true:sort=10, basic:personal:public=false:active=true:sort=20, '
         || 'pro:personal:public=true:active=true:sort=30, team:organization:public=true:active=true:sort=40, '
         || 'enterprise:both:public=true:active=true:sort=50',
         coalesce((select string_agg(format('%s:%s:public=%s:active=%s:sort=%s', p.id, p.audience,
                                            p.is_public::text, p.is_active::text, p.sort_order::text),
                                     ', ' order by p.sort_order, p.id collate "C")
                     from public.plans p), 'none')

  union all
  select 12, 'rows in public.entitlements / public.plan_entitlements', '13/56',
         (select count(*)::text from public.entitlements) || '/' || (select count(*)::text from public.plan_entitlements)

  union all
  -- 13. Unchanged: the 56 protected functions, profiles, licenses, noorfinance_licenses.
  select 13, 'protected functions (Phases 108-119) that are missing', '(none)',
         coalesce((select string_agg(protc.sig, ', ' order by protc.sig collate "C")
                     from protc where protc.oid is null), '(none)')

  union all
  select 13, 'protected functions whose body is not the repo''s latest text', '(none)',
         coalesce((select string_agg(protc.sig, ', ' order by protc.sig collate "C")
                     from protc join pg_proc pp on pp.oid = protc.oid
                    where md5(replace(pp.prosrc, E'\r', '')) <> protc.want_md5), '(none)')

  union all
  select 13, 'protected functions checked', '56',
         (select count(*)::text from protc where protc.oid is not null)

  union all
  select 13, 'public.profiles grants (Phase 108: read own row, change full_name only)',
         'anon=none authenticated=SELECT update_columns=full_name',
         format('anon=%s authenticated=%s update_columns=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.profiles', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.profiles', ap.p)), 'none'),
                coalesce((select string_agg(pa.attname::text, ',' order by pa.attnum)
                            from pg_attribute pa
                           where pa.attrelid = 'public.profiles'::regclass and pa.attnum > 0 and not pa.attisdropped
                             and has_column_privilege('authenticated', 'public.profiles', pa.attname::text, 'UPDATE')), 'none'))

  union all
  select 13, 'public.licenses grants (browser has no access)', 'anon=none authenticated=none',
         format('anon=%s authenticated=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.licenses', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.licenses', ap.p)), 'none'))

  union all
  -- 14. What anon can reach: exactly what it could after Phase 119.
  select 14, 'functions in public that anon may execute (not from an extension)',
         'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), '
         || 'public.profiles_set_updated_at(), public.rls_auto_enable()',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'public' and a.anon_can and not a.from_ext), '(none)')

  union all
  select 14, 'functions in private that anon may execute', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'private' and a.anon_can), '(none)')

  union all
  select 14, 'schema private usage', 'anon=false authenticated=true',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  -- 15. Nothing new in public; nothing existing reads the new tables or functions.
  select 15, 'Phase 120 function names in schema public', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where a.nspname = 'public'
                      and a.proname in ('subscriptions_set_updated_at', 'subscriptions_check_audience',
                                        'subscriptions_keep_holder', 'plan_provider_prices_set_updated_at',
                                        'subscription_grants_plan', 'user_plan', 'org_plan')), '(none)')

  union all
  select 15, 'the Phase 120 functions in schema private',
         'private.org_plan(uuid, timestamp with time zone), private.plan_provider_prices_set_updated_at(), '
         || 'private.subscription_grants_plan(text, timestamp with time zone, timestamp with time zone), '
         || 'private.subscriptions_check_audience(), private.subscriptions_keep_holder(), '
         || 'private.subscriptions_set_updated_at(), private.user_plan(uuid, timestamp with time zone)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where a.nspname = 'private'
                      and a.proname in ('subscriptions_set_updated_at', 'subscriptions_check_audience',
                                        'subscriptions_keep_holder', 'plan_provider_prices_set_updated_at',
                                        'subscription_grants_plan', 'user_plan', 'org_plan')), '(none)')

  union all
  -- Since Phase 128 (updated in Phase 133) private.apply_billing_event is expected here too.
  select 15, 'other functions whose body names a Phase 120 table or function (besides the 3 Phase 121 limit functions, Phase 122 public.create_api_key, Phase 123 public.check_api_key and Phase 124 public.my_plan)',
         'private.apply_billing_event(text, text, text, timestamp with time zone, text, uuid, text, text, timestamp with time zone, boolean)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('user_plan', 'org_plan')
                      and a.sig not in ('private.org_seat_limit(uuid)', 'private.share_limits(uuid, uuid)',
                                        'private.vault_limits(uuid, uuid)', 'public.create_api_key(text, integer)',
                                        'public.check_api_key(text)', 'public.my_plan()')
                      and a.prosrc ~* '\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M'), '(none)')

  union all
  select 15, 'views and rules that use the 2 new tables', '(none)',
         coalesce((select string_agg(distinct vc.relname::text, ', ')
                     from pg_depend d
                     join pg_rewrite rw on rw.oid = d.objid
                     join pg_class vc on vc.oid = rw.ev_class
                    where d.classid = 'pg_rewrite'::regclass
                      and d.refobjid in (select tbc.oid from tbc)
                      and vc.oid not in (select tbc.oid from tbc)), '(none)')

  union all
  select 15, 'policies on other tables that name a Phase 120 table or function', '(none)',
         coalesce((select string_agg(pl.schemaname::text || '.' || pl.tablename::text || ': ' || pl.policyname::text, ', '
                                     order by pl.schemaname::text collate "C", pl.tablename::text collate "C",
                                              pl.policyname::text collate "C")
                     from pg_policies pl
                    where pl.tablename::text not in ('subscriptions', 'plan_provider_prices')
                      and (coalesce(pl.qual, '') || ' ' || coalesce(pl.with_check, ''))
                          ~* '\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M'), '(none)')

  union all
  select 15, 'foreign keys from other tables to the 2 new tables', '(none)',
         coalesce((select string_agg(pc.conrelid::regclass::text || '.' || pc.conname::text, ', ')
                     from pg_constraint pc
                    where pc.contype = 'f'
                      and pc.confrelid in (select tbc.oid from tbc)
                      and pc.conrelid not in (select tbc.oid from tbc)), '(none)')

  union all
  select 15, 'triggers on other tables that run a Phase 120 function', '(none)',
         coalesce((select string_agg(tr.tgrelid::regclass::text || '.' || tr.tgname::text, ', ')
                     from pg_trigger tr
                    where tr.tgfoid in (select fc.oid from fc where fc.oid is not null)
                      and tr.tgrelid not in (select tbc.oid from tbc)), '(none)')
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- The old licence table may not exist at all (it does not in the live database). Then
  -- the browser can reach nothing there either, so "table missing" is ok too.
  select 13, 'public.noorfinance_licenses grants (browser has no access)',
         'anon=none authenticated=none (or the table is missing)', n.v,
         n.v in ('anon=none authenticated=none', 'table missing')
    from (select case when to_regclass('public.noorfinance_licenses') is null then 'table missing'
                      else format('anon=%s authenticated=%s',
                        coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                                   where has_table_privilege('anon', 'public.noorfinance_licenses', ap.p)), 'none'),
                        coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                                   where has_table_privilege('authenticated', 'public.noorfinance_licenses', ap.p)), 'none'))
                 end as v) n
  union all
  select 14, 'schema private not exposed through the API', 'not exposed', s.v,
         s.v not like '%private%'
    from (select coalesce((select string_agg(c, '; ')
                             from pg_roles r, unnest(r.rolconfig) c
                            where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                          'not set here: check Settings > API > Exposed schemas') as v) s
  union all
  -- Information only (always ok): compare by eye with BEFORE.sql.
  select 11, 'info: organizations.seat_limit (must equal BEFORE.sql row 11)', 'info',
         (select format('%s with a limit, md5=%s',
                        count(*) filter (where o.seat_limit is not null),
                        md5(coalesce(string_agg(o.id::text || ':' || coalesce(o.seat_limit::text, 'null'), ','
                                                order by o.id::text collate "C"), '')))
            from public.organizations o),
         true
  union all
  select 12, 'info: Phase 119 catalogue content (must equal BEFORE.sql row 118)', 'info',
         (select cat.v from cat),
         true
  union all
  select 13, 'info: fingerprint of everything Phases 108-119 made and public.noorfinance_licenses (must equal BEFORE.sql row 93)', 'info',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl) from part),
         true
  union all
  select 13, 'info: fingerprint of everything Phases 108-118 made (must equal BEFORE.sql row 92)', 'info',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl) from part),
         true
  union all
  select 15, 'info: event triggers (must equal BEFORE.sql row 12)', 'info',
         coalesce((select string_agg(et.evtname::text || ':' || et.evtevent::text || ':' || et.evtenabled::text, ', '
                                     order by et.evtname::text collate "C")
                     from pg_event_trigger et), 'none'),
         true
  union all
  select 15, 'info: providers in use in public.subscriptions', 'info',
         coalesce((select string_agg(distinct s.provider, ', ') from public.subscriptions s), '(none)'),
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
