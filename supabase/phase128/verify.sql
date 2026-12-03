-- Phase 128 checks. SAFE on the real database: everything runs inside ONE transaction that ends
-- with ROLLBACK, and the pretend users and messages are also undone before the results are read.
-- Paste ALL of it (down to the last word, rollback) into the Supabase SQL editor and click Run.
--
-- Run it TWICE:
--   1. BEFORE the migration: the LAST row says "12 ok, 23 not ok".
--      The "not ok" rows are the Phase 128 pieces and tests (sections 1 and 2): they do not exist
--      yet. Sections 3 and 9 must be ok. Copy the "info" rows (section 9) somewhere.
--   2. AFTER supabase/migrations/20261203100000_phase128_billing_events.sql: the LAST row says
--      "35 ok, 0 not ok". Every "info" row must show the SAME value as in run 1.
--
-- The tests use clearly fake people (phase128-verify-...@example.invalid, ids 00000000-0000-4000-
-- 8000-00000012800x) and fake message ids (phase128-verify-...). Polar is never called.
--
-- Rows that can be "not ok" for a reason that is NOT this phase:
--   * section 3 "public.subscriptions ...: rows and md5": it compares with the 2 rows written down
--     on 2026-12-03. Since Phase 133 it leaves out rows made by a recorded Polar message (an applied
--     row in public.billing_events for the same subscription and person), so test purchases and real
--     customers may come and go. A row nobody can explain, or a change to the 2 old rows, is still
--     "not ok". So is a plan given or removed by hand: check it is yours.

begin;

do $tests$
declare
  v_out     jsonb := '{}'::jsonb;
  v_fn      regprocedure := to_regprocedure('private.apply_billing_event(text,text,text,timestamptz,text,uuid,text,text,timestamptz,boolean)');
  v_a       uuid := '00000000-0000-4000-8000-000000128001';  -- ordinary person
  v_b       uuid := '00000000-0000-4000-8000-000000128002';  -- listed test person
  v_c       uuid := '00000000-0000-4000-8000-000000128003';  -- not listed, no subscription
  v_nobody  uuid := '00000000-0000-4000-8000-000000128009';  -- no such person
  v_basic   text := '91975944-394a-4261-b617-ff04996532ee';
  v_pro     text := 'fcd758c4-4c64-4197-9de2-db35404aa72f';
  v_sbasic  text := '62b21d7d-19aa-4660-8ef1-28c9767558c9';
  v_t       timestamptz := now();
  v_end     timestamptz := now() + interval '30 days';
  v_step    record;
  v_before  text;
  v_after   text;
  v_r       text;
  v_row     text;
  v_start   text;
