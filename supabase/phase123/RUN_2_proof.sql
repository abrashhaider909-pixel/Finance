-- RUN 2: Phase 123 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the pretend users, their
-- organization, membership, subscriptions and API keys).
-- Expected message: "PHASE 123 PROOF: 71 PASS, 0 FAIL" followed by 71 lines.
--
-- Pretend users are created inside this script only, with @example.invalid emails:
--   A  Free (no subscription). Holds a key made when it had a plan (inserted by the admin).
--   B  Pro (active). Later the subscription expires, then a past_due row in grace.
--   C  Pro. Later banned, then the ban ends.
--   D  Pro. Later soft-deleted (auth.users.deleted_at set).
--   E  Enterprise (no end). Later the account is deleted.
--   F  Free, owner of organization T, which holds Team. Holds a key (inserted by the admin).
--   G  Basic (the hidden legacy plan, api.access = false). Holds a key (inserted by the admin).
-- Keys of B, C, D and E are made with public.create_api_key, exactly as the app does.
-- The backend's hash is written in SQL as encode(sha256(convert_to(key, 'UTF8')), 'hex'):
-- sha256 of the whole key, as 64 lower-case hex characters. Only that hash is ever passed
-- to public.check_api_key.
--
-- Actors: a pretend user ('b' .. 'e', role authenticated, fake auth.uid() in
-- request.jwt.claims, "aal": "aal1"), 'anon' (set local role anon), 'service' (set local
-- role service_role: that is the backend) and 'admin' (this SQL editor session, the owner
-- of the tables: setup, ageing keys, reading results back). Before EVERY step the role and
-- the JWT claims are reset, so no step inherits the one before.
--
-- now() is frozen for the whole transaction (one transaction, so now() never moves).
-- Expiry, bans and "once a minute" are tested by saving dates in the past, never by
-- waiting. Booleans are printed as the words true / false.
--
-- Expected refusals are reported as PASS only when they fail the right way: a SQLSTATE
-- such as 42501 (permission denied) -> that SQLSTATE AND a hint that is NOT one of our own
-- error keys.
--
-- Sections:
--   (a) who may call: anon and a signed-in person are refused; only service_role may
--   (b) a good key: ok, the right key / person / plan / expiry, exactly one row
--   (c) last_used_at: written at most once a minute
--   (d) inputs that can never match: unknown, upper case, the plain key, null, empty, short
--   (e) revoked, expired, banned, soft-deleted: all 'invalid', identical to an unknown key
--   (f) the plan, checked on every call: Free, Basic, an organization's Team plan,
--       Enterprise, a plan lost and won back, nothing written when refused
--   (g) revoking and deleting the account take effect on the very next call
--   (h) nothing else changed
--
-- AFTER this proof passes, run the earlier proofs again. They must still say:
--   supabase/phase114/RUN_2_proof.sql  "PHASE 114 PROOF: 66 PASS, 0 FAIL"
--   supabase/phase115/RUN_2_proof.sql  "PHASE 115 PROOF: 77 PASS, 0 FAIL"
--   supabase/phase116/RUN_2_proof.sql  "PHASE 116 PROOF: 50 PASS, 0 FAIL"
--   supabase/phase117/RUN_2_proof.sql  "PHASE 117 PROOF: 101 PASS, 0 FAIL"
--   supabase/phase118/RUN_2_proof.sql  "PHASE 118 PROOF: 127 PASS, 0 FAIL"
--   supabase/phase119/RUN_2_proof.sql  "PHASE 119 PROOF: 107 PASS, 0 FAIL"
--   supabase/phase120/RUN_2_proof.sql  "PHASE 120 PROOF: 146 PASS, 0 FAIL"  (step 193 edited for 122 and 123)
--   supabase/phase121/RUN_2_proof.sql  "PHASE 121 PROOF: 139 PASS, 0 FAIL"  (steps 156, 157 edited for 122 and 123)
--   supabase/phase122/RUN_2_proof.sql  "PHASE 122 PROOF: 77 PASS, 0 FAIL"   (steps 102, 103 edited for 123)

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
  v_u_g       uuid := gen_random_uuid();
  v_o_t       uuid := gen_random_uuid();
  v_users     jsonb;
  -- The ids as SQL expressions, for the step texts.
  v_a         text;
  v_b         text;
  v_c         text;
  v_e         text;
  v_f         text;
  v_g         text;
  -- Step text templates.
  -- v_hx: the backend's hash of a key kept in a transaction-local setting.
  v_hx        text := 'encode(sha256(convert_to(current_setting(''proof123.%s'', true), ''UTF8'')), ''hex'')';
  -- v_id: a key id kept in a transaction-local setting.
  v_id        text := 'current_setting(''proof123.%s'', true)::uuid';
  -- v_ck: status, and whether the other 4 columns are all null.
  v_ck        text := 'select r.status || '':'' || (r.key_id is null and r.user_id is null and r.plan_id is null and r.key_expires_at is null)::text from public.check_api_key(%s) r';
  -- v_ckok: status : right key id : right person : plan : right expiry.
  v_ckok      text := 'select coalesce(r.status, ''null'') || '':'' || coalesce((r.key_id = %s)::text, ''null'') || '':'' || coalesce((r.user_id = %s)::text, ''null'') || '':'' || coalesce(r.plan_id, ''null'') || '':'' || coalesce((r.key_expires_at = (select k.expires_at from public.api_keys k where k.id = %s))::text, ''null'') from public.check_api_key(%s) r';
  -- v_mk: a person makes a key through the app function and the key is kept.
  v_mk        text := 'select (set_config(''proof123.k%s'', k.api_key, true) <> '''')::text || ''/'' || (set_config(''proof123.%s'', k.key_id::text, true) <> '''')::text from public.create_api_key(%s) k';
  -- v_put: the admin stores a key for a person directly (as if made while on a plan).
  v_put       text := 'with x as (select ''nfk_'' || md5(random()::text || ''%s'') || md5(random()::text) as k), ins as (insert into public.api_keys (user_id, name, key_prefix, key_hash, expires_at) select %s, ''P123 %s'', left(x.k, 12), private.hash_token(x.k), now() + interval ''30 days'' from x returning id) select (set_config(''proof123.k%s'', (select x.k from x), true) <> '''')::text || ''/'' || (set_config(''proof123.%s'', (select ins.id::text from ins), true) <> '''')::text';
  v_lu        text := 'select exists (select 1 from public.api_keys k where k.id = %s and k.last_used_at %s)';
  v_n         bigint;
  v_r         text;
  v_ok        boolean;
  v_claims    jsonb;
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
    'share_limit', 'invalid_expiry', 'invalid_title', 'sharing_off',
    -- Phase 122
    'api_not_on_plan', 'api_key_limit', 'invalid_key_name', 'invalid_key_expiry', 'mfa_required'];
