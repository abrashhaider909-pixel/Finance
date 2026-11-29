-- RUN 2: Phase 120 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the pretend users, their
-- profiles, organizations, deals, share links, invitations and subscriptions, the
-- provider prices, and every change made to the plan catalogue here).
-- Expected message: "PHASE 120 PROOF: 146 PASS, 0 FAIL" followed by 146 lines.
--
-- Pretend users A, B, C and D are created inside this script only, with
-- @example.invalid emails. Organization O: A owner, B admin, C member. Organization P:
-- D owner (A, B and C are not members). Their steps run through "set local role
-- authenticated" plus a fake auth.uid() in request.jwt.claims, so RLS and grants are
-- really tested. The anon steps run as "set local role anon" (a stranger who is not
-- signed in), the service steps as "set local role service_role" (how a webhook would
-- write). Steps marked "admin" run as this SQL editor session (nobody signed in, the
-- owner of the tables): that is how the internal functions private.user_plan,
-- private.org_plan and private.subscription_grants_plan are called. Before EVERY step
-- the role and the JWT claims are reset, so no step inherits the one before.
--
-- now() is frozen for the whole transaction, so expiry and grace are tested by passing
-- a time (p_at) or by saving dates in the past, never by waiting.
--
-- Expected refusals are reported as PASS only when they fail the right way:
--   * a SQLSTATE such as 42501 (permission denied), 23514 (check, and the two Phase 120
--     triggers), 23503 (foreign key), 23505 (unique) or 23502 (not null) -> that SQLSTATE
--     AND a hint that is NOT one of our own error keys (Postgres adds its own hint, or
--     none). Every one of our own refusals carries a key in HINT, so it can never count
--     as a permission denied here.
--   * Phase 120 adds no error keys of its own.
--
-- Section N: A has only a canceled subscription and O an expired one, and A can save,
-- share and invite exactly as before. Then A gets a live Enterprise subscription and O a
-- live Team one.
-- Changed in Phase 121: section N used to prove that nothing read the subscriptions yet
-- (every limit stayed today's value). Since Phase 121 the limit functions DO read them,
-- so steps 168-171 now expect the plans' values (A Enterprise, O Team) and step 193
-- expects exactly the 3 Phase 121 limit functions to name user_plan / org_plan. Every
-- other step, and the count of 146, is unchanged. Run before Phase 121 RUN_1, or after
-- phase121/undo.sql, those 5 steps fail: that is expected.
--
-- AFTER this proof passes, run the earlier proofs again. They must still say:
--   supabase/phase114/RUN_2_proof.sql  "PHASE 114 PROOF: 66 PASS, 0 FAIL"
--   supabase/phase115/RUN_2_proof.sql  "PHASE 115 PROOF: 77 PASS, 0 FAIL"
--   supabase/phase116/RUN_2_proof.sql  "PHASE 116 PROOF: 50 PASS, 0 FAIL"
--   supabase/phase117/RUN_2_proof.sql  "PHASE 117 PROOF: 101 PASS, 0 FAIL"
--   supabase/phase118/RUN_2_proof.sql  "PHASE 118 PROOF: 127 PASS, 0 FAIL"
--   supabase/phase119/RUN_2_proof.sql  "PHASE 119 PROOF: 107 PASS, 0 FAIL"

begin;

do $proof$
declare
  v_tag       text := substr(md5(random()::text), 1, 10);
  v_u_a       uuid := gen_random_uuid();
  v_u_b       uuid := gen_random_uuid();
  v_u_c       uuid := gen_random_uuid();
  v_u_d       uuid := gen_random_uuid();
  v_o_o       uuid := gen_random_uuid();
  v_o_p       uuid := gen_random_uuid();
  v_users     jsonb;
  -- The ids as SQL expressions, for the step texts.
  v_a         text;
  v_b         text;
  v_c         text;
  v_d         text;
  v_o         text;
  v_p         text;
  v_x         text := quote_literal(gen_random_uuid()::text) || '::uuid';  -- nobody's id
  v_sub_a     text;
  v_email1    text;
  v_email2    text;
  -- Ids kept in transaction-local settings, as SQL expressions.
  v_p1        text := 'current_setting(''proof120.p1'', true)::uuid';
  v_o1        text := 'current_setting(''proof120.o1'', true)::uuid';
  v_ins       text := 'insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider, provider_customer_id, provider_subscription_id) values ';
  v_n         bigint;
  v_ok        boolean;
  v_r         text;
  v_step      record;
  v_state     text;
  v_hint      text;
  v_msg       text;
  v_outcome   text;
  v_report    text := '';
  v_passes    int  := 0;
  v_fails     int  := 0;
  v_keys      text[] := array[
    -- Phase 114 / 116
    'not_signed_in', 'email_not_confirmed', 'not_allowed', 'not_found', 'not_member',
    'invalid_name', 'invalid_email', 'invalid_role', 'org_limit', 'invite_limit',
    'last_owner', 'already_member', 'invite_invalid', 'invite_expired', 'invite_used',
    'invite_revoked', 'invite_wrong_email', 'seat_limit',
    -- Phase 117
    'invalid_deal', 'deal_too_big', 'vault_full', 'import_too_big',
    -- Phase 118
    'share_limit', 'invalid_expiry', 'invalid_title', 'sharing_off'];
begin
  if to_regclass('public.subscriptions') is null
     or to_regclass('public.plan_provider_prices') is null
     or to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.org_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.subscription_grants_plan(text,timestamptz,timestamptz)') is null then
    raise exception 'PHASE 120 PROOF: the Phase 120 tables or functions do not exist. Run RUN_1_migration.sql first.';
  end if;

  v_users  := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c, 'd', v_u_d);
  v_a      := quote_literal(v_u_a::text) || '::uuid';
  v_b      := quote_literal(v_u_b::text) || '::uuid';
  v_c      := quote_literal(v_u_c::text) || '::uuid';
  v_d      := quote_literal(v_u_d::text) || '::uuid';
  v_o      := quote_literal(v_o_o::text) || '::uuid';
  v_p      := quote_literal(v_o_p::text) || '::uuid';
  v_sub_a  := quote_literal('sub_a_' || v_tag);
  v_email1 := 'phase120-proof-invite1-' || v_tag || '@example.invalid';
  v_email2 := 'phase120-proof-invite2-' || v_tag || '@example.invalid';

  -- ===== Setup (as the admin): 4 pretend users and 2 organizations =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (v_u_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'phase120-proof-a-' || v_tag || '@example.invalid', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
           (v_u_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'phase120-proof-b-' || v_tag || '@example.invalid', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
           (v_u_c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'phase120-proof-c-' || v_tag || '@example.invalid', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
           (v_u_d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'phase120-proof-d-' || v_tag || '@example.invalid', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
    insert into public.organizations (id, name, created_by)
    values (v_o_o, 'Phase 120 proof org O', v_u_a),
           (v_o_p, 'Phase 120 proof org P', v_u_d);
    insert into public.memberships (organization_id, user_id, role)
    values (v_o_o, v_u_a, 'owner'), (v_o_o, v_u_b, 'admin'), (v_o_o, v_u_c, 'member'),
           (v_o_p, v_u_d, 'owner');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 120 PROOF: could not create the pretend users and organizations (% %)', v_state, v_msg;
  end;

  -- H1. The pretend users exist with confirmed emails.
  select count(*) into v_n from auth.users u
   where u.id in (v_u_a, v_u_b, v_u_c, v_u_d) and u.email_confirmed_at is not null;
  if v_n = 4 then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS pretend users A, B, C, D with confirmed emails';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users found: %s (expected 4)', v_n); end if;

  -- H2. The memberships: O = A owner, B admin, C member; P = D owner.
  select string_agg(case m.user_id when v_u_a then 'A' when v_u_b then 'B' when v_u_c then 'C' else 'D' end
                    || ':' || case m.organization_id when v_o_o then 'O' else 'P' end || ':' || m.role,
                    ',' order by m.organization_id = v_o_p, m.role collate "C")
    into v_r
    from public.memberships m where m.organization_id in (v_o_o, v_o_p);
  if v_r = 'B:O:admin,C:O:member,A:O:owner,D:P:owner' then
    v_passes := v_passes + 1; v_report := v_report || E'\nH2 PASS organization O (A owner, B admin, C member) and P (D owner)';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL memberships = %s', coalesce(v_r, '(none)')); end if;

  -- H3. The plans and their audiences, as Phase 119 left them.
  select string_agg(p.id || ':' || p.audience, ',' order by p.sort_order) into v_r from public.plans p;
  if v_r = 'free:both,basic:personal,pro:personal,team:organization,enterprise:both' then
    v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS plans free:both, basic:personal, pro:personal, team:organization, enterprise:both';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH3 FAIL plans = %s', coalesce(v_r, '(none)')); end if;

  -- H4. No proof rows yet, and the pretend users have no subscriptions.
  select format('%s/%s',
                (select count(*) from public.subscriptions s
                  where s.provider like 'proof120%' or s.user_id in (v_u_a, v_u_b, v_u_c, v_u_d)
                     or s.organization_id in (v_o_o, v_o_p)),
                (select count(*) from public.plan_provider_prices pp where pp.provider like 'proof120%'))
    into v_r;
  if v_r = '0/0' then v_passes := v_passes + 1; v_report := v_report || E'\nH4 PASS no proof subscriptions or prices yet';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH4 FAIL proof subscriptions/prices = %s (expected 0/0)', v_r); end if;

  -- ===================== Steps, in order =====================
  -- s_actor: 'a', 'b', 'c', 'd' (that pretend user, role authenticated), 'anon',
  --          'service' (role service_role) or 'admin' (this SQL editor session).
  -- s_want:  'ok', an error key, or a SQLSTATE such as '42501'.
  -- s_value: the expected single value the step returns (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_value, st.s_extra
      from (values
        -- ---- A. A stranger (anon) can reach nothing ----
        (10, 'anon', 'A stranger (anon) cannot read public.subscriptions',
             'select count(*)::text from public.subscriptions', '42501', null::text, null::text),
        (11, 'anon', 'anon cannot read public.plan_provider_prices',
             'select count(*)::text from public.plan_provider_prices', '42501', null, null),
        (12, 'anon', 'anon cannot add a subscription',
             v_ins || format('(%s, null, ''pro'', ''active'', null, null, ''proof120_anon'', null, null)', v_a),
             '42501', null,
             'select not exists (select 1 from public.subscriptions s where s.provider = ''proof120_anon'')'),
        (13, 'anon', 'anon cannot call private.user_plan',
             format('select private.user_plan(%s)', v_a), '42501', null, null),
        (14, 'anon', 'anon cannot call private.org_plan',
             format('select private.org_plan(%s)', v_o), '42501', null, null),
        (15, 'anon', 'anon cannot call private.subscription_grants_plan',
             'select private.subscription_grants_plan(''active'', null, now())::text', '42501', null, null),

        -- ---- S. service_role adds and changes rows, but cannot delete or truncate ----
        (20, 'service', 'service_role adds A''s Pro subscription (active, 10 days in, 20 days left)',
             v_ins || format('(%s, null, ''pro'', ''active'', now() - interval ''10 days'', now() + interval ''20 days'', ''proof120'', ''cus_a'', %s)', v_a, v_sub_a),
             'ok', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s and s.plan_id = ''pro'' and s.status = ''active'' and not s.cancel_at_period_end and s.created_at = now() and s.updated_at = now())', v_a)),
        (21, 'service', 'service_role adds organization O''s Team subscription',
             v_ins || format('(null, %s, ''team'', ''active'', now() - interval ''5 days'', now() + interval ''25 days'', ''proof120'', ''cus_o'', %L)', v_o, 'sub_o_' || v_tag),
             'ok', null,
             format('select exists (select 1 from public.subscriptions s where s.organization_id = %s and s.plan_id = ''team'')', v_o)),
        (22, 'service', 'service_role adds organization P''s Enterprise subscription',
             v_ins || format('(null, %s, ''enterprise'', ''active'', now() - interval ''5 days'', now() + interval ''360 days'', ''proof120'', ''cus_p'', %L)', v_p, 'sub_p_' || v_tag),
             'ok', null, null),
        (23, 'service', 'service_role adds B''s Pro subscription',
             v_ins || format('(%s, null, ''pro'', ''active'', now() - interval ''1 day'', now() + interval ''29 days'', ''proof120'', ''cus_b'', %L)', v_b, 'sub_b_' || v_tag),
             'ok', null, null),
        (24, 'service', 'service_role marks A''s subscription to end at the period end',
             format('update public.subscriptions set cancel_at_period_end = true where user_id = %s', v_a),
             'ok', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s and s.cancel_at_period_end and s.status = ''active'')', v_a)),
        (25, 'service', 'service_role reads the 4 proof subscriptions',
             'select count(*)::text from public.subscriptions s where s.provider = ''proof120''', 'ok', '4', null),
        (26, 'service', 'service_role reads every column, including the provider customer id',
             format('select s.provider_customer_id from public.subscriptions s where s.user_id = %s', v_a),
             'ok', 'cus_a', null),
        (27, 'service', 'service_role cannot DELETE a subscription (D12: it ends by a status change)',
             format('delete from public.subscriptions where user_id = %s', v_a), '42501', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s)', v_a)),
        (28, 'service', 'service_role cannot TRUNCATE public.subscriptions',
             'truncate public.subscriptions', '42501', null,
             'select (select count(*) from public.subscriptions s where s.provider = ''proof120'') = 4'),
        (29, 'service', 'service_role maps a provider price to the Pro plan',
             'insert into public.plan_provider_prices (provider, provider_price_id, plan_id, billing_interval) values (''proof120'', ''price_pro_month'', ''pro'', ''month'')',
             'ok', null,
             'select exists (select 1 from public.plan_provider_prices pp where pp.provider = ''proof120'' and pp.provider_price_id = ''price_pro_month'' and pp.plan_id = ''pro'' and pp.is_active)'),
        (30, 'service', 'service_role retires the price (is_active = false)',
             'update public.plan_provider_prices set is_active = false where provider = ''proof120'' and provider_price_id = ''price_pro_month''',
             'ok', null,
             'select exists (select 1 from public.plan_provider_prices pp where pp.provider = ''proof120'' and pp.provider_price_id = ''price_pro_month'' and not pp.is_active)'),
        (31, 'service', 'service_role cannot DELETE a price',
             'delete from public.plan_provider_prices where provider = ''proof120''', '42501', null,
             'select exists (select 1 from public.plan_provider_prices pp where pp.provider = ''proof120'' and pp.provider_price_id = ''price_pro_month'')'),
        (32, 'service', 'service_role cannot TRUNCATE public.plan_provider_prices',
             'truncate public.plan_provider_prices', '42501', null, null),

        -- ---- R. Who may read what ----
        (40, 'a', 'A sees their own subscription',
             format('select string_agg(s.plan_id, '','') from public.subscriptions s where s.user_id = %s', v_a),
             'ok', 'pro', null),
        (41, 'a', 'A cannot see B''s subscription',
             format('select count(*)::text from public.subscriptions s where s.user_id = %s', v_b), 'ok', '0', null),
        (42, 'a', 'A (owner of O) sees O''s subscription',
             format('select string_agg(s.plan_id, '','') from public.subscriptions s where s.organization_id = %s', v_o),
             'ok', 'team', null),
        (43, 'a', 'A sees exactly 2 rows: their own and O''s',
             'select count(*)::text from public.subscriptions s', 'ok', '2', null),
        (44, 'b', 'B (admin of O, view_billing) sees O''s subscription',
             format('select string_agg(s.plan_id, '','') from public.subscriptions s where s.organization_id = %s', v_o),
             'ok', 'team', null),
        (45, 'b', 'B sees exactly 2 rows: their own and O''s',
             'select count(*)::text from public.subscriptions s', 'ok', '2', null),
        (46, 'c', 'C (member of O, no view_billing) cannot see O''s subscription',
             format('select count(*)::text from public.subscriptions s where s.organization_id = %s', v_o), 'ok', '0', null),
        (47, 'c', 'C sees no rows at all',
             'select count(*)::text from public.subscriptions s', 'ok', '0', null),
        (48, 'a', 'A cannot see P''s subscription (not a member)',
             format('select count(*)::text from public.subscriptions s where s.organization_id = %s', v_p), 'ok', '0', null),
        (49, 'b', 'B cannot see P''s subscription',
             format('select count(*)::text from public.subscriptions s where s.organization_id = %s', v_p), 'ok', '0', null),
        (50, 'c', 'C cannot see P''s subscription',
             format('select count(*)::text from public.subscriptions s where s.organization_id = %s', v_p), 'ok', '0', null),
        (51, 'd', 'D (owner of P) sees P''s subscription',
             format('select string_agg(s.plan_id, '','') from public.subscriptions s where s.organization_id = %s', v_p),
             'ok', 'enterprise', null),
        (52, 'd', 'D cannot see A''s or O''s subscriptions',
             format('select count(*)::text from public.subscriptions s where s.user_id = %s or s.organization_id = %s', v_a, v_o),
             'ok', '0', null),
        (53, 'a', 'A cannot read the provider customer id (D11)',
             format('select s.provider_customer_id from public.subscriptions s where s.user_id = %s', v_a), '42501', null, null),
        (54, 'a', 'A cannot read the provider subscription id (D11)',
             format('select s.provider_subscription_id from public.subscriptions s where s.user_id = %s', v_a), '42501', null, null),
        (55, 'a', 'A cannot select * (it includes the provider ids)',
             'select count(*)::text from (select * from public.subscriptions) x', '42501', null, null),
        (56, 'a', 'A reads the columns they may see (status / cancel at period end / provider / price id)',
             format('select s.status || ''/'' || s.cancel_at_period_end::text || ''/'' || s.provider || ''/'' || coalesce(s.provider_price_id, ''null'') from public.subscriptions s where s.user_id = %s', v_a),
             'ok', 'active/true/proof120/null', null),
        (57, 'a', 'A cannot read public.plan_provider_prices',
             'select count(*)::text from public.plan_provider_prices', '42501', null, null),
        (58, 'a', 'A cannot call private.user_plan',
             format('select private.user_plan(%s)', v_a), '42501', null, null),
        (59, 'a', 'A cannot call private.org_plan',
             format('select private.org_plan(%s)', v_o), '42501', null, null),
        (60, 'a', 'A cannot call private.subscription_grants_plan',
             'select private.subscription_grants_plan(''active'', null, now())::text', '42501', null, null),

        -- ---- W. Nobody in the browser writes ----
        (65, 'a', 'A cannot add a subscription for themselves',
             v_ins || format('(%s, null, ''enterprise'', ''active'', null, null, ''proof120_a'', null, null)', v_a),
             '42501', null,
             'select not exists (select 1 from public.subscriptions s where s.provider = ''proof120_a'')'),
        (66, 'a', 'A cannot upgrade their own subscription',
             format('update public.subscriptions set plan_id = ''enterprise'' where user_id = %s', v_a), '42501', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s and s.plan_id = ''pro'')', v_a)),
        (67, 'a', 'A cannot delete their own subscription',
             format('delete from public.subscriptions where user_id = %s', v_a), '42501', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s)', v_a)),
        (68, 'a', 'A cannot TRUNCATE public.subscriptions',
             'truncate public.subscriptions', '42501', null, null),
        (69, 'b', 'B (admin of O) cannot change O''s subscription',
             format('update public.subscriptions set status = ''canceled'' where organization_id = %s', v_o), '42501', null,
             format('select exists (select 1 from public.subscriptions s where s.organization_id = %s and s.status = ''active'')', v_o)),
        (70, 'a', 'A cannot add a provider price',
             'insert into public.plan_provider_prices (provider, provider_price_id, plan_id) values (''proof120_a'', ''x'', ''enterprise'')',
             '42501', null,
             'select not exists (select 1 from public.plan_provider_prices pp where pp.provider = ''proof120_a'')'),
        (71, 'a', 'A cannot change a provider price',
             'update public.plan_provider_prices set plan_id = ''enterprise'' where provider = ''proof120''', '42501', null,
             'select exists (select 1 from public.plan_provider_prices pp where pp.provider = ''proof120'' and pp.plan_id = ''pro'')'),

        -- ---- C. Constraints and triggers (as service_role, the way a webhook writes) ----
        (75, 'service', 'Both a person and an organization as holder: refused (D2)',
             v_ins || format('(%s, %s, ''enterprise'', ''canceled'', null, null, ''proof120'', null, null)', v_a, v_o),
             '23514', null, null),
        (76, 'service', 'No holder at all: refused (D2)',
             v_ins || '(null, null, ''free'', ''canceled'', null, null, ''proof120'', null, null)',
             '23514', null, null),
        (77, 'service', 'An unknown status (''cancelled'', not our word): refused (D5)',
             v_ins || format('(%s, null, ''free'', ''cancelled'', null, null, ''proof120'', null, null)', v_d),
             '23514', null, null),
        (78, 'service', 'No status: refused',
             v_ins || format('(%s, null, ''free'', null, null, null, ''proof120'', null, null)', v_d),
             '23502', null, null),
        (79, 'service', 'A period that ends before it starts: refused',
             v_ins || format('(%s, null, ''free'', ''canceled'', now(), now() - interval ''1 day'', ''proof120'', null, null)', v_d),
             '23514', null, null),
        (80, 'service', 'A provider name with capitals and a space: refused (D14)',
             v_ins || format('(%s, null, ''free'', ''canceled'', null, null, ''Lemon Squeezy'', null, null)', v_d),
             '23514', null, null),
        (81, 'service', 'A one-letter provider name: refused',
             v_ins || format('(%s, null, ''free'', ''canceled'', null, null, ''x'', null, null)', v_d),
             '23514', null, null),
        (82, 'service', 'A provider id with spaces around it: refused',
             v_ins || format('(%s, null, ''free'', ''canceled'', null, null, ''proof120'', '' cus_d '', null)', v_d),
             '23514', null, null),
        (83, 'service', 'An empty provider id: refused',
             v_ins || format('(%s, null, ''free'', ''canceled'', null, null, ''proof120'', null, '''')', v_d),
             '23514', null, null),
        (84, 'service', 'An admin grant (manual) with a provider customer id: refused',
             v_ins || format('(%s, null, ''pro'', ''active'', null, null, ''manual'', ''cus_d'', null)', v_d),
             '23514', null, null),
        (85, 'service', 'An admin grant (manual) with no provider ids and no end: accepted',
             v_ins || format('(%s, null, ''pro'', ''active'', null, null, ''manual'', null, null)', v_d),
             'ok', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s and s.provider = ''manual'' and s.current_period_end is null)', v_d)),
        (86, 'service', 'A second LIVE subscription for A: refused (D6)',
             v_ins || format('(%s, null, ''basic'', ''active'', null, null, ''proof120'', null, null)', v_a),
             '23505', null,
             format('select (select count(*) from public.subscriptions s where s.user_id = %s) = 1', v_a)),
        (87, 'service', 'A second LIVE subscription for O (trialing): refused (D6)',
             v_ins || format('(null, %s, ''team'', ''trialing'', null, now() + interval ''14 days'', ''proof120'', null, null)', v_o),
             '23505', null, null),
        (88, 'service', 'A paused subscription counts as live: a second one for B is refused',
             v_ins || format('(%s, null, ''pro'', ''paused'', null, null, ''proof120'', null, null)', v_b),
             '23505', null, null),
        (89, 'service', 'A canceled subscription next to A''s live one: accepted (only live rows are limited)',
             v_ins || format('(%s, null, ''pro'', ''canceled'', now() - interval ''400 days'', now() - interval ''35 days'', ''proof120'', null, null)', v_a),
             'ok', null,
             format('select (select count(*) from public.subscriptions s where s.user_id = %s) = 2', v_a)),
        (90, 'service', 'An expired subscription next to O''s live one: accepted',
             v_ins || format('(null, %s, ''team'', ''expired'', now() - interval ''60 days'', now() - interval ''30 days'', ''proof120'', null, null)', v_o),
             'ok', null, null),
        (91, 'service', 'The same provider subscription id twice: refused',
             v_ins || format('(%s, null, ''free'', ''canceled'', null, null, ''proof120'', null, %s)', v_d, v_sub_a),
             '23505', null, null),
        (92, 'service', 'The same id under another provider: accepted',
             v_ins || format('(%s, null, ''free'', ''canceled'', null, null, ''proof120_other'', null, %s)', v_d, v_sub_a),
             'ok', null, null),
        (93, 'service', 'An unknown plan: refused by the foreign key',
             v_ins || format('(%s, null, ''no_such_plan'', ''canceled'', null, null, ''proof120'', null, null)', v_d),
             '23503', null, null),
        (94, 'service', 'A person cannot hold Team (an organization plan, D4)',
             v_ins || format('(%s, null, ''team'', ''canceled'', null, null, ''proof120'', null, null)', v_d),
             '23514', null,
             format('select not exists (select 1 from public.subscriptions s where s.user_id = %s and s.plan_id = ''team'')', v_d)),
        (95, 'service', 'An organization cannot hold Pro (a personal plan, D4)',
             v_ins || format('(null, %s, ''pro'', ''canceled'', null, null, ''proof120'', null, null)', v_o),
             '23514', null,
             format('select not exists (select 1 from public.subscriptions s where s.organization_id = %s and s.plan_id = ''pro'')', v_o)),
        (96, 'service', 'An organization cannot hold the hidden Basic plan (personal)',
             v_ins || format('(null, %s, ''basic'', ''canceled'', null, null, ''proof120'', null, null)', v_o),
             '23514', null, null),
        (97, 'service', 'A person may hold Enterprise (both)',
             v_ins || format('(%s, null, ''enterprise'', ''canceled'', null, null, ''proof120'', null, null)', v_d),
             'ok', null, null),
        (98, 'service', 'An organization may hold Free (both)',
             v_ins || format('(null, %s, ''free'', ''canceled'', null, null, ''proof120'', null, null)', v_o),
             'ok', null, null),
        (99, 'service', 'A person may hold Free (both)',
             v_ins || format('(%s, null, ''free'', ''canceled'', null, null, ''proof120'', null, null)', v_d),
             'ok', null, null),
        (100, 'service', 'Changing A''s plan to Team: refused (it does not fit a person)',
             format('update public.subscriptions set plan_id = ''team'' where user_id = %s and status = ''active''', v_a), '23514', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s and s.status = ''active'' and s.plan_id = ''pro'')', v_a)),
        (101, 'service', 'Moving A''s subscription to B: refused (the holder never changes)',
             format('update public.subscriptions set user_id = %s where user_id = %s and status = ''active''', v_b, v_a), '23514', null,
             format('select (select count(*) from public.subscriptions s where s.user_id = %s) = 2', v_a)),
        (102, 'service', 'Moving A''s subscription to organization O: refused',
             format('update public.subscriptions set user_id = null, organization_id = %s where user_id = %s and status = ''active''', v_o, v_a), '23514', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s and s.status = ''active'' and s.organization_id is null)', v_a)),
        (103, 'service', 'Changing the provider of A''s subscription: refused',
             format('update public.subscriptions set provider = ''proof120_x'' where user_id = %s and status = ''active''', v_a), '23514', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s and s.status = ''active'' and s.provider = ''proof120'')', v_a)),
        (104, 'service', 'Changing B''s plan from Pro to Enterprise (fits a person): accepted',
             format('update public.subscriptions set plan_id = ''enterprise'' where user_id = %s', v_b), 'ok', null,
             format('select exists (select 1 from public.subscriptions s where s.user_id = %s and s.plan_id = ''enterprise'')', v_b)),
        (105, 'service', 'Changing a period so it ends before it starts: refused',
             format('update public.subscriptions set current_period_end = current_period_start - interval ''1 day'' where user_id = %s and status = ''active''', v_a), '23514', null, null),
        (106, 'admin', 'Setup (admin): a hidden test plan proof120 for anyone',
             'insert into public.plans (id, name, audience, is_public, sort_order) values (''proof120'', ''Proof plan'', ''both'', false, 900)',
             'ok', null, null),
        (107, 'service', 'Setup: a canceled subscription to the test plan',
             v_ins || format('(%s, null, ''proof120'', ''canceled'', null, null, ''proof120'', null, null)', v_d),
             'ok', null, null),
        (108, 'admin', 'Deleting a plan that a subscription uses: refused (retire it instead)',
             'delete from public.plans where id = ''proof120''', '23503', null,
             'select exists (select 1 from public.plans p where p.id = ''proof120'')'),
        (109, 'service', 'A price for an unknown plan: refused',
             'insert into public.plan_provider_prices (provider, provider_price_id, plan_id) values (''proof120'', ''price_x'', ''no_such_plan'')',
             '23503', null, null),
        (110, 'service', 'The same provider price twice: refused',
             'insert into public.plan_provider_prices (provider, provider_price_id, plan_id) values (''proof120'', ''price_pro_month'', ''enterprise'')',
             '23505', null,
             'select exists (select 1 from public.plan_provider_prices pp where pp.provider = ''proof120'' and pp.provider_price_id = ''price_pro_month'' and pp.plan_id = ''pro'')'),
        (111, 'service', 'A billing interval that is not month, year or once: refused',
             'insert into public.plan_provider_prices (provider, provider_price_id, plan_id, billing_interval) values (''proof120'', ''price_week'', ''pro'', ''week'')',
             '23514', null, null),
        (112, 'service', 'A price with a bad provider name: refused',
             'insert into public.plan_provider_prices (provider, provider_price_id, plan_id) values (''Proof'', ''price_y'', ''pro'')',
             '23514', null, null),
        (113, 'service', 'A price id with spaces around it: refused',
             'insert into public.plan_provider_prices (provider, provider_price_id, plan_id) values (''proof120'', '' price_z '', ''pro'')',
             '23514', null, null),

        -- ---- U. updated_at is set by the database ----
        (115, 'admin', 'Setup (admin): a subscription saved a day ago',
             format('insert into public.subscriptions (user_id, plan_id, status, provider, provider_subscription_id, created_at, updated_at) values (%s, ''free'', ''canceled'', ''proof120'', %L, now() - interval ''1 day'', now() - interval ''1 day'')', v_d, 'sub_u_' || v_tag),
             'ok', null,
             format('select exists (select 1 from public.subscriptions s where s.provider_subscription_id = %L and s.updated_at < now())', 'sub_u_' || v_tag)),
        (116, 'service', 'Changing it moves its updated_at to now (created_at stays)',
             format('update public.subscriptions set cancel_at_period_end = true where provider_subscription_id = %L', 'sub_u_' || v_tag),
             'ok', null,
             format('select exists (select 1 from public.subscriptions s where s.provider_subscription_id = %L and s.updated_at = now() and s.created_at < now())', 'sub_u_' || v_tag)),
        (117, 'admin', 'Setup (admin): a provider price saved a day ago',
             'insert into public.plan_provider_prices (provider, provider_price_id, plan_id, created_at, updated_at) values (''proof120'', ''price_u'', ''pro'', now() - interval ''1 day'', now() - interval ''1 day'')',
             'ok', null,
             'select exists (select 1 from public.plan_provider_prices pp where pp.provider_price_id = ''price_u'' and pp.updated_at < now())'),
        (118, 'service', 'Changing the price moves its updated_at to now',
             'update public.plan_provider_prices set billing_interval = ''year'' where provider = ''proof120'' and provider_price_id = ''price_u''',
             'ok', null,
             'select exists (select 1 from public.plan_provider_prices pp where pp.provider_price_id = ''price_u'' and pp.billing_interval = ''year'' and pp.updated_at = now() and pp.created_at < now())'),

        -- ---- E. The rule (admin; times passed in, because now() is frozen) ----
        (120, 'admin', 'Rule: active, inside the period -> the plan',
             'select private.subscription_grants_plan(''active'', now() + interval ''1 day'', now())::text', 'ok', 'true', null),
        (121, 'admin', 'Rule: active, 3 days after the end -> the plan (7-day grace, D9)',
             'select private.subscription_grants_plan(''active'', now() - interval ''3 days'', now())::text', 'ok', 'true', null),
        (122, 'admin', 'Rule: active, exactly 7 days after the end -> Free (grace is over)',
             'select private.subscription_grants_plan(''active'', now() - interval ''7 days'', now())::text', 'ok', 'false', null),
        (123, 'admin', 'Rule: active, 8 days after the end -> Free',
             'select private.subscription_grants_plan(''active'', now() - interval ''8 days'', now())::text', 'ok', 'false', null),
        (124, 'admin', 'Rule: past_due, 1 day after the end -> the plan (grace)',
             'select private.subscription_grants_plan(''past_due'', now() - interval ''1 day'', now())::text', 'ok', 'true', null),
        (125, 'admin', 'Rule: trialing, inside the trial -> the plan',
             'select private.subscription_grants_plan(''trialing'', now() + interval ''5 days'', now())::text', 'ok', 'true', null),
        (126, 'admin', 'Rule: paused, canceled, expired (inside the period) -> Free (D8)',
             'select private.subscription_grants_plan(''paused'', now() + interval ''5 days'', now())::text || ''/'' || private.subscription_grants_plan(''canceled'', now() + interval ''5 days'', now())::text || ''/'' || private.subscription_grants_plan(''expired'', now() + interval ''5 days'', now())::text',
             'ok', 'false/false/false', null),
        (127, 'admin', 'Rule: active with no end -> the plan (a manual grant or old licence)',
             'select private.subscription_grants_plan(''active'', null, now())::text', 'ok', 'true', null),
        (128, 'admin', 'Rule: NULL status, NULL time, unknown status -> Free (fail closed)',
             'select private.subscription_grants_plan(null, null, now())::text || ''/'' || private.subscription_grants_plan(''active'', null, null)::text || ''/'' || private.subscription_grants_plan(''unknown'', null, now())::text',
             'ok', 'false/false/false', null),
        (130, 'admin', 'user_plan(A) now = pro',
             format('select private.user_plan(%s)', v_a), 'ok', 'pro', null),
        (131, 'admin', 'user_plan(A) 3 days after the period end (23 days from now) = pro (grace)',
             format('select private.user_plan(%s, now() + interval ''23 days'')', v_a), 'ok', 'pro', null),
        (132, 'admin', 'user_plan(A) 8 days after the period end (28 days from now) = free',
             format('select private.user_plan(%s, now() + interval ''28 days'')', v_a), 'ok', 'free', null),
        (133, 'admin', 'user_plan of someone with no subscription = free',
             format('select private.user_plan(%s)', v_x), 'ok', 'free', null),
        (134, 'admin', 'user_plan(NULL) and org_plan(NULL) = free',
             'select private.user_plan(null) || ''/'' || private.org_plan(null)', 'ok', 'free/free', null),
        (135, 'admin', 'org_plan(O) = team, org_plan(P) = enterprise',
             format('select private.org_plan(%s) || ''/'' || private.org_plan(%s)', v_o, v_p), 'ok', 'team/enterprise', null),
        (136, 'admin', 'org_plan of an organization with no subscription = free',
             format('select private.org_plan(%s)', v_x), 'ok', 'free', null),
        (137, 'admin', 'A person''s id is not an organization, and the other way round (both free)',
             format('select private.org_plan(%s) || ''/'' || private.user_plan(%s)', v_a, v_o), 'ok', 'free/free', null),
        (138, 'admin', 'D''s manual grant (no end) = pro, now and in 10 years',
             format('select private.user_plan(%s) || ''/'' || private.user_plan(%s, now() + interval ''3650 days'')', v_d, v_d),
             'ok', 'pro/pro', null),
        (139, 'admin', 'Setup (admin): Pro is retired (is_active = false); its people keep it',
             'update public.plans set is_active = false where id = ''pro''', 'ok', null,
             format('select private.user_plan(%s) = ''pro'' and private.user_plan(%s) = ''pro''', v_a, v_d)),
        (140, 'service', 'A''s payment fails (past_due): still pro now',
             format('update public.subscriptions set status = ''past_due'' where user_id = %s and status = ''active''', v_a), 'ok', null,
             format('select private.user_plan(%s) = ''pro''', v_a)),
        (141, 'admin', 'past_due: pro 3 days after the end, free 8 days after',
             format('select private.user_plan(%s, now() + interval ''23 days'') || ''/'' || private.user_plan(%s, now() + interval ''28 days'')', v_a, v_a),
             'ok', 'pro/free', null),
        (142, 'service', 'A''s subscription is paused: free',
             format('update public.subscriptions set status = ''paused'' where user_id = %s and status = ''past_due''', v_a), 'ok', null,
             format('select private.user_plan(%s) = ''free''', v_a)),
        (143, 'service', 'A''s subscription is canceled: free',
             format('update public.subscriptions set status = ''canceled'' where user_id = %s and status = ''paused''', v_a), 'ok', null,
             format('select private.user_plan(%s) = ''free'' and not exists (select 1 from public.subscriptions s where s.user_id = %s and s.status in (''trialing'', ''active'', ''past_due'', ''paused''))', v_a, v_a)),

        -- ---- F. Personal and organization plans never mix (D10) ----
        (150, 'admin', 'C has no plan of their own inside Team organization O: C free, O team',
             format('select private.user_plan(%s) || ''/'' || private.org_plan(%s)', v_c, v_o), 'ok', 'free/team', null),
        (151, 'admin', 'B''s own Enterprise does not change O: B enterprise, O team',
             format('select private.user_plan(%s) || ''/'' || private.org_plan(%s)', v_b, v_o), 'ok', 'enterprise/team', null),
        (152, 'admin', 'A (O''s owner) is free while O stays team',
             format('select private.user_plan(%s) || ''/'' || private.org_plan(%s)', v_a, v_o), 'ok', 'free/team', null),
        (153, 'service', 'O''s Team subscription expires: O free, B still enterprise',
             format('update public.subscriptions set status = ''expired'' where organization_id = %s and status = ''active''', v_o), 'ok', null,
             format('select private.org_plan(%s) = ''free'' and private.user_plan(%s) = ''enterprise''', v_o, v_b)),
        (154, 'admin', 'After that: C free, O free, B enterprise, P enterprise',
             format('select private.user_plan(%s) || ''/'' || private.org_plan(%s) || ''/'' || private.user_plan(%s) || ''/'' || private.org_plan(%s)', v_c, v_o, v_b, v_p),
             'ok', 'free/free/enterprise/enterprise', null),

        -- ---- N. Canceled / expired give today's limits; live plans are read (since Phase 121) ----
        (160, 'a', 'A (canceled subscription) saves a personal deal',
             'select set_config(''proof120.p1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P120 A personal 1'', ''{"face": 1000}'', ''{"price": 950}'') d), true)',
             'ok', null,
             format('select exists (select 1 from public.vault_deals d where d.id = %s and d.created_by = %s)', v_p1, v_a)),
        (161, 'a', 'A saves a deal in O (expired subscription)',
             format('select set_config(''proof120.o1'', (select d.id::text from public.create_vault_deal(%s, ''Murabaha'', ''P120 A org 1'', ''{"cost": 500}'', ''{"profit": 50}'') d), true)', v_o),
             'ok', null,
             format('select exists (select 1 from public.vault_deals d where d.id = %s and d.organization_id = %s)', v_o1, v_o)),
        (162, 'a', 'A shares the personal deal for 30 days',
             format('select r.link_id::text from public.create_share_link(%s, 30) r', v_p1),
             'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.deal_id = %s and s.expires_at = s.created_at + interval ''30 days'')', v_p1)),
        (163, 'a', 'A shares the organization deal',
             format('select r.link_id::text from public.create_share_link(%s) r', v_o1),
             'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.deal_id = %s and s.organization_id = %s)', v_o1, v_o)),
        (164, 'a', 'A invites someone to O',
             format('select i.invitation_id::text from public.create_invitation(%s, %L) i', v_o, v_email1),
             'ok', null, null),
        (165, 'a', 'O''s seats: no limit, 3 members, 1 open invitation',
             format('select coalesce(s.seat_limit::text, ''null'') || ''/'' || s.member_count || ''/'' || s.open_invite_count from public.get_org_seats(%s) s', v_o),
             'ok', 'null/3/1', null),
        (166, 'service', 'Setup: A gets a live Enterprise subscription (no end)',
             v_ins || format('(%s, null, ''enterprise'', ''active'', now(), null, ''proof120'', null, %L)', v_a, 'sub_a2_' || v_tag),
             'ok', null,
             format('select private.user_plan(%s) = ''enterprise''', v_a)),
        (167, 'service', 'Setup: O gets a live Team subscription (Team says 10 seats)',
             v_ins || format('(null, %s, ''team'', ''active'', now(), now() + interval ''30 days'', ''proof120'', null, %L)', v_o, 'sub_o2_' || v_tag),
             'ok', null,
             format('select private.org_plan(%s) = ''team'' and private.plan_limit(''team'', ''org.seats'') = 10', v_o)),
        (168, 'admin', 'private.vault_limits for A (Enterprise) in O (Team): unlimited personal deals, Team''s 10000, 262144 bytes',
             format('select coalesce(x.vl_user_deals::text, ''unlimited'') || ''/'' || coalesce(x.vl_org_deals::text, ''unlimited'') || ''/'' || coalesce(x.vl_deal_bytes::text, ''unlimited'') from private.vault_limits(%s, %s) x', v_a, v_o),
             'ok', 'unlimited/10000/262144', null),
        (169, 'admin', 'private.share_limits for A (Enterprise) in O (Team): Team per deal and per organization, A''s own open and daily caps',
             format('select coalesce(x.sl_enabled::text, ''null'') || ''/'' || coalesce(x.sl_links_per_deal::text, ''unlimited'') || ''/'' || coalesce(x.sl_open_per_user::text, ''unlimited'') || ''/'' || coalesce(x.sl_open_per_org::text, ''unlimited'') || ''/'' || coalesce(x.sl_created_per_day::text, ''unlimited'') || ''/'' || coalesce(x.sl_default_days::text, ''unlimited'') || ''/'' || coalesce(x.sl_max_days::text, ''unlimited'') || ''/'' || coalesce(x.sl_day_choices::text, ''null'') from private.share_limits(%s, %s) x', v_a, v_o),
             'ok', 'true/10/unlimited/1000/1000/7/30/{1,7,30}', null),
        (170, 'admin', 'private.org_seat_limit(O) = Team''s 10 (no manual override set)',
             format('select coalesce(private.org_seat_limit(%s)::text, ''null'')', v_o), 'ok', '10', null),
        (171, 'a', 'O''s seats now show Team''s limit: 10, 3 members, 1 open invitation',
             format('select coalesce(s.seat_limit::text, ''null'') || ''/'' || s.member_count || ''/'' || s.open_invite_count from public.get_org_seats(%s) s', v_o),
             'ok', '10/3/1', null),
        (172, 'a', 'A saves a second personal deal, exactly as before',
             'select d.id::text from public.create_vault_deal(null, ''Zakat'', ''P120 A personal 2'', ''{"wealth": 9000}'', ''{"zakat": 225}'') d',
             'ok', null,
             format('select (select count(*) from public.vault_deals d where d.created_by = %s and d.organization_id is null) = 2', v_a)),
        (173, 'a', 'A shares the personal deal again, exactly as before',
             format('select r.link_id::text from public.create_share_link(%s) r', v_p1),
             'ok', null,
             format('select (select count(*) from public.vault_share_links s where s.deal_id = %s and s.revoked_at is null) = 2', v_p1)),
        (174, 'a', 'A invites a second person, exactly as before',
             format('select i.invitation_id::text from public.create_invitation(%s, %L) i', v_o, v_email2),
             'ok', null,
             format('select (select count(*) from public.invitations i where i.organization_id = %s and i.accepted_at is null and i.revoked_at is null) = 2', v_o)),
        (175, 'admin', 'The rows were live the whole time: A enterprise, O team',
             format('select private.user_plan(%s) || ''/'' || private.org_plan(%s)', v_a, v_o), 'ok', 'enterprise/team', null),

        -- ---- X. Deleting the holder deletes its subscriptions (D3), and still works ----
        (180, 'a', 'A deletes organization O: allowed, and O''s subscriptions go with it',
             format('select public.delete_organization(%s)', v_o), 'ok', null,
             format('select not exists (select 1 from public.organizations o where o.id = %s) and not exists (select 1 from public.subscriptions s where s.organization_id = %s)', v_o, v_o)),
        (181, 'admin', 'B still has their own subscription',
             format('select count(*)::text from public.subscriptions s where s.user_id = %s', v_b), 'ok', '1', null),
        (182, 'admin', 'Deleting user B: allowed, and B''s subscription goes with it',
             format('delete from auth.users where id = %s', v_b), 'ok', null,
             format('select not exists (select 1 from auth.users u where u.id = %s) and not exists (select 1 from public.subscriptions s where s.user_id = %s)', v_b, v_b)),
        (183, 'admin', 'Other holders are untouched: P''s and A''s subscriptions are still there',
             format('select (select count(*) from public.subscriptions s where s.organization_id = %s)::text || ''/'' || (select count(*) from public.subscriptions s where s.user_id = %s)::text', v_p, v_a),
             'ok', '1/3', null),

        -- ---- Z. Nothing new is reachable ----
        (190, 'admin', 'anon may still execute exactly the 5 functions it could after Phase 119',
             'select coalesce(string_agg(x.sig, '', '' order by x.sig collate "C"), ''(none)'') from (select pn.nspname::text || ''.'' || pp.proname::text || ''('' || oidvectortypes(pp.proargtypes) || '')'' as sig from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and has_function_privilege(''anon'', pp.oid, ''EXECUTE'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'')) x',
             'ok', 'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), public.profiles_set_updated_at(), public.rls_auto_enable()', null),
        (191, 'admin', 'No Phase 120 function was added to schema public',
             'select coalesce(string_agg(pp.proname::text, '', '' order by pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and pp.proname in (''subscriptions_set_updated_at'', ''subscriptions_check_audience'', ''subscriptions_keep_holder'', ''plan_provider_prices_set_updated_at'', ''subscription_grants_plan'', ''user_plan'', ''org_plan'')',
             'ok', '(none)', null),
        (192, 'admin', 'Nobody but the owner may run the 7 new functions (anon / authenticated / PUBLIC)',
             'select bool_or(has_function_privilege(''anon'', pp.oid, ''EXECUTE''))::text || ''/'' || bool_or(has_function_privilege(''authenticated'', pp.oid, ''EXECUTE''))::text || ''/'' || bool_or(has_function_privilege(''public'', pp.oid, ''EXECUTE''))::text || ''/'' || count(*)::text from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''private'' and pp.proname in (''subscriptions_set_updated_at'', ''subscriptions_check_audience'', ''subscriptions_keep_holder'', ''plan_provider_prices_set_updated_at'', ''subscription_grants_plan'', ''user_plan'', ''org_plan'')',
             'ok', 'false/false/false/7', null),
        (193, 'admin', 'Only the 3 Phase 121 limit functions name a Phase 120 table or function (besides user_plan / org_plan, Phase 122 public.create_api_key, Phase 123 public.check_api_key and Phase 124 public.my_plan)',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and pp.proname not in (''user_plan'', ''org_plan'') and not (pn.nspname = ''public'' and pp.proname in (''create_api_key'', ''check_api_key'', ''my_plan'')) and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M''',
             'ok', 'private.org_seat_limit, private.share_limits, private.vault_limits', null)
      ) as st(s_no, s_actor, s_label, s_sql, s_want, s_value, s_extra)
     order by st.s_no
  loop
    -- Every step starts from a clean slate: no role, no JWT claims.
    reset role;
    perform set_config('request.jwt.claims', '{}', true);
    perform set_config('request.jwt.claim.sub', '', true);
    v_outcome := null;
    v_r := null;
    if v_step.s_actor = 'anon' then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      set local role anon;
    elsif v_step.s_actor = 'admin' then
      null;
    elsif v_step.s_actor = 'service' then
      perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
      begin
        set local role service_role;
      exception when others then
        get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
        v_outcome := format('could not act as service_role: %s %s', v_state, v_msg);
      end;
    else
      perform set_config('request.jwt.claims',
                         json_build_object('sub', v_users ->> v_step.s_actor, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', v_users ->> v_step.s_actor, true);
      set local role authenticated;
    end if;

    if v_outcome is null then
      begin
        if v_step.s_value is null then
          execute v_step.s_sql;
        else
          execute v_step.s_sql into v_r;
        end if;
        if v_step.s_want <> 'ok' then
          v_outcome := 'it was allowed';
        elsif v_step.s_value is not null and v_r is distinct from v_step.s_value then
          v_outcome := format('got %s, expected %s', coalesce(v_r, '(nothing)'), v_step.s_value);
        end if;
      exception when others then
        get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
        if v_step.s_want = 'ok' then
          v_outcome := format('failed: %s %s %s', v_state, coalesce(nullif(v_hint, ''), '-'), v_msg);
        elsif not (
             (v_step.s_want = any (v_keys) and coalesce(v_hint, '') = v_step.s_want)
          or (v_step.s_want ~ '^[0-9A-Z]{5}$' and v_state = v_step.s_want and coalesce(v_hint, '') <> all (v_keys))
        ) then
          v_outcome := format('expected %s, got %s %s %s', v_step.s_want, v_state, coalesce(nullif(v_hint, ''), '-'), v_msg);
        end if;
      end;
    end if;

    -- Follow-up check runs as the admin.
    reset role;
    perform set_config('request.jwt.claims', '{}', true);
    perform set_config('request.jwt.claim.sub', '', true);
    if v_outcome is null and v_step.s_extra is not null then
      begin
        execute v_step.s_extra into v_ok;
        if v_ok is not true then
          v_outcome := 'follow-up check failed';
        end if;
      exception when others then
        get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
        v_outcome := format('follow-up check error: %s %s', v_state, v_msg);
      end;
    end if;

    if v_outcome is null then
      v_passes := v_passes + 1;
      v_report := v_report || format(E'\n%s PASS %s%s%s', v_step.s_no, v_step.s_label,
                                     case when v_step.s_want <> 'ok' then format(' (expected refusal %s)', v_step.s_want) else '' end,
                                     case when v_step.s_value is not null then ' [result: ' || v_step.s_value || ']' else '' end);
    else
      v_fails := v_fails + 1;
      v_report := v_report || format(E'\n%s FAIL %s: %s', v_step.s_no, v_step.s_label, v_outcome);
    end if;
  end loop;

  -- This error is intentional: it shows the results and undoes everything.
  raise exception 'PHASE 120 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