begin
  select count(*) || ' ' || coalesce(md5(string_agg(s::text, '|' order by s.id)), 'none') into v_start
    from public.subscriptions s;

  -- For section 3: the subscriptions that no recorded Polar message made. Before the migration
  -- there is no notebook yet, so every row counts.
  execute $q$select count(*) || ' ' || coalesce(md5(string_agg(s::text, '|' order by s.id)), 'none')
               from public.subscriptions s $q$
          || case when to_regclass('public.billing_events') is null then '' else
             $q$where not exists (select 1 from public.billing_events e
                                  where e.provider = s.provider
                                    and e.provider_subscription_id = s.provider_subscription_id
                                    and e.user_id = s.user_id
                                    and e.status_applied = 'applied')$q$ end
     into v_r;
  v_out := v_out || jsonb_build_object('old_subscriptions', v_r);

  if v_fn is not null then
    begin
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                              raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
             'phase128-verify-' || u.n || '@example.invalid', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
        from (values (v_a, 'a'), (v_b, 'b'), (v_c, 'c')) u(id, n);
      execute 'insert into public.billing_test_users (user_id) values ($1)' using v_b;
      insert into public.plan_provider_prices (provider, provider_price_id, plan_id, billing_interval, is_active)
      values ('polar', 'phase128-verify-retired', 'pro', 'month', false);

      -- Each step: the message, and what must come back. "row" is the stored subscription
      -- (plan/status/cancel at period end) afterwards; "same" / "changed" is public.subscriptions.
      for v_step in
        select * from (values
          ('01', 'service_role',  'polar', 'e1', 'subscription.active', v_t, 's1', v_a, v_basic, 'active', v_end, false),
          ('02', 'service_role',  'polar', 'e1', 'subscription.updated', v_t + interval '9 min', 's1', v_a, v_pro, 'canceled', v_end, true),
          ('03', 'service_role',  'polar', 'e3', 'subscription.updated', v_t + interval '5 min', 's1', v_a, v_pro, 'past_due', v_end, true),
          ('04', 'service_role',  'polar', 'e4', 'subscription.revoked', v_t + interval '1 min', 's1', v_a, v_basic, 'canceled', v_end, false),
          ('05', 'service_role',  'polar_sandbox', 'e5', 'subscription.active', v_t, 's5', v_c, v_sbasic, 'active', v_end, false),
          ('06', 'service_role',  'polar_sandbox', 'e6', 'subscription.active', v_t, 's6', v_b, v_sbasic, 'active', v_end, false),
          ('07', 'service_role',  'polar', 'e7', 'subscription.active', v_t, 's7', v_nobody, v_basic, 'active', v_end, false),
          ('08', 'service_role',  'polar', 'e8', 'subscription.active', v_t, 's8', v_c, 'phase128-verify-unknown', 'active', v_end, false),
          ('09', 'service_role',  'polar', 'e9', 'subscription.active', v_t, 's9', v_c, 'phase128-verify-retired', 'active', v_end, false),
          ('10', 'service_role',  'polar', 'e10', 'subscription.active', v_t, 's10', v_c, v_sbasic, 'active', v_end, false),
          ('11', 'service_role',  'polar', 'e11', 'order.paid', v_t, 's11', v_c, v_basic, 'active', v_end, false),
          ('12', 'service_role',  'polar', 'e12', 'subscription.active', v_t, 's12', v_a, v_basic, 'active', v_end, false),
          ('13', 'service_role',  'polar', 'e13', 'subscription.updated', v_t + interval '8 min', 's1', v_c, v_basic, 'active', v_end, false),
          ('14', 'service_role',  'polar', 'e14', 'subscription.active', v_t, 's14', v_c, v_basic, 'active', null::timestamptz, false),
          ('15', 'anon',          'polar', 'e15', 'subscription.active', v_t, 's15', v_c, v_basic, 'active', v_end, false),
          ('16', 'authenticated', 'polar', 'e16', 'subscription.active', v_t, 's16', v_c, v_basic, 'active', v_end, false)
        ) x(no, actor, provider, event_id, event_type, at, sub, usr, product, status, period_end, cancel)
        order by 1
      loop
        select md5(string_agg(s::text, '|' order by s.id)) into v_before from public.subscriptions s;
        begin
          execute format('set local role %I', v_step.actor);
          execute 'select private.apply_billing_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)' into v_r
            using v_step.provider, 'phase128-verify-' || v_step.event_id, v_step.event_type, v_step.at,
                  'phase128-verify-' || v_step.sub, v_step.usr, v_step.product, v_step.status,
                  v_step.period_end, v_step.cancel;
        exception when others then
          v_r := 'refused ' || sqlstate;
        end;
        execute 'reset role';
        select md5(string_agg(s::text, '|' order by s.id)) into v_after from public.subscriptions s;
        select string_agg(format('%s/%s/%s', s.plan_id, s.status, s.cancel_at_period_end::text), '+') into v_row
          from public.subscriptions s
         where s.provider = v_step.provider and s.provider_subscription_id = 'phase128-verify-' || v_step.sub;
        v_out := v_out || jsonb_build_object(v_step.no, format('%s, %s, row %s', v_r,
                   case when v_before is distinct from v_after then 'changed' else 'same' end, coalesce(v_row, 'none')));
      end loop;

      -- What the notebook says, and the plans people really get.
      execute 'select string_agg(x.s || ''='' || x.n, '', '' order by x.s collate "C")
                 from (select e.status_applied as s, count(*) as n from public.billing_events e
                        where e.event_id like ''phase128-verify-%'' group by 1) x' into v_r;
      v_out := v_out || jsonb_build_object('17', coalesce(v_r, 'none'));
      v_out := v_out || jsonb_build_object('18', format('a=%s b=%s c=%s',
                 private.user_plan(v_a), private.user_plan(v_b), private.user_plan(v_c)));

      -- Undo everything the tests did, right now. The results in v_out survive.
      raise exception 'phase128_undo_tests';
    exception when others then
      if sqlerrm <> 'phase128_undo_tests' then
        v_out := v_out || jsonb_build_object('error', sqlstate || ' ' || sqlerrm);
      end if;
    end;

    select count(*) || ' ' || coalesce(md5(string_agg(s::text, '|' order by s.id)), 'none') into v_after
      from public.subscriptions s;
    execute 'select count(*) from public.billing_events e where e.event_id like ''phase128-verify-%''' into v_r;
    v_out := v_out || jsonb_build_object('19', format('subscriptions %s, test events left %s, test people left %s',
               case when v_after = v_start then 'unchanged' else 'CHANGED' end, v_r,
               (select count(*) from auth.users u where u.id in (v_a, v_b, v_c))));
  end if;
  perform set_config('phase128.results', v_out::text, true);
