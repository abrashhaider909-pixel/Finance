-- Phase 122 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- The LAST row is the summary: expect "51 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "relation public.api_keys does not exist" or "function ... does not
-- exist", RUN_1_migration.sql (or an earlier phase) has not been run.
-- The behaviour tests (who may create, MFA, caps, revoke, plan lost, account deleted)
-- are in RUN_2_proof.sql.
--
-- Booleans are always printed as the words true / false and functions always with their
-- schema, so expected and actual are written the same way.
--
-- Rows that can be "not ok" for a reason that is NOT a bug in this migration:
--   * 9 "api.access in each plan": if an admin has changed the Phase 119 catalogue.
--   * 6 "MUST NOT CHANGE ... body is not the repo's text": if phase122/BEFORE.sql row 14
--     already showed the same names, the drift was there before Phase 122.
-- Rows marked "info" are always ok: compare them by eye with phase122/BEFORE.sql
-- (rows 10, 12, 94, 95 and 96 must be the SAME value).

with
-- The 3 new functions: what each must look like. want_md5 = md5 of the body text in
-- the Phase 122 migration (line endings ignored).
fc(sig, want, want_md5) as (
  values
    ('private.api_key_error(text)',
     'args=p_key text result=void lang=plpgsql definer=false volatile path=search_path="" '
     || 'anon=false public=false authenticated=false owner=postgres body=repo',
     '9fe1d3990fc5e2ee9bb232974337d31d'),
    ('public.create_api_key(text,integer)',
     'args=p_name text, p_days integer DEFAULT NULL::integer '
     || 'result=TABLE(key_id uuid, api_key text, prefix text, key_expires_at timestamp with time zone) '
     || 'lang=plpgsql definer=true volatile path=search_path="" '
     || 'anon=false public=false authenticated=true owner=postgres body=repo',
     'fa414a15c3f3d7cc217874397c015dde'),
    ('public.revoke_api_key(uuid)',
     'args=p_key_id uuid result=void lang=plpgsql definer=true volatile path=search_path="" '
     || 'anon=false public=false authenticated=true owner=postgres body=repo',
     '88f3b115563e40d9a994ac01539dca9d')
),
fcc as (
  select fc.*, to_regprocedure(fc.sig) as oid from fc
),
-- MUST NOT CHANGE: all 63 functions of Phases 108-121, with the md5 of their LATEST body
-- text in supabase/migrations. Same list as phase122/BEFORE.sql row 14.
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
    ('private.plan_provider_prices_set_updated_at()',               '1c4318bee4240d4113d86fad7eb15623')
),
protc as (
  select prot.*, to_regprocedure(prot.sig) as oid from prot
),
-- ===== The same fingerprint pieces as phase122/BEFORE.sql (rows 94, 95, 96) =====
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
p121(sig) as (
  values ('private.org_seat_limit(uuid)'), ('private.vault_limits(uuid,uuid)'),
         ('public.import_vault_deals(jsonb)'), ('private.share_limits(uuid,uuid)')
),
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
         (select string_agg(fdd.sig || ' ' || fdd.detail, ' | ' order by fdd.sig) from fdd where fdd.is_121) as p_121
),
-- ===== The new table =====
ak as (
  select to_regclass('public.api_keys') as oid
),
-- Columns: name:type:nullable:default.
col as (
  select string_agg(format('%s:%s:%s:%s', pa.attname::text, format_type(pa.atttypid, pa.atttypmod),
                           case when pa.attnotnull then 'not null' else 'null' end,
                           coalesce(pg_get_expr(ad.adbin, ad.adrelid), '-')),
                    ', ' order by pa.attnum) as cols
    from ak
    join pg_attribute pa on pa.attrelid = ak.oid and pa.attnum > 0 and not pa.attisdropped
    left join pg_attrdef ad on ad.adrelid = ak.oid and ad.adnum = pa.attnum
),
-- Constraints (NOT NULL constraints of newer Postgres left out).
con as (
  select pc.conname::text as conname, pc.contype::text as contype, pg_get_constraintdef(pc.oid) as def
    from pg_constraint pc, ak
   where pc.conrelid = ak.oid and pc.contype in ('c', 'p', 'u', 'f')
),
-- Foreign keys, written from the catalog (not search_path dependent).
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
    join ak on pc.conrelid = ak.oid
    join pg_class rc on rc.oid = pc.confrelid
    join pg_namespace rn on rn.oid = rc.relnamespace
   where pc.contype = 'f'
),
-- Indexes (besides the primary key).
idx as (
  select ic.relname::text as iname, ix.indisunique as uniq,
         (select string_agg(a.attname::text, ',' order by k.ord)
            from unnest(ix.indkey::int2[]) with ordinality as k(attnum, ord)
            join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.attnum) as cols
    from pg_index ix
    join ak on ix.indrelid = ak.oid
    join pg_class ic on ic.oid = ix.indexrelid
   where not ix.indisprimary
),
pol as (
  select pl.policyname::text as policyname, pl.cmd::text as cmd, pl.roles,
         coalesce(pl.qual, '') as qual, coalesce(pl.with_check, '') as with_check
    from pg_policies pl
   where pl.schemaname = 'public' and pl.tablename = 'api_keys'
),
-- The columns the browser may read.
akcol as (
  select pa.attnum, pa.attname::text as attname,
         has_column_privilege('authenticated', ak.oid, pa.attname::text, 'SELECT') as auth_select
    from ak
    join pg_attribute pa on pa.attrelid = ak.oid and pa.attnum > 0 and not pa.attisdropped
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
  -- 1. The table: exists, RLS on, owned by postgres; columns, constraints, indexes.
  select 1, 'table public.api_keys: exists, RLS, owner'::text, 'exists rls=true owner=postgres'::text,
         coalesce((select format('exists rls=%s owner=%s', c.relrowsecurity::text, pg_get_userbyid(c.relowner)::text)
                     from pg_class c, ak where c.oid = ak.oid), 'missing')

  union all
  select 1, 'public.api_keys columns (name:type:nullable:default)',
         'id:uuid:not null:gen_random_uuid(), user_id:uuid:not null:-, name:text:not null:-, '
         || 'key_prefix:text:not null:-, key_hash:bytea:not null:-, '
         || 'created_at:timestamp with time zone:not null:now(), expires_at:timestamp with time zone:not null:-, '
         || 'revoked_at:timestamp with time zone:null:-, last_used_at:timestamp with time zone:null:-',
         coalesce((select col.cols from col), 'missing')

  union all
  select 1, 'public.api_keys constraints (c = check, f = foreign key, p = primary key, u = unique)',
         'api_keys_expiry_check(c),api_keys_key_hash_check(c),api_keys_key_hash_key(u),api_keys_key_prefix_check(c),'
         || 'api_keys_last_used_check(c),api_keys_name_check(c),api_keys_pkey(p),api_keys_revoked_check(c),'
         || 'api_keys_user_fkey(f)',
         coalesce((select string_agg(con.conname || '(' || con.contype || ')', ',' order by con.conname collate "C")
                     from con), 'none')

  union all
  select 1, 'foreign key api_keys_user_fkey (deleting the account deletes its keys, D13)',
         '(user_id) -> auth.users(id) on update restrict on delete cascade',
         coalesce((select string_agg(fk.target, ' | ') from fk where fk.conname = 'api_keys_user_fkey'), 'missing')

  union all
  select 1, 'foreign keys on public.api_keys (count)', '1', (select count(*)::text from fk)

  union all
  select 1, 'checks hold the rules: prefix nfk_ + 8 hex / hash 32 bytes / at most 366 days / trimmed name of 1 to 100',
         'true/true/true/true',
         coalesce((select string_agg(x.v, '/' order by x.o)
                     from (select 1 as o, coalesce(bool_or(con.def like '%^nfk_[0-9a-f]{8}$%'), false)::text as v
                             from con where con.conname = 'api_keys_key_prefix_check'
                           union all
                           select 2, coalesce(bool_or(con.def like '%octet_length(key_hash) = 32%'), false)::text
                             from con where con.conname = 'api_keys_key_hash_check'
                           union all
                           select 3, coalesce(bool_or(con.def like '%expires_at > created_at%'
                                                      and con.def like '%366 days%'), false)::text
                             from con where con.conname = 'api_keys_expiry_check'
                           union all
                           select 4, coalesce(bool_or(con.def like '%btrim(name)%' and con.def like '%>= 1%'
                                                      and con.def like '%<= 100%'), false)::text
                             from con where con.conname = 'api_keys_name_check') x), 'missing')

  union all
  select 1, 'indexes on public.api_keys (besides the primary key)',
         'api_keys_key_hash_key(key_hash) unique, api_keys_user_idx(user_id,created_at)',
         coalesce((select string_agg(idx.iname || '(' || idx.cols || ')' || case when idx.uniq then ' unique' else '' end,
                                     ', ' order by idx.iname collate "C")
                     from idx), 'none')

  union all
  select 1, 'triggers on public.api_keys', 'none',
         coalesce((select string_agg(tr.tgname::text, ', ' order by tr.tgname::text collate "C")
                     from pg_trigger tr, ak where tr.tgrelid = ak.oid and not tr.tgisinternal), 'none')

  union all
  -- 2. Who may read and write the table.
  select 2, 'anon / PUBLIC privileges on public.api_keys (table level)', 'anon=none public=none',
         format('anon=%s public=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, ak
                           where has_table_privilege('anon', ak.oid, ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, ak
                           where has_table_privilege('public', ak.oid, ap.p)), 'none'))

  union all
  select 2, 'anon has no column-level privilege on public.api_keys', 'select=false insert=false update=false',
         coalesce((select format('select=%s insert=%s update=%s',
                                 has_any_column_privilege('anon', ak.oid, 'SELECT')::text,
                                 has_any_column_privilege('anon', ak.oid, 'INSERT')::text,
                                 has_any_column_privilege('anon', ak.oid, 'UPDATE')::text) from ak), 'missing')

  union all
  select 2, 'authenticated table-level privileges on public.api_keys (column grants only)', 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, ak
                    where has_table_privilege('authenticated', ak.oid, ap.p)), 'none')

  union all
  select 2, 'public.api_keys columns authenticated may SELECT (D5)',
         'id,user_id,name,key_prefix,created_at,expires_at,revoked_at,last_used_at',
         coalesce((select string_agg(akcol.attname, ',' order by akcol.attnum) from akcol where akcol.auth_select), 'none')

  union all
  select 2, 'public.api_keys columns authenticated may NOT select', 'key_hash',
         coalesce((select string_agg(akcol.attname, ',' order by akcol.attnum) from akcol where not akcol.auth_select), 'none')

  union all
  select 2, 'authenticated has no column-level write on public.api_keys', 'insert=false update=false',
         coalesce((select format('insert=%s update=%s',
                                 has_any_column_privilege('authenticated', ak.oid, 'INSERT')::text,
                                 has_any_column_privilege('authenticated', ak.oid, 'UPDATE')::text) from ak), 'missing')

  union all
  select 2, 'service_role privileges on public.api_keys', 'DELETE,INSERT,SELECT,UPDATE',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, ak
                    where has_table_privilege('service_role', ak.oid, ap.p)), 'none')

  union all
  -- 3. Policies: one SELECT policy, own rows, for authenticated.
  select 3, 'policies on public.api_keys (name [cmd] roles)',
         'People can view their own API keys [SELECT] authenticated',
         coalesce((select string_agg(format('%s [%s] %s', pol.policyname, pol.cmd, array_to_string(pol.roles::text[], ',')),
                                     ' | ' order by pol.policyname collate "C")
                     from pol), 'none')

  union all
  select 3, 'own-rows policy: user_id = (select auth.uid())', 'true',
         coalesce((select (pol.qual like '%user_id = %' and pol.qual like '%SELECT auth.uid()%')::text
                     from pol where pol.policyname = 'People can view their own API keys'), 'missing')

  union all
  select 3, 'policies that are not SELECT, or have a WITH CHECK', '0',
         (select count(*)::text from pol where pol.cmd <> 'SELECT' or pol.with_check <> '')

  union all
  -- 4. The 3 new functions.
  select 4, ('function ' || fcc.sig)::text, fcc.want::text,
         case when fcc.oid is null then 'missing'
              else format('args=%s result=%s lang=%s definer=%s %s path=%s anon=%s public=%s authenticated=%s owner=%s body=%s',
                          pg_get_function_arguments(fcc.oid),
                          pg_get_function_result(fcc.oid),
                          (select l.lanname::text from pg_language l where l.oid = pp.prolang),
                          pp.prosecdef::text,
                          case pp.provolatile::text when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                          coalesce(array_to_string(pp.proconfig, ','), 'unset'),
                          has_function_privilege('anon', fcc.oid, 'EXECUTE')::text,
                          has_function_privilege('public', fcc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', fcc.oid, 'EXECUTE')::text,
                          pg_get_userbyid(pp.proowner)::text,
                          case when md5(replace(pp.prosrc, E'\r', '')) = fcc.want_md5 then 'repo' else 'differs' end)
         end
    from fcc left join pg_proc pp on pp.oid = fcc.oid

  union all
  select 4, 'functions in ANY schema named create_api_key / revoke_api_key / api_key_error (no second version)',
         'private.api_key_error(text), public.create_api_key(text, integer), public.revoke_api_key(uuid)',
         coalesce((select string_agg(pn.nspname::text || '.' || pp.proname::text || '(' || oidvectortypes(pp.proargtypes) || ')',
                                     ', ' order by pn.nspname::text collate "C", pp.proname::text collate "C")
                     from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace
                    where pp.proname in ('create_api_key', 'revoke_api_key', 'api_key_error')), '(none)')

  union all
  select 4, 'functions in schema private whose name starts with plan (the 5 of Phases 119-120; Phase 122 adds none)',
         'private.plan_entitlements_set_updated_at(), private.plan_limit(text, text), '
         || 'private.plan_provider_prices_set_updated_at(), '
         || 'private.plan_switch(text, text), private.plans_set_updated_at()',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'private' and a.proname like 'plan%'), '(none)')

  union all
  select 4, 'functions whose body names public.api_keys (only the 2 app functions, besides Phase 123 public.check_api_key)',
         'public.create_api_key(text, integer), public.revoke_api_key(uuid)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where not a.from_ext and a.prosrc ~* '\mapi_keys\M'
                                    and a.sig <> 'public.check_api_key(text)'), '(none)')

  union all
  select 4, 'functions in public or private with SECURITY DEFINER and no search_path=""', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a join pg_proc pp on pp.oid = a.oid
                    where not a.from_ext and pp.prosecdef
                      and a.sig in ('public.create_api_key(text, integer)', 'public.revoke_api_key(uuid)')
                      and not coalesce('search_path=""' = any (pp.proconfig), false)), '(none)')

  union all
  -- 5. Who reads the plans now: the 3 limit functions and create_api_key, nothing else.
  select 5, 'functions (besides user_plan / org_plan, Phase 123 public.check_api_key and Phase 124 public.my_plan) whose body names a Phase 120 table or function',
         -- Since Phase 128 (updated in Phase 133) private.apply_billing_event is expected here too.
         'private.apply_billing_event(text, text, text, timestamp with time zone, text, uuid, text, text, timestamp with time zone, boolean), '
         || 'private.org_seat_limit(uuid), private.share_limits(uuid, uuid), private.vault_limits(uuid, uuid), '
         || 'public.create_api_key(text, integer)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('user_plan', 'org_plan')
                      and a.sig not in ('public.check_api_key(text)', 'public.my_plan()')
                      and a.prosrc ~* '\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M'), '(none)')

  union all
  select 5, 'functions (besides plan_limit / plan_switch, Phase 123 public.check_api_key and Phase 124 public.my_plan) whose body calls plan_limit / plan_switch',
         'private.org_seat_limit(uuid), private.share_limits(uuid, uuid), private.vault_limits(uuid, uuid), '
         || 'public.create_api_key(text, integer)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.proname not in ('plan_limit', 'plan_switch')
                      and a.sig not in ('public.check_api_key(text)', 'public.my_plan()')
                      and a.prosrc ~* '\m(plan_limit|plan_switch)\M'), '(none)')

  union all
  select 5, 'create_api_key reads the PERSON''s plan only (user_plan + api.access, never org_plan)', 'true',
         coalesce((select (a.prosrc like '%private.plan_switch(private.user_plan(v_uid), ''api.access'')%'
                           and a.prosrc not like '%org_plan%')::text
                     from allfn a where a.sig = 'public.create_api_key(text, integer)'), 'missing')

  union all
  select 5, 'revoke_api_key checks no plan and no MFA', 'true',
         coalesce((select (a.prosrc !~* '\m(plan_switch|user_plan|mfa_factors|aal)\M')::text
                     from allfn a where a.sig = 'public.revoke_api_key(uuid)'), 'missing')

  union all
  -- 6. MUST NOT CHANGE: all 63 functions of Phases 108-121.
  select 6, 'MUST NOT CHANGE: protected functions that are missing', '(none)',
         coalesce((select string_agg(protc.sig, ', ' order by protc.sig collate "C")
                     from protc where protc.oid is null), '(none)')

  union all
  select 6, 'MUST NOT CHANGE: protected functions whose body is not the repo''s text', '(none)',
         coalesce((select string_agg(protc.sig, ', ' order by protc.sig collate "C")
                     from protc join pg_proc pp on pp.oid = protc.oid
                    where md5(replace(pp.prosrc, E'\r', '')) <> protc.want_md5), '(none)')

  union all
  select 6, 'MUST NOT CHANGE: protected functions checked', '63',
         (select count(*)::text from protc where protc.oid is not null)

  union all
  select 6, 'private.hash_token (used for the key hash): sql, immutable, no definer, nobody but the owner may run it',
         'lang=sql immutable definer=false anon=false authenticated=false public=false',
         coalesce((select format('lang=%s %s definer=%s anon=%s authenticated=%s public=%s',
                                 (select l.lanname::text from pg_language l where l.oid = pp.prolang),
                                 case pp.provolatile::text when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                                 pp.prosecdef::text,
                                 has_function_privilege('anon', pp.oid, 'EXECUTE')::text,
                                 has_function_privilege('authenticated', pp.oid, 'EXECUTE')::text,
                                 has_function_privilege('public', pp.oid, 'EXECUTE')::text)
                     from pg_proc pp where pp.oid = to_regprocedure('private.hash_token(text)')), 'missing')

  union all
  select 6, 'private.hash_token(''abc'') = sha256 of the text (the key hash rule)', 'true',
         (private.hash_token('abc') = sha256(convert_to('abc', 'UTF8')))::text

  union all
  -- 7. What the browser can reach.
  select 7, 'functions in public that anon may execute (not from an extension)',
         'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), '
         || 'public.profiles_set_updated_at(), public.rls_auto_enable()',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'public' and a.anon_can and not a.from_ext), '(none)')

  union all
  select 7, 'functions in private that anon may execute', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'private' and a.anon_can), '(none)')

  union all
  select 7, 'schema private usage', 'anon=false authenticated=true',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  select 7, 'functions in public that authenticated may execute and that are new in Phase 122',
         'public.create_api_key(text, integer), public.revoke_api_key(uuid)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where a.nspname = 'public' and not a.from_ext
                      and has_function_privilege('authenticated', a.oid, 'EXECUTE')
                      and a.proname in ('create_api_key', 'revoke_api_key', 'api_key_error')), '(none)')

  union all
  -- 8. auth.users and triggers.
  select 8, 'triggers on auth.users whose function body names api_keys', '(none)',
         coalesce((select string_agg(tr.tgname::text, ', ' order by tr.tgname::text collate "C")
                     from pg_trigger tr join pg_proc fp on fp.oid = tr.tgfoid
                    where tr.tgrelid = to_regclass('auth.users') and not tr.tgisinternal
                      and fp.prosrc ~* '\mapi_keys\M'), '(none)')

  union all
  select 8, 'triggers anywhere that run a Phase 122 function', '(none)',
         coalesce((select string_agg(tc.relname::text || '.' || tr.tgname::text, ', ' order by tr.tgname::text collate "C")
                     from pg_trigger tr
                     join pg_class tc on tc.oid = tr.tgrelid
                     join pg_proc fp on fp.oid = tr.tgfoid
                    where fp.proname in ('create_api_key', 'revoke_api_key', 'api_key_error')), '(none)')

  union all
  select 8, 'auth.mfa_factors has the columns the MFA rule reads (user_id, status)', 'status,user_id',
         coalesce((select string_agg(c.column_name::text, ',' order by c.column_name::text collate "C")
                     from information_schema.columns c
                    where c.table_schema = 'auth' and c.table_name = 'mfa_factors'
                      and c.column_name in ('user_id', 'status')), 'none')

  union all
  -- 9. The catalogue the plan check reads.
  select 9, 'api.access in each plan', 'basic=false, enterprise=true, free=false, pro=true, team=true',
         coalesce((select string_agg(p.id || '=' || coalesce(private.plan_switch(p.id, 'api.access')::text, 'null'),
                                     ', ' order by p.id collate "C")
                     from public.plans p), '(none)')

  union all
  select 9, 'entitlement api.access (kind:scope)', 'switch:both',
         coalesce((select e.kind || ':' || e.scope from public.entitlements e where e.key = 'api.access'), 'missing')

  union all
  -- 10. Data right after RUN_1.
  select 10, 'rows in public.api_keys whose plain key could be stored (name or prefix longer than 12 hex after nfk_)', '0',
         (select count(*)::text from public.api_keys k
           where k.name ~ 'nfk_[0-9a-f]{64}' or char_length(k.key_prefix) <> 12)
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  select 7, 'schema private not exposed through the API', 'not exposed', s.v,
         s.v not like '%private%'
    from (select coalesce((select string_agg(c, '; ')
                             from pg_roles r, unnest(r.rolconfig) c
                            where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                          'not set here: check Settings > API > Exposed schemas') as v) s
  union all
  -- Information only (always ok): compare by eye with phase122/BEFORE.sql.
  select 11, 'info: fingerprint of everything Phases 108-120 made except the 4 Phase 121 functions (must EQUAL BEFORE.sql row 94)', 'info',
         (select md5(part.p_fd_x || ' || ' || part.p_tb || ' || ' || part.p_fd117_x || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118_x || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120) from part),
         true
  union all
  select 11, 'info: fingerprint of the 4 Phase 121 functions (must EQUAL BEFORE.sql row 95)', 'info',
         (select md5(part.p_121) from part),
         true
  union all
  select 11, 'info: fingerprint of EVERYTHING Phases 108-121 made (must EQUAL BEFORE.sql row 96)', 'info',
         (select md5(part.p_fd || ' || ' || part.p_tb || ' || ' || part.p_fd117 || ' || vault_deals ' || part.p_vd
                     || ' || ' || part.p_fd118 || ' || vault_share_links ' || part.p_sl
                     || ' || ' || part.p_fd119 || ' || ' || part.p_tb119
                     || ' || noorfinance_licenses ' || part.p_nfl
                     || ' || ' || part.p_fd120 || ' || ' || part.p_tb120) from part),
         true
  union all
  select 11, 'info: fingerprint of the triggers on auth.users (must EQUAL BEFORE.sql row 10)', 'info',
         md5(coalesce((select string_agg(tr.tgname::text || ':' || pg_get_triggerdef(tr.oid) || ':' || tr.tgenabled::text,
                                         ' | ' order by tr.tgname::text collate "C")
                         from pg_trigger tr
                        where tr.tgrelid = to_regclass('auth.users') and not tr.tgisinternal), 'none')),
         true
  union all
  select 11, 'info: event triggers (must EQUAL BEFORE.sql row 12)', 'info',
         coalesce((select string_agg(et.evtname::text || ':' || et.evtevent::text || ':' || et.evtenabled::text, ', '
                                     order by et.evtname::text collate "C")
                     from pg_event_trigger et), 'none'),
         true
  union all
  select 11, 'info: public.api_keys rows / open (not revoked, not expired)', 'info',
         (select format('%s rows / %s open', count(*),
                        count(*) filter (where k.revoked_at is null and k.expires_at > now()))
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
