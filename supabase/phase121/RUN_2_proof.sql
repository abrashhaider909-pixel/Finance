-- RUN 2: Phase 121 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the pretend users, their
-- profiles, organizations, memberships, deals, share links, invitations and
-- subscriptions, and every change made to the plan catalogue here).
-- Expected message: "PHASE 121 PROOF: 139 PASS, 0 FAIL" followed by 139 lines.
--
-- Pretend users are created inside this script only, with @example.invalid emails:
--   A  Free (no subscription). Owner of organization F (Free).
--   B  Pro (active), later expired.
--   C  Free. Owner of organization O (Team), with 8 filler members.
--   D  Enterprise (no end). Owner of organization P (Enterprise).
--   E  only expired / canceled / paused / out-of-grace Pro rows, then grace. Owner of
--      organization H (12 members), which later gets Team (10 seats).
--   X  invited to H.
--   11 filler users (members of O and H only).
-- Their steps run through "set local role authenticated" plus a fake auth.uid() in
-- request.jwt.claims, so RLS and grants are really tested. The anon steps run as
-- "set local role anon". Steps marked "admin" run as this SQL editor session (nobody
-- signed in, the owner of the tables): that is how the setup is done and how the
-- internal functions (private.vault_limits, private.share_limits, private.org_seat_limit,
-- private.user_plan, ...) are called. Before EVERY step the role and the JWT claims are
-- reset, so no step inherits the one before.
--
-- now() is frozen for the whole transaction. The limit functions always use now(), so
-- expiry and grace are tested by saving period dates in the past, never by waiting.
-- Limits are printed as text with coalesce(x::text, 'unlimited') for every value
-- (concat_ws would silently drop a NULL).
--
-- Expected refusals are reported as PASS only when they fail the right way:
--   * one of our own error keys (vault_full, share_limit, seat_limit, ...) -> that key in
--     HINT;
--   * a SQLSTATE such as 42501 (permission denied) -> that SQLSTATE AND a hint that is NOT
--     one of our own error keys (Postgres adds its own hint, or none).
--   * Phase 121 adds no error keys of its own, and changes no error.
--
-- Sections:
--   (a) no subscription = exactly today's limits, in every result and every error
--   (b) live Pro (person) and Team (organization) give the plan's values
--   (c) unlimited (Enterprise) works; the size, import and expiry ceilings still hold
--   (d) expired, canceled, paused and out-of-grace rows give Free; grace gives the plan;
--       a missing plan value fails closed
--   (e) a limit lower than what is already there blocks only new additions
--   (f) a Free person inside a Team organization keeps Free personal limits
--   (g) nothing else changed
--
-- AFTER this proof passes, run the earlier proofs again. They must still say:
--   supabase/phase114/RUN_2_proof.sql  "PHASE 114 PROOF: 66 PASS, 0 FAIL"
--   supabase/phase115/RUN_2_proof.sql  "PHASE 115 PROOF: 77 PASS, 0 FAIL"
--   supabase/phase116/RUN_2_proof.sql  "PHASE 116 PROOF: 50 PASS, 0 FAIL"
--   supabase/phase117/RUN_2_proof.sql  "PHASE 117 PROOF: 101 PASS, 0 FAIL"
--   supabase/phase118/RUN_2_proof.sql  "PHASE 118 PROOF: 127 PASS, 0 FAIL"
--   supabase/phase119/RUN_2_proof.sql  "PHASE 119 PROOF: 107 PASS, 0 FAIL"  (section N edited for 121)
--   supabase/phase120/RUN_2_proof.sql  "PHASE 120 PROOF: 146 PASS, 0 FAIL"  (section N edited for 121)

begin;

