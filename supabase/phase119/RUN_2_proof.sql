-- RUN 2: Phase 119 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the pretend user, their
-- profile, organization, deals, share links and invitations, and every change made to
-- the plan catalogue here, including the "strict Free" values of section N).
-- Expected message: "PHASE 119 PROOF: 107 PASS, 0 FAIL" followed by 107 lines.
--
-- Pretend user A is created inside this script only, with an @example.invalid email.
-- A's steps run through "set local role authenticated" plus a fake auth.uid() in
-- request.jwt.claims, so RLS and grants are really tested. The anon steps run as
-- "set local role anon" (a stranger who is not signed in), the service steps as
-- "set local role service_role". Steps marked "admin" run as this SQL editor session
-- (nobody signed in, the owner of the tables): that is how the setup is done and how
-- the internal helpers private.plan_limit / private.plan_switch are called.
--
-- Expected refusals are reported as PASS only when they fail the right way:
--   * a SQLSTATE such as 42501 (permission denied), 23514 (check), 23503 (foreign key),
--     23505 (unique) or 23502 (not null) -> that SQLSTATE AND a hint that is NOT one of
--     our own error keys (Postgres adds its own hint, or none). Every one of our own
--     refusals carries a key in HINT, so it can never count as a permission denied here.
--   * Phase 119 adds no error keys of its own.
--
-- Section N is the key test: every value of a plan A does NOT hold (Enterprise) is made
-- as strict as possible (limits of 0 or 1, every switch off), and A can STILL save, share
-- and invite exactly as before. That proves editing the catalogue changes nothing for
-- someone who is not on that plan.
-- Changed in Phase 121: section N used to make FREE strict, to prove that nothing read
-- the catalogue yet. Since Phase 121 the limit functions DO read it (A, with no
-- subscription, is on Free), so the strict plan is now Enterprise (steps 120 and 137;
-- the labels of section N say so). Every other step, and the count of 107, is unchanged.
-- Reading the plans is proved by supabase/phase121/RUN_2_proof.sql.
--
-- AFTER this proof passes, run the earlier proofs again. They must still say:
--   supabase/phase114/RUN_2_proof.sql  "PHASE 114 PROOF: 66 PASS, 0 FAIL"
--   supabase/phase115/RUN_2_proof.sql  "PHASE 115 PROOF: 77 PASS, 0 FAIL"
--   supabase/phase116/RUN_2_proof.sql  "PHASE 116 PROOF: 50 PASS, 0 FAIL"
--   supabase/phase117/RUN_2_proof.sql  "PHASE 117 PROOF: 101 PASS, 0 FAIL"
--   supabase/phase118/RUN_2_proof.sql  "PHASE 118 PROOF: 127 PASS, 0 FAIL"

begin;

