-- Phase 119 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- The LAST row is the summary: expect "70 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "relation public.plan_entitlements does not exist" or
-- "function private.plan_limit(...) does not exist", RUN_1 has not run.
-- The behaviour tests (who may read and write, the helpers, the constraints, and that
-- nothing reads the catalogue yet) are in RUN_2_proof.sql.
--
-- Booleans are always printed as the words true / false, and tables and functions
-- always with their schema (public.x, private.y), so expected and actual are written
-- the same way.
--
-- Rows that can be "not ok" for a reason that is NOT a bug in this migration:
--   * 9 "values of plan ...": if an admin has changed a value since RUN_1, that row
--     shows the new value. Right after RUN_1 they must all be ok.
--   * 13 "protected functions whose body is not the repo's latest text": if BEFORE.sql
--     row 14 already showed the same names, the drift was there before Phase 119.
--     Since Phase 121 the md5 list below names the Phase 121 bodies of
--     private.org_seat_limit, private.vault_limits, public.import_vault_deals and
--     private.share_limits (their latest text in supabase/migrations). Run before Phase
--     121, or after phase121/undo.sql, this row lists exactly those 4: that is expected.
--   * 13 "public.profiles grants" / "public.licenses grants": the Phase 108 settings. If
--     BEFORE.sql row 60-64 shows the same anon/authenticated values, it predates 119.
-- Rows marked "info" are always ok: compare them by eye with BEFORE.sql
-- (row 11 and row 92) - they must be the same value.
-- Since Phase 121 the row 92 fingerprint differs from Phase 119's BEFORE.sql: it
-- includes the 4 function bodies Phase 121 replaced (see phase121/BEFORE.sql rows 94, 95).

