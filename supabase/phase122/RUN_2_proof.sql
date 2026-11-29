-- RUN 2: Phase 122 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the pretend users, their
-- profiles, organization, membership, subscriptions, MFA factors and API keys).
-- Expected message: "PHASE 122 PROOF: 77 PASS, 0 FAIL" followed by 77 lines.
--
-- Pretend users are created inside this script only, with @example.invalid emails:
--   A  Free (no subscription).
--   B  Pro (active). Later the subscription expires, then a past_due row in grace.
--   C  Pro, but the email is NOT confirmed.
--   D  Pro, with a VERIFIED MFA factor (authenticator app).
--   E  Enterprise (no end). Later the account is deleted.
--   F  Free, owner of organization T, which holds Team.
--   G  Basic (the hidden legacy plan, api.access = false).
--   H  Pro, with an UNVERIFIED MFA factor only.
-- Their steps run through "set local role authenticated" plus a fake auth.uid() in
-- request.jwt.claims, so RLS and grants are really tested. Every signed-in step carries
-- "aal": "aal1" in its claims, except:
--   d2      D with "aal": "aal2" (an authenticator code was entered this session)
--   d0      D with no aal claim at all
--   nobody  role authenticated with NO user id (signed out)
-- The anon steps run as "set local role anon". Steps marked "admin" run as this SQL
-- editor session (nobody signed in, the owner of the tables): that is how the setup is
-- done, how keys are aged, and how the results are read back. Before EVERY step the role
-- and the JWT claims are reset, so no step inherits the one before.
--
-- now() is frozen for the whole transaction (one transaction, so now() never moves).
-- Expiry, the 24-hour window and grace are tested by saving dates in the past, never by
-- waiting. Booleans are printed as the words true / false.
--
-- Expected refusals are reported as PASS only when they fail the right way:
--   * one of our own error keys (api_not_on_plan, api_key_limit, mfa_required, ...) ->
--     that key in HINT;
--   * a SQLSTATE such as 42501 (permission denied) -> that SQLSTATE AND a hint that is
--     NOT one of our own error keys (Postgres adds its own hint, or none).
--
-- Sections:
--   (a) who may create: Free, a Free person in a Team organization, Basic, an unconfirmed
--       email, signed out and anon are all refused
--   (b) creating: the key's shape, the hash, the prefix, expiry, the key stored nowhere
--   (c) bad names and bad expiry choices
--   (d) MFA: a verified factor needs aal2 to create; revoking never needs it
--   (e) reading: own rows only, no key_hash, no direct writes
--   (f) revoking: own keys only, twice changes nothing
--   (g) the caps: 10 open keys, 20 created per 24 hours
--   (h) plan lost: keys kept, creating refused, revoking and listing still work; grace
--   (i) deleting the account deletes its keys
--   (j) nothing else changed
--
-- AFTER this proof passes, run the earlier proofs again. They must still say:
--   supabase/phase114/RUN_2_proof.sql  "PHASE 114 PROOF: 66 PASS, 0 FAIL"
--   supabase/phase115/RUN_2_proof.sql  "PHASE 115 PROOF: 77 PASS, 0 FAIL"
--   supabase/phase116/RUN_2_proof.sql  "PHASE 116 PROOF: 50 PASS, 0 FAIL"
--   supabase/phase117/RUN_2_proof.sql  "PHASE 117 PROOF: 101 PASS, 0 FAIL"
--   supabase/phase118/RUN_2_proof.sql  "PHASE 118 PROOF: 127 PASS, 0 FAIL"
--   supabase/phase119/RUN_2_proof.sql  "PHASE 119 PROOF: 107 PASS, 0 FAIL"
--   supabase/phase120/RUN_2_proof.sql  "PHASE 120 PROOF: 146 PASS, 0 FAIL"  (step 193 edited for 122)
--   supabase/phase121/RUN_2_proof.sql  "PHASE 121 PROOF: 139 PASS, 0 FAIL"  (steps 156, 157 edited for 122)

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
  v_u_h       uuid := gen_random_uuid();
  v_o_t       uuid := gen_random_uuid();
  v_users     jsonb;
  -- The ids as SQL expressions, for the step texts.
  v_a         text;
  v_b         text;
  v_c         text;
  v_d         text;
  v_e         text;
  v_f         text;
  v_h         text;
  -- Keys and key ids kept in transaction-local settings, as SQL expressions.
  v_k1        text := 'current_setting(''proof122.k1'', true)';
  v_k2        text := 'current_setting(''proof122.k2'', true)';
  v_b1        text := 'current_setting(''proof122.b1'', true)::uuid';
  v_b2        text := 'current_setting(''proof122.b2'', true)::uuid';
  v_b3        text := 'current_setting(''proof122.b3'', true)::uuid';
  v_b4        text := 'current_setting(''proof122.b4'', true)::uuid';
  v_e1        text := 'current_setting(''proof122.e1'', true)::uuid';
  v_d1        text := 'current_setting(''proof122.d1'', true)::uuid';
  -- Step text templates.
  v_cnt       text := 'select (select count(*) from public.api_keys k where k.user_id = %s) = %s';
  v_open      text := 'select (select count(*) from public.api_keys k where k.user_id = %s and k.revoked_at is null and k.expires_at > now()) = %s';
  v_today     text := 'select (select count(*) from public.api_keys k where k.user_id = %s and k.created_at > now() - interval ''1 day'') = %s';
  v_mk        text := 'select k.key_id::text from public.create_api_key(%s) k';
  v_rv        text := 'select public.revoke_api_key(%s)';
  v_bulk      text := 'insert into public.api_keys (user_id, name, key_prefix, key_hash, created_at, expires_at, revoked_at) select %s, ''P122 bulk %s '' || g, ''nfk_'' || substr(md5(g::text || random()::text), 1, 8), sha256(convert_to(md5(random()::text || g::text) || md5(g::text || random()::text), ''UTF8'')), %s, %s, %s from generate_series(1, %s) g';
  v_ins       text := 'insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider) values ';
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
  if to_regclass('public.api_keys') is null
     or to_regprocedure('public.create_api_key(text,integer)') is null
     or to_regprocedure('public.revoke_api_key(uuid)') is null
     or to_regprocedure('private.api_key_error(text)') is null
     or to_regclass('public.subscriptions') is null
     or to_regclass('auth.mfa_factors') is null
     or to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.plan_switch(text,text)') is null then
    raise exception 'PHASE 122 PROOF: the Phase 119-122 tables or functions do not exist. Run the earlier migrations and RUN_1_migration.sql first.';
  end if;

  v_users := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c, 'd', v_u_d, 'd0', v_u_d, 'd2', v_u_d,
                                'e', v_u_e, 'f', v_u_f, 'g', v_u_g, 'h', v_u_h);
  v_a := quote_literal(v_u_a::text) || '::uuid';
  v_b := quote_literal(v_u_b::text) || '::uuid';
  v_c := quote_literal(v_u_c::text) || '::uuid';
  v_d := quote_literal(v_u_d::text) || '::uuid';
  v_e := quote_literal(v_u_e::text) || '::uuid';
  v_f := quote_literal(v_u_f::text) || '::uuid';
  v_h := quote_literal(v_u_h::text) || '::uuid';

  -- ===== Setup (as the admin): pretend users, organization T, subscriptions =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
           'phase122-proof-' || u.k || '-' || v_tag || '@example.invalid',
           case when u.k = 'c' then null else now() end,
           '{}'::jsonb, '{}'::jsonb, now(), now()
      from (values (v_u_a, 'a'), (v_u_b, 'b'), (v_u_c, 'c'), (v_u_d, 'd'),
                   (v_u_e, 'e'), (v_u_f, 'f'), (v_u_g, 'g'), (v_u_h, 'h')) as u(id, k);
    insert into public.organizations (id, name, created_by)
    values (v_o_t, 'Phase 122 proof org T', v_u_f);
    insert into public.memberships (organization_id, user_id, role)
    values (v_o_t, v_u_f, 'owner');
    insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider)
    values (v_u_b, null, 'pro',        'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (v_u_c, null, 'pro',        'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (v_u_d, null, 'pro',        'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (v_u_e, null, 'enterprise', 'active', now() - interval '1 day', null,                       'manual'),
           (v_u_g, null, 'basic',      'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (v_u_h, null, 'pro',        'active', now() - interval '1 day', now() + interval '30 days', 'manual'),
           (null, v_o_t, 'team',       'active', now() - interval '1 day', now() + interval '30 days', 'manual');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 122 PROOF: could not create the pretend users, organization and subscriptions (% %)', v_state, v_msg;
  end;

  -- MFA factors: D has a verified one, H only an unverified one.
  begin
    insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
    values (gen_random_uuid(), v_u_d, 'phase122-proof-d-' || v_tag, 'totp', 'verified',   now(), now()),
           (gen_random_uuid(), v_u_h, 'phase122-proof-h-' || v_tag, 'totp', 'unverified', now(), now());
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 122 PROOF: could not create the pretend MFA factors in auth.mfa_factors (% %)', v_state, v_msg;
  end;

  -- H1. The pretend users exist; only C has no confirmed email.
  select format('users=%s confirmed=%s',
                count(*), count(*) filter (where u.email_confirmed_at is not null))
    into v_r
    from auth.users u
   where u.id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f, v_u_g, v_u_h);
  if v_r = 'users=8 confirmed=7' then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS 8 pretend users, 7 with a confirmed email (not C)';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users: %s (expected users=8 confirmed=7)', coalesce(v_r, '(none)')); end if;

  -- H2. Each person's own plan, and organization T's plan.
  select format('a=%s b=%s c=%s d=%s e=%s f=%s g=%s h=%s t=%s',
                private.user_plan(v_u_a), private.user_plan(v_u_b), private.user_plan(v_u_c),
                private.user_plan(v_u_d), private.user_plan(v_u_e), private.user_plan(v_u_f),
                private.user_plan(v_u_g), private.user_plan(v_u_h), private.org_plan(v_o_t))
    into v_r;
  if v_r = 'a=free b=pro c=pro d=pro e=enterprise f=free g=basic h=pro t=team' then
    v_passes := v_passes + 1; v_report := v_report || E'\nH2 PASS plans: a=free b=pro c=pro d=pro e=enterprise f=free g=basic h=pro t=team';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL plans = %s', coalesce(v_r, '(none)')); end if;

  -- H3. api.access of each person's own plan.
  select string_agg(x.k || '=' || coalesce(private.plan_switch(private.user_plan(x.id), 'api.access')::text, 'null'), ' ' order by x.k)
    into v_r
    from (values ('a', v_u_a), ('b', v_u_b), ('c', v_u_c), ('d', v_u_d),
                 ('e', v_u_e), ('f', v_u_f), ('g', v_u_g), ('h', v_u_h)) as x(k, id);
  if v_r = 'a=false b=true c=true d=true e=true f=false g=false h=true' then
    v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS api.access: a=false b=true c=true d=true e=true f=false g=false h=true';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH3 FAIL api.access = %s', coalesce(v_r, '(none)')); end if;

  -- H4. The MFA factors.
  select string_agg(case f.user_id when v_u_d then 'd' when v_u_h then 'h' else '?' end || '=' || f.status::text, ' '
                    order by case f.user_id when v_u_d then 'd' when v_u_h then 'h' else '?' end)
    into v_r
    from auth.mfa_factors f
   where f.user_id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f, v_u_g, v_u_h);
  if v_r = 'd=verified h=unverified' then v_passes := v_passes + 1; v_report := v_report || E'\nH4 PASS MFA factors: d=verified h=unverified';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH4 FAIL MFA factors = %s', coalesce(v_r, '(none)')); end if;

  -- H5. The 3 functions carry the Phase 122 bodies.
  select count(*) into v_n
    from (values ('private.api_key_error(text)',          '9fe1d3990fc5e2ee9bb232974337d31d'),
                 ('public.create_api_key(text,integer)',  'fa414a15c3f3d7cc217874397c015dde'),
                 ('public.revoke_api_key(uuid)',          '88f3b115563e40d9a994ac01539dca9d')) as w(sig, m)
    join pg_proc pp on pp.oid = to_regprocedure(w.sig)
   where md5(replace(pp.prosrc, E'\r', '')) = w.m;
  if v_n = 3 then v_passes := v_passes + 1; v_report := v_report || E'\nH5 PASS the 3 functions have the Phase 122 bodies';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH5 FAIL Phase 122 bodies found: %s of 3 (run RUN_1_migration.sql)', v_n); end if;

  -- H6. No keys for the pretend users yet.
  select count(*) into v_n from public.api_keys k
   where k.user_id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f, v_u_g, v_u_h);
  if v_n = 0 then v_passes := v_passes + 1; v_report := v_report || E'\nH6 PASS no proof keys yet';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH6 FAIL proof keys = %s (expected 0)', v_n); end if;

  -- ===================== Steps, in order =====================
  -- s_actor: a pretend user ('a' .. 'h', 'd0', 'd2'), 'nobody', 'anon' or 'admin'.
  -- s_want:  'ok', an error key, or a SQLSTATE such as '42501'.
  -- s_value: the expected single value the step returns (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_value, st.s_extra
      from (values
        -- ---- (a) Who may create ----
        (10, 'a', 'A (Free) cannot create a key',
             format(v_mk, '''A key'''), 'api_not_on_plan', null::text, format(v_cnt, v_a, 0)),
        (11, 'f', 'F (Free, owner of a Team organization) cannot create: only the person''s own plan counts',
             format(v_mk, '''F key'''), 'api_not_on_plan', null, format(v_cnt, v_f, 0)),
        (12, 'g', 'G (Basic, api.access = false) cannot create',
             format(v_mk, '''G key'''), 'api_not_on_plan', null, null),
        (13, 'c', 'C (Pro, email not confirmed) cannot create',
             format(v_mk, '''C key'''), 'email_not_confirmed', null, format(v_cnt, v_c, 0)),
        (14, 'nobody', 'Signed out (no user id) cannot create',
             format(v_mk, '''Nobody key'''), 'not_signed_in', null, null),
        (15, 'anon', 'anon cannot call create_api_key',
             format(v_mk, '''Anon key'''), '42501', null, null),
        (16, 'anon', 'anon cannot call revoke_api_key',
             format(v_rv, 'gen_random_uuid()'), '42501', null, null),

        -- ---- (b) Creating ----
        (20, 'b', 'B (Pro) creates a key: nfk_ + 64 hex, prefix = first 12, 90 days by default (shown once)',
             'select ((set_config(''proof122.k1'', k.api_key, true) ~ ''^nfk_[0-9a-f]{64}$'')::text || ''/'' || (k.prefix = left(k.api_key, 12))::text || ''/'' || (k.key_expires_at = now() + interval ''90 days'')::text || ''/'' || (set_config(''proof122.b1'', k.key_id::text, true) <> '''')::text) from public.create_api_key(''B key 1'') k',
             'ok', 'true/true/true/true',
             format('select exists (select 1 from public.api_keys k where k.id = %s and k.user_id = %s and k.name = ''B key 1'' and k.key_hash = sha256(convert_to(%s, ''UTF8'')) and k.key_prefix = left(%s, 12) and k.created_at = now() and k.expires_at = now() + interval ''90 days'' and k.revoked_at is null and k.last_used_at is null)', v_b1, v_b, v_k1, v_k1)),
        (21, 'admin', 'The plain key is stored nowhere in public.api_keys (no row holds its 64 secret characters)',
             format('select (not exists (select 1 from public.api_keys k where position(substr(%s, 5) in row_to_json(k)::text) > 0))::text', v_k1),
             'ok', 'true', null),
        (22, 'admin', 'key_hash = private.hash_token(key) = sha256(key), 32 bytes',
             format('select (k.key_hash = private.hash_token(%s) and k.key_hash = sha256(convert_to(%s, ''UTF8'')) and octet_length(k.key_hash) = 32)::text from public.api_keys k where k.id = %s', v_k1, v_k1, v_b1),
             'ok', 'true', null),
        (23, 'b', 'B creates a key named "  B key 2  " for 30 days: the name is trimmed',
             'select (set_config(''proof122.k2'', k.api_key, true) <> '''')::text || ''/'' || (k.key_expires_at = now() + interval ''30 days'')::text || ''/'' || (set_config(''proof122.b2'', k.key_id::text, true) <> '''')::text from public.create_api_key(''  B key 2  '', 30) k',
             'ok', 'true/true/true',
             format('select exists (select 1 from public.api_keys k where k.id = %s and k.name = ''B key 2'')', v_b2)),
        (24, 'admin', 'Two keys differ, and so do their hashes',
             format('select (%s <> %s and (select count(distinct k.key_hash) from public.api_keys k where k.id in (%s, %s)) = 2)::text', v_k1, v_k2, v_b1, v_b2),
             'ok', 'true', null),
        (25, 'b', 'B creates a key for 365 days',
             'select (k.key_expires_at = now() + interval ''365 days'')::text || ''/'' || (set_config(''proof122.b3'', k.key_id::text, true) <> '''')::text from public.create_api_key(''B key 3'', 365) k',
             'ok', 'true/true', format(v_cnt, v_b, 3)),
        (26, 'e', 'E (Enterprise, personal) creates a key',
             'select (set_config(''proof122.e1'', k.key_id::text, true) <> '''')::text from public.create_api_key(''E key'') k',
             'ok', 'true', format(v_cnt, v_e, 1)),

        -- ---- (c) Bad names and bad expiry choices (nothing is saved) ----
        (30, 'b', 'An empty name is refused',
             format(v_mk, ''''''), 'invalid_key_name', null, null),
        (31, 'b', 'A name of only spaces is refused',
             format(v_mk, '''   '''), 'invalid_key_name', null, null),
        (32, 'b', 'No name (null) is refused',
             format(v_mk, 'null'), 'invalid_key_name', null, null),
        (33, 'b', 'A name of 101 characters is refused',
             format(v_mk, 'repeat(''x'', 101)'), 'invalid_key_name', null, null),
        (34, 'b', '7 days is refused (only 30, 90 or 365)',
             format(v_mk, '''B key x'', 7'), 'invalid_key_expiry', null, null),
        (35, 'b', '0 days is refused',
             format(v_mk, '''B key x'', 0'), 'invalid_key_expiry', null, null),
        (36, 'b', '366 days is refused',
             format(v_mk, '''B key x'', 366'), 'invalid_key_expiry', null, null),
        (37, 'b', '-30 days is refused, and none of the refused keys was saved',
             format(v_mk, '''B key x'', -30'), 'invalid_key_expiry', null, format(v_cnt, v_b, 3)),

        -- ---- (d) MFA ----
        (40, 'd', 'D (verified factor, aal1) cannot create: an authenticator code is needed',
             format(v_mk, '''D key'''), 'mfa_required', null, format(v_cnt, v_d, 0)),
        (41, 'd0', 'D with no aal claim at all cannot create',
             format(v_mk, '''D key'''), 'mfa_required', null, format(v_cnt, v_d, 0)),
        (42, 'd2', 'D with aal2 (code entered) creates a key',
             'select (set_config(''proof122.d1'', k.key_id::text, true) <> '''')::text from public.create_api_key(''D key'') k',
             'ok', 'true', format(v_cnt, v_d, 1)),
        (43, 'd', 'D (aal1) can still revoke their key: revoking never needs MFA',
             format(v_rv, v_d1), 'ok', null,
             format('select exists (select 1 from public.api_keys k where k.id = %s and k.revoked_at = now())', v_d1)),
        (44, 'h', 'H (unverified factor only, aal1) creates a key, and a 100-character name is accepted',
             format(v_mk, 'repeat(''h'', 100)'), 'ok', null,
             format('select exists (select 1 from public.api_keys k where k.user_id = %s and char_length(k.name) = 100)', v_h)),

        -- ---- (e) Reading ----
        (50, 'b', 'B lists only their own keys',
             'select count(*)::text from public.api_keys', 'ok', '3', null),
        (51, 'b', 'B sees no key of E',
             format('select count(*)::text from public.api_keys k where k.user_id = %s', v_e), 'ok', '0', null),
        (52, 'b', 'B reads names (and the other allowed columns)',
             'select string_agg(k.name || '':'' || char_length(k.key_prefix) || '':'' || (k.revoked_at is null)::text || '':'' || (k.last_used_at is null)::text, '', '' order by k.name) from public.api_keys k',
             'ok', 'B key 1:12:true:true, B key 2:12:true:true, B key 3:12:true:true', null),
        (53, 'b', 'B cannot read key_hash',
             'select count(k.key_hash)::text from public.api_keys k', '42501', null, null),
        (54, 'anon', 'anon cannot read public.api_keys',
             'select count(*)::text from public.api_keys', '42501', null, null),
        (55, 'b', 'B cannot insert a key directly',
             format('insert into public.api_keys (user_id, name, key_prefix, key_hash, expires_at) values (%s, ''Direct'', ''nfk_00000000'', sha256(''x''::bytea), now() + interval ''1 day'')', v_b),
             '42501', null, format(v_cnt, v_b, 3)),
        (56, 'b', 'B cannot change a key directly (e.g. un-revoke it)',
             'update public.api_keys set revoked_at = null', '42501', null, null),
        (57, 'b', 'B cannot delete keys directly',
             'delete from public.api_keys', '42501', null, format(v_cnt, v_b, 3)),
        (58, 'b', 'B cannot call private.api_key_error',
             'select private.api_key_error(''not_found'')', '42501', null, null),
        (59, 'b', 'B cannot call private.hash_token',
             'select encode(private.hash_token(''x''), ''hex'')', '42501', null, null),

        -- ---- (f) Revoking ----
        (60, 'b', 'B cannot revoke E''s key (not_found, and it stays open)',
             format(v_rv, v_e1), 'not_found', null,
             format('select exists (select 1 from public.api_keys k where k.id = %s and k.revoked_at is null)', v_e1)),
        (61, 'b', 'Revoking a key that does not exist: not_found',
             format(v_rv, 'gen_random_uuid()'), 'not_found', null, null),
        (62, 'b', 'Revoking null: not_found',
             format(v_rv, 'null'), 'not_found', null, null),
        (63, 'b', 'B revokes key 2',
             format(v_rv, v_b2), 'ok', null,
             format('select exists (select 1 from public.api_keys k where k.id = %s and k.revoked_at = now())', v_b2)),
        (64, 'admin', 'Setup (admin): key 2 was made 2 hours ago and revoked 1 hour ago',
             format('update public.api_keys k set created_at = now() - interval ''2 hours'', revoked_at = now() - interval ''1 hour'' where k.id = %s', v_b2),
             'ok', null, null),
        (65, 'b', 'Revoking key 2 again changes nothing',
             format(v_rv, v_b2), 'ok', null,
             format('select exists (select 1 from public.api_keys k where k.id = %s and k.revoked_at = now() - interval ''1 hour'')', v_b2)),

        -- ---- (g) The caps: 10 open keys, 20 created per 24 hours ----
        (70, 'admin', 'Setup (admin): B has 8 more open keys, made 2 days ago (10 open now)',
             format(v_bulk, v_b, 'old', 'now() - interval ''2 days''', 'now() + interval ''30 days''', 'null', 8),
             'ok', null, format(v_open, v_b, 10)),
        (71, 'admin', 'Setup (admin): B has 1 expired key (still 10 open)',
             format(v_bulk, v_b, 'expired', 'now() - interval ''100 days''', 'now() - interval ''10 days''', 'null', 1),
             'ok', null, format(v_open, v_b, 10)),
        (72, 'b', 'An 11th open key is refused',
             format(v_mk, '''B key 11'''), 'api_key_limit', null, format(v_open, v_b, 10)),
        (73, 'b', 'B revokes key 1 (9 open)',
             format(v_rv, v_b1), 'ok', null, format(v_open, v_b, 9)),
        (74, 'b', 'B creates key 4: revoked and expired keys do not count',
             'select (set_config(''proof122.b4'', k.key_id::text, true) <> '''')::text from public.create_api_key(''B key 4'') k',
             'ok', 'true', format(v_open, v_b, 10)),
        (75, 'b', 'With 10 open again, the next key is refused',
             format(v_mk, '''B key 11'''), 'api_key_limit', null, format(v_open, v_b, 10)),
        (76, 'b', 'B revokes key 3 (9 open)',
             format(v_rv, v_b3), 'ok', null, format(v_open, v_b, 9)),
        (77, 'admin', 'Setup (admin): B made 16 more keys an hour ago, all revoked (20 made in the last 24 hours)',
             format(v_bulk, v_b, 'today', 'now() - interval ''1 hour''', 'now() + interval ''30 days''', 'now() - interval ''30 minutes''', 16),
             'ok', null, format(v_today, v_b, 20)),
        (78, 'b', 'A 21st key in 24 hours is refused (only 9 are open)',
             format(v_mk, '''B key 21'''), 'api_key_limit', null, format(v_open, v_b, 9)),
        (79, 'admin', 'Setup (admin): those 16 keys were made 25 hours ago (4 made in the last 24 hours)',
             format('update public.api_keys k set created_at = now() - interval ''25 hours'', revoked_at = now() - interval ''24 hours'' where k.user_id = %s and k.name like ''P122 bulk today %%''', v_b),
             'ok', null, format(v_today, v_b, 4)),
        (80, 'b', 'B creates key 5: the day counts the last 24 hours only',
             format(v_mk, '''B key 5'''), 'ok', null, format(v_open, v_b, 10)),

        -- ---- (h) Plan lost: keys kept, creating refused, revoking and listing still work ----
        (85, 'admin', 'Setup (admin): B''s Pro subscription expires (B is on Free)',
             format('update public.subscriptions s set status = ''expired'' where s.user_id = %s', v_b),
             'ok', null, format('select private.user_plan(%s) = ''free''', v_b)),
        (86, 'b', 'B on Free cannot create a key (the plan is checked before the caps)',
             format(v_mk, '''B key free'''), 'api_not_on_plan', null, null),
        (87, 'admin', 'B''s keys are kept (none deleted)',
             format('select count(*)::text from public.api_keys k where k.user_id = %s', v_b), 'ok', '30', null),
        (88, 'b', 'B on Free can still revoke a key',
             format(v_rv, v_b4), 'ok', null,
             format('select exists (select 1 from public.api_keys k where k.id = %s and k.revoked_at = now())', v_b4)),
        (89, 'b', 'B on Free can still list their keys',
             'select count(*)::text from public.api_keys', 'ok', '30', null),
        (90, 'admin', 'Setup (admin): B gets a past_due Pro row that ended 3 days ago (inside the 7-day grace)',
             v_ins || format('(%s, null, ''pro'', ''past_due'', now() - interval ''33 days'', now() - interval ''3 days'', ''manual'')', v_b),
             'ok', null, format('select private.user_plan(%s) = ''pro''', v_b)),
        (91, 'b', 'In grace, B can create keys again',
             format(v_mk, '''B key 6'''), 'ok', null, format(v_open, v_b, 10)),

        -- ---- (i) Deleting the account deletes its keys ----
        (95, 'admin', 'Deleting E''s account deletes E''s keys (cascade)',
             format('delete from auth.users u where u.id = %s', v_e), 'ok', null, format(v_cnt, v_e, 0)),
        (96, 'admin', 'Other people''s keys are untouched',
             format('select format(''b=%%s d=%%s h=%%s'', (select count(*) from public.api_keys k where k.user_id = %s), (select count(*) from public.api_keys k where k.user_id = %s), (select count(*) from public.api_keys k where k.user_id = %s))', v_b, v_d, v_h),
             'ok', 'b=31 d=1 h=1', null),

        -- ---- (j) Nothing else changed ----
        (100, 'admin', 'anon may still execute exactly the 5 functions it could before',
             'select coalesce(string_agg(x.sig, '', '' order by x.sig collate "C"), ''(none)'') from (select pn.nspname::text || ''.'' || pp.proname::text || ''('' || oidvectortypes(pp.proargtypes) || '')'' as sig from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and has_function_privilege(''anon'', pp.oid, ''EXECUTE'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'')) x',
             'ok', 'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), public.profiles_set_updated_at(), public.rls_auto_enable()', null),
        (101, 'admin', 'Functions in private whose name starts with plan: the same 5 (Phase 122 adds none)',
             'select coalesce(string_agg(pp.proname::text, '', '' order by pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''private'' and pp.proname like ''plan%''',
             'ok', 'plan_entitlements_set_updated_at, plan_limit, plan_provider_prices_set_updated_at, plan_switch, plans_set_updated_at', null),
        (102, 'admin', 'Only the 3 limit functions and create_api_key name a Phase 120 table or function (besides user_plan / org_plan, Phase 123 public.check_api_key and Phase 124 public.my_plan)',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and pp.proname not in (''user_plan'', ''org_plan'') and not (pn.nspname = ''public'' and pp.proname in (''check_api_key'', ''my_plan'')) and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M''',
             'ok', 'private.org_seat_limit, private.share_limits, private.vault_limits, public.create_api_key', null),
        (103, 'admin', 'Only the 3 limit functions and create_api_key call plan_limit / plan_switch (besides Phase 123 public.check_api_key and Phase 124 public.my_plan)',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and pp.proname not in (''plan_limit'', ''plan_switch'') and not (pn.nspname = ''public'' and pp.proname in (''check_api_key'', ''my_plan'')) and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\m(plan_limit|plan_switch)\M''',
             'ok', 'private.org_seat_limit, private.share_limits, private.vault_limits, public.create_api_key', null),
        (104, 'admin', 'Grants (anon/PUBLIC/authenticated): create_api_key, revoke_api_key = false/false/true; api_key_error = false/false/false',
             'select string_agg(has_function_privilege(r.r::name, w.f::oid, ''EXECUTE'')::text, ''/'' order by w.o, r.o) from (values (1, ''public.create_api_key(text,integer)''::regprocedure), (2, ''public.revoke_api_key(uuid)''::regprocedure), (3, ''private.api_key_error(text)''::regprocedure)) as w(o, f) cross join (values (1, ''anon''), (2, ''public''), (3, ''authenticated'')) as r(o, r)',
             'ok', 'false/false/true/false/false/true/false/false/false', null),
        (105, 'admin', 'The functions Phase 122 builds on are unchanged (bodies that differ from the repo)',
             'select coalesce(string_agg(w.sig, '', '' order by w.sig collate "C"), ''(none)'') from (values (''private.hash_token(text)'', ''34b6ccba314e47bf588501c184202baa''), (''private.require_uid()'', ''9a8a7a5535cb3f98cc47076b037d1d32''), (''private.raise_error(text)'', ''a851eca5c8b1d148be02d1ef7d3fed07''), (''private.user_plan(uuid,timestamptz)'', ''c49f4eafe2ccb339fa580da5c2aa7a90''), (''private.plan_switch(text,text)'', ''443dd1074c1262f901c2fd1652637a13''), (''private.subscription_grants_plan(text,timestamptz,timestamptz)'', ''1b3e0ea3ca4994a3f90df2233d3f8caa''), (''public.open_share_link(text)'', ''8229e466baaa5227fae94593f3d90f24''), (''public.handle_new_user()'', ''ff192c46a773299446456f875a46cfad''), (''private.vault_delete_personal_deals()'', ''5aae8a4f442d37dadca831db257bb7ba'')) as w(sig, m) left join pg_proc pp on pp.oid = to_regprocedure(w.sig) where pp.oid is null or md5(replace(pp.prosrc, E''\r'', '''')) <> w.m',
             'ok', '(none)', null),
        (106, 'admin', 'No trigger on auth.users runs a Phase 122 function or names api_keys',
             'select coalesce(string_agg(tr.tgname::text, '', '' order by tr.tgname::text collate "C"), ''(none)'') from pg_trigger tr join pg_proc fp on fp.oid = tr.tgfoid where tr.tgrelid = ''auth.users''::regclass and not tr.tgisinternal and (fp.proname in (''create_api_key'', ''revoke_api_key'', ''api_key_error'') or fp.prosrc ~* ''\mapi_keys\M'')',
             'ok', '(none)', null),
        (107, 'admin', 'Schema private: anon has no USAGE, authenticated has',
             'select has_schema_privilege(''anon'', ''private'', ''USAGE'')::text || ''/'' || has_schema_privilege(''authenticated'', ''private'', ''USAGE'')::text',
             'ok', 'false/true', null)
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
    elsif v_step.s_actor = 'nobody' then
      perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'aal', 'aal1')::text, true);
      set local role authenticated;
    else
      v_claims := jsonb_build_object('sub', v_users ->> v_step.s_actor, 'role', 'authenticated');
      if v_step.s_actor <> 'd0' then
        v_claims := v_claims || jsonb_build_object('aal', case when v_step.s_actor = 'd2' then 'aal2' else 'aal1' end);
      end if;
      perform set_config('request.jwt.claims', v_claims::text, true);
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
  raise exception 'PHASE 122 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