begin
  if to_regprocedure('public.check_api_key(text)') is null
     or to_regclass('public.api_keys') is null
     or to_regprocedure('public.create_api_key(text,integer)') is null
     or to_regprocedure('public.revoke_api_key(uuid)') is null
     or to_regclass('public.subscriptions') is null
     or to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.plan_switch(text,text)') is null then
    raise exception 'PHASE 123 PROOF: the Phase 119-123 tables or functions do not exist. Run the earlier migrations and RUN_1_migration.sql first.';
  end if;

  v_users := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c, 'd', v_u_d,
                                'e', v_u_e, 'f', v_u_f, 'g', v_u_g);
  v_a := quote_literal(v_u_a::text) || '::uuid';
  v_b := quote_literal(v_u_b::text) || '::uuid';
  v_c := quote_literal(v_u_c::text) || '::uuid';
  v_e := quote_literal(v_u_e::text) || '::uuid';
  v_f := quote_literal(v_u_f::text) || '::uuid';
  v_g := quote_literal(v_u_g::text) || '::uuid';

  -- ===== Setup (as the admin): pretend users, organization T, subscriptions =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
           'phase123-proof-' || u.k || '-' || v_tag || '@example.invalid',
           now(), '{}'::jsonb, '{}'::jsonb, now(), now()
      from (values (v_u_a, 'a'), (v_u_b, 'b'), (v_u_c, 'c'), (v_u_d, 'd'),
                   (v_u_e, 'e'), (v_u_f, 'f'), (v_u_g, 'g')) as u(id, k);
    insert into public.organizations (id, name, created_by)
    values (v_o_t, 'Phase 123 proof org T', v_u_f);
    insert into public.memberships (organization_id, user_id, role)
    values (v_o_t, v_u_f, 'owner');
    insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider)
    values (v_u_b, null, 'pro',        'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (v_u_c, null, 'pro',        'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (v_u_d, null, 'pro',        'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (v_u_e, null, 'enterprise', 'active', now() - interval '1 day', null,                       'manual'),
           (v_u_g, null, 'basic',      'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (null, v_o_t, 'team',       'active', now() - interval '1 day', now() + interval '30 days', 'manual');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 123 PROOF: could not create the pretend users, organization and subscriptions (% %)', v_state, v_msg;
  end;

  -- H1. The pretend users exist, all confirmed, none banned or deleted.
  select format('users=%s confirmed=%s banned=%s deleted=%s',
                count(*), count(*) filter (where u.email_confirmed_at is not null),
                count(*) filter (where u.banned_until is not null), count(*) filter (where u.deleted_at is not null))
    into v_r
    from auth.users u
   where u.id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f, v_u_g);
  if v_r = 'users=7 confirmed=7 banned=0 deleted=0' then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS 7 pretend users, all confirmed, none banned or deleted';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users: %s (expected users=7 confirmed=7 banned=0 deleted=0)', coalesce(v_r, '(none)')); end if;

  -- H2. Each person's own plan, and organization T's plan.
  select format('a=%s b=%s c=%s d=%s e=%s f=%s g=%s t=%s',
                private.user_plan(v_u_a), private.user_plan(v_u_b), private.user_plan(v_u_c),
                private.user_plan(v_u_d), private.user_plan(v_u_e), private.user_plan(v_u_f),
                private.user_plan(v_u_g), private.org_plan(v_o_t))
    into v_r;
  if v_r = 'a=free b=pro c=pro d=pro e=enterprise f=free g=basic t=team' then
    v_passes := v_passes + 1; v_report := v_report || E'\nH2 PASS plans: a=free b=pro c=pro d=pro e=enterprise f=free g=basic t=team';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL plans = %s', coalesce(v_r, '(none)')); end if;

  -- H3. The function carries the Phase 123 body.
  select count(*) into v_n
    from pg_proc pp
   where pp.oid = to_regprocedure('public.check_api_key(text)')
     and md5(replace(pp.prosrc, E'\r', '')) = '2d252cfa7a1ecf735d8ce8af6b458fb3';
  if v_n = 1 then v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS public.check_api_key has the Phase 123 body';
  else v_fails := v_fails + 1; v_report := v_report || E'\nH3 FAIL public.check_api_key does not have the Phase 123 body (run RUN_1_migration.sql)'; end if;

  -- ===================== Steps, in order =====================
  -- s_actor: a pretend user ('b' .. 'e'), 'anon', 'service' or 'admin'.
  -- s_want:  'ok' or a SQLSTATE such as '42501'.
  -- s_value: the expected single value the step returns (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_value, st.s_extra
      from (values
        -- ---- (a) Who may call ----
        (10, 'b', 'B (Pro) makes key b1 with create_api_key (the app path)',
             format(v_mk, 'b1', 'b1', '''B key 1'''), 'ok', 'true/true'::text, null::text),
        (11, 'anon', 'anon cannot call check_api_key',
             format(v_ck, format(v_hx, 'kb1')), '42501', null, null),
        (12, 'b', 'A signed-in person (B, the key''s owner) cannot call check_api_key',
             format(v_ck, format(v_hx, 'kb1')), '42501', null, null),
        (13, 'admin', 'Nothing was written by the refused calls (b1 never used)',
             format('select (select k.last_used_at is null from public.api_keys k where k.id = %s)::text', format(v_id, 'b1')),
             'ok', 'true', null),

        -- ---- (b) A good key ----
        (20, 'service', 'service_role checks b1: ok, B''s key id, B, plan pro, the key''s expiry',
             format(v_ckok, format(v_id, 'b1'), v_b, format(v_id, 'b1'), format(v_hx, 'kb1')),
             'ok', 'ok:true:true:pro:true',
             format(v_lu, format(v_id, 'b1'), '= now()')),
        (21, 'service', 'Every call returns exactly one row',
             format('select count(*)::text from public.check_api_key(%s)', format(v_hx, 'kb1')), 'ok', '1', null),

        -- ---- (c) last_used_at: at most once a minute ----
        (25, 'admin', 'Setup (admin): b1 was made 1 day ago and last used 30 seconds ago',
             format('update public.api_keys k set created_at = now() - interval ''1 day'', last_used_at = now() - interval ''30 seconds'' where k.id = %s', format(v_id, 'b1')),
             'ok', null, null),
        (26, 'service', 'Used again within the minute: ok, last_used_at NOT written',
             format(v_ck, format(v_hx, 'kb1')), 'ok', 'ok:false',
             format(v_lu, format(v_id, 'b1'), '= now() - interval ''30 seconds''')),
        (27, 'admin', 'Setup (admin): b1 last used exactly 1 minute ago',
             format('update public.api_keys k set last_used_at = now() - interval ''1 minute'' where k.id = %s', format(v_id, 'b1')),
             'ok', null, null),
        (28, 'service', 'Exactly 1 minute ago: ok, still NOT written',
             format(v_ck, format(v_hx, 'kb1')), 'ok', 'ok:false',
             format(v_lu, format(v_id, 'b1'), '= now() - interval ''1 minute''')),
        (29, 'admin', 'Setup (admin): b1 last used 61 seconds ago',
             format('update public.api_keys k set last_used_at = now() - interval ''61 seconds'' where k.id = %s', format(v_id, 'b1')),
             'ok', null, null),
        (30, 'service', 'Over a minute ago: ok, and last_used_at is written (now)',
             format(v_ck, format(v_hx, 'kb1')), 'ok', 'ok:false',
             format(v_lu, format(v_id, 'b1'), '= now()')),
        (31, 'admin', 'The check changed nothing else on b1 (name, prefix, hash, expiry, not revoked)',
             format('select (k.name = ''B key 1'' and k.key_prefix = left(current_setting(''proof123.kb1'', true), 12) and k.key_hash = private.hash_token(current_setting(''proof123.kb1'', true)) and k.revoked_at is null and k.expires_at > now())::text from public.api_keys k where k.id = %s', format(v_id, 'b1')),
             'ok', 'true', null),

        -- ---- (d) Inputs that can never match ----
        (35, 'service', 'A well-formed hash of an unknown key: invalid',
             format(v_ck, 'encode(sha256(convert_to(''nfk_'' || md5(random()::text) || md5(random()::text), ''UTF8'')), ''hex'')'),
             'ok', 'invalid:true', null),
        (36, 'service', 'B''s hash in UPPER case: invalid (only lower-case hex is accepted)',
             format(v_ck, 'upper(' || format(v_hx, 'kb1') || ')'), 'ok', 'invalid:true', null),
        (37, 'service', 'The plain key instead of its hash: invalid (the database never takes a key)',
             format(v_ck, 'current_setting(''proof123.kb1'', true)'), 'ok', 'invalid:true', null),
        (38, 'service', 'The hash with a space in front: invalid (no trimming)',
             format(v_ck, ''' '' || ' || format(v_hx, 'kb1')), 'ok', 'invalid:true', null),
        (39, 'service', 'null: invalid',
             format(v_ck, 'null'), 'ok', 'invalid:true', null),
        (40, 'service', 'An empty text: invalid',
             format(v_ck, ''''''), 'ok', 'invalid:true', null),
        (41, 'service', 'B''s hash missing its last character (63 hex): invalid',
             format(v_ck, 'left(' || format(v_hx, 'kb1') || ', 63)'), 'ok', 'invalid:true', null),
        (42, 'service', 'B''s hash written as a bytea literal (\x...): invalid',
             format(v_ck, '''\x'' || ' || format(v_hx, 'kb1')), 'ok', 'invalid:true', null),

        -- ---- (e) Revoked, expired, banned, soft-deleted ----
        (45, 'b', 'B makes key b2',
             format(v_mk, 'b2', 'b2', '''B key 2'''), 'ok', 'true/true', null),
        (46, 'b', 'B revokes b2',
             format('select public.revoke_api_key(%s)', format(v_id, 'b2')), 'ok', null, null),
        (47, 'service', 'A revoked key: invalid, and nothing written',
             format(v_ck, format(v_hx, 'kb2')), 'ok', 'invalid:true',
             format(v_lu, format(v_id, 'b2'), 'is null')),
        (48, 'b', 'B makes key b3 (30 days)',
             format(v_mk, 'b3', 'b3', '''B key 3'', 30'), 'ok', 'true/true', null),
        (49, 'admin', 'Setup (admin): b3 was made 31 days ago and expired 1 day ago',
             format('update public.api_keys k set created_at = now() - interval ''31 days'', expires_at = now() - interval ''1 day'' where k.id = %s', format(v_id, 'b3')),
             'ok', null, null),
        (50, 'service', 'An expired key: invalid, and nothing written',
             format(v_ck, format(v_hx, 'kb3')), 'ok', 'invalid:true',
             format(v_lu, format(v_id, 'b3'), 'is null')),
        (51, 'admin', 'Setup (admin): b3 expires exactly now',
             format('update public.api_keys k set expires_at = now() where k.id = %s', format(v_id, 'b3')),
             'ok', null, null),
        (52, 'service', 'A key that expires exactly now: invalid',
             format(v_ck, format(v_hx, 'kb3')), 'ok', 'invalid:true', null),
        (53, 'admin', 'Setup (admin): b3 expires 1 second from now',
             format('update public.api_keys k set expires_at = now() + interval ''1 second'' where k.id = %s', format(v_id, 'b3')),
             'ok', null, null),
        (54, 'service', 'A key that expires 1 second from now: still ok',
             format(v_ckok, format(v_id, 'b3'), v_b, format(v_id, 'b3'), format(v_hx, 'kb3')),
             'ok', 'ok:true:true:pro:true', null),
        (55, 'admin', 'Setup (admin): b3 expired again (1 day ago)',
             format('update public.api_keys k set expires_at = now() - interval ''1 day'' where k.id = %s', format(v_id, 'b3')),
             'ok', null, null),
        (56, 'c', 'C (Pro) makes key c1',
             format(v_mk, 'c1', 'c1', '''C key'''), 'ok', 'true/true', null),
        (57, 'service', 'C''s key works before the ban',
             format(v_ckok, format(v_id, 'c1'), v_c, format(v_id, 'c1'), format(v_hx, 'kc1')),
             'ok', 'ok:true:true:pro:true', null),
        (58, 'admin', 'Setup (admin): c1 was made 1 day ago and last used 2 minutes ago',
             format('update public.api_keys k set created_at = now() - interval ''1 day'', last_used_at = now() - interval ''2 minutes'' where k.id = %s', format(v_id, 'c1')),
             'ok', null, null),
        (59, 'admin', 'Setup (admin): C is banned until tomorrow',
             format('update auth.users u set banned_until = now() + interval ''1 day'' where u.id = %s', v_c),
             'ok', null, null),
        (60, 'service', 'A banned owner''s key: invalid, and nothing written',
             format(v_ck, format(v_hx, 'kc1')), 'ok', 'invalid:true',
             format(v_lu, format(v_id, 'c1'), '= now() - interval ''2 minutes''')),
        (61, 'admin', 'Setup (admin): C''s ban ended 1 second ago',
             format('update auth.users u set banned_until = now() - interval ''1 second'' where u.id = %s', v_c),
             'ok', null, null),
        (62, 'service', 'After the ban ends the key works again at once',
             format(v_ckok, format(v_id, 'c1'), v_c, format(v_id, 'c1'), format(v_hx, 'kc1')),
             'ok', 'ok:true:true:pro:true', null),
        (63, 'admin', 'Setup (admin): C is banned again (until tomorrow)',
             format('update auth.users u set banned_until = now() + interval ''1 day'' where u.id = %s', v_c),
             'ok', null, null),
        (64, 'd', 'D (Pro) makes key d1',
             format(v_mk, 'd1', 'd1', '''D key'''), 'ok', 'true/true', null),
        (65, 'admin', 'Setup (admin): D''s account is soft-deleted (deleted_at set)',
             format('update auth.users u set deleted_at = now() where u.id = %s', quote_literal(v_u_d::text) || '::uuid'),
             'ok', null, null),
        (66, 'service', 'A soft-deleted owner''s key: invalid',
             format(v_ck, format(v_hx, 'kd1')), 'ok', 'invalid:true', null),
        (67, 'service', 'Unknown, revoked, expired, banned and soft-deleted give the IDENTICAL row (no hint a key exists)',
             format('select count(distinct row_to_json(r)::text)::text || ''/'' || count(*)::text from (values (%s), (%s), (%s), (%s), (%s)) as h(x) cross join lateral public.check_api_key(h.x) r',
                    'encode(sha256(convert_to(''nfk_'' || md5(random()::text) || md5(random()::text), ''UTF8'')), ''hex'')',
                    format(v_hx, 'kb2'), format(v_hx, 'kb3'), format(v_hx, 'kc1'), format(v_hx, 'kd1')),
             'ok', '1/5', null),

        -- ---- (f) The plan, checked on every call ----
        (70, 'admin', 'Setup (admin): A (Free) holds key a1, made when A had a plan',
             format(v_put, 'a', v_a, 'A key', 'a1', 'a1'), 'ok', 'true/true', null),
        (71, 'service', 'A Free owner''s live key: no_plan, nothing else returned, nothing written',
             format(v_ck, format(v_hx, 'ka1')), 'ok', 'no_plan:true',
             format(v_lu, format(v_id, 'a1'), 'is null')),
        (72, 'admin', 'Setup (admin): F (Free, owner of a Team organization) holds key f1',
             format(v_put, 'f', v_f, 'F key', 'f1', 'f1'), 'ok', 'true/true', null),
        (73, 'service', 'F''s key: no_plan (an organization''s plan never counts)',
             format(v_ck, format(v_hx, 'kf1')), 'ok', 'no_plan:true', null),
        (74, 'admin', 'Setup (admin): G (Basic) holds key g1',
             format(v_put, 'g', v_g, 'G key', 'g1', 'g1'), 'ok', 'true/true', null),
        (75, 'service', 'G''s key: no_plan (Basic has no api.access)',
             format(v_ck, format(v_hx, 'kg1')), 'ok', 'no_plan:true', null),
        (76, 'e', 'E (Enterprise) makes key e1',
             format(v_mk, 'e1', 'e1', '''E key'''), 'ok', 'true/true', null),
        (77, 'service', 'E''s key: ok, plan enterprise',
             format(v_ckok, format(v_id, 'e1'), v_e, format(v_id, 'e1'), format(v_hx, 'ke1')),
             'ok', 'ok:true:true:enterprise:true', null),
        (78, 'admin', 'Setup (admin): b1 was last used 2 minutes ago',
             format('update public.api_keys k set last_used_at = now() - interval ''2 minutes'' where k.id = %s', format(v_id, 'b1')),
             'ok', null, null),
        (79, 'admin', 'Setup (admin): B''s Pro subscription expires (B is on Free)',
             format('update public.subscriptions s set status = ''expired'' where s.user_id = %s', v_b),
             'ok', null, format('select private.user_plan(%s) = ''free''', v_b)),
        (80, 'service', 'Plan lost: the very next call gives no_plan, and nothing is written',
             format(v_ck, format(v_hx, 'kb1')), 'ok', 'no_plan:true',
             format(v_lu, format(v_id, 'b1'), '= now() - interval ''2 minutes''')),
        (81, 'admin', 'Setup (admin): B gets a past_due Pro row that ended 3 days ago (inside the 7-day grace)',
             format('insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider) values (%s, null, ''pro'', ''past_due'', now() - interval ''33 days'', now() - interval ''3 days'', ''manual'')', v_b),
             'ok', null, format('select private.user_plan(%s) = ''pro''', v_b)),
        (82, 'service', 'Plan back (grace): the very next call is ok again, and last_used_at is written',
             format(v_ckok, format(v_id, 'b1'), v_b, format(v_id, 'b1'), format(v_hx, 'kb1')),
             'ok', 'ok:true:true:pro:true',
             format(v_lu, format(v_id, 'b1'), '= now()')),

        -- ---- (g) Revoking and deleting the account take effect at once ----
        (85, 'b', 'B revokes b1',
             format('select public.revoke_api_key(%s)', format(v_id, 'b1')), 'ok', null, null),
        (86, 'service', 'The very next call with b1: invalid',
             format(v_ck, format(v_hx, 'kb1')), 'ok', 'invalid:true', null),
        (87, 'admin', 'Setup (admin): E''s account is deleted (its keys go with it)',
             format('delete from auth.users u where u.id = %s', v_e), 'ok', null,
             format('select not exists (select 1 from public.api_keys k where k.user_id = %s)', v_e)),
        (88, 'service', 'The very next call with e1: invalid',
             format(v_ck, format(v_hx, 'ke1')), 'ok', 'invalid:true', null),

        -- ---- (h) Nothing else changed ----
        (90, 'admin', 'anon may still execute exactly the 5 functions it could before',
             'select coalesce(string_agg(x.sig, '', '' order by x.sig collate "C"), ''(none)'') from (select pn.nspname::text || ''.'' || pp.proname::text || ''('' || oidvectortypes(pp.proargtypes) || '')'' as sig from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and has_function_privilege(''anon'', pp.oid, ''EXECUTE'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'')) x',
             'ok', 'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), public.profiles_set_updated_at(), public.rls_auto_enable()', null),
        (91, 'admin', 'Grants on check_api_key (anon/PUBLIC/authenticated/service_role) = false/false/false/true',
             'select string_agg(has_function_privilege(r.r::name, ''public.check_api_key(text)''::regprocedure, ''EXECUTE'')::text, ''/'' order by r.o) from (values (1, ''anon''), (2, ''public''), (3, ''authenticated''), (4, ''service_role'')) as r(o, r)',
             'ok', 'false/false/false/true', null),
        (92, 'admin', 'Only create_api_key, revoke_api_key and check_api_key name public.api_keys',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\mapi_keys\M''',
             'ok', 'public.check_api_key, public.create_api_key, public.revoke_api_key', null),
        (93, 'admin', 'Only the 3 limit functions, create_api_key and check_api_key call plan_limit / plan_switch (besides Phase 124 public.my_plan)',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and pp.proname not in (''plan_limit'', ''plan_switch'') and not (pn.nspname = ''public'' and pp.proname = ''my_plan'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\m(plan_limit|plan_switch)\M''',
             'ok', 'private.org_seat_limit, private.share_limits, private.vault_limits, public.check_api_key, public.create_api_key', null),
        (94, 'admin', 'The functions Phase 123 builds on are unchanged (bodies that differ from the repo)',
             'select coalesce(string_agg(w.sig, '', '' order by w.sig collate "C"), ''(none)'') from (values (''private.hash_token(text)'', ''34b6ccba314e47bf588501c184202baa''), (''private.user_plan(uuid,timestamptz)'', ''c49f4eafe2ccb339fa580da5c2aa7a90''), (''private.plan_switch(text,text)'', ''443dd1074c1262f901c2fd1652637a13''), (''private.subscription_grants_plan(text,timestamptz,timestamptz)'', ''1b3e0ea3ca4994a3f90df2233d3f8caa''), (''public.create_api_key(text,integer)'', ''fa414a15c3f3d7cc217874397c015dde''), (''public.revoke_api_key(uuid)'', ''88f3b115563e40d9a994ac01539dca9d''), (''private.api_key_error(text)'', ''9fe1d3990fc5e2ee9bb232974337d31d''), (''public.open_share_link(text)'', ''8229e466baaa5227fae94593f3d90f24''), (''public.handle_new_user()'', ''ff192c46a773299446456f875a46cfad'')) as w(sig, m) left join pg_proc pp on pp.oid = to_regprocedure(w.sig) where pp.oid is null or md5(replace(pp.prosrc, E''\r'', '''')) <> w.m',
             'ok', '(none)', null),
        (95, 'admin', 'Schema private: anon has no USAGE, authenticated has',
             'select has_schema_privilege(''anon'', ''private'', ''USAGE'')::text || ''/'' || has_schema_privilege(''authenticated'', ''private'', ''USAGE'')::text',
             'ok', 'false/true', null),
        (96, 'admin', 'service_role privileges on public.api_keys unchanged',
             'select string_agg(p.p, '','' order by p.p) from (values (''SELECT''), (''INSERT''), (''UPDATE''), (''DELETE''), (''TRUNCATE''), (''REFERENCES''), (''TRIGGER'')) as p(p) where has_table_privilege(''service_role'', ''public.api_keys''::regclass, p.p)',
             'ok', 'DELETE,INSERT,SELECT,UPDATE', null)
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
      v_claims := jsonb_build_object('sub', v_users ->> v_step.s_actor, 'role', 'authenticated', 'aal', 'aal1');
      perform set_config('request.jwt.claims', v_claims::text, true);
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
  raise exception 'PHASE 123 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