with
tb(name) as (
  values ('plans'), ('entitlements'), ('plan_entitlements')
),
tbc as (
  select tb.name, to_regclass('public.' || tb.name) as oid from tb
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
-- The 4 new functions: none is SECURITY DEFINER, nobody but the owner may run them.
fn(sig, want_volatility) as (
  values
    ('private.plan_limit(text,text)',                 'stable'),
    ('private.plan_switch(text,text)',                'stable'),
    ('private.plans_set_updated_at()',                'volatile'),
    ('private.plan_entitlements_set_updated_at()',    'volatile')
),
fc as (
  select fn.*, to_regprocedure(fn.sig) as oid from fn
),
-- The 52 protected functions (Phases 108-118) and the md5 of the body text of their
-- LATEST version in supabase/migrations (line endings ignored).
-- grp 1, 2, 3 = the same groups as BEFORE.sql rows 20-47, 70-84 and 100-108.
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
    ('public.open_share_link(text)',                                3, '8229e466baaa5227fae94593f3d90f24')
),
protc as (
  select prot.*, to_regprocedure(prot.sig) as oid from prot
),
-- Each protected function described exactly as BEFORE.sql does (for the row 92 fingerprint).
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
-- The 7 older tables described exactly as BEFORE.sql does (grp 1 = rows 60-64).
otb(name, grp) as (
  values ('profiles', 1), ('licenses', 1), ('organizations', 1), ('memberships', 1), ('invitations', 1),
         ('vault_deals', 2), ('vault_share_links', 2)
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
         (select otbd.detail from otbd where otbd.name = 'vault_share_links') as p_sl
),
-- Constraints of the 3 new tables (NOT NULL constraints of newer Postgres left out).
con as (
  select c.relname::text as tbl, pc.conname::text as conname, pc.contype::text as contype, pg_get_constraintdef(pc.oid) as def
    from pg_constraint pc
    join pg_class c on c.oid = pc.conrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('plans', 'entitlements', 'plan_entitlements')
     and pc.contype in ('c', 'p', 'u', 'f')
),
-- Foreign keys of plan_entitlements, written from the catalog (not search_path dependent).
fk as (
  select pc.conname::text as conname,
         format('(%s) -> %s.%s(%s) on update %s on delete %s',
                (select string_agg(a.attname::text, ',' order by k.ord)
                   from unnest(pc.conkey) with ordinality as k(attnum, ord)
                   join pg_attribute a on a.attrelid = pc.conrelid and a.attnum = k.attnum),
                rn.nspname, rc.relname,
                (select string_agg(a.attname::text, ',' order by k.ord)
                   from unnest(pc.confkey) with ordinality as k(attnum, ord)
                   join pg_attribute a on a.attrelid = pc.confrelid and a.attnum = k.attnum),
                case pc.confupdtype when 'r' then 'restrict' when 'a' then 'no action' when 'c' then 'cascade'
                                    when 'n' then 'set null' when 'd' then 'set default' else pc.confupdtype::text end,
                case pc.confdeltype when 'r' then 'restrict' when 'a' then 'no action' when 'c' then 'cascade'
                                    when 'n' then 'set null' when 'd' then 'set default' else pc.confdeltype::text end) as target
    from pg_constraint pc
    join pg_class rc on rc.oid = pc.confrelid
    join pg_namespace rn on rn.oid = rc.relnamespace
   where pc.conrelid = to_regclass('public.plan_entitlements') and pc.contype = 'f'
),
-- Columns: name:type:nullable:default.
col as (
  select c.relname::text as tbl,
         string_agg(format('%s:%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod),
                           case when pa.attnotnull then 'not null' else 'null' end,
                           coalesce(pg_get_expr(ad.adbin, ad.adrelid), '-')),
                    ', ' order by pa.attnum) as cols
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute pa on pa.attrelid = c.oid and pa.attnum > 0 and not pa.attisdropped
    left join pg_attrdef ad on ad.adrelid = c.oid and ad.adnum = pa.attnum
   where n.nspname = 'public' and c.relname in ('plans', 'entitlements', 'plan_entitlements')
   group by c.relname
),
pol as (
  select pl.tablename::text as tbl, pl.policyname::text as policyname, pl.cmd, pl.roles,
         coalesce(pl.qual, '') as qual, coalesce(pl.with_check, '') as with_check
    from pg_policies pl
   where pl.schemaname = 'public' and pl.tablename in ('plans', 'entitlements', 'plan_entitlements')
),
-- Each value as text: a number, 'unlimited', or true / false.
pv as (
  select pe.plan_id, pe.entitlement_key,
         case when pe.kind = 'switch' then coalesce(pe.switch_value::text, 'null')
              when pe.unlimited then 'unlimited'
              else coalesce(pe.limit_value::text, 'null') end as v
    from public.plan_entitlements pe
),
-- Every (plan, entitlement) pair whose scope fits the plan's audience.
fit as (
  select p.id as plan_id, e.key
    from public.plans p
   cross join public.entitlements e
   where p.audience = 'both' or e.scope = 'both' or e.scope = p.audience
),
allfn as (
  select pn.nspname::text || '.' || pp.proname::text || '(' || oidvectortypes(pp.proargtypes) || ')' as sig,
         pn.nspname,
         pp.proname::text as proname,
         has_function_privilege('anon', pp.oid, 'EXECUTE') as anon_can,
         exists (select 1 from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = pp.oid and d.deptype = 'e') as from_ext
    from pg_proc pp
    join pg_namespace pn on pn.oid = pp.pronamespace
   where pn.nspname in ('public', 'private')
),
checks(sec, item, expected, actual) as (
  -- 1. The 3 tables exist, RLS is on, postgres owns them.
  select 1, ('table public.' || tbc.name || ': exists, RLS, owner')::text,
         'exists rls=true owner=postgres'::text,
         case when tbc.oid is null then 'missing'
              else (select format('exists rls=%s owner=%s', c.relrowsecurity::text, pg_get_userbyid(c.relowner))
                      from pg_class c where c.oid = tbc.oid) end
    from tbc

  union all
  -- 2. Columns: name:type:nullable:default.
  select 2, 'public.plans columns (name:type:nullable:default)',
         'id:text:not null:-, name:text:not null:-, description:text:null:-, audience:text:not null:-, '
         || 'is_public:boolean:not null:true, is_active:boolean:not null:true, sort_order:integer:not null:-, '
         || 'created_at:timestamp with time zone:not null:now(), updated_at:timestamp with time zone:not null:now()',
         coalesce((select col.cols from col where col.tbl = 'plans'), 'missing')

  union all
  select 2, 'public.entitlements columns (name:type:nullable:default)',
         'key:text:not null:-, kind:text:not null:-, unit:text:null:-, scope:text:not null:-, '
         || 'description:text:not null:-, created_at:timestamp with time zone:not null:now()',
         coalesce((select col.cols from col where col.tbl = 'entitlements'), 'missing')

  union all
  select 2, 'public.plan_entitlements columns (name:type:nullable:default)',
         'plan_id:text:not null:-, entitlement_key:text:not null:-, kind:text:not null:-, '
         || 'limit_value:integer:null:-, unlimited:boolean:not null:false, switch_value:boolean:null:-, '
         || 'updated_at:timestamp with time zone:not null:now()',
         coalesce((select col.cols from col where col.tbl = 'plan_entitlements'), 'missing')

  union all
  -- 3. Constraints and indexes.
  select 3, 'public.plans constraints (c = check, p = primary key)',
         'plans_audience_check(c),plans_description_check(c),plans_id_check(c),plans_name_check(c),plans_pkey(p)',
         coalesce((select string_agg(con.conname || '(' || con.contype || ')', ',' order by con.conname collate "C")
                     from con where con.tbl = 'plans'), 'none')

  union all
  select 3, 'public.entitlements constraints (c = check, p = primary key, u = unique)',
         'entitlements_description_check(c),entitlements_key_check(c),entitlements_key_kind_key(u),'
         || 'entitlements_kind_check(c),entitlements_pkey(p),entitlements_scope_check(c),entitlements_unit_check(c)',
         coalesce((select string_agg(con.conname || '(' || con.contype || ')', ',' order by con.conname collate "C")
                     from con where con.tbl = 'entitlements'), 'none')

  union all
  select 3, 'public.plan_entitlements constraints (c = check, p = primary key, f = foreign key)',
         'plan_entitlements_entitlement_fkey(f),plan_entitlements_limit_value_check(c),plan_entitlements_pkey(p),'
         || 'plan_entitlements_plan_fkey(f),plan_entitlements_value_check(c)',
         coalesce((select string_agg(con.conname || '(' || con.contype || ')', ',' order by con.conname collate "C")
                     from con where con.tbl = 'plan_entitlements'), 'none')

  union all
  select 3, 'primary keys',
         'entitlements PRIMARY KEY (key) | plan_entitlements PRIMARY KEY (plan_id, entitlement_key) | plans PRIMARY KEY (id)',
         coalesce((select string_agg(con.tbl || ' ' || con.def, ' | ' order by con.tbl collate "C")
                     from con where con.contype = 'p'), 'none')

  union all
  select 3, 'unique (key, kind) on public.entitlements (target of the kind foreign key)',
         'entitlements UNIQUE (key, kind)',
         coalesce((select string_agg(con.tbl || ' ' || con.def, ' | ' order by con.conname collate "C")
                     from con where con.contype = 'u'), 'none')

  union all
  select 3, 'foreign key plan_entitlements_plan_fkey',
         '(plan_id) -> public.plans(id) on update restrict on delete restrict',
         coalesce((select fk.target from fk where fk.conname = 'plan_entitlements_plan_fkey'), 'missing')

  union all
  select 3, 'foreign key plan_entitlements_entitlement_fkey (the kind always matches)',
         '(entitlement_key,kind) -> public.entitlements(key,kind) on update restrict on delete restrict',
         coalesce((select fk.target from fk where fk.conname = 'plan_entitlements_entitlement_fkey'), 'missing')

  union all
  select 3, 'plans_id_check: lower-case id of 2 to 32 characters', 'true',
         coalesce((select (position('^[a-z][a-z0-9_]{1,31}$' in con.def) > 0)::text
                     from con where con.conname = 'plans_id_check'), 'missing')

  union all
  select 3, 'plans_audience_check: personal, organization or both', 'true',
         coalesce((select (con.def like '%''personal''%' and con.def like '%''organization''%'
                       and con.def like '%''both''%')::text
                     from con where con.conname = 'plans_audience_check'), 'missing')

  union all
  select 3, 'entitlements_key_check: dotted lower-case key of at most 64 characters', 'true',
         coalesce((select (position('^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' in con.def) > 0
                       and con.def like '%char_length(key) <= 64%')::text
                     from con where con.conname = 'entitlements_key_check'), 'missing')

  union all
  select 3, 'entitlements_unit_check: a limit has count/bytes/days, a switch has no unit', 'true',
         coalesce((select (con.def like '%unit IS NOT NULL%' and con.def like '%unit IS NULL%'
                       and con.def like '%''count''%' and con.def like '%''bytes''%' and con.def like '%''days''%')::text
                     from con where con.conname = 'entitlements_unit_check'), 'missing')

  union all
  select 3, 'plan_entitlements_value_check: limit = number XOR unlimited; switch = true/false only', 'true',
         coalesce((select (con.def like '%(limit_value IS NOT NULL) <> unlimited%'
                       and con.def like '%NOT unlimited%'
                       and con.def like '%switch_value IS NULL%'
                       and con.def like '%switch_value IS NOT NULL%'
                       and con.def like '%limit_value IS NULL%')::text
                     from con where con.conname = 'plan_entitlements_value_check'), 'missing')

  union all
  select 3, 'plan_entitlements_limit_value_check: a number is 0 or more', 'true',
         coalesce((select (con.def like '%limit_value >= 0%')::text
                     from con where con.conname = 'plan_entitlements_limit_value_check'), 'missing')

  union all
  select 3, 'indexes on the 3 tables (besides the primary keys)',
         'entitlements.entitlements_key_kind_key(unique),plan_entitlements.plan_entitlements_entitlement_idx',
         coalesce((select string_agg(tc.relname::text || '.' || ic.relname::text
                                     || case when ix.indisunique then '(unique)' else '' end,
                                     ',' order by tc.relname::text collate "C", ic.relname::text collate "C")
                     from pg_index ix
                     join pg_class ic on ic.oid = ix.indexrelid
                     join pg_class tc on tc.oid = ix.indrelid
                    where ix.indrelid in (select tbc.oid from tbc) and not ix.indisprimary), 'none')

  union all
  -- 4. anon and PUBLIC: nothing at all.
  select 4, 'anon privileges on the 3 tables',
         'plans=none entitlements=none plan_entitlements=none',
         format('plans=%s entitlements=%s plan_entitlements=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.plans', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.entitlements', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.plan_entitlements', ap.p)), 'none'))

  union all
  select 4, 'anon has no column-level privilege on the 3 tables', 'select=false insert=false update=false',
         format('select=%s insert=%s update=%s',
                (has_any_column_privilege('anon', 'public.plans', 'SELECT')
                 or has_any_column_privilege('anon', 'public.entitlements', 'SELECT')
                 or has_any_column_privilege('anon', 'public.plan_entitlements', 'SELECT'))::text,
                (has_any_column_privilege('anon', 'public.plans', 'INSERT')
                 or has_any_column_privilege('anon', 'public.entitlements', 'INSERT')
                 or has_any_column_privilege('anon', 'public.plan_entitlements', 'INSERT'))::text,
                (has_any_column_privilege('anon', 'public.plans', 'UPDATE')
                 or has_any_column_privilege('anon', 'public.entitlements', 'UPDATE')
                 or has_any_column_privilege('anon', 'public.plan_entitlements', 'UPDATE'))::text)

  union all
  select 4, 'PUBLIC privileges on the 3 tables',
         'plans=none entitlements=none plan_entitlements=none',
         format('plans=%s entitlements=%s plan_entitlements=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('public', 'public.plans', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('public', 'public.entitlements', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('public', 'public.plan_entitlements', ap.p)), 'none'))

  union all
  -- 5. authenticated: SELECT only.
  select 5, 'authenticated privileges on the 3 tables',
         'plans=SELECT entitlements=SELECT plan_entitlements=SELECT',
         format('plans=%s entitlements=%s plan_entitlements=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.plans', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.entitlements', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.plan_entitlements', ap.p)), 'none'))

  union all
  select 5, 'authenticated has no column-level write on the 3 tables', 'insert=false update=false',
         format('insert=%s update=%s',
                (has_any_column_privilege('authenticated', 'public.plans', 'INSERT')
                 or has_any_column_privilege('authenticated', 'public.entitlements', 'INSERT')
                 or has_any_column_privilege('authenticated', 'public.plan_entitlements', 'INSERT'))::text,
                (has_any_column_privilege('authenticated', 'public.plans', 'UPDATE')
                 or has_any_column_privilege('authenticated', 'public.entitlements', 'UPDATE')
                 or has_any_column_privilege('authenticated', 'public.plan_entitlements', 'UPDATE'))::text)

  union all
  -- 6. service_role: read and write rows, nothing more.
  select 6, 'service_role privileges on the 3 tables (no TRUNCATE, REFERENCES, TRIGGER)',
         'plans=DELETE,INSERT,SELECT,UPDATE entitlements=DELETE,INSERT,SELECT,UPDATE plan_entitlements=DELETE,INSERT,SELECT,UPDATE',
         format('plans=%s entitlements=%s plan_entitlements=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('service_role', 'public.plans', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('service_role', 'public.entitlements', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('service_role', 'public.plan_entitlements', ap.p)), 'none'))

  union all
  -- 7. Policies: exactly one SELECT policy per table, for authenticated.
  select 7, 'policies on the 3 tables (table: name [cmd] roles)',
         'entitlements: Signed-in users can view entitlements [SELECT] authenticated | '
         || 'plan_entitlements: Signed-in users can view entitlements of public plans [SELECT] authenticated | '
         || 'plans: Signed-in users can view public plans [SELECT] authenticated',
         coalesce((select string_agg(format('%s: %s [%s] %s', pol.tbl, pol.policyname, pol.cmd, array_to_string(pol.roles, ',')),
                                     ' | ' order by pol.tbl collate "C", pol.policyname collate "C")
                     from pol), 'none')

  union all
  select 7, 'plans policy: only public plans (using is_public)', 'is_public',
         coalesce((select pol.qual from pol where pol.policyname = 'Signed-in users can view public plans'), 'missing')

  union all
  select 7, 'entitlements policy: every entitlement (using true)', 'true',
         coalesce((select pol.qual from pol where pol.policyname = 'Signed-in users can view entitlements'), 'missing')

  union all
  select 7, 'plan_entitlements policy: only rows of public plans', 'true',
         coalesce((select (pol.qual like '%EXISTS%'
                       and pol.qual like '%p.id = plan_entitlements.plan_id%'
                       and pol.qual like '%p.is_public%')::text
                     from pol where pol.policyname = 'Signed-in users can view entitlements of public plans'), 'missing')

  union all
  select 7, 'policies that are not SELECT, or have a WITH CHECK', '0',
         (select count(*)::text from pol where pol.cmd <> 'SELECT' or pol.with_check <> '')

  union all
  -- 8. The 4 new functions, their owner and the 2 triggers.
  select 8, ('function ' || fc.sig)::text,
         format('definer=false %s search_path=search_path="" anon=false public=false authenticated=false',
                fc.want_volatility)::text,
         case when fc.oid is null then 'missing'
              else format('definer=%s %s search_path=%s anon=%s public=%s authenticated=%s',
                          pp.prosecdef::text,
                          case pp.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                          coalesce(array_to_string(pp.proconfig, ','), 'unset'),
                          has_function_privilege('anon', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('public', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', fc.oid, 'EXECUTE')::text)
         end
    from fc left join pg_proc pp on pp.oid = fc.oid

  union all
  select 8, 'owner of the 4 new functions', 'postgres,postgres,postgres,postgres',
         (select string_agg(coalesce(pg_get_userbyid(pp.proowner)::text, 'missing'), ',' order by fc.sig collate "C")
            from fc left join pg_proc pp on pp.oid = fc.oid)

  union all
  -- tgtype 19 = BEFORE UPDATE, FOR EACH ROW. enabled O = on.
  select 8, 'triggers on the 3 tables',
         'public.plan_entitlements plan_entitlements_set_updated_at type=19 enabled=O -> private.plan_entitlements_set_updated_at | '
         || 'public.plans plans_set_updated_at type=19 enabled=O -> private.plans_set_updated_at',
         coalesce((select string_agg(format('%s.%s %s type=%s enabled=%s -> %s.%s',
                                            tn.nspname, tc.relname, tr.tgname, tr.tgtype, tr.tgenabled,
                                            fns.nspname, fp.proname),
                                     ' | ' order by tc.relname::text collate "C", tr.tgname::text collate "C")
                     from pg_trigger tr
                     join pg_class tc on tc.oid = tr.tgrelid
                     join pg_namespace tn on tn.oid = tc.relnamespace
                     join pg_proc fp on fp.oid = tr.tgfoid
                     join pg_namespace fns on fns.oid = fp.pronamespace
                    where tr.tgrelid in (select tbc.oid from tbc) and not tr.tgisinternal), 'none')

  union all
  -- 9. The catalogue: plans, entitlements and every value (decisions D1, D2, D3, D4).
  select 9, 'plans (id:audience:public:active:sort, by sort order)',
         'free:both:public=true:active=true:sort=10, basic:personal:public=false:active=true:sort=20, '
         || 'pro:personal:public=true:active=true:sort=30, team:organization:public=true:active=true:sort=40, '
         || 'enterprise:both:public=true:active=true:sort=50',
         coalesce((select string_agg(format('%s:%s:public=%s:active=%s:sort=%s', p.id, p.audience,
                                            p.is_public::text, p.is_active::text, p.sort_order),
                                     ', ' order by p.sort_order, p.id collate "C")
                     from public.plans p), 'none')

  union all
  select 9, 'plan names', 'free=Free, basic=Basic, pro=Pro, team=Team, enterprise=Enterprise',
         coalesce((select string_agg(p.id || '=' || p.name, ', ' order by p.sort_order, p.id collate "C")
                     from public.plans p), 'none')

  union all
  select 9, 'entitlements (key:kind:unit:scope)',
         'api.access:switch:-:both, calculators.basic:switch:-:both, calculators.pro:switch:-:both, '
         || 'org.seats:limit:count:organization, share.created_per_day:limit:count:personal, '
         || 'share.enabled:switch:-:both, share.links_per_deal:limit:count:both, share.max_days:limit:days:both, '
         || 'share.open_org:limit:count:organization, share.open_personal:limit:count:personal, '
         || 'vault.deal_bytes:limit:bytes:both, vault.org_deals:limit:count:organization, '
         || 'vault.personal_deals:limit:count:personal',
         coalesce((select string_agg(format('%s:%s:%s:%s', e.key, e.kind, coalesce(e.unit, '-'), e.scope),
                                     ', ' order by e.key collate "C")
                     from public.entitlements e), 'none')

  union all
  select 9, 'values of plan free (today''s values exactly)',
         'api.access=false, calculators.basic=false, calculators.pro=false, org.seats=unlimited, '
         || 'share.created_per_day=100, share.enabled=true, share.links_per_deal=5, share.max_days=30, '
         || 'share.open_org=200, share.open_personal=50, vault.deal_bytes=262144, vault.org_deals=2000, '
         || 'vault.personal_deals=500',
         coalesce((select string_agg(pv.entitlement_key || '=' || pv.v, ', ' order by pv.entitlement_key collate "C")
                     from pv where pv.plan_id = 'free'), 'none')

  union all
  select 9, 'values of plan basic',
         'api.access=false, calculators.basic=true, calculators.pro=false, share.created_per_day=100, '
         || 'share.enabled=true, share.links_per_deal=5, share.max_days=30, share.open_personal=50, '
         || 'vault.deal_bytes=262144, vault.personal_deals=500',
         coalesce((select string_agg(pv.entitlement_key || '=' || pv.v, ', ' order by pv.entitlement_key collate "C")
                     from pv where pv.plan_id = 'basic'), 'none')

  union all
  select 9, 'values of plan pro',
         'api.access=true, calculators.basic=true, calculators.pro=true, share.created_per_day=200, '
         || 'share.enabled=true, share.links_per_deal=10, share.max_days=30, share.open_personal=200, '
         || 'vault.deal_bytes=262144, vault.personal_deals=5000',
         coalesce((select string_agg(pv.entitlement_key || '=' || pv.v, ', ' order by pv.entitlement_key collate "C")
                     from pv where pv.plan_id = 'pro'), 'none')

  union all
  select 9, 'values of plan team',
         'api.access=true, calculators.basic=true, calculators.pro=true, org.seats=10, '
         || 'share.enabled=true, share.links_per_deal=10, share.max_days=30, share.open_org=1000, '
         || 'vault.deal_bytes=262144, vault.org_deals=10000',
         coalesce((select string_agg(pv.entitlement_key || '=' || pv.v, ', ' order by pv.entitlement_key collate "C")
                     from pv where pv.plan_id = 'team'), 'none')

  union all
  select 9, 'values of plan enterprise',
         'api.access=true, calculators.basic=true, calculators.pro=true, org.seats=unlimited, '
         || 'share.created_per_day=1000, share.enabled=true, share.links_per_deal=unlimited, share.max_days=30, '
         || 'share.open_org=unlimited, share.open_personal=unlimited, vault.deal_bytes=262144, '
         || 'vault.org_deals=unlimited, vault.personal_deals=unlimited',
         coalesce((select string_agg(pv.entitlement_key || '=' || pv.v, ', ' order by pv.entitlement_key collate "C")
                     from pv where pv.plan_id = 'enterprise'), 'none')

  union all
  -- 10. Completeness: every plan has exactly the entitlements its audience fits.
  select 10, 'rows in public.plan_entitlements', '56',
         (select count(*)::text from public.plan_entitlements)

  union all
  select 10, 'missing values (plan:key whose scope fits the plan but has no row)', '(none)',
         coalesce((select string_agg(fit.plan_id || ':' || fit.key, ', ' order by fit.plan_id collate "C", fit.key collate "C")
                     from fit
                    where not exists (select 1 from public.plan_entitlements pe
                                       where pe.plan_id = fit.plan_id and pe.entitlement_key = fit.key)), '(none)')

  union all
  select 10, 'values outside the plan''s audience (plan:key)', '(none)',
         coalesce((select string_agg(pe.plan_id || ':' || pe.entitlement_key, ', '
                                     order by pe.plan_id collate "C", pe.entitlement_key collate "C")
                     from public.plan_entitlements pe
                    where not exists (select 1 from fit
                                       where fit.plan_id = pe.plan_id and fit.key = pe.entitlement_key)), '(none)')

  union all
  select 10, 'values whose kind differs from their entitlement', '(none)',
         coalesce((select string_agg(pe.plan_id || ':' || pe.entitlement_key, ', '
                                     order by pe.plan_id collate "C", pe.entitlement_key collate "C")
                     from public.plan_entitlements pe
                     join public.entitlements e on e.key = pe.entitlement_key
                    where e.kind <> pe.kind), '(none)')

  union all
  -- 11. Free is today's values: the same answers as the two limit functions, which are unchanged.
  select 11, 'private.vault_limits still returns (personal / organization / bytes)', '500/2000/262144',
         (select concat_ws('/', x.vl_user_deals, x.vl_org_deals, x.vl_deal_bytes)
            from private.vault_limits(null, null) x)

  union all
  select 11, 'free plan Vault values = private.vault_limits',
         (select concat_ws('/', x.vl_user_deals, x.vl_org_deals, x.vl_deal_bytes)
            from private.vault_limits(null, null) x),
         concat_ws('/', coalesce(private.plan_limit('free', 'vault.personal_deals')::text, 'unlimited'),
                        coalesce(private.plan_limit('free', 'vault.org_deals')::text, 'unlimited'),
                        coalesce(private.plan_limit('free', 'vault.deal_bytes')::text, 'unlimited'))

  union all
  select 11, 'private.share_limits still returns (on/per deal/per person/per organization/per day/default days/max days/choices)',
         'true/5/50/200/100/7/30/{1,7,30}',
         (select concat_ws('/', x.sl_enabled::text, x.sl_links_per_deal, x.sl_open_per_user, x.sl_open_per_org,
                           x.sl_created_per_day, x.sl_default_days, x.sl_max_days, x.sl_day_choices::text)
            from private.share_limits(null, null) x)

  union all
  select 11, 'free plan sharing values = private.share_limits (on/per deal/per person/per organization/per day/max days)',
         (select concat_ws('/', x.sl_enabled::text, x.sl_links_per_deal, x.sl_open_per_user, x.sl_open_per_org,
                           x.sl_created_per_day, x.sl_max_days)
            from private.share_limits(null, null) x),
         concat_ws('/', private.plan_switch('free', 'share.enabled')::text,
                        coalesce(private.plan_limit('free', 'share.links_per_deal')::text, 'unlimited'),
                        coalesce(private.plan_limit('free', 'share.open_personal')::text, 'unlimited'),
                        coalesce(private.plan_limit('free', 'share.open_org')::text, 'unlimited'),
                        coalesce(private.plan_limit('free', 'share.created_per_day')::text, 'unlimited'),
                        coalesce(private.plan_limit('free', 'share.max_days')::text, 'unlimited'))

  union all
  -- 12. Seats: Free is unlimited, like an organization with no seat_limit today.
  select 12, 'free plan org.seats (private.plan_limit gives NULL = unlimited)', 'unlimited',
         coalesce(private.plan_limit('free', 'org.seats')::text, 'unlimited')

  union all
  select 12, 'public.organizations.seat_limit column and check unchanged', 'integer:null check=true',
         coalesce((select format('%s:%s check=%s', format_type(pa.atttypid, pa.atttypmod),
                                 case when pa.attnotnull then 'not null' else 'null' end,
                                 coalesce((select (pg_get_constraintdef(pc.oid) like '%seat_limit IS NULL%'
                                               and pg_get_constraintdef(pc.oid) like '%seat_limit >= 1%'
                                               and pg_get_constraintdef(pc.oid) like '%seat_limit <= 1000%')::text
                                             from pg_constraint pc
                                            where pc.conrelid = 'public.organizations'::regclass
                                              and pc.conname = 'organizations_seat_limit_check'), 'missing'))
                     from pg_attribute pa
                    where pa.attrelid = 'public.organizations'::regclass and pa.attname = 'seat_limit'
                      and not pa.attisdropped), 'missing')

  union all
  -- 13. Unchanged: the 52 protected functions, profiles and licenses.
  select 13, 'protected functions (Phases 108-118) that are missing', '(none)',
         coalesce((select string_agg(protc.sig, ', ' order by protc.sig collate "C")
                     from protc where protc.oid is null), '(none)')

  union all
  select 13, 'protected functions whose body is not the repo''s latest text', '(none)',
         coalesce((select string_agg(protc.sig, ', ' order by protc.sig collate "C")
                     from protc join pg_proc pp on pp.oid = protc.oid
                    where md5(replace(pp.prosrc, E'\r', '')) <> protc.want_md5), '(none)')

  union all
  select 13, 'protected functions checked', '52',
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
  -- 14. What anon can reach: exactly what it could after Phase 118.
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
  -- 15. Nothing new in public; the new functions live in private only.
  select 15, 'Phase 119 function names in schema public', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where a.nspname = 'public'
                      and a.proname in ('plan_limit', 'plan_switch', 'plans_set_updated_at',
                                        'plan_entitlements_set_updated_at')), '(none)')

  union all
  -- Since Phase 120 this pattern also matches private.plan_provider_prices_set_updated_at()
  -- (the updated_at trigger of public.plan_provider_prices, added by Phase 120), so it is
  -- expected here too. The 4 Phase 119 functions are unchanged.
  select 15, 'functions in schema private whose name starts with plan (the 4 of Phase 119 and 1 of Phase 120)',
         'private.plan_entitlements_set_updated_at(), private.plan_limit(text, text), '
         || 'private.plan_provider_prices_set_updated_at(), '
         || 'private.plan_switch(text, text), private.plans_set_updated_at()',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'private' and a.proname like 'plan%'), '(none)')
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  select 15, 'schema private not exposed through the API', 'not exposed', s.v,
         s.v not like '%private%'
    from (select coalesce((select string_agg(c, '; ')
                             from pg_roles r, unnest(r.rolconfig) c
                            where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                          'not set here: check Settings > API > Exposed schemas') as v) s
  union all
  -- Information only (always ok): compare by eye with BEFORE.sql.
  select 12, 'info: organizations.seat_limit (must equal BEFORE.sql row 11)', 'info',
         (select format('%s with a limit, md5=%s',
                        count(*) filter (where o.seat_limit is not null),
                        md5(coalesce(string_agg(o.id::text || ':' || coalesce(o.seat_limit::text, 'null'), ','
                                                order by o.id::text collate "C"), '')))
            from public.organizations o),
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
  select 15, 'info: public.handle_new_user_profile() (old sign-up function, not touched)', 'info',
         case when to_regprocedure('public.handle_new_user_profile()') is null then 'missing' else 'exists' end,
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
