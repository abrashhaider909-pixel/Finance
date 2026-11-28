-- RUN 2: Phase 117 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the 6 pretend users,
-- their profiles, the organization, the deals, the saved_calculations rows they
-- write, the copy, and even the TRUNCATE attempts, which Postgres rolls back too).
-- Expected message: "PHASE 117 PROOF: 101 PASS, 0 FAIL" followed by 101 lines.
--
-- Pretend users A to F are created inside this script only, with
-- @example.invalid emails. Each step runs as one of them through
-- "set local role authenticated" plus a fake auth.uid() in request.jwt.claims,
-- so RLS and grants are really tested. The anon steps run as "set local role anon".
-- Steps marked "admin" run as this SQL editor session (nobody signed in): that is
-- how the copy from saved_calculations is run, and how the big setup inserts are done.
--
-- Starting point: A owner, B admin, C member, F member of one organization.
-- D is never a member (the outsider). E has only a personal vault.
-- Deal ids are kept only in transaction-local settings (proof117.*).
--
-- Expected refusals are reported as PASS only when they fail the right way:
--   * a key such as not_found / not_allowed / vault_full -> the error HINT must be that key;
--   * 42501 -> that SQLSTATE and a hint that is NOT one of our keys (Postgres adds
--              its own hint, or none). Every one of our refusals carries a key, so it
--              can never count here: a 42501 PASS is a real "permission denied" or
--              "violates row-level security".
--
-- The copy step (80) runs over the WHOLE saved_calculations table, real rows included,
-- inside this transaction. It is rolled back with everything else.
-- Needs public.saved_calculations with the columns the app uses (id, user_id,
-- calculator_type, title, inputs, results, created_at). If it is missing, the proof
-- stops at once and says so.
--
-- AFTER this proof passes, run the Phase 114, 115 and 116 proofs and verifies again.
-- Exactly THREE older rows now fail, ON PURPOSE (Phase 117 grants org_can to
-- authenticated, as the Phase 115 header said a later phase would):
--   * phase115/RUN_2_proof.sql step 65 "authenticated cannot call private.org_can (not
--     granted yet)" -> FAIL "it was allowed". So that proof ends "N-1 PASS, 1 FAIL".
--   * phase115/verify.sql and phase116/verify.sql, row "function private.org_can(uuid,text)":
--     authenticated=true instead of false -> 1 not ok in each.
-- Anything else that fails in those older files is a real problem.

begin;

do $proof$
declare
  v_tag       text := substr(md5(random()::text), 1, 10);
  v_u_a       uuid := gen_random_uuid();
  v_u_b       uuid := gen_random_uuid();
  v_u_c       uuid := gen_random_uuid();
  v_u_d       uuid := gen_random_uuid();
  v_u_e       uuid := gen_random_uuid();
  v_u_f       uuid := gen_random_uuid();
  v_nowhere   uuid := gen_random_uuid();
  v_users     jsonb;
  v_org       uuid;
  v_cnt_all   text := 'select count(*)::text from public.vault_deals d';
  v_cnt_org   text;
  v_imp_sql   text;
  v_imp1      jsonb;
  v_imp2      jsonb;
  v_imp501    jsonb;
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
    'invalid_deal', 'deal_too_big', 'vault_full', 'import_too_big'];