end
$tests$;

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
-- ===== Phase 128 =====
t(res) as (
  select coalesce(nullif(current_setting('phase128.results', true), ''), '{}')::jsonb
),
newtb(name) as (
  values ('billing_events'), ('billing_test_users')
),
afn as (
  select pp.*
    from pg_proc pp
   where pp.oid = to_regprocedure('private.apply_billing_event(text,text,text,timestamptz,text,uuid,text,text,timestamptz,boolean)')
),
test_want(no, item, expected) as (
  values
    ('01', 'a normal real event creates the row', 'applied, changed, row basic/active/false'),
    ('02', 'the same message again (other content) changes nothing', 'duplicate, same, row basic/active/false'),
    ('03', 'a newer real event updates the same row', 'applied, changed, row pro/past_due/true'),
    ('04', 'a stale (older) event is ignored', 'ignored_stale, same, row pro/past_due/true'),
    ('05', 'a sandbox event for a person who is not listed changes nothing', 'ignored_sandbox, same, row none'),
    ('06', 'a sandbox event for a listed test person is applied', 'applied, changed, row basic/active/false'),
    ('07', 'an unknown user changes nothing', 'ignored_unknown_user, same, row none'),
    ('08', 'an unknown product changes nothing', 'ignored_unknown_product, same, row none'),
    ('09', 'a retired product (is_active = false) changes nothing', 'ignored_unknown_product, same, row none'),
    ('10', 'a sandbox product sent as a real event changes nothing', 'ignored_unknown_product, same, row none'),
    ('11', 'an event type we do not handle changes nothing', 'ignored_unhandled_type, same, row none'),
    ('12', 'a second live subscription for the same person is rejected', 'rejected, same, row none'),
    ('13', 'an event naming another person''s subscription is rejected', 'rejected, same, row pro/past_due/true'),
    ('14', 'an active event without an end date is rejected', 'rejected, same, row none'),
    ('15', 'anon cannot call the function', 'refused 42501, same, row none'),
    ('16', 'authenticated cannot call the function', 'refused 42501, same, row none'),
    ('17', 'the notebook: one line per message (13)',
           'applied=3, ignored_sandbox=1, ignored_stale=1, ignored_unhandled_type=1, ignored_unknown_product=3, ignored_unknown_user=1, rejected=3'),
    ('18', 'private.user_plan for the 3 pretend people', 'a=pro b=basic c=free'),
    ('19', 'after the tests', 'subscriptions unchanged, test events left 0, test people left 0')
),
checks(sec, item, expected, actual) as (
  -- 1. The new pieces.
  select 1, 'public.' || n.name || ': rls / policies / anon / authenticated / service_role',
         'rls=true policies=0 anon=none authenticated=none service_role=INSERT,SELECT,UPDATE'::text,
         coalesce((select format('rls=%s policies=%s anon=%s authenticated=%s service_role=%s',
                                 c.relrowsecurity::text,
                                 (select count(*) from pg_policy po where po.polrelid = c.oid),
                                 coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                                            where has_table_privilege('anon', c.oid, ap.p)), 'none'),
                                 coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                                            where has_table_privilege('authenticated', c.oid, ap.p)), 'none'),
                                 coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                                            where has_table_privilege('service_role', c.oid, ap.p)), 'none'))
                     from pg_class c where c.oid = to_regclass('public.' || n.name)), 'missing')
    from newtb n

  union all
  select 1, 'private.apply_billing_event: definer / search_path / who may call it',
         'definer=true path=search_path="" anon=false authenticated=false public=false service_role=true',
         coalesce((select format('definer=%s path=%s anon=%s authenticated=%s public=%s service_role=%s',
                                 a.prosecdef::text, coalesce(array_to_string(a.proconfig, ','), 'unset'),
                                 has_function_privilege('anon', a.oid, 'EXECUTE')::text,
                                 has_function_privilege('authenticated', a.oid, 'EXECUTE')::text,
                                 has_function_privilege('public', a.oid, 'EXECUTE')::text,
                                 has_function_privilege('service_role', a.oid, 'EXECUTE')::text)
                     from afn a), 'missing')

  union all
  select 1, 'public.billing_events: a message is stored once (primary key)', 'PRIMARY KEY (provider, event_id)',
         coalesce((select pg_get_constraintdef(pc.oid) from pg_constraint pc
                    where pc.conrelid = to_regclass('public.billing_events') and pc.contype = 'p'), 'missing')

  union all
  -- 2. The simulated messages (already undone).
  select 2, 'test ' || w.no || ': ' || w.item, w.expected,
         coalesce(t.res ->> w.no, t.res ->> 'error', 'not run: the function does not exist yet')
    from test_want w cross join t

  union all
  -- 3. What was there before.
  select 3, 'public.subscriptions that no recorded Polar message made: rows and md5 (as written down on 2026-12-03)',
         '2 d92e1727608a3863eedc1b82e7cb6d16',
         coalesce(t.res ->> 'old_subscriptions', 'missing')
    from t

  union all
  select 3, 'public.plan_provider_prices: Polar rows (2 real + 2 sandbox)', '4',
         (select count(*)::text from public.plan_provider_prices pp where pp.provider like 'polar%' and pp.is_active)
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- SAFETY FINGERPRINTS. Information only (always ok): compare run 1 with run 2, every value
  -- must be the SAME. The code is copied word for word from supabase/phase127b/verify.sql.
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

rollback;
