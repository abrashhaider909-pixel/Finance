-- RUN 2: Phase 118 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the 6 pretend users,
-- their profiles, the organization, the deals, the share links, the view counts,
-- and the purge, which here runs over the whole table and is rolled back too).
-- Expected message: "PHASE 118 PROOF: 127 PASS, 0 FAIL" followed by 127 lines.
--
-- Pretend users A to F are created inside this script only, with
-- @example.invalid emails. Each step runs as one of them through
-- "set local role authenticated" plus a fake auth.uid() in request.jwt.claims,
-- so RLS and grants are really tested. The anon steps run as "set local role anon"
-- (a stranger who is not signed in). Steps marked "admin" run as this SQL editor
-- session (nobody signed in): that is how the setup inserts are done (filling caps,
-- making a link look expired) and how the purge is run.
--
-- Starting point: A owner, B admin, C member, F admin of one organization.
-- D is never a member (the outsider). E has only a personal vault.
-- Deal ids, link ids and tokens are kept only in transaction-local settings (proof118.*).
--
-- Expected refusals are reported as PASS only when they fail the right way:
--   * a key such as not_found / not_allowed / share_limit -> the error HINT must be that key;
--   * a SQLSTATE such as 42501 (permission denied), 23514 (check) or 23505 (unique) ->
--     that SQLSTATE and a hint that is NOT one of our keys (Postgres adds its own hint,
--     or none). Every one of our refusals carries a key, so it can never count here.
-- A "blank answer" from open_share_link is printed as [] (zero rows). Every token that
-- is not an open link must give exactly that, for anon and for signed-in users alike.
--
-- AFTER this proof passes, run supabase/phase117/RUN_2_proof.sql again: it must still
-- say "PHASE 117 PROOF: 101 PASS, 0 FAIL" (Phase 118 changes nothing it tests).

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
  v_fake      text := md5(random()::text) || md5(random()::text);
  v_users     jsonb;
  v_org       uuid;
  -- Deal ids, as SQL expressions read from the transaction-local settings.
  v_pa1       text := 'current_setting(''proof118.pa1'', true)::uuid';
  v_oa1       text := 'current_setting(''proof118.oa1'', true)::uuid';
  v_oc1       text := 'current_setting(''proof118.oc1'', true)::uuid';
  v_pe1       text := 'current_setting(''proof118.pe1'', true)::uuid';
  v_pe2       text := 'current_setting(''proof118.pe2'', true)::uuid';
  v_pf1       text := 'current_setting(''proof118.pf1'', true)::uuid';
  -- A token (%s = its name) and a link id (%s = its name), as SQL expressions.
  v_t         text := 'current_setting(''proof118.t_%s'', true)';
  v_l         text := 'current_setting(''proof118.l_%s'', true)::uuid';
  -- Makes a link and keeps its token and id: %1$s = name, %2$s = create_share_link arguments.
  v_mk        text := 'select set_config(''proof118.t_%1$s'', r.share_token, true) || set_config(''proof118.l_%1$s'', r.link_id::text, true) from public.create_share_link(%2$s) r';
  -- What open_share_link answers, as text: [] for zero rows. %s = the token expression.
  v_open      text := 'select coalesce(jsonb_agg(to_jsonb(r))::text, ''[]'') from public.open_share_link(%s) r';
  v_nopen     text := 'select count(*)::text from public.open_share_link(%s) r';
  v_blank     text := '(select coalesce(jsonb_agg(to_jsonb(r))::text, ''[]'') from public.open_share_link(%s) r)';
  -- How many links the caller can see (RLS).
  v_links     text := 'select count(s.id)::text from public.vault_share_links s';
  -- Admin filler: %1$s created_by, %2$s revoked_at, %3$s how many, %4$s deal.
  v_fill      text := 'insert into public.vault_share_links (deal_id, organization_id, created_by, token_hash, snap_calculator_type, snap_title, snap_inputs, snap_results, expires_at, revoked_at) select d.id, d.organization_id, %1$s, sha256(convert_to(gen_random_uuid()::text || g::text, ''UTF8'')), d.calculator_type, d.title, d.inputs, d.results, now() + interval ''7 days'', %2$s from public.vault_deals d, generate_series(1, %3$s) g where d.id = %4$s';
  -- Admin single insert: %1$s created_by, %2$s token_hash, %3$s expires_at, %4$s deal.
  v_ins       text := 'insert into public.vault_share_links (deal_id, organization_id, created_by, token_hash, snap_calculator_type, snap_title, snap_inputs, snap_results, created_at, expires_at) select d.id, d.organization_id, %1$s, %2$s, d.calculator_type, d.title, d.inputs, d.results, now(), %3$s from public.vault_deals d where d.id = %4$s';
  v_rnd_hash  text := 'sha256(convert_to(gen_random_uuid()::text, ''UTF8''))';
  v_open_of   text := 'select count(*)::int from public.vault_share_links s where s.deal_id = %s and s.revoked_at is null and s.expires_at > now()';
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
  if to_regclass('public.vault_share_links') is null then
    raise exception 'PHASE 118 PROOF: public.vault_share_links does not exist. Run RUN_1_migration.sql first.';
  end if;

  v_users := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c,
                                'd', v_u_d, 'e', v_u_e, 'f', v_u_f);

  -- ===== Setup (as the admin): 6 pretend users with confirmed emails =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select (k.value)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           'phase118-proof-' || k.key || '-' || v_tag || '@example.invalid', now(),
           '{}'::jsonb, '{}'::jsonb, now(), now()
      from jsonb_each_text(v_users) k;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 118 PROOF: could not create the 6 pretend users (% %)', v_state, v_msg;
  end;

  -- A creates the organization (through the real function, as A).
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_u_a, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_u_a::text, true);
    set local role authenticated;
    v_org := public.create_organization('Phase 118 proof org');
    reset role;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    raise exception 'PHASE 118 PROOF: A could not create the organization (% % %)', v_state, v_hint, v_msg;
  end;

  -- B, C and F are added directly (setup only; invitations are proven in Phases 114 and 116).
  reset role;
  insert into public.memberships (organization_id, user_id, role)
  values (v_org, v_u_b, 'admin'), (v_org, v_u_c, 'member'), (v_org, v_u_f, 'admin');

  -- H1. The 6 pretend users exist with confirmed emails.
  select count(*) into v_n from auth.users u
   where u.id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f) and u.email_confirmed_at is not null;
  if v_n = 6 then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS 6 pretend users with confirmed emails';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users found: %s (expected 6)', v_n); end if;

  -- H2. Starting members.
  select coalesce(string_agg(k.key || ':' || mm.role, ',' order by k.key), '') into v_r
    from jsonb_each_text(v_users) k
    join public.memberships mm on mm.user_id = (k.value)::uuid and mm.organization_id = v_org;
  if v_r = 'a:owner,b:admin,c:member,f:admin' then
    v_passes := v_passes + 1; v_report := v_report || format(E'\nH2 PASS starting members %s', v_r);
  else
    v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL starting members %s (expected a:owner,b:admin,c:member,f:admin)', v_r);
  end if;

  -- H3. The pretend users start with no share links.
  select count(*) into v_n from public.vault_share_links s
   where s.created_by in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f) or s.organization_id = v_org;
  if v_n = 0 then v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS the pretend users start with no share links';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH3 FAIL the pretend users already have %s share links', v_n); end if;

  -- ===================== Steps, in order =====================
  -- s_actor: letter a-f (as that user, role authenticated), 'anon', or 'admin'
  --          (this SQL editor session, nobody signed in).
  -- s_want:  'ok', an error key, or a SQLSTATE such as '42501'.
  -- s_value: the expected single value the step returns (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_value, st.s_extra
      from (values
        -- ---- D. Deals to share (through the Phase 117 functions) ----
        (10, 'a', 'A creates a personal deal (tag secret-tag)',
             'select set_config(''proof118.pa1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P118 A personal'', ''{"face": 1000}'', ''{"price": 950}'', array[''secret-tag'']) d), true)',
             'ok', null::text, null::text),
        (11, 'a', 'A creates an organization deal (tag org-tag)',
             format('select set_config(''proof118.oa1'', (select d.id::text from public.create_vault_deal(%L, ''Murabaha'', ''P118 A org'', ''{"cost": 500}'', ''{"profit": 50}'', array[''org-tag'']) d), true)', v_org),
             'ok', null, null),
        (12, 'c', 'C (member) creates an organization deal',
             format('select set_config(''proof118.oc1'', (select d.id::text from public.create_vault_deal(%L, ''Ijara'', ''P118 C org'', ''{"cost": 300}'', ''{"rent": 10}'') d), true)', v_org),
             'ok', null, null),
        (13, 'e', 'E creates a personal deal',
             'select set_config(''proof118.pe1'', (select d.id::text from public.create_vault_deal(null, ''Zakat'', ''P118 E personal'', ''{"wealth": 9000}'', ''{"zakat": 225}'') d), true)',
             'ok', null, null),
        (14, 'f', 'F creates a personal deal',
             'select set_config(''proof118.pf1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P118 F personal'', ''{"face": 10}'', ''{"price": 9}'') d), true)',
             'ok', null, null),

        -- ---- K. Who may make a link; expiry and title rules ----
        (20, 'a', 'A shares their personal deal (default 7 days); only the hash is stored, the snapshot is taken',
             format(v_mk, 'pa1', v_pa1), 'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.deal_id = %s and s.organization_id is null and s.created_by = %L and s.expires_at = s.created_at + interval ''7 days'' and s.snap_title = ''P118 A personal'' and s.snap_calculator_type = ''Bond'' and s.snap_inputs = ''{"face": 1000}''::jsonb and s.snap_results = ''{"price": 950}''::jsonb and s.view_count = 0 and s.token_hash = sha256(convert_to(%s, ''UTF8'')) and %s ~ ''^[0-9a-f]{64}$'' and position(%s in s::text) = 0)',
                    format(v_l, 'pa1'), v_pa1, v_u_a, format(v_t, 'pa1'), format(v_t, 'pa1'), format(v_t, 'pa1'))),
        (21, 'a', 'A (owner) shares an organization deal for 30 days with a title override (trimmed; the deal keeps its title)',
             format(v_mk, 'oa1', v_oa1 || ', 30, ''  P118 shared title  '''), 'ok', null,
             format('select exists (select 1 from public.vault_share_links s join public.vault_deals d on d.id = s.deal_id where s.id = %s and s.organization_id = %L and s.created_by = %L and s.expires_at = s.created_at + interval ''30 days'' and s.snap_title = ''P118 shared title'' and d.title = ''P118 A org'')',
                    format(v_l, 'oa1'), v_org, v_u_a)),
        (22, 'b', 'B (admin) shares C''s organization deal for 1 day',
             format(v_mk, 'oc1', v_oc1 || ', 1'), 'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.organization_id = %L and s.created_by = %L and s.expires_at = s.created_at + interval ''1 day'')',
                    format(v_l, 'oc1'), v_org, v_u_b)),
        (23, 'c', 'C (member) cannot share even their own organization deal',
             format('select public.create_share_link(%s)', v_oc1), 'not_allowed', null,
             format('select not exists (select 1 from public.vault_share_links s where s.created_by = %L)', v_u_c)),
        (24, 'd', 'D (outsider) cannot share an organization deal',
             format('select public.create_share_link(%s)', v_oa1), 'not_found', null, null),
        (25, 'd', 'D cannot share A''s personal deal',
             format('select public.create_share_link(%s)', v_pa1), 'not_found', null, null),
        (26, 'b', 'B (admin) cannot share A''s personal deal',
             format('select public.create_share_link(%s)', v_pa1), 'not_found', null, null),
        (27, 'e', 'E shares their personal deal',
             format(v_mk, 'pe1', v_pe1), 'ok', null, null),
        (28, 'a', 'Expiry of 2 days: invalid_expiry',
             format('select public.create_share_link(%s, 2)', v_pa1), 'invalid_expiry', null, null),
        (29, 'a', 'Expiry of 31 days: invalid_expiry',
             format('select public.create_share_link(%s, 31)', v_pa1), 'invalid_expiry', null, null),
        (30, 'a', 'Expiry of 90 days: invalid_expiry (the plan maximum is 30)',
             format('select public.create_share_link(%s, 90)', v_pa1), 'invalid_expiry', null, null),
        (31, 'a', 'A blank title override: invalid_title',
             format('select public.create_share_link(%s, 7, ''   '')', v_pa1), 'invalid_title', null, null),
        (32, 'a', 'A title override of 201 characters: invalid_title',
             format('select public.create_share_link(%s, 7, repeat(''t'', 201))', v_pa1), 'invalid_title', null,
             format('select (%s) = 1', format(v_open_of, v_pa1))),
        (33, 'a', 'Sharing a deal that does not exist: not_found',
             format('select public.create_share_link(%L)', v_nowhere), 'not_found', null, null),
        (34, 'f', 'F (admin) shares A''s organization deal',
             format(v_mk, 'f', v_oa1), 'ok', null, null),
        (35, 'f', 'F shares their personal deal',
             format(v_mk, 'pf1', v_pf1), 'ok', null, null),

        -- ---- R. The public read: only the safe columns, the same blank answer for the rest ----
        (40, 'anon', 'A stranger (anon) opens A''s personal link: calculator, title, inputs, results',
             format('select r.title || ''|'' || r.calculator_type || ''|'' || r.inputs::text || ''|'' || r.results::text from public.open_share_link(%s) r', format(v_t, 'pa1')),
             'ok', 'P118 A personal|Bond|{"face": 1000}|{"price": 950}', null),
        (41, 'anon', 'The answer has exactly these 6 columns',
             format('select string_agg(k, '','' order by k collate "C") from jsonb_object_keys((select to_jsonb(r) from public.open_share_link(%s) r)) k', format(v_t, 'pa1')),
             'ok', 'calculator_type,expires_at,inputs,results,shared_at,title', null),
        (42, 'admin', 'open_share_link is declared with exactly these columns',
             'select pg_get_function_result(''public.open_share_link(text)''::regprocedure)',
             'ok', 'TABLE(calculator_type text, title text, inputs jsonb, results jsonb, shared_at timestamp with time zone, expires_at timestamp with time zone)', null),
        (43, 'anon', 'An organization link shows the title override and nothing else: no organization name or id, no tags, no emails, no user, deal or link id',
             format('select (r.title = ''P118 shared title'' and r.calculator_type = ''Murabaha'' and position(%L in x.j) = 0 and position(''org-tag'' in x.j) = 0 and position(%L in x.j) = 0 and position(%L in x.j) = 0 and position(%L in x.j) = 0 and position(current_setting(''proof118.oa1'', true) in x.j) = 0 and position(current_setting(''proof118.l_oa1'', true) in x.j) = 0)::text from public.open_share_link(%s) r, lateral (select to_jsonb(r)::text as j) x',
                    'Phase 118 proof org', v_tag, v_org::text, v_u_a::text, format(v_t, 'oa1')),
             'ok', 'true', null),
        (44, 'd', 'A signed-in visitor (D, not a member) with the link sees the same snapshot',
             format('select r.title from public.open_share_link(%s) r', format(v_t, 'oa1')),
             'ok', 'P118 shared title', null),
        (45, 'anon', 'The token works in capitals and with spaces around it',
             format(v_nopen, format('''  '' || upper(%s) || ''  ''', format(v_t, 'pa1'))),
             'ok', '1', null),
        (46, 'anon', 'Malformed token: blank answer',
             format(v_open, quote_literal('not-a-token')), 'ok', '[]', null),
        (47, 'anon', 'Unknown token (right shape): the same blank answer',
             format(v_open, quote_literal(v_fake)), 'ok', '[]', null),
        (48, 'd', 'Unknown token for a signed-in outsider: the same blank answer',
             format(v_open, quote_literal(v_fake)), 'ok', '[]', null),
        (49, 'anon', 'No token at all (null): the same blank answer',
             format(v_open, 'null'), 'ok', '[]', null),
        (50, 'anon', 'A real token missing its last character: the same blank answer',
             format(v_open, format('left(%s, 63)', format(v_t, 'pa1'))), 'ok', '[]', null),

        -- ---- V. View count: approximate, at most once a minute, nothing about the viewer ----
        (55, 'admin', 'Three opens within the same minute count as 1 view',
             format('select s.view_count::text || ''/'' || (s.last_viewed_at is not null)::text from public.vault_share_links s where s.id = %s', format(v_l, 'pa1')),
             'ok', '1/true', null),
        (56, 'admin', 'Setup (admin): the last view is made 2 minutes old',
             format('update public.vault_share_links s set last_viewed_at = now() - interval ''2 minutes'' where s.id = %s', format(v_l, 'pa1')),
             'ok', null, null),
        (57, 'anon', 'The stranger opens the link again',
             format(v_nopen, format(v_t, 'pa1')), 'ok', '1', null),
        (58, 'admin', 'Now it counts as a second view',
             format('select s.view_count::text from public.vault_share_links s where s.id = %s', format(v_l, 'pa1')),
             'ok', '2', null),

        -- ---- L. Listing links: RLS and column grants ----
        (60, 'a', 'A (owner) sees their personal link and all 3 organization links', v_links, 'ok', '4', null),
        (61, 'b', 'B (admin) sees the 3 organization links (whoever made them)', v_links, 'ok', '3', null),
        (62, 'c', 'C (member) sees no links', v_links, 'ok', '0', null),
        (63, 'd', 'D (outsider) sees no links', v_links, 'ok', '0', null),
        (64, 'e', 'E sees only their own link', v_links, 'ok', '1', null),
        (65, 'a', 'A cannot read token_hash',
             'select count(s.token_hash)::text from public.vault_share_links s', '42501', null, null),
        (66, 'a', 'A cannot read the snapshot columns',
             'select count(s.snap_title)::text from public.vault_share_links s', '42501', null, null),
        (67, 'a', 'A cannot select * from the table',
             'select count(*)::text from (select * from public.vault_share_links) x', '42501', null, null),
        (68, 'a', 'A can read the 9 listed columns of their link',
             format('select count(*)::text from (select s.id, s.deal_id, s.organization_id, s.created_by, s.created_at, s.expires_at, s.revoked_at, s.view_count, s.last_viewed_at from public.vault_share_links s where s.id = %s) x', format(v_l, 'pa1')),
             'ok', '1', null),
        (69, 'a', 'A cannot INSERT a link directly',
             format('insert into public.vault_share_links (deal_id, created_by, token_hash, snap_calculator_type, snap_title, snap_inputs, snap_results, expires_at) values (%s, %L, sha256(''x''::bytea), ''Bond'', ''x'', ''{}'', ''{}'', now() + interval ''1 day'')', v_pa1, v_u_a),
             '42501', null, null),
        (70, 'a', 'A cannot UPDATE a link directly',
             format('update public.vault_share_links set revoked_at = now() where id = %s', format(v_l, 'pa1')),
             '42501', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.revoked_at is null)', format(v_l, 'pa1'))),
        (71, 'a', 'A cannot DELETE a link directly',
             format('delete from public.vault_share_links where id = %s', format(v_l, 'pa1')),
             '42501', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s)', format(v_l, 'pa1'))),
        (72, 'a', 'A cannot TRUNCATE the table',
             'truncate public.vault_share_links', '42501', null, null),

        -- ---- X. Revoking ----
        (75, 'c', 'C (member) cannot revoke an organization link',
             format('select public.revoke_share_link(%s)', format(v_l, 'oa1')), 'not_allowed', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.revoked_at is null)', format(v_l, 'oa1'))),
        (76, 'd', 'D (outsider) cannot revoke it',
             format('select public.revoke_share_link(%s)', format(v_l, 'oa1')), 'not_found', null, null),
        (77, 'e', 'E cannot revoke A''s personal link',
             format('select public.revoke_share_link(%s)', format(v_l, 'pa1')), 'not_found', null, null),
        (78, 'b', 'B (admin) cannot revoke A''s personal link',
             format('select public.revoke_share_link(%s)', format(v_l, 'pa1')), 'not_found', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.revoked_at is null)', format(v_l, 'pa1'))),
        (79, 'b', 'B (admin) revokes A''s organization link',
             format('select public.revoke_share_link(%s)', format(v_l, 'oa1')), 'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.revoked_at is not null)', format(v_l, 'oa1'))),
        (80, 'b', 'Revoking it again is fine and changes nothing',
             format('select public.revoke_share_link(%s)', format(v_l, 'oa1')), 'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.revoked_at is not null)', format(v_l, 'oa1'))),
        (81, 'anon', 'Revoked link: the same blank answer',
             format(v_open, format(v_t, 'oa1')), 'ok', '[]', null),
        (82, 'a', 'Revoking a link that does not exist: not_found',
             format('select public.revoke_share_link(%L)', v_nowhere), 'not_found', null, null),

        -- ---- E. Expired ----
        (85, 'admin', 'Setup (admin): B''s 1-day link is made to look expired',
             format('update public.vault_share_links s set created_at = now() - interval ''2 days'', expires_at = now() - interval ''1 day'' where s.id = %s', format(v_l, 'oc1')),
             'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.expires_at < now())', format(v_l, 'oc1'))),
        (86, 'anon', 'Expired link: the same blank answer',
             format(v_open, format(v_t, 'oc1')), 'ok', '[]', null),
        (87, 'a', 'The expired link is still listed for A (not revoked, expired)',
             format('select count(s.id)::text from public.vault_share_links s where s.id = %s and s.revoked_at is null and s.expires_at <= now()', format(v_l, 'oc1')),
             'ok', '1', null),

        -- ---- S. Snapshot: editing the deal does not change what the link shows ----
        (90, 'a', 'A edits the deal''s title, inputs and results',
             format('select d.title from public.update_vault_deal(%s, ''P118 A edited'', null, ''{"face": 2}'', ''{"price": 1}'') d', v_pa1),
             'ok', 'P118 A edited', null),
        (91, 'anon', 'The link still shows the deal as it was when shared',
             format('select r.title || ''|'' || r.inputs::text || ''|'' || r.results::text from public.open_share_link(%s) r', format(v_t, 'pa1')),
             'ok', 'P118 A personal|{"face": 1000}|{"price": 950}', null),
        (92, 'admin', 'Snapshot unchanged, deal changed',
             format('select (s.snap_title = ''P118 A personal'' and s.snap_inputs = ''{"face": 1000}''::jsonb and s.snap_results = ''{"price": 950}''::jsonb and d.title = ''P118 A edited'' and d.inputs = ''{"face": 2}''::jsonb)::text from public.vault_share_links s join public.vault_deals d on d.id = s.deal_id where s.id = %s', format(v_l, 'pa1')),
             'ok', 'true', null),

        -- ---- C. Caps (all read from private.share_limits) ----
        (100, 'a', 'A makes 4 more links to the same deal (5 open)',
             format('select count(*)::text from generate_series(1, 4) g cross join lateral public.create_share_link(%s, 7 + 0 * g) r', v_pa1),
             'ok', '4', null),
        (101, 'a', 'A 6th open link to one deal: share_limit',
             format('select public.create_share_link(%s)', v_pa1), 'share_limit', null,
             format('select (%s) = 5', format(v_open_of, v_pa1))),
        (102, 'admin', 'Setup (admin): one of those 5 links is made to look expired',
             format('update public.vault_share_links s set created_at = now() - interval ''2 days'', expires_at = now() - interval ''1 day'' where s.id = (select x.id from public.vault_share_links x where x.deal_id = %s and x.id <> %s and x.revoked_at is null order by x.id limit 1)', v_pa1, format(v_l, 'pa1')),
             'ok', null,
             format('select (%s) = 4', format(v_open_of, v_pa1))),
        (103, 'a', 'An expired link does not count: A can make one again',
             format('select public.create_share_link(%s)', v_pa1), 'ok', null,
             format('select (%s) = 5', format(v_open_of, v_pa1))),
        (104, 'a', 'A revokes every link of the deal at once (5 open + 1 expired)',
             format('select public.revoke_deal_share_links(%s)::text', v_pa1), 'ok', '6',
             format('select not exists (select 1 from public.vault_share_links s where s.deal_id = %s and s.revoked_at is null)', v_pa1)),
        (105, 'anon', 'The first link of that deal: the same blank answer',
             format(v_open, format(v_t, 'pa1')), 'ok', '[]', null),
        (106, 'a', 'Revoked links do not count: A shares the deal again',
             format(v_mk, 'pa1b', v_pa1), 'ok', null, null),
        (107, 'c', 'C (member) cannot revoke every link of an organization deal',
             format('select public.revoke_deal_share_links(%s)', v_oa1), 'not_allowed', null, null),
        (108, 'd', 'D (outsider) cannot either',
             format('select public.revoke_deal_share_links(%s)', v_oa1), 'not_found', null, null),

        (110, 'admin', 'Setup (admin): E gets 50 open personal links',
             format(v_fill, quote_literal(v_u_e) || '::uuid', 'null::timestamptz',
                    format('50 - (select count(*)::int from public.vault_share_links s where s.organization_id is null and s.created_by = %L and s.revoked_at is null and s.expires_at > now())', v_u_e),
                    v_pe1),
             'ok', null,
             format('select (select count(*) from public.vault_share_links s where s.organization_id is null and s.created_by = %L and s.revoked_at is null and s.expires_at > now()) = 50', v_u_e)),
        (111, 'e', 'E creates a second personal deal',
             'select set_config(''proof118.pe2'', (select d.id::text from public.create_vault_deal(null, ''Ijara'', ''P118 E second'', ''{"cost": 1}'', ''{"rent": 1}'') d), true)',
             'ok', null, null),
        (112, 'e', 'E''s 51st open personal link: share_limit',
             format('select public.create_share_link(%s)', v_pe2), 'share_limit', null,
             format('select not exists (select 1 from public.vault_share_links s where s.deal_id = %s)', v_pe2)),
        (113, 'admin', 'Setup (admin): one of E''s links is revoked',
             format('update public.vault_share_links s set revoked_at = now() where s.id = (select x.id from public.vault_share_links x where x.organization_id is null and x.created_by = %L and x.revoked_at is null and x.id <> %s order by x.id limit 1)', v_u_e, format(v_l, 'pe1')),
             'ok', null, null),
        (114, 'e', 'Now E can share the second deal (50 open again)',
             format('select public.create_share_link(%s)', v_pe2), 'ok', null,
             format('select (select count(*) from public.vault_share_links s where s.organization_id is null and s.created_by = %L and s.revoked_at is null and s.expires_at > now()) = 50', v_u_e)),

        (120, 'admin', 'Setup (admin): the organization gets 200 open links (made by nobody, as after an account deletion)',
             format(v_fill, 'null::uuid', 'null::timestamptz',
                    format('200 - (select count(*)::int from public.vault_share_links s where s.organization_id = %L and s.revoked_at is null and s.expires_at > now())', v_org),
                    v_oa1),
             'ok', null,
             format('select (select count(*) from public.vault_share_links s where s.organization_id = %L and s.revoked_at is null and s.expires_at > now()) = 200', v_org)),
        (121, 'b', 'B (admin): the organization''s 201st open link: share_limit',
             format('select public.create_share_link(%s)', v_oc1), 'share_limit', null, null),
        (122, 'admin', 'Setup (admin): one organization link is revoked',
             format('update public.vault_share_links s set revoked_at = now() where s.id = (select x.id from public.vault_share_links x where x.organization_id = %L and x.created_by is null and x.revoked_at is null order by x.id limit 1)', v_org),
             'ok', null, null),
        (123, 'b', 'Now B can share (200 open again)',
             format(v_mk, 'b2', v_oc1), 'ok', null,
             format('select (select count(*) from public.vault_share_links s where s.organization_id = %L and s.revoked_at is null and s.expires_at > now()) = 200', v_org)),

        (129, 'admin', 'Setup (admin): 10 organization links are revoked (190 open)',
             format('update public.vault_share_links s set revoked_at = now() where s.id in (select x.id from public.vault_share_links x where x.organization_id = %L and x.created_by is null and x.revoked_at is null order by x.id limit 10)', v_org),
             'ok', null,
             format('select (select count(*) from public.vault_share_links s where s.organization_id = %L and s.revoked_at is null and s.expires_at > now()) = 190', v_org)),
        (130, 'admin', 'Setup (admin): B has made 100 links in the last 24 hours (all revoked)',
             format(v_fill, quote_literal(v_u_b) || '::uuid', 'now()',
                    format('100 - (select count(*)::int from public.vault_share_links s where s.created_by = %L and s.created_at > now() - interval ''1 day'')', v_u_b),
                    v_oc1),
             'ok', null,
             format('select (select count(*) from public.vault_share_links s where s.created_by = %L and s.created_at > now() - interval ''1 day'') = 100', v_u_b)),
        (131, 'b', 'B''s 101st link in 24 hours: share_limit',
             format('select public.create_share_link(%s)', v_oc1), 'share_limit', null, null),
        (132, 'admin', 'Setup (admin): one of those 100 is deleted',
             format('delete from public.vault_share_links s where s.id = (select x.id from public.vault_share_links x where x.created_by = %L and x.revoked_at is not null order by x.id limit 1)', v_u_b),
             'ok', null, null),
        (133, 'b', 'Now B can share again',
             format('select public.create_share_link(%s)', v_oc1), 'ok', null, null),

        (140, 'admin', 'The table refuses a link that lives 91 days (CHECK)',
             format(v_ins, 'd.created_by', v_rnd_hash, 'now() + interval ''91 days''', v_pe1), '23514', null, null),
        (141, 'admin', 'Exactly 90 days is allowed',
             format(v_ins, 'd.created_by', v_rnd_hash, 'now() + interval ''90 days''', v_pe1), 'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.deal_id = %s and s.expires_at = s.created_at + interval ''90 days'')', v_pe1)),
        (142, 'admin', 'The table refuses a link that expires when it is made (CHECK)',
             format(v_ins, 'd.created_by', v_rnd_hash, 'now()', v_pe1), '23514', null, null),
        (143, 'admin', 'The table refuses a token_hash that is not 32 bytes (CHECK)',
             format(v_ins, 'd.created_by', 'decode(''00'', ''hex'')', 'now() + interval ''1 day''', v_pe1), '23514', null, null),
        (144, 'admin', 'The table refuses a token_hash used twice (UNIQUE)',
             format(v_ins, 'd.created_by', format('(select s.token_hash from public.vault_share_links s where s.id = %s)', format(v_l, 'pe1')), 'now() + interval ''1 day''', v_pe1),
             '23505', null, null),
        (145, 'admin', 'The table refuses a personal link with no creator (CHECK)',
             format(v_ins, 'null::uuid', v_rnd_hash, 'now() + interval ''1 day''', v_pe1), '23514', null, null),
        (146, 'admin', 'The caps come from private.share_limits',
             format('select concat_ws(''/'', x.sl_enabled::text, x.sl_links_per_deal, x.sl_open_per_user, x.sl_open_per_org, x.sl_created_per_day, x.sl_default_days, x.sl_max_days, x.sl_day_choices::text) from private.share_limits(%L, %L) x', v_u_a, v_org),
             'ok', 'true/5/50/200/100/7/30/{1,7,30}', null),

        -- ---- N. anon gets only open_share_link ----
        (150, 'anon', 'anon cannot read vault_share_links', v_links, '42501', null, null),
        (151, 'anon', 'anon cannot call create_share_link',
             format('select public.create_share_link(%s)', v_pe1), '42501', null, null),
        (152, 'anon', 'anon cannot call revoke_share_link',
             format('select public.revoke_share_link(%s)', format(v_l, 'pe1')), '42501', null, null),
        (153, 'anon', 'anon cannot call revoke_deal_share_links',
             format('select public.revoke_deal_share_links(%s)', v_pe1), '42501', null, null),
        (154, 'anon', 'anon cannot call private.share_limits',
             format('select * from private.share_limits(%L, null)', v_u_a), '42501', null, null),
        (155, 'anon', 'anon cannot call private.purge_share_links',
             'select private.purge_share_links()', '42501', null, null),
        (156, 'a', 'Signed-in users cannot call private.share_limits',
             format('select * from private.share_limits(%L, null)', v_u_a), '42501', null, null),
        (157, 'a', 'Signed-in users cannot call private.purge_share_links',
             'select private.purge_share_links()', '42501', null, null),
        (158, 'a', 'Signed-in users cannot call private.share_error',
             'select private.share_error(''share_limit'')', '42501', null, null),
        (159, 'admin', 'anon may execute exactly the 4 old trigger functions plus open_share_link in public (extensions aside)',
             'select coalesce(string_agg(x.sig, '', '' order by x.sig collate "C"), ''(none)'') from (select pn.nspname || ''.'' || pp.proname || ''('' || oidvectortypes(pp.proargtypes) || '')'' as sig from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and has_function_privilege(''anon'', pp.oid, ''EXECUTE'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'')) x',
             'ok', 'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), public.profiles_set_updated_at(), public.rls_auto_enable()', null),
        (160, 'anon', 'anon still cannot read vault_deals',
             'select count(*)::text from public.vault_deals d', '42501', null, null),

        -- ---- M. Deleting a deal, leaving, deleting an account, deleting the organization ----
        (170, 'a', 'A deletes the personal deal: all its links are deleted with it',
             format('select public.delete_vault_deal(%s)', v_pa1), 'ok', null,
             format('select not exists (select 1 from public.vault_share_links s where s.deal_id = %s)', v_pa1)),
        (171, 'anon', 'Link of a deleted deal: the same blank answer',
             format(v_open, format(v_t, 'pa1b')), 'ok', '[]', null),
        (172, 'f', 'F leaves the organization',
             format('select public.leave_organization(%L)', v_org), 'ok', null, null),
        (173, 'anon', 'F''s organization link still works (links stay when the creator leaves)',
             format(v_nopen, format(v_t, 'f')), 'ok', '1', null),
        (174, 'a', 'A (owner) still sees F''s link',
             format('select count(s.id)::text from public.vault_share_links s where s.id = %s', format(v_l, 'f')),
             'ok', '1', null),
        (175, 'f', 'F can no longer revoke it (not a member)',
             format('select public.revoke_share_link(%s)', format(v_l, 'f')), 'not_found', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.revoked_at is null)', format(v_l, 'f'))),
        (176, 'admin', 'F''s account is deleted: personal link gone, organization link kept with no creator',
             format('delete from auth.users u where u.id = %L', v_u_f), 'ok', null,
             format('select not exists (select 1 from public.vault_share_links s where s.id = %s) and exists (select 1 from public.vault_share_links s where s.id = %s and s.created_by is null and s.revoked_at is null)',
                    format(v_l, 'pf1'), format(v_l, 'f'))),
        (177, 'anon', 'Link of a deleted account''s personal deal: the same blank answer',
             format(v_open, format(v_t, 'pf1')), 'ok', '[]', null),
        (178, 'anon', 'F''s organization link still works',
             format(v_nopen, format(v_t, 'f')), 'ok', '1', null),
        (179, 'a', 'A (owner) revokes the creator-less link',
             format('select public.revoke_share_link(%s)', format(v_l, 'f')), 'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.id = %s and s.revoked_at is not null)', format(v_l, 'f'))),
        (180, 'a', 'A deletes the organization: every link of it is deleted',
             format('select public.delete_organization(%L)', v_org), 'ok', null,
             format('select not exists (select 1 from public.vault_share_links s where s.organization_id = %L) and not exists (select 1 from public.vault_share_links s where s.deal_id in (%s, %s))', v_org, v_oa1, v_oc1)),
        (181, 'anon', 'Link of a deleted organization: the same blank answer',
             format(v_open, format(v_t, 'b2')), 'ok', '[]', null),
        (182, 'anon', 'All 7 kinds of dead token give the identical answer (malformed, unknown, deleted deal, revoked, expired, deleted account, deleted organization)',
             'select concat_ws(''|'', '
               || format(v_blank, quote_literal('not-a-token')) || ', '
               || format(v_blank, quote_literal(v_fake)) || ', '
               || format(v_blank, format(v_t, 'pa1b')) || ', '
               || format(v_blank, format(v_t, 'oa1')) || ', '
               || format(v_blank, format(v_t, 'oc1')) || ', '
               || format(v_blank, format(v_t, 'pf1')) || ', '
               || format(v_blank, format(v_t, 'b2')) || ')',
             'ok', '[]|[]|[]|[]|[]|[]|[]', null),
        (183, 'anon', 'E''s link (another person) still works',
             format(v_nopen, format(v_t, 'pe1')), 'ok', '1', null),

        -- ---- U. Phase 117 is unchanged ----
        (190, 'admin', 'vault_deals policies are the two Phase 117 ones',
             'select string_agg(format(''%s [%s] %s'', pl.policyname, pl.cmd, array_to_string(pl.roles, '','')), '' | '' order by pl.policyname::text collate "C") from pg_policies pl where pl.schemaname = ''public'' and pl.tablename = ''vault_deals''',
             'ok', 'Members can view organization deals [SELECT] authenticated | Owners can view their personal deals [SELECT] authenticated', null),
        (191, 'admin', 'vault_deals policy rules: personal = own, organization = view_vault',
             'select (bool_or(pl.policyname = ''Owners can view their personal deals'' and pl.qual like ''%organization_id IS NULL%'' and pl.qual ~* ''created_by = \(\s*select\s+auth\.uid\(\)'') and bool_or(pl.policyname = ''Members can view organization deals'' and pl.qual ~* ''\(\s*select\s+private\.org_can\('' and pl.qual like ''%''''view_vault''''%''))::text from pg_policies pl where pl.schemaname = ''public'' and pl.tablename = ''vault_deals''',
             'ok', 'true', null),
        (192, 'admin', 'vault_deals grants are the Phase 117 ones',
             'select format(''authenticated=%s anon=%s public=%s service_role=%s'', coalesce((select string_agg(p, '','' order by p) from unnest(array[''DELETE'',''INSERT'',''REFERENCES'',''SELECT'',''TRIGGER'',''TRUNCATE'',''UPDATE'']) p where has_table_privilege(''authenticated'', ''public.vault_deals'', p)), ''none''), coalesce((select string_agg(p, '','' order by p) from unnest(array[''DELETE'',''INSERT'',''REFERENCES'',''SELECT'',''TRIGGER'',''TRUNCATE'',''UPDATE'']) p where has_table_privilege(''anon'', ''public.vault_deals'', p)), ''none''), coalesce((select string_agg(p, '','' order by p) from unnest(array[''DELETE'',''INSERT'',''REFERENCES'',''SELECT'',''TRIGGER'',''TRUNCATE'',''UPDATE'']) p where has_table_privilege(''public'', ''public.vault_deals'', p)), ''none''), coalesce((select string_agg(p, '','' order by p) from unnest(array[''DELETE'',''INSERT'',''REFERENCES'',''SELECT'',''TRIGGER'',''TRUNCATE'',''UPDATE'']) p where has_table_privilege(''service_role'', ''public.vault_deals'', p)), ''none''))',
             'ok', 'authenticated=SELECT anon=none public=none service_role=DELETE,INSERT,SELECT,UPDATE', null),
        (193, 'e', 'E still sees exactly their own 2 deals (Phase 117 RLS)',
             'select count(*)::text from public.vault_deals d', 'ok', '2', null),

        -- ---- P. Housekeeping ----
        (195, 'admin', 'Setup (admin): one of E''s revoked links is made 31 days old',
             format('with u as (update public.vault_share_links s set created_at = now() - interval ''40 days'', expires_at = now() - interval ''35 days'', revoked_at = now() - interval ''31 days'' where s.id = (select x.id from public.vault_share_links x where x.created_by = %L and x.revoked_at is not null order by x.id limit 1) returning s.id) select set_config(''proof118.old'', (select u.id::text from u), true)', v_u_e),
             'ok', null,
             'select coalesce(current_setting(''proof118.old'', true), '''') <> '''''),
        (196, 'admin', 'The purge deletes it and keeps E''s open link',
             'select private.purge_share_links()', 'ok', null,
             format('select not exists (select 1 from public.vault_share_links s where s.id = current_setting(''proof118.old'', true)::uuid) and exists (select 1 from public.vault_share_links s where s.id = %s)', format(v_l, 'pe1')))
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
  raise exception 'PHASE 118 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