begin
  if to_regclass('public.saved_calculations') is null then
    raise exception 'PHASE 117 PROOF: public.saved_calculations does not exist. Nothing to prove for the copy and the grants; tell the developer.';
  end if;
  if to_regclass('public.vault_deals') is null then
    raise exception 'PHASE 117 PROOF: public.vault_deals does not exist. Run RUN_1_migration.sql first.';
  end if;

  v_users := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c,
                                'd', v_u_d, 'e', v_u_e, 'f', v_u_f);

  -- ===== Setup (as the admin): 6 pretend users with confirmed emails =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select (k.value)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           'phase117-proof-' || k.key || '-' || v_tag || '@example.invalid', now(),
           '{}'::jsonb, '{}'::jsonb, now(), now()
      from jsonb_each_text(v_users) k;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 117 PROOF: could not create the 6 pretend users (% %)', v_state, v_msg;
  end;

  -- A creates the organization (through the real function, as A).
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_u_a, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_u_a::text, true);
    set local role authenticated;
    v_org := public.create_organization('Phase 117 proof org');
    reset role;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    raise exception 'PHASE 117 PROOF: A could not create the organization (% % %)', v_state, v_hint, v_msg;
  end;

  -- B, C and F are added directly (setup only; invitations are proven in Phases 114 and 116).
  reset role;
  insert into public.memberships (organization_id, user_id, role)
  values (v_org, v_u_b, 'admin'), (v_org, v_u_c, 'member'), (v_org, v_u_f, 'member');

  v_cnt_org := format('select count(*)::text from public.vault_deals d where d.organization_id = %L', v_org);

  -- Import result as one line: imported/skipped/failed, then reason@index for each failure.
  v_imp_sql := 'select concat_ws(''/'', r.imported_count, r.skipped_count, r.failed_count) || '' '' || '
            || 'coalesce((select string_agg((f ->> ''reason'') || ''@'' || (f ->> ''index''), '','' '
            || 'order by (f ->> ''index'')::int) from jsonb_array_elements(r.failures) f), ''-'') '
            || 'from public.import_vault_deals(%L::jsonb) r';

  -- Three deals in the browser's own shape (one with a share_token, which is ignored).
  v_imp1 := jsonb_build_array(
    jsonb_build_object('id', 'local-1', 'calculator_type', 'Bond', 'title', 'P117 local 1',
                       'inputs', jsonb_build_object('face', 100), 'results', jsonb_build_object('price', 99),
                       'created_at', '2026-01-02T03:04:05Z', 'share_token', 'old-token', 'tags', jsonb_build_array('old')),
    jsonb_build_object('id', 'local-2', 'calculator_type', 'Zakat', 'title', 'P117 local 2',
                       'inputs', jsonb_build_object('wealth', 5000), 'results', jsonb_build_object('zakat', 125),
                       'created_at', '2026-02-03T04:05:06Z'),
    jsonb_build_object('id', 'local-3', 'calculator_type', 'Ijara', 'title', 'P117 local 3',
                       'inputs', jsonb_build_object('cost', 800), 'results', jsonb_build_object('rent', 20)));
  -- A mixed batch: index 0 already imported, 1 new, 2 has no inputs, 3 is not an
  -- object, 4 new, 5 repeats index 4 in the same batch.
  v_imp2 := jsonb_build_array(
    v_imp1 -> 0,
    jsonb_build_object('id', 'local-4', 'calculator_type', 'Bond', 'title', 'P117 local 4',
                       'inputs', jsonb_build_object('face', 400), 'results', jsonb_build_object('price', 390)),
    jsonb_build_object('id', 'local-5', 'calculator_type', 'Bond', 'title', 'P117 local 5',
                       'results', jsonb_build_object('price', 1)),
    to_jsonb('not a deal'::text),
    jsonb_build_object('id', 'local-6', 'calculator_type', 'Bond', 'title', 'P117 local 6',
                       'inputs', jsonb_build_object('face', 600), 'results', jsonb_build_object('price', 590)),
    jsonb_build_object('id', 'local-6', 'calculator_type', 'Bond', 'title', 'P117 local 6 again',
                       'inputs', jsonb_build_object('face', 600), 'results', jsonb_build_object('price', 590)));
  select jsonb_agg(jsonb_build_object('id', 'many-' || g)) into v_imp501 from generate_series(1, 501) g;

  -- H1. The 6 pretend users exist with confirmed emails.
  select count(*) into v_n from auth.users u
   where u.id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f) and u.email_confirmed_at is not null;
  if v_n = 6 then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS 6 pretend users with confirmed emails';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users found: %s (expected 6)', v_n); end if;

  -- H2. Starting members.
  select coalesce(string_agg(k.key || ':' || mm.role, ',' order by k.key), '') into v_r
    from jsonb_each_text(v_users) k
    join public.memberships mm on mm.user_id = (k.value)::uuid and mm.organization_id = v_org;
  if v_r = 'a:owner,b:admin,c:member,f:member' then
    v_passes := v_passes + 1; v_report := v_report || format(E'\nH2 PASS starting members %s', v_r);
  else
    v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL starting members %s (expected a:owner,b:admin,c:member,f:member)', v_r);
  end if;

  -- H3. The pretend users start with empty vaults.
  select count(*) into v_n from public.vault_deals d
   where d.created_by in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f) or d.organization_id = v_org;
  if v_n = 0 then v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS the pretend users start with no deals';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH3 FAIL the pretend users already have %s deals', v_n); end if;

  -- ===================== Steps, in order =====================
  -- s_actor: letter a-f (as that user, role authenticated), 'anon', or 'admin'
  --          (this SQL editor session, nobody signed in).
  -- s_want:  'ok', an error key, or the SQLSTATE '42501'.
  -- s_value: the expected single value the step returns (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_value, st.s_extra
      from (values
        -- ---- P. Personal deals: each person sees and changes only their own ----
        (10, 'a', 'A creates a personal deal',
             'select set_config(''proof117.pa1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P117 A personal'', ''{"face": 1000}'', ''{"price": 950}'', array[''alpha'']) d), true)',
             'ok', null::text,
             format('select exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid and d.organization_id is null and d.created_by = %L and d.tags = array[''alpha''])', v_u_a)),
        (11, 'e', 'E creates a personal deal',
             'select set_config(''proof117.pe1'', (select d.id::text from public.create_vault_deal(null, ''Zakat'', ''P117 E personal'', ''{"wealth": 9000}'', ''{"zakat": 225}'') d), true)',
             'ok', null, null),
        (12, 'a', 'A sees exactly 1 deal (their own)', v_cnt_all, 'ok', '1', null),
        (13, 'e', 'E sees exactly 1 deal (their own)', v_cnt_all, 'ok', '1', null),
        (14, 'e', 'E cannot see A''s deal by its id',
             'select count(*)::text from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid',
             'ok', '0', null),
        (15, 'e', 'E cannot rename A''s deal',
             'select public.update_vault_deal(current_setting(''proof117.pa1'', true)::uuid, ''hacked'')',
             'not_found', null,
             'select (select d.title from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid) = ''P117 A personal'''),
        (16, 'e', 'E cannot delete A''s deal',
             'select public.delete_vault_deal(current_setting(''proof117.pa1'', true)::uuid)',
             'not_found', null,
             'select exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid)'),
        (17, 'a', 'A renames and re-tags their own deal (trimmed; empty and repeated tags dropped)',
             'select d.title || '' '' || array_to_string(d.tags, ''|'') from public.update_vault_deal(current_setting(''proof117.pa1'', true)::uuid, ''  P117 A renamed  '', array['' x '', ''y'', '''', ''x'']) d',
             'ok', 'P117 A renamed x|y',
             'select (select d.updated_at >= d.created_at and d.inputs = ''{"face": 1000}''::jsonb from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid)'),
        (18, 'a', 'A cannot INSERT into vault_deals directly',
             format('insert into public.vault_deals (created_by, calculator_type, title) values (%L, ''Bond'', ''direct'')', v_u_a),
             '42501', null, null),
        (19, 'a', 'A cannot UPDATE their own row directly',
             'update public.vault_deals set title = ''direct'' where id = current_setting(''proof117.pa1'', true)::uuid',
             '42501', null,
             'select (select d.title from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid) = ''P117 A renamed'''),
        (20, 'a', 'A cannot DELETE their own row directly',
             'delete from public.vault_deals where id = current_setting(''proof117.pa1'', true)::uuid',
             '42501', null,
             'select exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid)'),
        (21, 'a', 'A cannot TRUNCATE vault_deals',
             'truncate public.vault_deals', '42501', null,
             'select exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid)'),
        (22, 'd', 'D (outsider) sees no deals at all', v_cnt_all, 'ok', '0', null),

        -- ---- O. Organization deals: everyone in it sees them; who may change which ----
        (30, 'c', 'C (member) creates an organization deal',
             format('select set_config(''proof117.oc1'', (select d.id::text from public.create_vault_deal(%L, ''Murabaha'', ''P117 C org'', ''{"cost": 500}'', ''{"profit": 50}'') d), true)', v_org),
             'ok', null,
             format('select exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.oc1'', true)::uuid and d.organization_id = %L and d.created_by = %L)', v_org, v_u_c)),
        (31, 'b', 'B (admin) creates an organization deal',
             format('select set_config(''proof117.ob1'', (select d.id::text from public.create_vault_deal(%L, ''Bond'', ''P117 B org'', ''{"face": 2000}'', ''{"price": 1900}'') d), true)', v_org),
             'ok', null, null),
        (32, 'f', 'F (member) creates an organization deal',
             format('select set_config(''proof117.of1'', (select d.id::text from public.create_vault_deal(%L, ''Ijara'', ''P117 F org'', ''{"cost": 300}'', ''{"rent": 10}'') d), true)', v_org),
             'ok', null, null),
        (33, 'f', 'F creates a personal deal',
             'select set_config(''proof117.pf1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P117 F personal'', ''{"face": 10}'', ''{"price": 9}'') d), true)',
             'ok', null, null),
        (34, 'a', 'A (owner) sees all 3 organization deals', v_cnt_org, 'ok', '3', null),
        (35, 'c', 'C (member) sees all 3 organization deals', v_cnt_org, 'ok', '3', null),
        (36, 'd', 'D (outsider) sees none of them', v_cnt_org, 'ok', '0', null),
        (37, 'd', 'D cannot add a deal to the organization',
             format('select public.create_vault_deal(%L, ''Bond'', ''intruder'', ''{}'', ''{}'')', v_org),
             'not_found', null, null),
        (38, 'd', 'D cannot rename B''s organization deal',
             'select public.update_vault_deal(current_setting(''proof117.ob1'', true)::uuid, ''hacked'')',
             'not_found', null, null),
        (39, 'c', 'C (member) cannot rename B''s deal',
             'select public.update_vault_deal(current_setting(''proof117.ob1'', true)::uuid, ''hacked'')',
             'not_allowed', null,
             'select (select d.title from public.vault_deals d where d.id = current_setting(''proof117.ob1'', true)::uuid) = ''P117 B org'''),
        (40, 'c', 'C (member) cannot delete B''s deal',
             'select public.delete_vault_deal(current_setting(''proof117.ob1'', true)::uuid)',
             'not_allowed', null,
             'select exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.ob1'', true)::uuid)'),
        (41, 'c', 'C (member) renames their own organization deal',
             'select d.title from public.update_vault_deal(current_setting(''proof117.oc1'', true)::uuid, ''P117 C mine'') d',
             'ok', 'P117 C mine', null),
        (42, 'b', 'B (admin) renames C''s deal (manage_vault)',
             'select d.title from public.update_vault_deal(current_setting(''proof117.oc1'', true)::uuid, ''P117 C by B'') d',
             'ok', 'P117 C by B', null),
        (43, 'a', 'A (owner) renames F''s deal (manage_vault)',
             'select d.title from public.update_vault_deal(current_setting(''proof117.of1'', true)::uuid, ''P117 F by A'') d',
             'ok', 'P117 F by A', null),
        (44, 'b', 'B (admin) deletes C''s deal (manage_vault)',
             'select public.delete_vault_deal(current_setting(''proof117.oc1'', true)::uuid)',
             'ok', null,
             'select not exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.oc1'', true)::uuid)'),
        (45, 'c', 'C (member) creates and deletes their own organization deal',
             format('select public.delete_vault_deal((select d.id from public.create_vault_deal(%L, ''Bond'', ''P117 C temp'', ''{}'', ''{}'') d))', v_org),
             'ok', null,
             format('select not exists (select 1 from public.vault_deals d where d.organization_id = %L and d.created_by = %L)', v_org, v_u_c)),
        (46, 'a', 'A sees 1 personal + 2 organization deals', v_cnt_all, 'ok', '3', null),
        (47, 'c', 'C (member) cannot see A''s personal deal',
             'select count(*)::text from public.vault_deals d where d.id = current_setting(''proof117.pa1'', true)::uuid',
             'ok', '0', null),
        (48, 'b', 'B (admin) cannot rename A''s personal deal',
             'select public.update_vault_deal(current_setting(''proof117.pa1'', true)::uuid, ''hacked'')',
             'not_found', null, null),
        (49, 'a', 'A (owner) cannot see F''s personal deal',
             'select count(*)::text from public.vault_deals d where d.id = current_setting(''proof117.pf1'', true)::uuid',
             'ok', '0', null),
        (50, 'a', 'Creating in an organization that does not exist: not_found',
             format('select public.create_vault_deal(%L, ''Bond'', ''x'', ''{}'', ''{}'')', v_nowhere),
             'not_found', null, null),

        -- ---- N. anon gets nothing; TRUNCATE is closed on saved_calculations ----
        (55, 'anon', 'anon cannot read vault_deals', v_cnt_all, '42501', null, null),
        (56, 'anon', 'anon cannot call create_vault_deal',
             'select public.create_vault_deal(null, ''Bond'', ''x'', ''{}'', ''{}'')', '42501', null, null),
        (57, 'anon', 'anon cannot call import_vault_deals',
             'select * from public.import_vault_deals(''[]'')', '42501', null, null),
        (58, 'anon', 'anon cannot call private.org_can',
             format('select private.org_can(%L, ''view_vault'')', v_org), '42501', null, null),
        (59, 'anon', 'anon cannot TRUNCATE vault_deals', 'truncate public.vault_deals', '42501', null, null),
        (60, 'anon', 'anon cannot read saved_calculations',
             'select count(*)::text from public.saved_calculations', '42501', null, null),
        (61, 'anon', 'anon cannot INSERT into saved_calculations',
             'insert into public.saved_calculations (title) values (''x'')', '42501', null, null),
        (62, 'anon', 'anon cannot TRUNCATE saved_calculations',
             'truncate public.saved_calculations', '42501', null, null),
        (63, 'b', 'B (signed in) cannot TRUNCATE saved_calculations',
             'truncate public.saved_calculations', '42501', null, null),
        (64, 'b', 'signed-in users may call private.org_can (the policy needs it): B admin may manage_vault',
             format('select private.org_can(%L, ''manage_vault'')::text', v_org), 'ok', 'true', null),
        (65, 'c', 'C member may not manage_vault',
             format('select private.org_can(%L, ''manage_vault'')::text', v_org), 'ok', 'false', null),

        -- ---- S. saved_calculations still works the way the app uses it today ----
        (70, 'a', 'A saves a calculation the way the app does (insert ... returning)',
             format('with s as (insert into public.saved_calculations (user_id, calculator_type, title, inputs, results) values (%L, ''Bond'', ''P117 saved A1'', ''{"face": 1000}'', ''{"price": 950}'') returning id) select set_config(''proof117.sa1'', (select s.id::text from s), true)', v_u_a),
             'ok', null, null),
        (71, 'a', 'A saves a second calculation',
             format('with s as (insert into public.saved_calculations (user_id, calculator_type, title, inputs, results) values (%L, ''Zakat'', ''P117 saved A2'', ''{"wealth": 1}'', ''{"zakat": 0}'') returning id) select set_config(''proof117.sa2'', (select s.id::text from s), true)', v_u_a),
             'ok', null, null),
        (72, 'e', 'E saves a calculation',
             format('with s as (insert into public.saved_calculations (user_id, calculator_type, title, inputs, results) values (%L, ''Ijara'', ''P117 saved E1'', ''{"cost": 1}'', ''{"rent": 1}'') returning id) select set_config(''proof117.se1'', (select s.id::text from s), true)', v_u_e),
             'ok', null, null),
        (73, 'a', 'A reads back both saved calculations',
             'select count(*)::text from public.saved_calculations s where s.id::text in (current_setting(''proof117.sa1'', true), current_setting(''proof117.sa2'', true))',
             'ok', '2', null),
        (74, 'e', 'E cannot read A''s saved calculation',
             'select count(*)::text from public.saved_calculations s where s.id::text = current_setting(''proof117.sa1'', true)',
             'ok', '0', null),
        (75, 'e', 'E''s delete of A''s saved calculation removes nothing',
             'delete from public.saved_calculations where id::text = current_setting(''proof117.sa1'', true)',
             'ok', null,
             'select exists (select 1 from public.saved_calculations s where s.id::text = current_setting(''proof117.sa1'', true))'),
        (76, 'd', 'D cannot save a calculation in A''s name (row-level security)',
             format('insert into public.saved_calculations (user_id, calculator_type, title, inputs, results) values (%L, ''Bond'', ''forged'', ''{}'', ''{}'')', v_u_a),
             '42501', null, null),

        -- ---- C. The copy from saved_calculations (admin, safe to re-run) ----
        (80, 'admin', 'Admin copies saved_calculations into the Vault (first run: 7 outcome rows)',
             'select count(*)::text from private.copy_saved_calculations_to_vault()',
             'ok', '7',
             format('select (select count(*) from public.vault_deals d where d.created_by = %L and d.organization_id is null and d.client_id like ''saved_calculations:%%'') = 2 and (select count(*) from public.vault_deals d where d.created_by = %L and d.organization_id is null and d.client_id like ''saved_calculations:%%'') = 1', v_u_a, v_u_e)),
        (81, 'admin', 'Second run copies nothing new (idempotent)',
             'select c.copy_count::text from private.copy_saved_calculations_to_vault() c where c.copy_outcome = ''copied''',
             'ok', '0',
             format('select (select count(*) from public.vault_deals d where d.created_by = %L and d.client_id like ''saved_calculations:%%'') = 2', v_u_a)),
        (82, 'a', 'A sees the copy with the same title, calculator and data, as a personal deal',
             'select count(*)::text from public.vault_deals d where d.client_id = ''saved_calculations:'' || current_setting(''proof117.sa1'', true) and d.organization_id is null and d.title = ''P117 saved A1'' and d.calculator_type = ''Bond'' and d.inputs = ''{"face": 1000}''::jsonb and d.results = ''{"price": 950}''::jsonb',
             'ok', '1', null),
        (83, 'e', 'E sees only their own copied deal (1)',
             'select count(*)::text from public.vault_deals d where d.client_id like ''saved_calculations:%''',
             'ok', '1', null),
        (84, 'a', 'Signed-in users cannot run the copy',
             'select * from private.copy_saved_calculations_to_vault()', '42501', null, null),
        (85, 'a', 'A deletes a saved calculation the way the app does; its Vault copy stays',
             format('delete from public.saved_calculations where id::text = current_setting(''proof117.sa1'', true) and user_id = %L', v_u_a),
             'ok', null,
             'select not exists (select 1 from public.saved_calculations s where s.id::text = current_setting(''proof117.sa1'', true)) and exists (select 1 from public.vault_deals d where d.client_id = ''saved_calculations:'' || current_setting(''proof117.sa1'', true))'),
        (86, 'admin', 'Third run after that delete: nothing new, nothing removed',
             'select c.copy_count::text from private.copy_saved_calculations_to_vault() c where c.copy_outcome = ''copied''',
             'ok', '0',
             format('select (select count(*) from public.vault_deals d where d.created_by = %L and d.client_id like ''saved_calculations:%%'') = 2', v_u_a)),

        -- ---- I. Importing browser deals (idempotent, reports imported/skipped/failed) ----
        (90, 'a', 'A imports 3 browser deals',
             format(v_imp_sql, v_imp1), 'ok', '3/0/0 -', null),
        (91, 'a', 'A imports the same 3 again: all skipped',
             format(v_imp_sql, v_imp1), 'ok', '0/3/0 -',
             format('select (select count(*) from public.vault_deals d where d.created_by = %L and d.client_id like ''local-%%'') = 3', v_u_a)),
        (92, 'a', 'A imports a mixed batch: 2 new, 2 skipped (1 old, 1 repeated), 2 failed',
             format(v_imp_sql, v_imp2), 'ok', '2/2/2 invalid_deal@2,invalid_deal@3',
             format('select (select string_agg(d.client_id, '','' order by d.client_id) from public.vault_deals d where d.created_by = %L and d.client_id like ''local-%%'') = ''local-1,local-2,local-3,local-4,local-6''', v_u_a)),
        (93, 'a', 'An imported deal keeps its date and tags; the old share token is not kept',
             format('select count(*)::text from public.vault_deals d where d.created_by = %L and d.client_id = ''local-1'' and d.created_at = ''2026-01-02T03:04:05Z''::timestamptz and d.tags = array[''old''] and d.title = ''P117 local 1'' and not (to_jsonb(d) ? ''share_token'') and not (d.inputs ? ''share_token'')', v_u_a),
             'ok', '1', null),
        (94, 'e', 'E imports a deal with the same id as A''s: ids are per person',
             format(v_imp_sql, jsonb_build_array(v_imp1 -> 0)), 'ok', '1/0/0 -', null),
        (95, 'a', 'Import of something that is not a list: invalid_deal',
             format('select * from public.import_vault_deals(%L::jsonb)', '{"id": "x"}'), 'invalid_deal', null, null),
        (96, 'a', 'Import of 501 deals at once: import_too_big',
             format('select * from public.import_vault_deals(%L::jsonb)', v_imp501), 'import_too_big', null,
             format('select not exists (select 1 from public.vault_deals d where d.created_by = %L and d.client_id like ''many-%%'')', v_u_a)),

        -- ---- L. Size limit, validation and caps (all read from private.vault_limits) ----
        (100, 'a', 'A saves a deal of exactly 262144 bytes (inputs + results)',
             'select set_config(''proof117.big'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P117 big'', jsonb_build_object(''b'', repeat(''x'', 262133)), ''{}'') d), true)',
             'ok', null,
             'select (select octet_length(d.inputs::text) + octet_length(d.results::text) from public.vault_deals d where d.id = current_setting(''proof117.big'', true)::uuid) = 262144'),
        (101, 'a', 'One byte more: deal_too_big',
             'select public.create_vault_deal(null, ''Bond'', ''P117 too big'', jsonb_build_object(''b'', repeat(''x'', 262134)), ''{}'')',
             'deal_too_big', null,
             format('select not exists (select 1 from public.vault_deals d where d.created_by = %L and d.title = ''P117 too big'')', v_u_a)),
        (102, 'a', 'Growing the big deal by one byte: deal_too_big',
             'select public.update_vault_deal(current_setting(''proof117.big'', true)::uuid, null, null, jsonb_build_object(''b'', repeat(''x'', 262134)))',
             'deal_too_big', null,
             'select (select octet_length(d.inputs::text) from public.vault_deals d where d.id = current_setting(''proof117.big'', true)::uuid) = 262142'),
        (103, 'a', 'Renaming the big deal is fine (size not changed)',
             'select d.title from public.update_vault_deal(current_setting(''proof117.big'', true)::uuid, ''P117 big renamed'') d',
             'ok', 'P117 big renamed', null),
        (104, 'a', 'Empty title: invalid_deal',
             'select public.create_vault_deal(null, ''Bond'', ''   '', ''{}'', ''{}'')', 'invalid_deal', null, null),
        (105, 'a', 'Inputs that are a list, not an object: invalid_deal',
             'select public.create_vault_deal(null, ''Bond'', ''x'', ''[1, 2]'', ''{}'')', 'invalid_deal', null, null),
        (106, 'a', '21 tags: invalid_deal',
             'select public.create_vault_deal(null, ''Bond'', ''x'', ''{}'', ''{}'', array(select ''t'' || g from generate_series(1, 21) g))',
             'invalid_deal', null, null),
        (107, 'a', 'A tag of 51 characters: invalid_deal',
             'select public.create_vault_deal(null, ''Bond'', ''x'', ''{}'', ''{}'', array[repeat(''t'', 51)])',
             'invalid_deal', null, null),
        (108, 'admin', 'Setup (admin): A''s personal vault is filled to 500',
             format('insert into public.vault_deals (created_by, calculator_type, title) select %L, ''Bond'', ''P117 filler '' || g from generate_series(1, 500 - (select count(*)::int from public.vault_deals d where d.organization_id is null and d.created_by = %L)) g', v_u_a, v_u_a),
             'ok', null,
             format('select (select count(*) from public.vault_deals d where d.organization_id is null and d.created_by = %L) = 500', v_u_a)),
        (109, 'a', 'A cannot save a 501st personal deal: vault_full',
             'select public.create_vault_deal(null, ''Bond'', ''P117 one too many'', ''{}'', ''{}'')', 'vault_full', null,
             format('select (select count(*) from public.vault_deals d where d.organization_id is null and d.created_by = %L) = 500', v_u_a)),
        (110, 'a', 'Importing a new deal while full: it fails with vault_full',
             format(v_imp_sql, jsonb_build_array(jsonb_build_object('id', 'local-new', 'calculator_type', 'Bond', 'title', 'P117 new', 'inputs', '{}'::jsonb, 'results', '{}'::jsonb))),
             'ok', '0/0/1 vault_full@0', null),
        (111, 'a', 'Re-importing an old deal while full: just skipped',
             format(v_imp_sql, jsonb_build_array(v_imp1 -> 0)), 'ok', '0/1/0 -', null),
        (112, 'a', 'A can still add an organization deal (separate cap)',
             format('select public.create_vault_deal(%L, ''Bond'', ''P117 A org'', ''{}'', ''{}'')', v_org), 'ok', null, null),
        (113, 'admin', 'Setup (admin): the organization vault is filled to 2000',
             format('insert into public.vault_deals (organization_id, created_by, calculator_type, title) select %L, %L, ''Bond'', ''P117 org filler '' || g from generate_series(1, 2000 - (select count(*)::int from public.vault_deals d where d.organization_id = %L)) g', v_org, v_u_a, v_org),
             'ok', null,
             format('select (select count(*) from public.vault_deals d where d.organization_id = %L) = 2000', v_org)),
        (114, 'c', 'C (member) cannot add a 2001st organization deal: vault_full',
             format('select public.create_vault_deal(%L, ''Bond'', ''P117 too many'', ''{}'', ''{}'')', v_org), 'vault_full', null, null),
        (115, 'b', 'B (admin) cannot either: vault_full',
             format('select public.create_vault_deal(%L, ''Bond'', ''P117 too many'', ''{}'', ''{}'')', v_org), 'vault_full', null,
             format('select (select count(*) from public.vault_deals d where d.organization_id = %L) = 2000', v_org)),
        (116, 'a', 'A deletes the big personal deal',
             'select public.delete_vault_deal(current_setting(''proof117.big'', true)::uuid)', 'ok', null, null),
        (117, 'a', 'Now A can save a personal deal again (back to 500)',
             'select public.create_vault_deal(null, ''Bond'', ''P117 room again'', ''{}'', ''{}'')', 'ok', null,
             format('select (select count(*) from public.vault_deals d where d.organization_id is null and d.created_by = %L) = 500', v_u_a)),
        (118, 'admin', 'The caps come from private.vault_limits: 500/2000/262144',
             format('select concat_ws(''/'', vl.vl_user_deals, vl.vl_org_deals, vl.vl_deal_bytes) from private.vault_limits(%L, %L) vl', v_u_a, v_org),
             'ok', '500/2000/262144', null),
        (119, 'b', 'Signed-in users cannot call private.vault_limits',
             format('select * from private.vault_limits(%L, null)', v_u_b), '42501', null, null),

        -- ---- M. Leaving the organization, deleting an account, deleting the organization ----
        (130, 'f', 'F leaves the organization',
             format('select public.leave_organization(%L)', v_org), 'ok', null, null),
        (131, 'f', 'F no longer sees any organization deal', v_cnt_org, 'ok', '0', null),
        (132, 'f', 'F can no longer rename the deal they made there',
             'select public.update_vault_deal(current_setting(''proof117.of1'', true)::uuid, ''hacked'')',
             'not_found', null,
             format('select exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.of1'', true)::uuid and d.organization_id = %L and d.created_by = %L and d.title = ''P117 F by A'')', v_org, v_u_f)),
        (133, 'f', 'F still has their personal deal',
             'select count(*)::text from public.vault_deals d where d.id = current_setting(''proof117.pf1'', true)::uuid',
             'ok', '1', null),
        (134, 'a', 'The organization keeps F''s deal: A (owner) renames it',
             'select d.title from public.update_vault_deal(current_setting(''proof117.of1'', true)::uuid, ''P117 F kept'') d',
             'ok', 'P117 F kept', null),
        (135, 'admin', 'F''s account is deleted: personal deal gone, organization deal kept with no creator',
             format('delete from auth.users u where u.id = %L', v_u_f), 'ok', null,
             'select not exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.pf1'', true)::uuid) and exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.of1'', true)::uuid and d.created_by is null)'),
        (136, 'c', 'C (member) still sees the creator-less deal',
             'select count(*)::text from public.vault_deals d where d.id = current_setting(''proof117.of1'', true)::uuid and d.created_by is null',
             'ok', '1', null),
        (137, 'c', 'C (member) cannot delete the creator-less deal (it is not theirs)',
             'select public.delete_vault_deal(current_setting(''proof117.of1'', true)::uuid)', 'not_allowed', null,
             'select exists (select 1 from public.vault_deals d where d.id = current_setting(''proof117.of1'', true)::uuid)'),
        (138, 'b', 'B (admin) can rename the creator-less deal',
             'select d.title from public.update_vault_deal(current_setting(''proof117.of1'', true)::uuid, ''P117 orphan'') d',
             'ok', 'P117 orphan', null),
        (139, 'a', 'A deletes the organization: all 2000 of its deals go with it',
             format('select public.delete_organization(%L)', v_org), 'ok', null,
             format('select not exists (select 1 from public.vault_deals d where d.organization_id = %L)', v_org)),
        (140, 'a', 'A''s 500 personal deals are untouched',
             'select count(*)::text from public.vault_deals d where d.organization_id is null', 'ok', '500', null),
        (141, 'e', 'E''s 3 personal deals are untouched (own, copied, imported)', v_cnt_all, 'ok', '3', null)
      ) as st(s_no, s_actor, s_label, s_sql, s_want, s_value, s_extra)
     order by st.s_no
  loop
    reset role;
    if v_step.s_actor = 'anon' then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      perform set_config('request.jwt.claim.sub', '', true);
      set local role anon;
    elsif v_step.s_actor = 'admin' then
      perform set_config('request.jwt.claims', '{}', true);
      perform set_config('request.jwt.claim.sub', '', true);
    else
      perform set_config('request.jwt.claims',
                         json_build_object('sub', v_users ->> v_step.s_actor, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', v_users ->> v_step.s_actor, true);
      set local role authenticated;
    end if;

    v_outcome := null;
    v_r := null;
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
  raise exception 'PHASE 117 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