do $proof$
declare
  v_tag       text := substr(md5(random()::text), 1, 10);
  v_u_a       uuid := gen_random_uuid();
  v_u_b       uuid := gen_random_uuid();
  v_u_c       uuid := gen_random_uuid();
  v_u_d       uuid := gen_random_uuid();
  v_u_e       uuid := gen_random_uuid();
  v_u_x       uuid := gen_random_uuid();
  v_fill      uuid[] := array(select gen_random_uuid() from generate_series(1, 11));
  v_o_f       uuid := gen_random_uuid();
  v_o_o       uuid := gen_random_uuid();
  v_o_p       uuid := gen_random_uuid();
  v_o_h       uuid := gen_random_uuid();
  v_users     jsonb;
  -- The ids as SQL expressions, for the step texts.
  v_a         text;
  v_b         text;
  v_c         text;
  v_d         text;
  v_e         text;
  v_x         text;
  v_f         text;
  v_o         text;
  v_p         text;
  v_h         text;
  v_nobody    text := quote_literal(gen_random_uuid()::text) || '::uuid';
  v_email1    text;
  v_email2    text;
  v_email3    text;
  v_email4    text;
  v_email_x   text;
  v_tok       text;
  -- Ids kept in transaction-local settings, as SQL expressions.
  v_a1        text := 'current_setting(''proof121.a1'', true)::uuid';
  v_b1        text := 'current_setting(''proof121.b1'', true)::uuid';
  v_o1        text := 'current_setting(''proof121.o1'', true)::uuid';
  v_d1        text := 'current_setting(''proof121.d1'', true)::uuid';
  v_tk        text := 'current_setting(''proof121.tok'', true)';
  -- Step text templates.
  v_vl        text := 'select coalesce(x.vl_user_deals::text, ''unlimited'') || ''/'' || coalesce(x.vl_org_deals::text, ''unlimited'') || ''/'' || coalesce(x.vl_deal_bytes::text, ''unlimited'') from private.vault_limits(%s, %s) x';
  v_sl        text := 'select coalesce(x.sl_enabled::text, ''null'') || ''/'' || coalesce(x.sl_links_per_deal::text, ''unlimited'') || ''/'' || coalesce(x.sl_open_per_user::text, ''unlimited'') || ''/'' || coalesce(x.sl_open_per_org::text, ''unlimited'') || ''/'' || coalesce(x.sl_created_per_day::text, ''unlimited'') || ''/'' || coalesce(x.sl_default_days::text, ''unlimited'') || ''/'' || coalesce(x.sl_max_days::text, ''unlimited'') || ''/'' || coalesce(x.sl_day_choices::text, ''null'') from private.share_limits(%s, %s) x';
  v_seat      text := 'select coalesce(private.org_seat_limit(%s)::text, ''unlimited'')';
  v_seats     text := 'select coalesce(s.seat_limit::text, ''unlimited'') || ''/'' || s.member_count || ''/'' || s.open_invite_count from public.get_org_seats(%s) s';
  v_ins       text := 'insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider) values ';
  v_bulk      text := 'insert into public.vault_deals (organization_id, created_by, calculator_type, title, inputs, results) select %s, %s, ''Bond'', ''P121 bulk '' || g, ''{}''::jsonb, ''{}''::jsonb from generate_series(1, %s) g';
  v_links     text := 'insert into public.vault_share_links (deal_id, organization_id, created_by, token_hash, snap_calculator_type, snap_title, snap_inputs, snap_results, expires_at, revoked_at) select d.id, d.organization_id, %s, private.hash_token(md5(random()::text || g::text) || md5(g::text || random()::text)), d.calculator_type, d.title, d.inputs, d.results, now() + interval ''7 days'', %s from public.vault_deals d cross join generate_series(1, %s) g where d.id = %s';
  v_open      text := 'select (select count(*) from public.vault_share_links s where s.deal_id = %s and s.revoked_at is null and s.expires_at > now()) = %s';
  v_personal  text := 'select (select count(*) from public.vault_deals d where d.organization_id is null and d.created_by = %s) = %s';
  v_orgdeals  text := 'select (select count(*) from public.vault_deals d where d.organization_id = %s) = %s';
  v_big       text := 'select d.id::text from public.create_vault_deal(null, ''Bond'', ''P121 big'', jsonb_build_object(''s'', repeat(''x'', 262200)), ''{}''::jsonb) d';
  v_import    text := 'select x.imported_count || ''/'' || x.skipped_count || ''/'' || x.failed_count from public.import_vault_deals((select jsonb_agg(jsonb_build_object(''id'', ''p121-'' || g)) from generate_series(1, %s) g)) x';
  v_free_vl   text := '500/2000/262144';
  v_free_sl   text := 'true/5/50/200/100/7/30/{1,7,30}';
  v_free13    text := 'api.access=false, calculators.basic=false, calculators.pro=false, org.seats=unlimited, '
                   || 'share.created_per_day=100, share.enabled=true, share.links_per_deal=5, share.max_days=30, '
                   || 'share.open_org=200, share.open_personal=50, vault.deal_bytes=262144, vault.org_deals=2000, '
                   || 'vault.personal_deals=500';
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
     or to_regclass('public.plan_entitlements') is null
     or to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.org_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.plan_limit(text,text)') is null
     or to_regprocedure('private.vault_limits(uuid,uuid)') is null
     or to_regprocedure('private.share_limits(uuid,uuid)') is null
     or to_regprocedure('private.org_seat_limit(uuid)') is null then
    raise exception 'PHASE 121 PROOF: the Phase 119-121 tables or functions do not exist. Run the earlier migrations and RUN_1_migration.sql first.';
  end if;

  v_users   := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c, 'd', v_u_d, 'e', v_u_e, 'x', v_u_x);
  v_a       := quote_literal(v_u_a::text) || '::uuid';
  v_b       := quote_literal(v_u_b::text) || '::uuid';
  v_c       := quote_literal(v_u_c::text) || '::uuid';
  v_d       := quote_literal(v_u_d::text) || '::uuid';
  v_e       := quote_literal(v_u_e::text) || '::uuid';
  v_x       := quote_literal(v_u_x::text) || '::uuid';
  v_f       := quote_literal(v_o_f::text) || '::uuid';
  v_o       := quote_literal(v_o_o::text) || '::uuid';
  v_p       := quote_literal(v_o_p::text) || '::uuid';
  v_h       := quote_literal(v_o_h::text) || '::uuid';
  v_email1  := 'phase121-proof-invite1-' || v_tag || '@example.invalid';
  v_email2  := 'phase121-proof-invite2-' || v_tag || '@example.invalid';
  v_email3  := 'phase121-proof-invite3-' || v_tag || '@example.invalid';
  v_email4  := 'phase121-proof-invite4-' || v_tag || '@example.invalid';
  v_email_x := 'phase121-proof-x-' || v_tag || '@example.invalid';
  -- A share token known to this script only (64 hex characters), never printed.
  v_tok     := md5('phase121-a-' || v_tag || random()::text) || md5('phase121-b-' || v_tag || random()::text);

  -- ===== Setup (as the admin): pretend users, 4 organizations, memberships =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
           u.email, now(), '{}'::jsonb, '{}'::jsonb, now(), now()
      from (values (v_u_a, 'phase121-proof-a-' || v_tag || '@example.invalid'),
                   (v_u_b, 'phase121-proof-b-' || v_tag || '@example.invalid'),
                   (v_u_c, 'phase121-proof-c-' || v_tag || '@example.invalid'),
                   (v_u_d, 'phase121-proof-d-' || v_tag || '@example.invalid'),
                   (v_u_e, 'phase121-proof-e-' || v_tag || '@example.invalid'),
                   (v_u_x, v_email_x)) as u(id, email)
    union all
    select f.id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
           'phase121-proof-f' || f.n || '-' || v_tag || '@example.invalid', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
      from unnest(v_fill) with ordinality as f(id, n);
    insert into public.organizations (id, name, created_by)
    values (v_o_f, 'Phase 121 proof org F', v_u_a),
           (v_o_o, 'Phase 121 proof org O', v_u_c),
           (v_o_p, 'Phase 121 proof org P', v_u_d),
           (v_o_h, 'Phase 121 proof org H', v_u_e);
    insert into public.memberships (organization_id, user_id, role)
    values (v_o_f, v_u_a, 'owner'), (v_o_o, v_u_c, 'owner'), (v_o_p, v_u_d, 'owner'), (v_o_h, v_u_e, 'owner');
    insert into public.memberships (organization_id, user_id, role)
    select v_o_o, f.id, 'member' from unnest(v_fill[1:8]) as f(id);
    insert into public.memberships (organization_id, user_id, role)
    select v_o_h, f.id, 'member' from unnest(v_fill[1:11]) as f(id);
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 121 PROOF: could not create the pretend users and organizations (% %)', v_state, v_msg;
  end;

  -- H1. The pretend users exist with confirmed emails.
  select count(*) into v_n from auth.users u
   where (u.id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_x) or u.id = any (v_fill))
     and u.email_confirmed_at is not null;
  if v_n = 17 then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS 17 pretend users (A, B, C, D, E, X and 11 fillers) with confirmed emails';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users found: %s (expected 17)', v_n); end if;

  -- H2. Members per organization.
  select format('F=%s O=%s P=%s H=%s',
                (select count(*) from public.memberships m where m.organization_id = v_o_f),
                (select count(*) from public.memberships m where m.organization_id = v_o_o),
                (select count(*) from public.memberships m where m.organization_id = v_o_p),
                (select count(*) from public.memberships m where m.organization_id = v_o_h))
    into v_r;
  if v_r = 'F=1 O=9 P=1 H=12' then v_passes := v_passes + 1; v_report := v_report || E'\nH2 PASS members: F=1 O=9 P=1 H=12';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL members = %s', coalesce(v_r, '(none)')); end if;

  -- H3. No subscriptions for the pretend users and organizations yet.
  select count(*) into v_n from public.subscriptions s
   where s.user_id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_x) or s.user_id = any (v_fill)
      or s.organization_id in (v_o_f, v_o_o, v_o_p, v_o_h) or s.provider like 'proof121%';
  if v_n = 0 then v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS no proof subscriptions yet';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH3 FAIL proof subscriptions = %s (expected 0)', v_n); end if;

  -- H4. Free still has exactly today's 13 values (the whole rule depends on it).
  select string_agg(pe.entitlement_key || '=' ||
                    case when pe.kind = 'limit'
                         then case when pe.unlimited then 'unlimited' else coalesce(pe.limit_value::text, 'null') end
                         else coalesce(pe.switch_value::text, 'null') end,
                    ', ' order by pe.entitlement_key collate "C")
    into v_r
    from public.plan_entitlements pe where pe.plan_id = 'free';
  if v_r = v_free13 then v_passes := v_passes + 1; v_report := v_report || E'\nH4 PASS Free has exactly today''s 13 values';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH4 FAIL Free values = %s', coalesce(v_r, '(none)')); end if;

  -- H5. The 4 functions carry the Phase 121 bodies.
  select count(*) into v_n
    from (values ('private.org_seat_limit(uuid)',     'fe24a3451ba179124dba99478d3e2285'),
                 ('private.vault_limits(uuid,uuid)',  'fb5d73c62dc91811d3cb67ad4fe83c3e'),
                 ('private.share_limits(uuid,uuid)',  '2602e2ced426e8ce5abe060c2e7d938c'),
                 ('public.import_vault_deals(jsonb)', 'f7ad913f26599f00d53216e79276ef63')) as w(sig, m)
    join pg_proc pp on pp.oid = to_regprocedure(w.sig)
   where md5(replace(pp.prosrc, E'\r', '')) = w.m;
  if v_n = 4 then v_passes := v_passes + 1; v_report := v_report || E'\nH5 PASS the 4 changed functions have the Phase 121 bodies';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH5 FAIL Phase 121 bodies found: %s of 4 (run RUN_1_migration.sql)', v_n); end if;

  -- ===================== Steps, in order =====================
  -- s_actor: 'a', 'b', 'c', 'd', 'e', 'x' (that pretend user, role authenticated),
  --          'anon' or 'admin' (this SQL editor session).
  -- s_want:  'ok', an error key, or a SQLSTATE such as '42501'.
  -- s_value: the expected single value the step returns (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_value, st.s_extra
      from (values
        -- ---- (a) No subscription: exactly today's limits ----
        (10, 'admin', 'A (no subscription): vault_limits(A, none) = today''s',
             format(v_vl, v_a, 'null'), 'ok', v_free_vl, null::text),
        (11, 'admin', 'A in F (no subscription): vault_limits(A, F) = today''s',
             format(v_vl, v_a, v_f), 'ok', v_free_vl, null),
        (12, 'admin', 'vault_limits(none, none) = today''s',
             format(v_vl, 'null', 'null'), 'ok', v_free_vl, null),
        (13, 'admin', 'share_limits(A, none) = today''s',
             format(v_sl, v_a, 'null'), 'ok', v_free_sl, null),
        (14, 'admin', 'share_limits(A, F) = today''s',
             format(v_sl, v_a, v_f), 'ok', v_free_sl, null),
        (15, 'admin', 'share_limits(none, none) = today''s',
             format(v_sl, 'null', 'null'), 'ok', v_free_sl, null),
        (16, 'admin', 'org_seat_limit(F) = no limit (seat_limit not set, Free has unlimited seats)',
             format(v_seat, v_f), 'ok', 'unlimited', null),
        (17, 'admin', 'org_seat_limit of an organization that does not exist = no row (NULL), as before',
             format(v_seat, v_nobody), 'ok', 'unlimited', null),
        (18, 'admin', 'EVERY person on Free in this database gets today''s Vault caps',
             'select coalesce(string_agg(y.v, '', '' order by y.v collate "C"), ''(nobody)'') from (select distinct coalesce(x.vl_user_deals::text, ''unlimited'') || ''/'' || coalesce(x.vl_org_deals::text, ''unlimited'') || ''/'' || coalesce(x.vl_deal_bytes::text, ''unlimited'') as v from auth.users u cross join lateral private.vault_limits(u.id, null) x where private.user_plan(u.id) = ''free'') y',
             'ok', v_free_vl, null),
        (19, 'admin', 'EVERY person on Free in this database gets today''s sharing caps',
             'select coalesce(string_agg(y.v, '', '' order by y.v collate "C"), ''(nobody)'') from (select distinct coalesce(x.sl_enabled::text, ''null'') || ''/'' || coalesce(x.sl_links_per_deal::text, ''unlimited'') || ''/'' || coalesce(x.sl_open_per_user::text, ''unlimited'') || ''/'' || coalesce(x.sl_open_per_org::text, ''unlimited'') || ''/'' || coalesce(x.sl_created_per_day::text, ''unlimited'') || ''/'' || coalesce(x.sl_default_days::text, ''unlimited'') || ''/'' || coalesce(x.sl_max_days::text, ''unlimited'') || ''/'' || coalesce(x.sl_day_choices::text, ''null'') as v from auth.users u cross join lateral private.share_limits(u.id, null) x where private.user_plan(u.id) = ''free'') y',
             'ok', v_free_sl, null),
        (20, 'admin', 'EVERY organization on Free in this database gets today''s Vault caps',
             'select coalesce(string_agg(y.v, '', '' order by y.v collate "C"), ''(none)'') from (select distinct coalesce(x.vl_user_deals::text, ''unlimited'') || ''/'' || coalesce(x.vl_org_deals::text, ''unlimited'') || ''/'' || coalesce(x.vl_deal_bytes::text, ''unlimited'') as v from public.organizations o cross join lateral private.vault_limits(null, o.id) x where private.org_plan(o.id) = ''free'') y',
             'ok', v_free_vl, null),
        (21, 'admin', 'EVERY organization on Free: org_seat_limit = organizations.seat_limit (count that differ)',
             'select count(*)::text from public.organizations o where private.org_plan(o.id) = ''free'' and private.org_seat_limit(o.id) is distinct from o.seat_limit',
             'ok', '0', null),
        (22, 'admin', 'EVERY membership where person and organization are on Free gets today''s sharing caps',
             'select coalesce(string_agg(y.v, '', '' order by y.v collate "C"), ''(none)'') from (select distinct coalesce(x.sl_enabled::text, ''null'') || ''/'' || coalesce(x.sl_links_per_deal::text, ''unlimited'') || ''/'' || coalesce(x.sl_open_per_user::text, ''unlimited'') || ''/'' || coalesce(x.sl_open_per_org::text, ''unlimited'') || ''/'' || coalesce(x.sl_created_per_day::text, ''unlimited'') || ''/'' || coalesce(x.sl_default_days::text, ''unlimited'') || ''/'' || coalesce(x.sl_max_days::text, ''unlimited'') || ''/'' || coalesce(x.sl_day_choices::text, ''null'') as v from public.memberships m cross join lateral private.share_limits(m.user_id, m.organization_id) x where private.user_plan(m.user_id) = ''free'' and private.org_plan(m.organization_id) = ''free'') y',
             'ok', v_free_sl, null),
        (23, 'a', 'A saves a personal deal',
             'select set_config(''proof121.a1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P121 A personal 1'', ''{"face": 1000}'', ''{"price": 950}'') d), true)',
             'ok', null,
             format('select exists (select 1 from public.vault_deals d where d.id = %s and d.created_by = %s)', v_a1, v_a)),
        (24, 'a', 'A shares it for 30 days',
             format('select r.link_id::text from public.create_share_link(%s, 30) r', v_a1),
             'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.deal_id = %s and s.expires_at = s.created_at + interval ''30 days'')', v_a1)),
        (25, 'a', 'A cannot share it for 45 days (choices 1, 7, 30)',
             format('select r.link_id::text from public.create_share_link(%s, 45) r', v_a1),
             'invalid_expiry', null, null),
        (26, 'admin', 'Setup (admin): 4 more open links on that deal (5 in all)',
             format(v_links, v_a, 'null', 4, v_a1), 'ok', null, format(v_open, v_a1, 5)),
        (27, 'a', 'A cannot make a 6th open link on one deal (Free: 5)',
             format('select r.link_id::text from public.create_share_link(%s) r', v_a1),
             'share_limit', null, format(v_open, v_a1, 5)),
        (28, 'a', 'A cannot save a deal over 262144 bytes',
             v_big, 'deal_too_big', null, null),
        (29, 'admin', 'Setup (admin): A has 500 personal deals',
             format(v_bulk, 'null', v_a, 499), 'ok', null, format(v_personal, v_a, 500)),
        (30, 'a', 'A cannot save a 501st personal deal (Free: 500)',
             'select d.id::text from public.create_vault_deal(null, ''Bond'', ''P121 A 501'', ''{}'', ''{}'') d',
             'vault_full', null, format(v_personal, v_a, 500)),
        (31, 'a', 'A full vault and a too-big deal: deal_too_big comes first, as before',
             v_big, 'deal_too_big', null, null),
        (32, 'a', 'A cannot import 501 deals in one call',
             format(v_import, 501), 'import_too_big', null, null),
        (33, 'a', 'A may send 500 in one call (each one fails on its own: no calculator)',
             format(v_import, 500), 'ok', '0/0/500', format(v_personal, v_a, 500)),
        (34, 'a', 'A saves a deal in organization F',
             format('select d.id::text from public.create_vault_deal(%s, ''Murabaha'', ''P121 A in F'', ''{"cost": 500}'', ''{"profit": 50}'') d', v_f),
             'ok', null, format(v_orgdeals, v_f, 1)),
        (35, 'a', 'A invites someone to F (no seat limit)',
             format('select i.invitation_id::text from public.create_invitation(%s, %L) i', v_f, v_email1),
             'ok', null, null),
        (36, 'a', 'F''s seats: no limit, 1 member, 1 open invitation',
             format(v_seats, v_f), 'ok', 'unlimited/1/1', null),
        (37, 'a', 'A cannot save a deal in O (not a member): not_found first, as before',
             format('select d.id::text from public.create_vault_deal(%s, ''Bond'', ''P121 A in O'', ''{}'', ''{}'') d', v_o),
             'not_found', null, null),

        -- ---- (b) Live Pro and Team give the plan's values ----
        (40, 'admin', 'Setup (admin): B gets an active Pro subscription (20 days left)',
             v_ins || format('(%s, null, ''pro'', ''active'', now() - interval ''10 days'', now() + interval ''20 days'', ''proof121'')', v_b),
             'ok', null, format('select private.user_plan(%s) = ''pro''', v_b)),
        (41, 'admin', 'Setup (admin): O gets an active Team subscription (25 days left)',
             v_ins || format('(null, %s, ''team'', ''active'', now() - interval ''5 days'', now() + interval ''25 days'', ''proof121'')', v_o),
             'ok', null, format('select private.org_plan(%s) = ''team''', v_o)),
        (42, 'admin', 'vault_limits(B, none) = Pro: 5000 personal deals',
             format(v_vl, v_b, 'null'), 'ok', '5000/2000/262144', null),
        (43, 'admin', 'share_limits(B, none) = Pro: 10 per deal, 200 open, 200 a day',
             format(v_sl, v_b, 'null'), 'ok', 'true/10/200/200/200/7/30/{1,7,30}', null),
        (44, 'admin', 'vault_limits(C, O) = C''s Free personal cap, O''s Team cap of 10000',
             format(v_vl, v_c, v_o), 'ok', '500/10000/262144', null),
        (45, 'admin', 'share_limits(C, O) = Team per deal (10) and per organization (1000), C''s Free open and daily caps',
             format(v_sl, v_c, v_o), 'ok', 'true/10/50/1000/100/7/30/{1,7,30}', null),
        (46, 'admin', 'org_seat_limit(O) = Team''s 10 seats',
             format(v_seat, v_o), 'ok', '10', null),
        (47, 'c', 'C sees O''s seats: 10, 9 members, 0 open invitations',
             format(v_seats, v_o), 'ok', '10/9/0', null),
        (48, 'admin', 'Setup (admin): B has 600 personal deals',
             format(v_bulk, 'null', v_b, 600), 'ok', null, format(v_personal, v_b, 600)),
        (49, 'b', 'B saves a 601st personal deal (Pro: 5000)',
             'select set_config(''proof121.b1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P121 B 601'', ''{"face": 1}'', ''{"price": 1}'') d), true)',
             'ok', null, format(v_personal, v_b, 601)),
        (50, 'admin', 'Setup (admin): 9 open links on that deal',
             format(v_links, v_b, 'null', 9, v_b1), 'ok', null, format(v_open, v_b1, 9)),
        (51, 'b', 'B makes a 10th open link on one deal (Pro: 10)',
             format('select r.link_id::text from public.create_share_link(%s) r', v_b1),
             'ok', null, format(v_open, v_b1, 10)),
        (52, 'b', 'B cannot make an 11th',
             format('select r.link_id::text from public.create_share_link(%s) r', v_b1),
             'share_limit', null, format(v_open, v_b1, 10)),
        (53, 'admin', 'Setup (admin): O has 2000 deals',
             format(v_bulk, v_o, v_c, 2000), 'ok', null, format(v_orgdeals, v_o, 2000)),
        (54, 'c', 'C saves a 2001st deal in O (Team: 10000)',
             format('select set_config(''proof121.o1'', (select d.id::text from public.create_vault_deal(%s, ''Ijara'', ''P121 C in O'', ''{"cost": 300}'', ''{"rent": 10}'') d), true)', v_o),
             'ok', null, format(v_orgdeals, v_o, 2001)),
        (55, 'c', 'C invites one person to O: 9 members + 1 = 10 seats',
             format('select i.invitation_id::text from public.create_invitation(%s, %L) i', v_o, v_email2),
             'ok', null, null),
        (56, 'c', 'C cannot invite an 11th seat',
             format('select i.invitation_id::text from public.create_invitation(%s, %L) i', v_o, v_email3),
             'seat_limit', null,
             format('select not exists (select 1 from public.invitations i where i.organization_id = %s and i.email = %L)', v_o, v_email3)),
        (57, 'c', 'O''s seats now: 10, 9 members, 1 open invitation',
             format(v_seats, v_o), 'ok', '10/9/1', null),
        (58, 'admin', 'Setup (admin): Pro is retired (is_active = false)',
             'update public.plans set is_active = false where id = ''pro''', 'ok', null,
             format('select private.user_plan(%s) = ''pro''', v_b)),
        (59, 'admin', 'B keeps Pro''s values on a retired plan',
             format(v_vl, v_b, 'null'), 'ok', '5000/2000/262144', null),

        -- ---- (c) Unlimited (Enterprise) ----
        (60, 'admin', 'Setup (admin): D gets an active Enterprise subscription (no end)',
             v_ins || format('(%s, null, ''enterprise'', ''active'', now(), null, ''proof121'')', v_d),
             'ok', null, format('select private.user_plan(%s) = ''enterprise''', v_d)),
        (61, 'admin', 'Setup (admin): P gets an active Enterprise subscription (no end)',
             v_ins || format('(null, %s, ''enterprise'', ''active'', now(), null, ''proof121'')', v_p),
             'ok', null, format('select private.org_plan(%s) = ''enterprise''', v_p)),
        (62, 'admin', 'vault_limits(D, none): personal deals unlimited (NULL), size still 262144',
             format(v_vl, v_d, 'null'), 'ok', 'unlimited/2000/262144', null),
        (63, 'admin', 'vault_limits(D, P): personal and organization deals unlimited',
             format(v_vl, v_d, v_p), 'ok', 'unlimited/unlimited/262144', null),
        (64, 'admin', 'share_limits(D, none): per deal and open personal unlimited, 1000 a day',
             format(v_sl, v_d, 'null'), 'ok', 'true/unlimited/unlimited/200/1000/7/30/{1,7,30}', null),
        (65, 'admin', 'share_limits(D, P): per deal, open personal and open organization unlimited',
             format(v_sl, v_d, v_p), 'ok', 'true/unlimited/unlimited/unlimited/1000/7/30/{1,7,30}', null),
        (66, 'admin', 'org_seat_limit(P) = unlimited',
             format(v_seat, v_p), 'ok', 'unlimited', null),
        (67, 'admin', 'Setup (admin): D has 600 personal deals',
             format(v_bulk, 'null', v_d, 600), 'ok', null, format(v_personal, v_d, 600)),
        (68, 'd', 'D saves another personal deal (unlimited)',
             'select set_config(''proof121.d1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P121 D 601'', ''{"face": 2}'', ''{"price": 2}'') d), true)',
             'ok', null, format(v_personal, v_d, 601)),
        (69, 'admin', 'Setup (admin): P has 2100 deals',
             format(v_bulk, v_p, v_d, 2100), 'ok', null, format(v_orgdeals, v_p, 2100)),
        (70, 'd', 'D saves another deal in P (unlimited)',
             format('select d.id::text from public.create_vault_deal(%s, ''Bond'', ''P121 D in P'', ''{}'', ''{}'') d', v_p),
             'ok', null, format(v_orgdeals, v_p, 2101)),
        (71, 'admin', 'Setup (admin): 20 open links on D''s deal',
             format(v_links, v_d, 'null', 20, v_d1), 'ok', null, format(v_open, v_d1, 20)),
        (72, 'd', 'D makes a 21st open link on one deal (unlimited)',
             format('select r.link_id::text from public.create_share_link(%s) r', v_d1),
             'ok', null, format(v_open, v_d1, 21)),
        (73, 'd', 'D still cannot import 501 deals in one call (500 per call on every plan)',
             format(v_import, 501), 'import_too_big', null, null),
        (74, 'd', 'D still cannot save a deal over 262144 bytes',
             v_big, 'deal_too_big', null, null),
        (75, 'd', 'D still cannot share for 45 days (choices 1, 7, 30)',
             format('select r.link_id::text from public.create_share_link(%s, 45) r', v_d1),
             'invalid_expiry', null, null),
        (76, 'admin', 'Setup (admin): Enterprise link days and deal size set to unlimited',
             'update public.plan_entitlements set limit_value = null, unlimited = true where plan_id = ''enterprise'' and entitlement_key in (''share.max_days'', ''vault.deal_bytes'')',
             'ok', null,
             'select private.plan_limit(''enterprise'', ''share.max_days'') is null and private.plan_limit(''enterprise'', ''vault.deal_bytes'') is null'),
        (77, 'admin', 'Unlimited link days become the 90-day ceiling; the choices stay 1, 7, 30',
             format(v_sl, v_d, 'null'), 'ok', 'true/unlimited/unlimited/200/1000/7/90/{1,7,30}', null),
        (78, 'admin', 'Unlimited deal size is still 262144 bytes',
             format(v_vl, v_d, 'null'), 'ok', 'unlimited/2000/262144', null),
        (79, 'd', 'D still cannot save a deal over 262144 bytes (unlimited size is capped)',
             v_big, 'deal_too_big', null, null),
        (80, 'admin', 'Setup (admin): Enterprise links may last 1 day at most',
             'update public.plan_entitlements set limit_value = 1, unlimited = false where plan_id = ''enterprise'' and entitlement_key = ''share.max_days''',
             'ok', null, 'select private.plan_limit(''enterprise'', ''share.max_days'') = 1'),
        (81, 'admin', 'A 1-day maximum: default 1, maximum 1, choices {1}',
             format(v_sl, v_d, 'null'), 'ok', 'true/unlimited/unlimited/200/1000/1/1/{1}', null),
        (82, 'd', 'D shares with the default: a 1-day link',
             format('select r.link_id::text from public.create_share_link(%s) r', v_d1),
             'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.deal_id = %s and s.expires_at = s.created_at + interval ''1 day'')', v_d1)),
        (83, 'd', 'D cannot share for 7 days any more',
             format('select r.link_id::text from public.create_share_link(%s, 7) r', v_d1),
             'invalid_expiry', null, null),

        -- ---- (d) Expired, canceled, paused, out of grace: Free; grace: the plan ----
        (90, 'admin', 'Setup (admin): E has an expired Pro and a canceled Pro',
             v_ins || format('(%s, null, ''pro'', ''expired'', now() - interval ''70 days'', now() - interval ''40 days'', ''proof121''), (%s, null, ''pro'', ''canceled'', now() - interval ''30 days'', now() + interval ''5 days'', ''proof121'')', v_e, v_e),
             'ok', null, format('select private.user_plan(%s) = ''free''', v_e)),
        (91, 'admin', 'expired / canceled: vault_limits(E) = Free',
             format(v_vl, v_e, 'null'), 'ok', v_free_vl, null),
        (92, 'admin', 'expired / canceled: share_limits(E) = Free',
             format(v_sl, v_e, 'null'), 'ok', v_free_sl, null),
        (93, 'admin', 'Setup (admin): E also has a paused Pro (live, gives nothing)',
             v_ins || format('(%s, null, ''pro'', ''paused'', now() - interval ''5 days'', now() + interval ''25 days'', ''proof121'')', v_e),
             'ok', null, format('select private.user_plan(%s) = ''free''', v_e)),
        (94, 'admin', 'paused: vault_limits(E) = Free',
             format(v_vl, v_e, 'null'), 'ok', v_free_vl, null),
        (95, 'admin', 'Setup (admin): it becomes active, but its period ended 8 days ago',
             format('update public.subscriptions set status = ''active'', current_period_start = now() - interval ''38 days'', current_period_end = now() - interval ''8 days'' where user_id = %s and status = ''paused''', v_e),
             'ok', null, format('select private.user_plan(%s) = ''free''', v_e)),
        (96, 'admin', 'out of grace (8 days): vault_limits(E) = Free',
             format(v_vl, v_e, 'null'), 'ok', v_free_vl, null),
        (97, 'admin', 'Setup (admin): the period ended only 3 days ago (inside the 7-day grace)',
             format('update public.subscriptions set current_period_end = now() - interval ''3 days'' where user_id = %s and status = ''active''', v_e),
             'ok', null, format('select private.user_plan(%s) = ''pro''', v_e)),
        (98, 'admin', 'grace: vault_limits(E) = Pro',
             format(v_vl, v_e, 'null'), 'ok', '5000/2000/262144', null),
        (99, 'admin', 'Setup (admin): payment failed (past_due), still inside grace',
             format('update public.subscriptions set status = ''past_due'' where user_id = %s and status = ''active''', v_e),
             'ok', null, format('select private.user_plan(%s) = ''pro''', v_e)),
        (100, 'admin', 'past_due in grace: share_limits(E) = Pro',
             format(v_sl, v_e, 'null'), 'ok', 'true/10/200/200/200/7/30/{1,7,30}', null),
        (101, 'admin', 'Setup (admin): E cancels',
             format('update public.subscriptions set status = ''canceled'' where user_id = %s and status = ''past_due''', v_e),
             'ok', null, format('select private.user_plan(%s) = ''free''', v_e)),
        (102, 'admin', 'canceled: vault_limits(E) = Free again',
             format(v_vl, v_e, 'null'), 'ok', v_free_vl, null),
        (103, 'admin', 'Setup (admin): F has an expired Team and a paused Team',
             v_ins || format('(null, %s, ''team'', ''expired'', now() - interval ''60 days'', now() - interval ''30 days'', ''proof121''), (null, %s, ''team'', ''paused'', now() - interval ''5 days'', now() + interval ''25 days'', ''proof121'')', v_f, v_f),
             'ok', null, format('select private.org_plan(%s) = ''free''', v_f)),
        (104, 'admin', 'expired / paused Team: org_seat_limit(F) = no limit (Free)',
             format(v_seat, v_f), 'ok', 'unlimited', null),
        (105, 'admin', 'expired / paused Team: vault_limits(A, F) = Free',
             format(v_vl, v_a, v_f), 'ok', v_free_vl, null),
        (106, 'admin', 'Setup (admin): Enterprise loses its share.enabled value (a missing row)',
             'delete from public.plan_entitlements where plan_id = ''enterprise'' and entitlement_key = ''share.enabled''',
             'ok', null, 'select not private.plan_switch(''enterprise'', ''share.enabled'')'),
        (107, 'admin', 'A missing switch fails closed: sharing off for D',
             format(v_sl, v_d, 'null'), 'ok', 'false/unlimited/unlimited/200/1000/1/1/{1}', null),
        (108, 'd', 'D cannot share',
             format('select r.link_id::text from public.create_share_link(%s, 1) r', v_d1),
             'sharing_off', null, null),
        (109, 'admin', 'Setup (admin): Enterprise loses its vault.org_deals value (a missing row)',
             'delete from public.plan_entitlements where plan_id = ''enterprise'' and entitlement_key = ''vault.org_deals''',
             'ok', null, 'select private.plan_limit(''enterprise'', ''vault.org_deals'') = 0'),
        (110, 'admin', 'A missing limit fails closed: 0 deals for P (size still capped)',
             format(v_vl, v_d, v_p), 'ok', 'unlimited/0/262144', null),
        (111, 'd', 'D cannot save a deal in P; P''s 2101 deals stay',
             format('select d.id::text from public.create_vault_deal(%s, ''Bond'', ''P121 D in P 2'', ''{}'', ''{}'') d', v_p),
             'vault_full', null, format(v_orgdeals, v_p, 2101)),

        -- ---- (e) A lower limit than what is there blocks only new additions ----
        (120, 'admin', 'Setup (admin): B''s Pro expires',
             format('update public.subscriptions set status = ''expired'' where user_id = %s and status = ''active''', v_b),
             'ok', null, format('select private.user_plan(%s) = ''free''', v_b)),
        (121, 'admin', 'vault_limits(B) = Free again',
             format(v_vl, v_b, 'null'), 'ok', v_free_vl, null),
        (122, 'b', 'B (601 deals, Free cap 500) cannot save a new deal',
             'select d.id::text from public.create_vault_deal(null, ''Bond'', ''P121 B 602'', ''{}'', ''{}'') d',
             'vault_full', null, null),
        (123, 'admin', 'All 601 of B''s deals are still there',
             format('select count(*)::text from public.vault_deals d where d.organization_id is null and d.created_by = %s', v_b),
             'ok', '601', null),
        (124, 'b', 'B can still rename a deal',
             format('select d.title from public.update_vault_deal(%s, ''P121 B renamed'') d', v_b1),
             'ok', 'P121 B renamed', null),
        (125, 'b', 'B can still delete a deal',
             format('select public.delete_vault_deal((select d.id from public.vault_deals d where d.created_by = %s and d.organization_id is null and d.title = ''P121 bulk 1''))', v_b),
             'ok', null, format(v_personal, v_b, 600)),
        (126, 'b', 'B (10 open links on one deal, Free cap 5) cannot make another',
             format('select r.link_id::text from public.create_share_link(%s) r', v_b1),
             'share_limit', null, null),
        (127, 'admin', 'B''s 10 open links are still open',
             format('select count(*)::text from public.vault_share_links s where s.deal_id = %s and s.revoked_at is null and s.expires_at > now()', v_b1),
             'ok', '10', null),
        (128, 'admin', 'Setup (admin): one more of B''s open links, with a token this script knows',
             format('insert into public.vault_share_links (deal_id, organization_id, created_by, token_hash, snap_calculator_type, snap_title, snap_inputs, snap_results, expires_at) select d.id, d.organization_id, %s, private.hash_token(%L), d.calculator_type, d.title, d.inputs, d.results, now() + interval ''7 days'' from public.vault_deals d where d.id = %s', v_b, v_tok, v_b1),
             'ok', null, format(v_open, v_b1, 11)),
        (129, 'anon', 'A stranger can still open B''s link after the downgrade',
             format('select count(*)::text from public.open_share_link(%L)', v_tok),
             'ok', '1', null),
        (130, 'e', 'E invites X to H while H is Free (12 members, no limit)',
             format('select set_config(''proof121.tok'', (select i.invite_token from public.create_invitation(%s, %L) i), true)', v_h, v_email_x),
             'ok', null,
             format('select exists (select 1 from public.invitations i where i.organization_id = %s and i.email = %L and i.accepted_at is null)', v_h, v_email_x)),
        (131, 'admin', 'Setup (admin): H gets an active Team subscription (10 seats)',
             v_ins || format('(null, %s, ''team'', ''active'', now() - interval ''1 day'', now() + interval ''29 days'', ''proof121'')', v_h),
             'ok', null, format('select private.org_plan(%s) = ''team''', v_h)),
        (132, 'e', 'H''s seats: 10, 12 members, 1 open invitation (over the limit)',
             format(v_seats, v_h), 'ok', '10/12/1', null),
        (133, 'admin', 'Nobody was removed: H still has 12 members',
             format('select count(*)::text from public.memberships m where m.organization_id = %s', v_h),
             'ok', '12', null),
        (134, 'e', 'E cannot invite anyone else',
             format('select i.invitation_id::text from public.create_invitation(%s, %L) i', v_h, v_email4),
             'seat_limit', null, null),
        (135, 'x', 'X cannot accept the earlier invitation (no free seat)',
             format('select public.accept_invitation(%s)::text', v_tk),
             'seat_limit', null,
             format('select (select count(*) from public.memberships m where m.organization_id = %s) = 12', v_h)),
        (136, 'admin', 'Setup (admin): H''s manual override seat_limit = 20 (wins over Team''s 10)',
             format('update public.organizations set seat_limit = 20 where id = %s', v_h),
             'ok', null, format('select private.org_seat_limit(%s) = 20', v_h)),
        (137, 'x', 'X accepts now',
             format('select public.accept_invitation(%s)::text', v_tk),
             'ok', null,
             format('select exists (select 1 from public.memberships m where m.organization_id = %s and m.user_id = %s)', v_h, v_x)),
        (138, 'admin', 'Setup (admin): the override is removed again',
             format('update public.organizations set seat_limit = null where id = %s', v_h),
             'ok', null, null),
        (139, 'admin', 'Without the override, org_seat_limit(H) = Team''s 10 again',
             format(v_seat, v_h), 'ok', '10', null),

        -- ---- (f) A Free person inside a Team organization ----
        (140, 'admin', 'C is Free, O is Team',
             format('select private.user_plan(%s) || ''/'' || private.org_plan(%s)', v_c, v_o),
             'ok', 'free/team', null),
        (141, 'admin', 'vault_limits(C, none) = Free',
             format(v_vl, v_c, 'null'), 'ok', v_free_vl, null),
        (142, 'admin', 'share_limits(C, none) = Free',
             format(v_sl, v_c, 'null'), 'ok', v_free_sl, null),
        (143, 'admin', 'Setup (admin): C has 500 personal deals',
             format(v_bulk, 'null', v_c, 500), 'ok', null, format(v_personal, v_c, 500)),
        (144, 'c', 'C cannot save a 501st personal deal (Free, even inside a Team organization)',
             'select d.id::text from public.create_vault_deal(null, ''Bond'', ''P121 C 501'', ''{}'', ''{}'') d',
             'vault_full', null, format(v_personal, v_c, 500)),
        (145, 'c', 'C can still save in O (Team)',
             format('select d.id::text from public.create_vault_deal(%s, ''Bond'', ''P121 C in O 2'', ''{}'', ''{}'') d', v_o),
             'ok', null, format(v_orgdeals, v_o, 2002)),
        (146, 'admin', 'Setup (admin): C made 100 links in the last day (all revoked, so none is open)',
             format(v_links, v_c, 'now()', 100, v_o1), 'ok', null, format(v_open, v_o1, 0)),
        (147, 'c', 'C cannot share an O deal: C''s own Free daily cap (100) applies on a Team deal (D3)',
             format('select r.link_id::text from public.create_share_link(%s) r', v_o1),
             'share_limit', null, format(v_open, v_o1, 0)),

        -- ---- (g) Nothing else changed ----
        (150, 'anon', 'anon cannot call private.vault_limits',
             'select count(*)::text from private.vault_limits(null, null)', '42501', null, null),
        (151, 'a', 'A cannot call private.share_limits',
             'select count(*)::text from private.share_limits(null, null)', '42501', null, null),
        (152, 'a', 'A cannot call private.org_seat_limit',
             'select coalesce(private.org_seat_limit(null)::text, ''x'')', '42501', null, null),
        (153, 'a', 'A still cannot read the provider customer id of a subscription',
             'select count(provider_customer_id)::text from public.subscriptions', '42501', null, null),
        (154, 'admin', 'anon may still execute exactly the 5 functions it could after Phase 120',
             'select coalesce(string_agg(x.sig, '', '' order by x.sig collate "C"), ''(none)'') from (select pn.nspname::text || ''.'' || pp.proname::text || ''('' || oidvectortypes(pp.proargtypes) || '')'' as sig from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and has_function_privilege(''anon'', pp.oid, ''EXECUTE'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'')) x',
             'ok', 'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), public.profiles_set_updated_at(), public.rls_auto_enable()', null),
        (155, 'admin', 'No limit or plan function in schema public',
             'select coalesce(string_agg(pp.proname::text, '', '' order by pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and pp.proname in (''vault_limits'', ''share_limits'', ''org_seat_limit'', ''plan_limit'', ''plan_switch'', ''user_plan'', ''org_plan'', ''subscription_grants_plan'')',
             'ok', '(none)', null),
        (156, 'admin', 'Only the 3 limit functions name a Phase 120 table or function (besides user_plan / org_plan, Phase 122 public.create_api_key, Phase 123 public.check_api_key and Phase 124 public.my_plan)',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and pp.proname not in (''user_plan'', ''org_plan'') and not (pn.nspname = ''public'' and pp.proname in (''create_api_key'', ''check_api_key'', ''my_plan'')) and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M''',
             'ok', 'private.org_seat_limit, private.share_limits, private.vault_limits', null),
        (157, 'admin', 'Only the 3 limit functions call plan_limit / plan_switch (besides Phase 122 public.create_api_key, Phase 123 public.check_api_key and Phase 124 public.my_plan)',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and pp.proname not in (''plan_limit'', ''plan_switch'') and not (pn.nspname = ''public'' and pp.proname in (''create_api_key'', ''check_api_key'', ''my_plan'')) and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\m(plan_limit|plan_switch)\M''',
             'ok', 'private.org_seat_limit, private.share_limits, private.vault_limits', null),
        (158, 'admin', 'import_vault_deals is the Phase 117 body with only the batch-cap line changed',
             'select (md5(replace(replace(pp.prosrc, E''\r'', ''''), ''least(coalesce(v_limits.vl_user_deals, 500), 500)'', ''v_limits.vl_user_deals'')) = ''758d5d4b571201508567f98a9a647646'' and md5(replace(pp.prosrc, E''\r'', '''')) <> ''758d5d4b571201508567f98a9a647646'')::text from pg_proc pp where pp.oid = to_regprocedure(''public.import_vault_deals(jsonb)'')',
             'ok', 'true', null),
        (159, 'admin', 'The callers and the error functions are unchanged (bodies that differ from the repo)',
             'select coalesce(string_agg(w.sig, '', '' order by w.sig collate "C"), ''(none)'') from (values (''public.create_vault_deal(uuid,text,text,jsonb,jsonb,text[])'', ''379ea6f72e9f38a244f34e044ae173f1''), (''public.update_vault_deal(uuid,text,text[],jsonb,jsonb)'', ''246a4a2f9bec3bb057840a44e38c0784''), (''private.copy_saved_calculations_to_vault()'', ''c6f411d6cef8453d39a7e11a6b567f29''), (''public.create_share_link(uuid,integer,text)'', ''9ca7abb8f21dd1f40008fe4a3c53a471''), (''public.open_share_link(text)'', ''8229e466baaa5227fae94593f3d90f24''), (''public.create_invitation(uuid,text,text)'', ''4c25e111dba8307f9fb3d90e041f2eb2''), (''public.accept_invitation(text)'', ''c7844287206949c160baa266da2b89c0''), (''public.get_org_seats(uuid)'', ''4ffcf15fbed4f3c515c6947541861b1c''), (''private.vault_problem(text,text,jsonb,jsonb,text[],integer)'', ''82742c41841205ab5adf8d46a555abb2''), (''private.vault_error(text)'', ''09844ccf2625743ca1450cabcdc2bc49''), (''private.share_error(text)'', ''441e609807abb5b3aba5a688216f01d4''), (''private.raise_error(text)'', ''a851eca5c8b1d148be02d1ef7d3fed07'')) as w(sig, m) left join pg_proc pp on pp.oid = to_regprocedure(w.sig) where pp.oid is null or md5(replace(pp.prosrc, E''\r'', '''')) <> w.m',
             'ok', '(none)', null),
        (160, 'admin', 'The Phase 119 and 120 plan functions are unchanged (bodies that differ from the repo)',
             'select coalesce(string_agg(w.sig, '', '' order by w.sig collate "C"), ''(none)'') from (values (''private.plan_limit(text,text)'', ''c7dc3c48e802b658a532a847743f79b7''), (''private.plan_switch(text,text)'', ''443dd1074c1262f901c2fd1652637a13''), (''private.user_plan(uuid,timestamptz)'', ''c49f4eafe2ccb339fa580da5c2aa7a90''), (''private.org_plan(uuid,timestamptz)'', ''1dd41d1bf1146a15c7a71aab37134a8d''), (''private.subscription_grants_plan(text,timestamptz,timestamptz)'', ''1b3e0ea3ca4994a3f90df2233d3f8caa'')) as w(sig, m) left join pg_proc pp on pp.oid = to_regprocedure(w.sig) where pp.oid is null or md5(replace(pp.prosrc, E''\r'', '''')) <> w.m',
             'ok', '(none)', null),
        (161, 'admin', 'Grants: nobody but the owner runs the 3 limit functions; authenticated (not anon) runs import_vault_deals',
             'select bool_or(has_function_privilege(''anon'', pp.oid, ''EXECUTE''))::text || ''/'' || bool_or(has_function_privilege(''authenticated'', pp.oid, ''EXECUTE''))::text || ''/'' || bool_or(has_function_privilege(''public'', pp.oid, ''EXECUTE''))::text || ''/'' || has_function_privilege(''authenticated'', ''public.import_vault_deals(jsonb)'', ''EXECUTE'')::text || ''/'' || has_function_privilege(''anon'', ''public.import_vault_deals(jsonb)'', ''EXECUTE'')::text from pg_proc pp where pp.oid in (to_regprocedure(''private.vault_limits(uuid,uuid)''), to_regprocedure(''private.share_limits(uuid,uuid)''), to_regprocedure(''private.org_seat_limit(uuid)''))',
             'ok', 'false/false/false/true/false', null)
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
    else
      perform set_config('request.jwt.claims',
                         json_build_object('sub', v_users ->> v_step.s_actor, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', v_users ->> v_step.s_actor, true);
      set local role authenticated;
    end if;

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
  raise exception 'PHASE 121 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