do $proof$
declare
  v_tag       text := substr(md5(random()::text), 1, 10);
  v_u_a       uuid := gen_random_uuid();
  v_users     jsonb;
  v_email1    text;
  v_email2    text;
  -- Ids kept in transaction-local settings, as SQL expressions.
  v_p1        text := 'current_setting(''proof119.p1'', true)::uuid';
  v_o1        text := 'current_setting(''proof119.o1'', true)::uuid';
  v_org       text := 'current_setting(''proof119.org'', true)::uuid';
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
  if to_regclass('public.plan_entitlements') is null
     or to_regprocedure('private.plan_limit(text,text)') is null then
    raise exception 'PHASE 119 PROOF: the Phase 119 tables or functions do not exist. Run RUN_1_migration.sql first.';
  end if;

  v_users  := jsonb_build_object('a', v_u_a);
  v_email1 := 'phase119-proof-invite1-' || v_tag || '@example.invalid';
  v_email2 := 'phase119-proof-invite2-' || v_tag || '@example.invalid';

  -- ===== Setup (as the admin): 1 pretend user with a confirmed email =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (v_u_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'phase119-proof-a-' || v_tag || '@example.invalid', now(),
            '{}'::jsonb, '{}'::jsonb, now(), now());
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 119 PROOF: could not create the pretend user (% %)', v_state, v_msg;
  end;

  -- H1. The pretend user exists with a confirmed email.
  select count(*) into v_n from auth.users u where u.id = v_u_a and u.email_confirmed_at is not null;
  if v_n = 1 then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS pretend user A with a confirmed email';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend user found: %s (expected 1)', v_n); end if;

  -- H2. The catalogue as RUN_1 left it: 5 plans, 13 entitlements, 56 values.
  select format('%s/%s/%s', (select count(*) from public.plans), (select count(*) from public.entitlements),
                (select count(*) from public.plan_entitlements)) into v_r;
  if v_r = '5/13/56' then v_passes := v_passes + 1; v_report := v_report || E'\nH2 PASS catalogue has 5 plans, 13 entitlements, 56 values';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL catalogue plans/entitlements/values = %s (expected 5/13/56)', v_r); end if;

  -- H3. A starts with no deals and no organizations.
  select (select count(*) from public.vault_deals d where d.created_by = v_u_a)
       + (select count(*) from public.memberships m where m.user_id = v_u_a) into v_n;
  if v_n = 0 then v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS A starts with no deals and no organizations';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH3 FAIL A already has %s deals or memberships', v_n); end if;

  -- ===================== Steps, in order =====================
  -- s_actor: 'a' (as A, role authenticated), 'anon', 'service' (role service_role) or
  --          'admin' (this SQL editor session, nobody signed in).
  -- s_want:  'ok', an error key, or a SQLSTATE such as '42501'.
  -- s_value: the expected single value the step returns (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_value, st.s_extra
      from (values
        -- ---- A. A stranger (anon) can reach nothing ----
        (10, 'anon', 'A stranger (anon) cannot read public.plans',
             'select count(*)::text from public.plans', '42501', null::text, null::text),
        (11, 'anon', 'anon cannot read public.entitlements',
             'select count(*)::text from public.entitlements', '42501', null, null),
        (12, 'anon', 'anon cannot read public.plan_entitlements',
             'select count(*)::text from public.plan_entitlements', '42501', null, null),
        (13, 'anon', 'anon cannot call private.plan_limit',
             'select private.plan_limit(''free'', ''vault.personal_deals'')::text', '42501', null, null),
        (14, 'anon', 'anon cannot call private.plan_switch',
             'select private.plan_switch(''free'', ''share.enabled'')::text', '42501', null, null),
        (15, 'anon', 'anon cannot add a plan',
             'insert into public.plans (id, name, audience, sort_order) values (''proof119_anon'', ''X'', ''both'', 1)',
             '42501', null,
             'select not exists (select 1 from public.plans p where p.id = ''proof119_anon'')'),

        -- ---- R. A signed-in user reads the public catalogue only ----
        (20, 'a', 'A sees the 4 public plans, in order',
             'select string_agg(p.id, '','' order by p.sort_order) from public.plans p',
             'ok', 'free,pro,team,enterprise', null),
        (21, 'a', 'A cannot see the hidden basic plan, even by its id',
             'select count(*)::text from public.plans p where p.id = ''basic''', 'ok', '0', null),
        (22, 'a', 'A sees all 13 entitlements',
             'select count(*)::text from public.entitlements e', 'ok', '13', null),
        (23, 'a', 'A sees the 46 values of the 4 public plans',
             'select count(*)::text from public.plan_entitlements pe', 'ok', '46', null),
        (24, 'a', 'A sees no value of the hidden basic plan',
             'select count(*)::text from public.plan_entitlements pe where pe.plan_id = ''basic''', 'ok', '0', null),
        (25, 'a', 'A reads a Free value: 500 personal deals',
             'select pe.limit_value::text from public.plan_entitlements pe where pe.plan_id = ''free'' and pe.entitlement_key = ''vault.personal_deals''',
             'ok', '500', null),
        (26, 'a', 'A cannot call private.plan_limit',
             'select private.plan_limit(''free'', ''vault.personal_deals'')::text', '42501', null, null),
        (27, 'a', 'A cannot call private.plan_switch',
             'select private.plan_switch(''free'', ''share.enabled'')::text', '42501', null, null),

        -- ---- W. A cannot write anything ----
        (30, 'a', 'A cannot INSERT a plan',
             'insert into public.plans (id, name, audience, sort_order) values (''proof119_a'', ''X'', ''both'', 1)',
             '42501', null,
             'select not exists (select 1 from public.plans p where p.id = ''proof119_a'')'),
        (31, 'a', 'A cannot UPDATE a plan',
             'update public.plans set name = ''Hacked'' where id = ''free''', '42501', null,
             'select exists (select 1 from public.plans p where p.id = ''free'' and p.name = ''Free'')'),
        (32, 'a', 'A cannot DELETE a plan',
             'delete from public.plans where id = ''pro''', '42501', null,
             'select exists (select 1 from public.plans p where p.id = ''pro'')'),
        (33, 'a', 'A cannot TRUNCATE public.plans',
             'truncate public.plans', '42501', null, null),
        (34, 'a', 'A cannot INSERT an entitlement',
             'insert into public.entitlements (key, kind, unit, scope, description) values (''proof.a'', ''switch'', null, ''both'', ''X'')',
             '42501', null,
             'select not exists (select 1 from public.entitlements e where e.key = ''proof.a'')'),
        (35, 'a', 'A cannot UPDATE an entitlement',
             'update public.entitlements set description = ''Hacked'' where key = ''api.access''', '42501', null,
             'select exists (select 1 from public.entitlements e where e.key = ''api.access'' and e.description = ''May use the API (from Phase 122).'')'),
        (36, 'a', 'A cannot DELETE an entitlement',
             'delete from public.entitlements where key = ''api.access''', '42501', null,
             'select exists (select 1 from public.entitlements e where e.key = ''api.access'')'),
        (37, 'a', 'A cannot TRUNCATE public.entitlements',
             'truncate public.entitlements', '42501', null, null),
        (38, 'a', 'A cannot INSERT a value (for example to give a plan a bigger limit)',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value) values (''team'', ''vault.personal_deals'', ''limit'', 999999)',
             '42501', null,
             'select not exists (select 1 from public.plan_entitlements pe where pe.plan_id = ''team'' and pe.entitlement_key = ''vault.personal_deals'')'),
        (39, 'a', 'A cannot UPDATE a value',
             'update public.plan_entitlements set limit_value = 999999 where plan_id = ''free'' and entitlement_key = ''vault.personal_deals''',
             '42501', null,
             'select exists (select 1 from public.plan_entitlements pe where pe.plan_id = ''free'' and pe.entitlement_key = ''vault.personal_deals'' and pe.limit_value = 500)'),
        (40, 'a', 'A cannot DELETE a value',
             'delete from public.plan_entitlements where plan_id = ''free''', '42501', null,
             'select (select count(*) from public.plan_entitlements pe where pe.plan_id = ''free'') = 13'),
        (41, 'a', 'A cannot TRUNCATE public.plan_entitlements',
             'truncate public.plan_entitlements', '42501', null, null),

        -- ---- S. service_role writes rows, but cannot TRUNCATE ----
        (45, 'service', 'service_role adds a plan',
             'insert into public.plans (id, name, audience, is_public, sort_order) values (''proof119_svc'', ''Service test'', ''both'', false, 901)',
             'ok', null,
             'select exists (select 1 from public.plans p where p.id = ''proof119_svc'')'),
        (46, 'service', 'service_role renames it',
             'update public.plans set name = ''Service test 2'' where id = ''proof119_svc''', 'ok', null,
             'select exists (select 1 from public.plans p where p.id = ''proof119_svc'' and p.name = ''Service test 2'')'),
        (47, 'service', 'service_role deletes it',
             'delete from public.plans where id = ''proof119_svc''', 'ok', null,
             'select not exists (select 1 from public.plans p where p.id = ''proof119_svc'')'),
        (48, 'service', 'service_role cannot TRUNCATE public.plan_entitlements',
             'truncate public.plan_entitlements', '42501', null,
             'select (select count(*) from public.plan_entitlements) = 56'),

        -- ---- H. The two helpers (admin: nobody else may call them) ----
        (50, 'admin', 'plan_limit: Free personal deals = 500',
             'select private.plan_limit(''free'', ''vault.personal_deals'')::text', 'ok', '500', null),
        (51, 'admin', 'plan_limit: Enterprise personal deals = unlimited (NULL)',
             'select coalesce(private.plan_limit(''enterprise'', ''vault.personal_deals'')::text, ''null'')', 'ok', 'null', null),
        (52, 'admin', 'plan_limit: Free seats = unlimited (NULL), like seat_limit today',
             'select coalesce(private.plan_limit(''free'', ''org.seats'')::text, ''null'')', 'ok', 'null', null),
        (53, 'admin', 'plan_limit: Team seats = 10',
             'select coalesce(private.plan_limit(''team'', ''org.seats'')::text, ''null'')', 'ok', '10', null),
        (54, 'admin', 'plan_limit: unknown plan = 0 (fail closed)',
             'select coalesce(private.plan_limit(''no_such_plan'', ''vault.personal_deals'')::text, ''null'')', 'ok', '0', null),
        (55, 'admin', 'plan_limit: unknown key = 0',
             'select coalesce(private.plan_limit(''free'', ''no.such_key'')::text, ''null'')', 'ok', '0', null),
        (56, 'admin', 'plan_limit: a switch key = 0',
             'select coalesce(private.plan_limit(''free'', ''share.enabled'')::text, ''null'')', 'ok', '0', null),
        (57, 'admin', 'plan_limit: a key outside the plan''s audience (Team personal deals) = 0',
             'select coalesce(private.plan_limit(''team'', ''vault.personal_deals'')::text, ''null'')', 'ok', '0', null),
        (58, 'admin', 'plan_limit: NULL plan and key = 0',
             'select coalesce(private.plan_limit(null, null)::text, ''null'')', 'ok', '0', null),
        (59, 'admin', 'plan_switch: Free API access = false',
             'select coalesce(private.plan_switch(''free'', ''api.access'')::text, ''null'')', 'ok', 'false', null),
        (60, 'admin', 'plan_switch: Pro API access = true',
             'select coalesce(private.plan_switch(''pro'', ''api.access'')::text, ''null'')', 'ok', 'true', null),
        (61, 'admin', 'plan_switch: Free sharing = true (today''s value)',
             'select coalesce(private.plan_switch(''free'', ''share.enabled'')::text, ''null'')', 'ok', 'true', null),
        (62, 'admin', 'plan_switch: unknown plan = false (fail closed)',
             'select coalesce(private.plan_switch(''no_such_plan'', ''share.enabled'')::text, ''null'')', 'ok', 'false', null),
        (63, 'admin', 'plan_switch: unknown key = false',
             'select coalesce(private.plan_switch(''free'', ''no.such_key'')::text, ''null'')', 'ok', 'false', null),
        (64, 'admin', 'plan_switch: a limit key = false',
             'select coalesce(private.plan_switch(''free'', ''vault.personal_deals'')::text, ''null'')', 'ok', 'false', null),
        (65, 'admin', 'plan_switch: NULL plan and key = false',
             'select coalesce(private.plan_switch(null, null)::text, ''null'')', 'ok', 'false', null),
        (66, 'admin', 'Setup (admin): the hidden basic plan is retired (is_active = false)',
             'update public.plans set is_active = false where id = ''basic''', 'ok', null,
             'select exists (select 1 from public.plans p where p.id = ''basic'' and not p.is_active)'),
        (67, 'admin', 'A retired plan still answers, so its people keep their limits: Basic personal deals = 500',
             'select coalesce(private.plan_limit(''basic'', ''vault.personal_deals'')::text, ''null'')', 'ok', '500', null),

        -- ---- C. Constraints (admin, who owns the tables) ----
        (70, 'admin', 'Setup (admin): a hidden test plan proof119',
             'insert into public.plans (id, name, audience, is_public, sort_order) values (''proof119'', ''Proof plan'', ''both'', false, 900)',
             'ok', null, null),
        (71, 'admin', 'A limit with a number is accepted',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value) values (''proof119'', ''vault.personal_deals'', ''limit'', 5)',
             'ok', null,
             'select private.plan_limit(''proof119'', ''vault.personal_deals'') = 5'),
        (72, 'admin', 'A limit marked unlimited is accepted',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, unlimited) values (''proof119'', ''vault.org_deals'', ''limit'', true)',
             'ok', null,
             'select private.plan_limit(''proof119'', ''vault.org_deals'') is null'),
        (73, 'admin', 'A switch with true is accepted',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, switch_value) values (''proof119'', ''api.access'', ''switch'', true)',
             'ok', null,
             'select private.plan_switch(''proof119'', ''api.access'')'),
        (74, 'admin', 'A limit with a switch value: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''share.max_days'', ''limit'', 5, false, true)',
             '23514', null, null),
        (75, 'admin', 'A limit with a number AND unlimited: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''share.max_days'', ''limit'', 5, true, null)',
             '23514', null, null),
        (76, 'admin', 'A limit with neither a number nor unlimited: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''share.max_days'', ''limit'', null, false, null)',
             '23514', null, null),
        (77, 'admin', 'A negative limit: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''share.max_days'', ''limit'', -1, false, null)',
             '23514', null, null),
        (78, 'admin', 'A switch with a number: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''share.enabled'', ''switch'', 1, false, true)',
             '23514', null, null),
        (79, 'admin', 'A switch with no value: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''share.enabled'', ''switch'', null, false, null)',
             '23514', null, null),
        (80, 'admin', 'A switch marked unlimited: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''share.enabled'', ''switch'', null, true, true)',
             '23514', null, null),
        (81, 'admin', 'A kind that is neither limit nor switch: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''share.max_days'', ''other'', 1, false, null)',
             '23514', null, null),
        (82, 'admin', 'A value whose kind differs from its entitlement: refused by the foreign key',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, unlimited, switch_value) values (''proof119'', ''vault.deal_bytes'', ''switch'', null, false, true)',
             '23503', null, null),
        (83, 'admin', 'A value for an unknown entitlement: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value) values (''proof119'', ''no.such_key'', ''limit'', 1)',
             '23503', null, null),
        (84, 'admin', 'A value for an unknown plan: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value) values (''no_such_plan'', ''vault.deal_bytes'', ''limit'', 1)',
             '23503', null, null),
        (85, 'admin', 'A second value for the same plan and entitlement: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value) values (''free'', ''vault.personal_deals'', ''limit'', 1)',
             '23505', null,
             'select private.plan_limit(''free'', ''vault.personal_deals'') = 500'),
        (86, 'admin', 'A value with no kind: refused',
             'insert into public.plan_entitlements (plan_id, entitlement_key, limit_value) values (''proof119'', ''share.max_days'', 1)',
             '23502', null, null),
        (87, 'admin', 'A plan id with capitals and a dash: refused',
             'insert into public.plans (id, name, audience, sort_order) values (''Bad-Id'', ''X'', ''both'', 1)',
             '23514', null, null),
        (88, 'admin', 'A one-letter plan id: refused',
             'insert into public.plans (id, name, audience, sort_order) values (''x'', ''X'', ''both'', 1)',
             '23514', null, null),
        (89, 'admin', 'A blank plan name: refused',
             'insert into public.plans (id, name, audience, sort_order) values (''proof119_b'', ''   '', ''both'', 1)',
             '23514', null, null),
        (90, 'admin', 'A plan name with spaces around it: refused',
             'insert into public.plans (id, name, audience, sort_order) values (''proof119_b'', '' Pro '', ''both'', 1)',
             '23514', null, null),
        (91, 'admin', 'An unknown audience: refused',
             'insert into public.plans (id, name, audience, sort_order) values (''proof119_b'', ''X'', ''everyone'', 1)',
             '23514', null, null),
        (92, 'admin', 'A second plan with the id free: refused',
             'insert into public.plans (id, name, audience, sort_order) values (''free'', ''Free again'', ''both'', 1)',
             '23505', null, null),
        (93, 'admin', 'An entitlement key with capitals and no dot: refused',
             'insert into public.entitlements (key, kind, unit, scope, description) values (''NoDot'', ''switch'', null, ''both'', ''X'')',
             '23514', null, null),
        (94, 'admin', 'An entitlement key with no dot: refused',
             'insert into public.entitlements (key, kind, unit, scope, description) values (''vault'', ''switch'', null, ''both'', ''X'')',
             '23514', null, null),
        (95, 'admin', 'A switch entitlement with a unit: refused',
             'insert into public.entitlements (key, kind, unit, scope, description) values (''proof.switch'', ''switch'', ''count'', ''both'', ''X'')',
             '23514', null, null),
        (96, 'admin', 'A limit entitlement with no unit: refused',
             'insert into public.entitlements (key, kind, unit, scope, description) values (''proof.limit'', ''limit'', null, ''both'', ''X'')',
             '23514', null, null),
        (97, 'admin', 'An unknown scope: refused',
             'insert into public.entitlements (key, kind, unit, scope, description) values (''proof.scope'', ''switch'', null, ''everyone'', ''X'')',
             '23514', null, null),
        (98, 'admin', 'A second entitlement with the key api.access: refused',
             'insert into public.entitlements (key, kind, unit, scope, description) values (''api.access'', ''switch'', null, ''both'', ''Again'')',
             '23505', null, null),
        (99, 'admin', 'Deleting a plan that has values is refused (retire it instead)',
             'delete from public.plans where id = ''free''', '23503', null,
             'select exists (select 1 from public.plans p where p.id = ''free'')'),
        (100, 'admin', 'Deleting an entitlement that has values is refused',
             'delete from public.entitlements where key = ''api.access''', '23503', null,
             'select exists (select 1 from public.entitlements e where e.key = ''api.access'')'),
        (101, 'admin', 'Changing the id of a plan that has values is refused',
             'update public.plans set id = ''free2'' where id = ''free''', '23503', null,
             'select exists (select 1 from public.plans p where p.id = ''free'')'),
        (102, 'admin', 'Changing the kind of an entitlement that has values is refused',
             'update public.entitlements set kind = ''switch'', unit = null where key = ''vault.org_deals''', '23503', null,
             'select exists (select 1 from public.entitlements e where e.key = ''vault.org_deals'' and e.kind = ''limit'')'),

        -- ---- U. updated_at is set by the database ----
        (105, 'admin', 'Setup (admin): a plan saved a day ago',
             'insert into public.plans (id, name, audience, is_public, sort_order, created_at, updated_at) values (''proof119_u'', ''Updated test'', ''both'', false, 902, now() - interval ''1 day'', now() - interval ''1 day'')',
             'ok', null,
             'select exists (select 1 from public.plans p where p.id = ''proof119_u'' and p.updated_at < now())'),
        (106, 'admin', 'Changing the plan moves its updated_at to now',
             'update public.plans set name = ''Updated test 2'' where id = ''proof119_u''', 'ok', null,
             'select exists (select 1 from public.plans p where p.id = ''proof119_u'' and p.updated_at = now() and p.created_at < now())'),
        (107, 'admin', 'Setup (admin): a value saved a day ago',
             'insert into public.plan_entitlements (plan_id, entitlement_key, kind, limit_value, updated_at) values (''proof119_u'', ''vault.deal_bytes'', ''limit'', 1, now() - interval ''1 day'')',
             'ok', null,
             'select exists (select 1 from public.plan_entitlements pe where pe.plan_id = ''proof119_u'' and pe.updated_at < now())'),
        (108, 'admin', 'Changing the value moves its updated_at to now',
             'update public.plan_entitlements set limit_value = 2 where plan_id = ''proof119_u'' and entitlement_key = ''vault.deal_bytes''',
             'ok', null,
             'select exists (select 1 from public.plan_entitlements pe where pe.plan_id = ''proof119_u'' and pe.limit_value = 2 and pe.updated_at = now())'),

        -- ---- N. A plan A does not hold (Enterprise) changes nothing for A (Phase 121: was Free) ----
        (120, 'admin', 'Setup (admin): every Enterprise value is made as strict as possible (limits 0 or 1, every switch off); A is on Free',
             'update public.plan_entitlements pe set limit_value = case when pe.kind = ''limit'' then (case when pe.entitlement_key in (''vault.personal_deals'', ''vault.org_deals'', ''vault.deal_bytes'', ''share.max_days'', ''org.seats'') then 1 else 0 end) end, unlimited = false, switch_value = case when pe.kind = ''switch'' then false end where pe.plan_id = ''enterprise''',
             'ok', null,
             'select private.plan_limit(''enterprise'', ''vault.personal_deals'') = 1 and private.plan_limit(''enterprise'', ''vault.deal_bytes'') = 1 and private.plan_limit(''enterprise'', ''share.links_per_deal'') = 0 and private.plan_limit(''enterprise'', ''org.seats'') = 1 and not private.plan_switch(''enterprise'', ''share.enabled'')'),
        (121, 'admin', 'private.vault_limits still returns 500 / 2000 / 262144',
             'select concat_ws(''/'', x.vl_user_deals, x.vl_org_deals, x.vl_deal_bytes) from private.vault_limits(null, null) x',
             'ok', '500/2000/262144', null),
        (122, 'admin', 'private.share_limits still returns its Phase 118 values',
             'select concat_ws(''/'', x.sl_enabled::text, x.sl_links_per_deal, x.sl_open_per_user, x.sl_open_per_org, x.sl_created_per_day, x.sl_default_days, x.sl_max_days, x.sl_day_choices::text) from private.share_limits(null, null) x',
             'ok', 'true/5/50/200/100/7/30/{1,7,30}', null),
        (124, 'a', 'A saves a personal deal (Enterprise now says 1 deal of at most 1 byte)',
             'select set_config(''proof119.p1'', (select d.id::text from public.create_vault_deal(null, ''Bond'', ''P119 A personal 1'', ''{"face": 1000}'', ''{"price": 950}'') d), true)',
             'ok', null,
             format('select exists (select 1 from public.vault_deals d where d.id = %s and d.created_by = %L)', v_p1, v_u_a)),
        (125, 'a', 'A saves a second personal deal: still allowed',
             'select d.id::text from public.create_vault_deal(null, ''Zakat'', ''P119 A personal 2'', ''{"wealth": 9000}'', ''{"zakat": 225}'') d',
             'ok', null,
             format('select (select count(*) from public.vault_deals d where d.created_by = %L and d.organization_id is null) = 2', v_u_a)),
        (126, 'a', 'A creates an organization',
             'select set_config(''proof119.org'', public.create_organization(''Phase 119 proof org'')::text, true)',
             'ok', null,
             format('select exists (select 1 from public.memberships m where m.organization_id = %s and m.user_id = %L and m.role = ''owner'')', v_org, v_u_a)),
        (127, 'admin', 'private.org_seat_limit of the new organization is still NULL (no limit), whatever Enterprise says',
             format('select coalesce(private.org_seat_limit(%s)::text, ''null'')', v_org),
             'ok', 'null', null),
        (128, 'a', 'A saves an organization deal (Enterprise now says 1 per organization)',
             format('select set_config(''proof119.o1'', (select d.id::text from public.create_vault_deal(%s, ''Murabaha'', ''P119 A org 1'', ''{"cost": 500}'', ''{"profit": 50}'') d), true)', v_org),
             'ok', null, null),
        (129, 'a', 'A saves a second organization deal: still allowed',
             format('select d.id::text from public.create_vault_deal(%s, ''Ijara'', ''P119 A org 2'', ''{"cost": 300}'', ''{"rent": 10}'') d', v_org),
             'ok', null,
             format('select (select count(*) from public.vault_deals d where d.organization_id = %s) = 2', v_org)),
        (130, 'a', 'A shares personal deal 1 for 30 days: still allowed (Enterprise now says sharing off, 1 day at most)',
             format('select r.link_id::text from public.create_share_link(%s, 30) r', v_p1),
             'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.deal_id = %s and s.expires_at = s.created_at + interval ''30 days'')', v_p1)),
        (131, 'a', 'A shares personal deal 1 again: still allowed (Enterprise now says 0 links per deal, per person and per day)',
             format('select r.link_id::text from public.create_share_link(%s) r', v_p1),
             'ok', null,
             format('select (select count(*) from public.vault_share_links s where s.deal_id = %s and s.revoked_at is null and s.expires_at > now()) = 2', v_p1)),
        (132, 'a', 'A shares an organization deal: still allowed (Enterprise now says 0 per organization)',
             format('select r.link_id::text from public.create_share_link(%s) r', v_o1),
             'ok', null,
             format('select exists (select 1 from public.vault_share_links s where s.deal_id = %s and s.organization_id = %s)', v_o1, v_org)),
        (133, 'a', 'The organization''s seats: no limit, 1 member, 0 open invitations',
             format('select coalesce(s.seat_limit::text, ''null'') || ''/'' || s.member_count || ''/'' || s.open_invite_count from public.get_org_seats(%s) s', v_org),
             'ok', 'null/1/0', null),
        (134, 'a', 'A invites a first person: allowed',
             format('select i.invitation_id::text from public.create_invitation(%s, %L) i', v_org, v_email1),
             'ok', null, null),
        (135, 'a', 'A invites a second person: still allowed (Enterprise now says 1 seat)',
             format('select i.invitation_id::text from public.create_invitation(%s, %L) i', v_org, v_email2),
             'ok', null,
             format('select (select count(*) from public.invitations i where i.organization_id = %s and i.accepted_at is null and i.revoked_at is null) = 2', v_org)),
        (136, 'a', 'The seats now show 1 member and 2 open invitations, still no limit',
             format('select coalesce(s.seat_limit::text, ''null'') || ''/'' || s.member_count || ''/'' || s.open_invite_count from public.get_org_seats(%s) s', v_org),
             'ok', 'null/1/2', null),
        (137, 'admin', 'The strict Enterprise values were in place the whole time (personal deals / sharing / seats)',
             'select private.plan_limit(''enterprise'', ''vault.personal_deals'')::text || ''/'' || private.plan_switch(''enterprise'', ''share.enabled'')::text || ''/'' || private.plan_limit(''enterprise'', ''org.seats'')::text',
             'ok', '1/false/1', null),

        -- ---- Z. Nothing new is reachable ----
        (140, 'admin', 'anon may still execute exactly the 5 functions it could after Phase 118',
             'select coalesce(string_agg(x.sig, '', '' order by x.sig collate "C"), ''(none)'') from (select pn.nspname::text || ''.'' || pp.proname::text || ''('' || oidvectortypes(pp.proargtypes) || '')'' as sig from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and has_function_privilege(''anon'', pp.oid, ''EXECUTE'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'')) x',
             'ok', 'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), public.profiles_set_updated_at(), public.rls_auto_enable()', null),
        (141, 'admin', 'No Phase 119 function was added to schema public',
             'select coalesce(string_agg(pp.proname::text, '', '' order by pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and pp.proname in (''plan_limit'', ''plan_switch'', ''plans_set_updated_at'', ''plan_entitlements_set_updated_at'')',
             'ok', '(none)', null)
      ) as st(s_no, s_actor, s_label, s_sql, s_want, s_value, s_extra)
     order by st.s_no
  loop
    reset role;
    v_outcome := null;
    v_r := null;
    if v_step.s_actor = 'anon' then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      perform set_config('request.jwt.claim.sub', '', true);
      set local role anon;
    elsif v_step.s_actor = 'admin' then
      perform set_config('request.jwt.claims', '{}', true);
      perform set_config('request.jwt.claim.sub', '', true);
    elsif v_step.s_actor = 'service' then
      perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
      perform set_config('request.jwt.claim.sub', '', true);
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
  raise exception 'PHASE 119 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
