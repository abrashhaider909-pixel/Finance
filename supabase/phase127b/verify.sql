-- Phase 127b checks. Read-only: one SELECT, changes nothing.
-- Paste all of it into the Supabase SQL editor and click Run.
--
-- Phase 126 (the 2 production rows, provider 'polar') must already have been run.
--
-- Run it TWICE:
--   1. BEFORE the migration. Four rows of section 1 are "not ok" (the 2 sandbox products,
--      "every row whose provider starts with polar", "rows in public.plan_provider_prices",
--      "the 2 sandbox rows were never edited"): the sandbox rows are not there yet, that is
--      expected. Everything else must be ok. Copy the "info" rows somewhere.
--   2. AFTER supabase/migrations/20261201130000_phase127b_polar_sandbox_products.sql.
--      The LAST row is the summary: expect "24 ok, 0 not ok" (14 checks + 10 info rows).
--      Every "info" row must show the SAME value as in run 1.
--
-- The info rows 90, 91, 92, the auth.users triggers and the event triggers are computed with
-- exactly the same code as supabase/phase126/verify.sql (copied word for word), so they must
-- also EQUAL what that script showed. They describe structure (functions, tables, columns,
-- constraints, policies, grants, triggers), not rows, so adding 2 rows to
-- plan_provider_prices does not change them.
--
-- Rows that can be "not ok" for a reason that is NOT this phase:
--   * section 2 (the 2 production rows): Phase 126 was not run yet, or someone edited them.
--   * section 3 "plans in the catalogue" / "switches in each plan": an admin changed the
--     Phase 119 catalogue by hand (run 1 would show the same).
-- Expected side effect elsewhere: Phase 124 COUNTS.sql row 18 shows 4 instead of 0. The Phase 120
-- and 126 verify.sql files expect the 4 rows since Phase 133.
--
-- Since Phase 133 one row of section 4 expects private.apply_billing_event (Phase 128).
--
-- If it stops with "relation public.plan_provider_prices does not exist", Phase 120 was not run.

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
-- ===== Phase 127b =====
want(o, provider, product_id, plan_id, billing_interval) as (
  values (1, 'polar_sandbox', '62b21d7d-19aa-4660-8ef1-28c9767558c9', 'basic', 'month'),
         (2, 'polar_sandbox', 'c31919a0-0c12-47ae-8cae-224dfe20bf33', 'pro',   'month')
),
-- The 2 production rows of Phase 126. They must not change.
prod(o, provider, product_id, plan_id, billing_interval) as (
  values (1, 'polar', '91975944-394a-4261-b617-ff04996532ee', 'basic', 'month'),
         (2, 'polar', 'fcd758c4-4c64-4197-9de2-db35404aa72f', 'pro',   'month')
),
checks(sec, item, expected, actual) as (
  -- 1. The two sandbox rows.
  select 1, 'the 2 Polar sandbox products: provider product -> plan/interval/active'::text,
         ('polar_sandbox 62b21d7d-19aa-4660-8ef1-28c9767558c9 -> basic/month/true, '
          || 'polar_sandbox c31919a0-0c12-47ae-8cae-224dfe20bf33 -> pro/month/true')::text,
         (select string_agg(format('%s %s -> %s/%s/%s', w.provider, w.product_id,
                                   coalesce(pp.plan_id, 'missing'),
                                   coalesce(pp.billing_interval, 'none'),
                                   coalesce(pp.is_active::text, 'missing')),
                            ', ' order by w.o)
            from want w
            left join public.plan_provider_prices pp
              on pp.provider = w.provider and pp.provider_price_id = w.product_id)

  union all
  select 1, 'every row whose provider starts with polar (2 production + 2 sandbox, no extra rows)',
         'polar:91975944-394a-4261-b617-ff04996532ee:basic, polar:fcd758c4-4c64-4197-9de2-db35404aa72f:pro, '
         || 'polar_sandbox:62b21d7d-19aa-4660-8ef1-28c9767558c9:basic, polar_sandbox:c31919a0-0c12-47ae-8cae-224dfe20bf33:pro',
         coalesce((select string_agg(pp.provider || ':' || pp.provider_price_id || ':' || pp.plan_id, ', '
                                     order by pp.provider collate "C", pp.provider_price_id collate "C")
                     from public.plan_provider_prices pp where pp.provider like 'polar%'), '(none)')

  union all
  select 1, 'rows in public.plan_provider_prices (2 after Phase 126; Phase 127b adds 2)', '4',
         (select count(*)::text from public.plan_provider_prices)

  union all
  select 1, 'product ids that map to more than one plan (any provider)', '(none)',
         coalesce((select string_agg(x.provider_price_id, ', ' order by x.provider_price_id collate "C")
                     from (select pp.provider_price_id
                             from public.plan_provider_prices pp
                            group by pp.provider_price_id
                           having count(distinct pp.plan_id) > 1) x), '(none)')

  union all
  select 1, 'the 2 sandbox ids stored under any provider other than polar_sandbox', '(none)',
         coalesce((select string_agg(pp.provider || ':' || pp.provider_price_id, ', '
                                     order by pp.provider collate "C", pp.provider_price_id collate "C")
                     from public.plan_provider_prices pp
                     join want w on w.product_id = pp.provider_price_id
                    where pp.provider <> 'polar_sandbox'), '(none)')

  union all
  select 1, 'plans with a Polar row other than basic / pro (enterprise, free, team must have none)', '(none)',
         coalesce((select string_agg(distinct pp.plan_id, ', ')
                     from public.plan_provider_prices pp
                    where pp.provider like 'polar%' and pp.plan_id not in ('basic', 'pro')), '(none)')

  union all
  select 1, 'the 2 sandbox rows were never edited after insert (updated_at = created_at)', 'true',
         coalesce((select bool_and(pp.updated_at = pp.created_at)::text
                     from want w
                     join public.plan_provider_prices pp
                       on pp.provider = w.provider and pp.provider_price_id = w.product_id
                   having count(*) = 2), 'missing')

  union all
  -- 2. The 2 production rows of Phase 126 are unchanged.
  select 2, 'the 2 Polar production products (Phase 126): provider product -> plan/interval/active',
         ('polar 91975944-394a-4261-b617-ff04996532ee -> basic/month/true, '
          || 'polar fcd758c4-4c64-4197-9de2-db35404aa72f -> pro/month/true')::text,
         (select string_agg(format('%s %s -> %s/%s/%s', w.provider, w.product_id,
                                   coalesce(pp.plan_id, 'missing'),
                                   coalesce(pp.billing_interval, 'none'),
                                   coalesce(pp.is_active::text, 'missing')),
                            ', ' order by w.o)
            from prod w
            left join public.plan_provider_prices pp
              on pp.provider = w.provider and pp.provider_price_id = w.product_id)

  union all
  select 2, 'the 2 production rows were never edited after insert (updated_at = created_at)', 'true',
         coalesce((select bool_and(pp.updated_at = pp.created_at)::text
                     from prod w
                     join public.plan_provider_prices pp
                       on pp.provider = w.provider and pp.provider_price_id = w.product_id
                   having count(*) = 2), 'missing')

  union all
  -- 3. No plan was changed.
  select 3, 'plans in the catalogue (id:audience:is_public:is_active:sort_order, Phase 119 seed)',
         'basic:personal:false:true:20, enterprise:both:true:true:50, free:both:true:true:10, '
         || 'pro:personal:true:true:30, team:organization:true:true:40',
         coalesce((select string_agg(format('%s:%s:%s:%s:%s', p.id, p.audience, p.is_public::text,
                                            p.is_active::text, p.sort_order),
                                     ', ' order by p.id collate "C")
                     from public.plans p), '(none)')

  union all
  select 3, 'switches in each plan: calculators.basic/calculators.pro/api.access (same as Phase 124 verify)',
         'basic=true/false/false, enterprise=true/true/true, free=false/false/false, pro=true/true/true, team=true/true/true',
         coalesce((select string_agg(p.id || '='
                                     || coalesce(private.plan_switch(p.id, 'calculators.basic')::text, 'null') || '/'
                                     || coalesce(private.plan_switch(p.id, 'calculators.pro')::text, 'null') || '/'
                                     || coalesce(private.plan_switch(p.id, 'api.access')::text, 'null'),
                                     ', ' order by p.id collate "C")
                     from public.plans p), '(none)')

  union all
  -- 4. The table is still closed to the browser (Phase 120 design).
  select 4, 'public.plan_provider_prices: rls / policies / anon / authenticated (table, columns) / service_role',
         'rls=true policies=0 anon=none authenticated=none authenticated_columns=false service_role=INSERT,SELECT,UPDATE',
         format('rls=%s policies=%s anon=%s authenticated=%s authenticated_columns=%s service_role=%s',
                (select c.relrowsecurity::text from pg_class c where c.oid = to_regclass('public.plan_provider_prices')),
                (select count(*) from pg_policies pl
                  where pl.schemaname = 'public' and pl.tablename = 'plan_provider_prices'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('anon', 'public.plan_provider_prices', ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('authenticated', 'public.plan_provider_prices', ap.p)), 'none'),
                (has_any_column_privilege('authenticated', 'public.plan_provider_prices', 'SELECT')
                 or has_any_column_privilege('authenticated', 'public.plan_provider_prices', 'INSERT')
                 or has_any_column_privilege('authenticated', 'public.plan_provider_prices', 'UPDATE'))::text,
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                           where has_table_privilege('service_role', 'public.plan_provider_prices', ap.p)), 'none'))

  union all
  select 4, 'triggers on public.plan_provider_prices (Phase 120 only)', 'plan_provider_prices_set_updated_at',
         coalesce((select string_agg(tr.tgname::text, ', ' order by tr.tgname::text collate "C")
                     from pg_trigger tr
                    where tr.tgrelid = to_regclass('public.plan_provider_prices') and not tr.tgisinternal), 'none')

  union all
  select 4, 'functions whose body names plan_provider_prices (only the Phase 128 billing function)',
         'private.apply_billing_event(text, text, text, timestamp with time zone, text, uuid, text, text, timestamp with time zone, boolean)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a
                    where not a.from_ext
                      and a.prosrc ~* '\mplan_provider_prices\M'), '(none)')
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- Information only (always ok). Must be the SAME before and after the migration.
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
  select 9, 'info: md5 of every row of public.plans (same before and after)', 'info',
         coalesce((select md5(string_agg(p::text, '|' order by p.id collate "C")) from public.plans p), 'none'),
         true
  union all
  select 9, 'info: md5 of every row of public.entitlements (same before and after)', 'info',
         coalesce((select md5(string_agg(e::text, '|' order by e.key collate "C")) from public.entitlements e), 'none'),
         true
  union all
  select 9, 'info: md5 of every row of public.plan_entitlements (same before and after)', 'info',
         coalesce((select md5(string_agg(pe::text, '|' order by pe.plan_id collate "C", pe.entitlement_key collate "C"))
                     from public.plan_entitlements pe), 'none'),
         true
  union all
  select 9, 'info: md5 of every row of public.subscriptions (same before and after)', 'info',
         coalesce((select md5(string_agg(s::text, '|' order by s.id)) from public.subscriptions s), 'none'),
         true
  union all
  select 9, 'info: md5 of the 2 production rows of Phase 126, every column (same before and after)', 'info',
         coalesce((select md5(string_agg(pp::text, '|' order by pp.provider_price_id collate "C"))
                     from public.plan_provider_prices pp
                    where pp.provider = 'polar'), 'none'),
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
