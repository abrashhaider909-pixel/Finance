-- RUN 2: Phase 124 (stage A) proof. Run AFTER RUN_1_migration.sql and verify.sql, and BEFORE
-- RUN_3a_preview.sql / RUN_3b_move.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message holds the
-- results, and the error throws every change away (the pretend users, their organization,
-- subscriptions and licences, the catalogue edits, and the licence moves).
-- Expected message: "PHASE 124 PROOF: 80 PASS, 0 FAIL" followed by 80 lines.
--
-- Pretend users are created inside this script only, with @example.invalid emails:
--   A   Free (no subscription). Later holds a plan with no entitlement rows.
--   B   Pro (active).                     E   Enterprise (no end).
--   G   Basic (the hidden legacy plan).   X   Pro, expired.
--   P6  Pro, past_due, period ended 6 days ago (inside the 7-day grace).
--   P8  Pro, past_due, period ended 8 days ago (grace over).
--   F   Free, owner of organization T, which holds Team.
--   C   Pro. Later banned, then the ban ends.     D   Pro. Later soft-deleted.
--   H   Pro. Later the account is deleted (its JWT still names it).
--   M1, M2  Free, confirmed: the licence move tests.   MU  Free, email NOT confirmed.
-- Actors: a pretend user ('a' .. 'mu', role authenticated, fake auth.uid() in
-- request.jwt.claims, "aal": "aal1"), 'nouid' (role authenticated, no 'sub' at all),
-- 'junk' (role authenticated, a 'sub' that is not a uuid), 'anon', 'service'
-- (service_role) and 'admin' (this SQL editor session, the owner of the tables). Before
-- EVERY step the role and the JWT claims are reset, so no step inherits the one before.
--
-- The licence move tests (section f) run the EXACT text of the DO block in
-- RUN_3b_move.sql and of the DO block in undo_move.sql (copied unchanged into v_move and
-- v_undo below). To test them alone, the real active licences are set to 'inactive' and
-- private.licence_move_log is emptied first; like everything else here, that is rolled back.
--
-- now() is frozen for the whole transaction. Expiry, grace and bans are tested by saving
-- dates in the past, never by waiting. Booleans are printed as the words true / false.
-- my_plan results are printed as plan:calculators_basic:calculators_pro:api_access.
--
-- Expected refusals are reported as PASS only when they fail the right way: a SQLSTATE
-- such as 42501 (permission denied) -> that SQLSTATE AND a hint that is NOT one of our own
-- error keys; for P0001 (the move's own STOP) also the expected words in the message.
--
-- Sections:
--   (a) who may call: anon and service_role refused; no arguments, so nobody else's plan
--   (b) the plans: Free, Pro, Enterprise, Basic, expired, grace day 6 vs day 8, a Team
--       organization's owner (Free personally), no uid, a uid that is not a uuid; each
--       answer matches public.plan_entitlements
--   (c) account state: banned, ban ended, soft-deleted, deleted
--   (d) fail closed: a missing switch row, a plan with no entitlement rows
--   (e) nothing else changed: grants, anon list, bodies of Phases 119-123, the log table
--   (f) the licence move and its undo: one person -> one row; again -> nothing; undo removes
--       exactly that row; two people, a live subscription, no account, an unconfirmed
--       email, a banned account, a plan a person may not hold, an unknown plan, no plan,
--       no active licence -> each STOPS and changes nothing
--
-- AFTER this proof passes, run the earlier proofs again. They must still say:
--   supabase/phase114/RUN_2_proof.sql  "PHASE 114 PROOF: 66 PASS, 0 FAIL"
--   supabase/phase115/RUN_2_proof.sql  "PHASE 115 PROOF: 77 PASS, 0 FAIL"
--   supabase/phase116/RUN_2_proof.sql  "PHASE 116 PROOF: 50 PASS, 0 FAIL"
--   supabase/phase117/RUN_2_proof.sql  "PHASE 117 PROOF: 101 PASS, 0 FAIL"
--   supabase/phase118/RUN_2_proof.sql  "PHASE 118 PROOF: 127 PASS, 0 FAIL"
--   supabase/phase119/RUN_2_proof.sql  "PHASE 119 PROOF: 107 PASS, 0 FAIL"
--   supabase/phase120/RUN_2_proof.sql  "PHASE 120 PROOF: 146 PASS, 0 FAIL"  (step 193 edited for 122, 123 and 124)
--   supabase/phase121/RUN_2_proof.sql  "PHASE 121 PROOF: 139 PASS, 0 FAIL"  (steps 156, 157 edited for 122, 123 and 124)
--   supabase/phase122/RUN_2_proof.sql  "PHASE 122 PROOF: 77 PASS, 0 FAIL"   (steps 102, 103 edited for 123 and 124)
--   supabase/phase123/RUN_2_proof.sql  "PHASE 123 PROOF: 71 PASS, 0 FAIL"   (step 93 edited for 124)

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
  v_u_x       uuid := gen_random_uuid();
  v_u_p6      uuid := gen_random_uuid();
  v_u_p8      uuid := gen_random_uuid();
  v_u_m1      uuid := gen_random_uuid();
  v_u_m2      uuid := gen_random_uuid();
  v_u_mu      uuid := gen_random_uuid();
  v_o_t       uuid := gen_random_uuid();
  v_users     jsonb;
  -- The ids as SQL expressions, for the step texts.
  v_a         text;
  v_c         text;
  v_d         text;
  v_h         text;
  v_t         text;
  v_m1        text;
  v_m2        text;
  v_mu        text;
  -- my_plan as one text: plan:calculators_basic:calculators_pro:api_access.
  v_mp        text := 'select r.plan_id || '':'' || r.calculators_basic::text || '':'' || r.calculators_pro::text || '':'' || r.api_access::text from public.my_plan() r';
  -- The same, also kept in a transaction-local setting for the follow-up check.
  v_mps       text := 'select set_config(''proof124.r'', r.plan_id || '':'' || r.calculators_basic::text || '':'' || r.calculators_pro::text || '':'' || r.api_access::text, true) from public.my_plan() r';
  -- Follow-up: the kept answer equals what public.plan_entitlements says for plan %1$L.
  v_pe        text := 'select current_setting(''proof124.r'', true) = %1$L || '':'' || coalesce((select pe.switch_value::text from public.plan_entitlements pe where pe.plan_id = %1$L and pe.entitlement_key = ''calculators.basic'' and pe.kind = ''switch''), ''false'') || '':'' || coalesce((select pe.switch_value::text from public.plan_entitlements pe where pe.plan_id = %1$L and pe.entitlement_key = ''calculators.pro'' and pe.kind = ''switch''), ''false'') || '':'' || coalesce((select pe.switch_value::text from public.plan_entitlements pe where pe.plan_id = %1$L and pe.entitlement_key = ''api.access'' and pe.kind = ''switch''), ''false'')';
  -- An active licence for a pretend user, found by email only (user_id stays NULL).
  v_lic       text := 'insert into public.licenses (email, plan, status, created_at, license_key) select u.email, ''basic'', ''active'', now() - interval %L, ''NF-PROOF124-'' || upper(md5(random()::text)) from auth.users u where u.id = %s';
  -- Set the status of a pretend user's licences.
  v_lst       text := 'update public.licenses l set status = %L where lower(btrim(l.email)) = (select lower(btrim(u.email)) from auth.users u where u.id = %s)';
  -- The person's subscriptions as plan:status, sorted by plan then status (now() is frozen,
  -- so created_at cannot order rows made in this transaction).
  v_subs      text := 'select coalesce(string_agg(s.plan_id || '':'' || s.status, '','' order by s.plan_id, s.status), ''(none)'') from public.subscriptions s where s.user_id = %s';
  -- The two hand-run blocks, copied unchanged from RUN_3b_move.sql and undo_move.sql.
  v_move      text := $mv$do $move$
declare
  v_plan      text := nullif(btrim(coalesce(current_setting('phase124.plan', true), '')), '');
  v_audience  text;
  v_active    boolean;
  v_licences  integer;
  v_nobody    integer;
  v_people    integer;
  v_person    uuid;
  v_start     timestamptz;
  v_confirmed boolean;
  v_live_ok   boolean;
  v_live      integer;
  v_sub       uuid;
  v_before    text;
  v_after     text;
begin
  perform set_config('phase124.moved_now', '0', false);

  -- 1. The plan to grant.
  if v_plan is null then
    raise exception 'PHASE 124 MOVE STOPPED: no plan is set (the set_config line at the top). Nothing was changed.';
  end if;
  select p.audience, p.is_active into v_audience, v_active
    from public.plans p
   where p.id = v_plan;
  if not found then
    raise exception 'PHASE 124 MOVE STOPPED: plan % is not in public.plans. Nothing was changed.', v_plan;
  end if;
  if v_audience not in ('personal', 'both') or not v_active then
    raise exception 'PHASE 124 MOVE STOPPED: plan % cannot be given to a person (audience %, active %). Nothing was changed.',
      v_plan, v_audience, v_active;
  end if;

  -- 2. Only once: a second run does nothing.
  lock table private.licence_move_log in exclusive mode;
  if exists (select 1 from private.licence_move_log) then
    raise notice 'PHASE 124 MOVE: already moved earlier. Nothing was done.';
    return;
  end if;

  -- 3. The person behind the active licences (the same rule as COUNTS.sql).
  with lic as (
    select nullif(lower(btrim(x.j ->> 'user_id')), '') as uid,
           coalesce(lower(btrim(x.j ->> 'email')), '') as em,
           nullif(btrim(x.j ->> 'created_at'), '')::timestamptz as created
      from (select to_jsonb(l) as j from public.licenses l) x
     where lower(btrim(coalesce(x.j ->> 'status', ''))) = 'active'
  ),
  res as (
    select lic.created,
           case when lic.uid is not null
                     and exists (select 1 from auth.users u where u.id::text = lic.uid) then lic.uid
                when (select count(*) from auth.users u
                       where lic.em <> '' and lower(btrim(coalesce(u.email, ''))) = lic.em) = 1
                  then (select u.id::text from auth.users u
                         where lic.em <> '' and lower(btrim(coalesce(u.email, ''))) = lic.em)
           end as person
      from lic
  )
  select count(*), count(*) filter (where res.person is null), count(distinct res.person),
         min(res.person)::uuid, min(res.created)
    into v_licences, v_nobody, v_people, v_person, v_start
    from res;

  if v_licences = 0 then
    raise exception 'PHASE 124 MOVE STOPPED: there is no active licence. Nothing was changed.';
  end if;
  if v_nobody > 0 then
    raise exception 'PHASE 124 MOVE STOPPED: % active licence(s) have no account (no user_id, and not exactly one account with the same email). Nothing was changed.',
      v_nobody;
  end if;
  if v_people <> 1 then
    raise exception 'PHASE 124 MOVE STOPPED: the active licences belong to % people, not exactly 1. Nothing was changed.',
      v_people;
  end if;

  select (u.email_confirmed_at is not null),
         ((u.banned_until is null or u.banned_until <= now()) and u.deleted_at is null)
    into v_confirmed, v_live_ok
    from auth.users u
   where u.id = v_person;
  if not coalesce(v_confirmed, false) then
    raise exception 'PHASE 124 MOVE STOPPED: the person''s email is not confirmed. Nothing was changed.';
  end if;
  if not coalesce(v_live_ok, false) then
    raise exception 'PHASE 124 MOVE STOPPED: the person''s account is banned or soft-deleted. Nothing was changed.';
  end if;

  select count(*) into v_live
    from public.subscriptions s
   where s.user_id = v_person
     and s.status in ('trialing', 'active', 'past_due', 'paused');
  if v_live > 0 then
    raise exception 'PHASE 124 MOVE STOPPED: the person already has a live subscription. Nothing was changed.';
  end if;

  -- 4. The move. Licences and the person's profile must be exactly the same afterwards.
  select md5(coalesce((select string_agg(to_jsonb(l)::text, ',' order by to_jsonb(l)::text) from public.licenses l), '')
             || ' | ' || coalesce((select to_jsonb(p)::text from public.profiles p where p.id = v_person), ''))
    into v_before;

  insert into public.subscriptions (user_id, organization_id, plan_id, status,
                                    current_period_start, current_period_end, cancel_at_period_end,
                                    provider, provider_customer_id, provider_subscription_id, provider_price_id)
  values (v_person, null, v_plan, 'active', v_start, null, false, 'manual', null, null, null)
  returning id into v_sub;

  insert into private.licence_move_log (subscription_id, user_id, plan_id, licences_seen)
  values (v_sub, v_person, v_plan, v_licences);

  select md5(coalesce((select string_agg(to_jsonb(l)::text, ',' order by to_jsonb(l)::text) from public.licenses l), '')
             || ' | ' || coalesce((select to_jsonb(p)::text from public.profiles p where p.id = v_person), ''))
    into v_after;
  if v_after is distinct from v_before then
    raise exception 'PHASE 124 MOVE STOPPED: public.licenses or the person''s profile changed during the move. Nothing was changed.';
  end if;

  perform set_config('phase124.moved_now', '1', false);
  raise notice 'PHASE 124 MOVE: 1 person moved to plan %, % licence(s) seen.', v_plan, v_licences;
end
$move$$mv$;
  v_undo      text := $mu$do $undo$
declare
  v_listed  integer;
  v_deleted integer;
begin
  perform set_config('phase124.undo_listed', '0', false);
  perform set_config('phase124.undo_deleted', '0', false);

  if to_regclass('private.licence_move_log') is null then
    raise exception 'PHASE 124 UNDO MOVE STOPPED: private.licence_move_log does not exist (RUN_1 was not run, or undo.sql already ran). Nothing was changed.';
  end if;

  lock table private.licence_move_log in exclusive mode;
  select count(*) into v_listed from private.licence_move_log;

  with gone as (
    delete from public.subscriptions s
     using private.licence_move_log m
     where s.id = m.subscription_id
       and s.user_id = m.user_id
       and s.provider = 'manual'
    returning s.id
  )
  select count(*) into v_deleted from gone;

  -- Every listed subscription must be gone now (deleted here, or already gone before).
  if exists (select 1 from public.subscriptions s join private.licence_move_log m on m.subscription_id = s.id) then
    raise exception 'PHASE 124 UNDO MOVE STOPPED: a listed subscription no longer matches its log row. Nothing was changed.';
  end if;

  delete from private.licence_move_log;

  perform set_config('phase124.undo_listed', v_listed::text, false);
  perform set_config('phase124.undo_deleted', v_deleted::text, false);
  raise notice 'PHASE 124 UNDO MOVE: % listed, % subscription(s) deleted.', v_listed, v_deleted;
end
$undo$$mu$;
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
  if to_regprocedure('public.my_plan()') is null
     or to_regclass('private.licence_move_log') is null
     or to_regclass('public.subscriptions') is null
     or to_regclass('public.licenses') is null
     or to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.plan_switch(text,text)') is null then
    raise exception 'PHASE 124 PROOF: the Phase 119-124 tables or functions do not exist. Run the earlier migrations and RUN_1_migration.sql first.';
  end if;

  v_users := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c, 'd', v_u_d, 'e', v_u_e,
                                'f', v_u_f, 'g', v_u_g, 'h', v_u_h, 'x', v_u_x, 'p6', v_u_p6,
                                'p8', v_u_p8, 'm1', v_u_m1, 'm2', v_u_m2, 'mu', v_u_mu);
  v_a  := quote_literal(v_u_a::text) || '::uuid';
  v_c  := quote_literal(v_u_c::text) || '::uuid';
  v_d  := quote_literal(v_u_d::text) || '::uuid';
  v_h  := quote_literal(v_u_h::text) || '::uuid';
  v_t  := quote_literal(v_o_t::text) || '::uuid';
  v_m1 := quote_literal(v_u_m1::text) || '::uuid';
  v_m2 := quote_literal(v_u_m2::text) || '::uuid';
  v_mu := quote_literal(v_u_mu::text) || '::uuid';

  -- ===== Setup (as the admin): pretend users, organization T, subscriptions =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
           'phase124-proof-' || u.k || '-' || v_tag || '@example.invalid',
           case when u.k = 'mu' then null else now() end, '{}'::jsonb, '{}'::jsonb, now(), now()
      from (values (v_u_a, 'a'), (v_u_b, 'b'), (v_u_c, 'c'), (v_u_d, 'd'), (v_u_e, 'e'),
                   (v_u_f, 'f'), (v_u_g, 'g'), (v_u_h, 'h'), (v_u_x, 'x'), (v_u_p6, 'p6'),
                   (v_u_p8, 'p8'), (v_u_m1, 'm1'), (v_u_m2, 'm2'), (v_u_mu, 'mu')) as u(id, k);
    insert into public.organizations (id, name, created_by)
    values (v_o_t, 'Phase 124 proof org T', v_u_f);
    insert into public.memberships (organization_id, user_id, role)
    values (v_o_t, v_u_f, 'owner');
    insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider)
    values (v_u_b,  null, 'pro',        'active',   now() - interval '1 day',   now() + interval '30 days', 'manual'),
           (v_u_c,  null, 'pro',        'active',   now() - interval '1 day',   now() + interval '30 days', 'manual'),
           (v_u_d,  null, 'pro',        'active',   now() - interval '1 day',   now() + interval '30 days', 'manual'),
           (v_u_h,  null, 'pro',        'active',   now() - interval '1 day',   now() + interval '30 days', 'manual'),
           (v_u_e,  null, 'enterprise', 'active',   now() - interval '1 day',   null,                       'manual'),
           (v_u_g,  null, 'basic',      'active',   now() - interval '1 day',   now() + interval '30 days', 'manual'),
           (v_u_x,  null, 'pro',        'expired',  now() - interval '60 days', now() - interval '30 days', 'manual'),
           (v_u_p6, null, 'pro',        'past_due', now() - interval '36 days', now() - interval '6 days',  'manual'),
           (v_u_p8, null, 'pro',        'past_due', now() - interval '38 days', now() - interval '8 days',  'manual'),
           (null, v_o_t,  'team',       'active',   now() - interval '1 day',   now() + interval '30 days', 'manual');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 124 PROOF: could not create the pretend users, organization and subscriptions (% %)', v_state, v_msg;
  end;

  -- H1. The pretend users exist; all but MU confirmed; none banned or deleted.
  select format('users=%s confirmed=%s banned=%s deleted=%s',
                count(*), count(*) filter (where u.email_confirmed_at is not null),
                count(*) filter (where u.banned_until is not null), count(*) filter (where u.deleted_at is not null))
    into v_r
    from auth.users u
   where u.id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f, v_u_g, v_u_h, v_u_x, v_u_p6, v_u_p8,
                  v_u_m1, v_u_m2, v_u_mu);
  if v_r = 'users=14 confirmed=13 banned=0 deleted=0' then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS 14 pretend users, 13 confirmed (not MU), none banned or deleted';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users: %s (expected users=14 confirmed=13 banned=0 deleted=0)', coalesce(v_r, '(none)')); end if;

  -- H2. Each person's own plan (Phase 120), and organization T's plan.
  select format('a=%s b=%s c=%s d=%s e=%s f=%s g=%s h=%s x=%s p6=%s p8=%s m1=%s m2=%s mu=%s t=%s',
                private.user_plan(v_u_a), private.user_plan(v_u_b), private.user_plan(v_u_c),
                private.user_plan(v_u_d), private.user_plan(v_u_e), private.user_plan(v_u_f),
                private.user_plan(v_u_g), private.user_plan(v_u_h), private.user_plan(v_u_x),
                private.user_plan(v_u_p6), private.user_plan(v_u_p8), private.user_plan(v_u_m1),
                private.user_plan(v_u_m2), private.user_plan(v_u_mu), private.org_plan(v_o_t))
    into v_r;
  if v_r = 'a=free b=pro c=pro d=pro e=enterprise f=free g=basic h=pro x=free p6=pro p8=free m1=free m2=free mu=free t=team' then
    v_passes := v_passes + 1; v_report := v_report || E'\nH2 PASS plans: a=free b=pro c=pro d=pro e=enterprise f=free g=basic h=pro x=free p6=pro p8=free m1=free m2=free mu=free t=team';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL plans = %s', coalesce(v_r, '(none)')); end if;

  -- H3. The function carries the Phase 124 body.
  select count(*) into v_n
    from pg_proc pp
   where pp.oid = to_regprocedure('public.my_plan()')
     and md5(replace(pp.prosrc, E'\r', '')) = '3c585a9795ba0e8a7ef5cf353c834534';
  if v_n = 1 then v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS public.my_plan has the Phase 124 body';
  else v_fails := v_fails + 1; v_report := v_report || E'\nH3 FAIL public.my_plan does not have the Phase 124 body (run RUN_1_migration.sql)'; end if;

  -- ===================== Steps, in order =====================
  -- s_actor: a pretend user ('a' .. 'mu'), 'nouid', 'junk', 'anon', 'service' or 'admin'.
  -- s_want:  'ok' or a SQLSTATE such as '42501'.
  -- s_value: for 'ok', the expected single value the step returns (null = not checked);
  --          for a refusal, words the error message must contain (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_value, st.s_extra
      from (values
        -- ---- (a) Who may call ----
        (10, 'anon', 'anon cannot call my_plan',
             v_mp, '42501', null::text, null::text),
        (11, 'service', 'service_role cannot call my_plan (only signed-in people may)',
             v_mp, '42501', null, null),
        (12, 'admin', 'The owner in the SQL editor (nobody signed in, no JWT) gets Free',
             v_mp, 'ok', 'free:false:false:false', null),
        (13, 'b', 'my_plan returns exactly one row',
             'select count(*)::text from public.my_plan()', 'ok', '1', null),
        (14, 'b', 'my_plan cannot be asked for anyone else: my_plan(<A''s id>) does not exist',
             format('select count(*)::text from public.my_plan(%s)', v_a), '42883', null, null),
        (15, 'b', 'my_plan cannot be asked for anyone else: my_plan(''someone'') does not exist',
             'select count(*)::text from public.my_plan(''someone'')', '42883', null, null),
        (16, 'admin', 'my_plan takes no arguments at all',
             'select pp.pronargs::text from pg_proc pp where pp.oid = ''public.my_plan()''::regprocedure', 'ok', '0', null),

        -- ---- (b) The plans ----
        (20, 'a', 'A (Free, no subscription): free, every switch false, as plan_entitlements says',
             v_mps, 'ok', 'free:false:false:false', format(v_pe, 'free')),
        (21, 'b', 'B (Pro): pro, all three switches true, as plan_entitlements says',
             v_mps, 'ok', 'pro:true:true:true', format(v_pe, 'pro')),
        (22, 'e', 'E (Enterprise, no end): enterprise, all three true, as plan_entitlements says',
             v_mps, 'ok', 'enterprise:true:true:true', format(v_pe, 'enterprise')),
        (23, 'g', 'G (Basic, hidden plan): basic, calculators_basic only, as plan_entitlements says',
             v_mps, 'ok', 'basic:true:false:false', format(v_pe, 'basic')),
        (24, 'x', 'X (Pro, expired): free',
             v_mp, 'ok', 'free:false:false:false', null),
        (25, 'p6', 'P6 (Pro past_due, period ended 6 days ago): still pro (inside the 7-day grace)',
             v_mp, 'ok', 'pro:true:true:true', null),
        (26, 'p8', 'P8 (Pro past_due, period ended 8 days ago): free (grace over)',
             v_mp, 'ok', 'free:false:false:false', null),
        (27, 'f', 'F (owner of a Team organization, Free personally): free (an organization''s plan never counts)',
             v_mp, 'ok', 'free:false:false:false',
             format('select private.org_plan(%s) = ''team''', v_t)),
        (28, 'nouid', 'Signed-in role but no uid in the JWT: free',
             v_mp, 'ok', 'free:false:false:false', null),
        (29, 'junk', 'A uid that is not a uuid: free (no error)',
             v_mp, 'ok', 'free:false:false:false', null),

        -- ---- (c) Account state ----
        (30, 'c', 'C (Pro) before any ban: pro',
             v_mp, 'ok', 'pro:true:true:true', null),
        (31, 'admin', 'Setup (admin): C is banned until tomorrow',
             format('update auth.users u set banned_until = now() + interval ''1 day'' where u.id = %s', v_c),
             'ok', null, null),
        (32, 'c', 'A banned person (JWT still valid): free',
             v_mp, 'ok', 'free:false:false:false', null),
        (33, 'admin', 'Setup (admin): C''s ban ended 1 second ago',
             format('update auth.users u set banned_until = now() - interval ''1 second'' where u.id = %s', v_c),
             'ok', null, null),
        (34, 'c', 'After the ban ends: pro again at once',
             v_mp, 'ok', 'pro:true:true:true', null),
        (35, 'admin', 'Setup (admin): D''s account is soft-deleted (deleted_at set)',
             format('update auth.users u set deleted_at = now() where u.id = %s', v_d),
             'ok', null, null),
        (36, 'd', 'A soft-deleted person (Pro row still there): free',
             v_mp, 'ok', 'free:false:false:false', null),
        (37, 'admin', 'Setup (admin): H''s account is deleted (its subscription goes with it)',
             format('delete from auth.users u where u.id = %s', v_h), 'ok', null,
             format('select not exists (select 1 from public.subscriptions s where s.user_id = %s)', v_h)),
        (38, 'h', 'A deleted person whose JWT still names them: free',
             v_mp, 'ok', 'free:false:false:false', null),

        -- ---- (d) Fail closed ----
        (40, 'admin', 'Setup (admin): the row pro / calculators.pro is removed from public.plan_entitlements',
             'delete from public.plan_entitlements pe where pe.plan_id = ''pro'' and pe.entitlement_key = ''calculators.pro''',
             'ok', null,
             'select not exists (select 1 from public.plan_entitlements pe where pe.plan_id = ''pro'' and pe.entitlement_key = ''calculators.pro'')'),
        (41, 'b', 'A missing switch row fails closed: B is still pro, calculators_pro is now false',
             v_mp, 'ok', 'pro:true:false:true', null),
        (42, 'admin', 'Setup (admin): a new personal plan proof124x with NO entitlement rows',
             'insert into public.plans (id, name, description, audience, is_public, is_active, sort_order) values (''proof124x'', ''Proof 124 plan'', null, ''personal'', false, true, 999)',
             'ok', null, null),
        (43, 'admin', 'Setup (admin): A holds plan proof124x (active)',
             format('insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider) values (%s, null, ''proof124x'', ''active'', now() - interval ''1 day'', null, ''manual'')', v_a),
             'ok', null, format('select private.user_plan(%s) = ''proof124x''', v_a)),
        (44, 'a', 'A plan with no entitlement rows: its id, every switch false',
             v_mp, 'ok', 'proof124x:false:false:false', null),

        -- ---- (e) Nothing else changed ----
        (50, 'admin', 'Grants on my_plan (anon/PUBLIC/authenticated/service_role) = false/false/true/false',
             'select string_agg(has_function_privilege(r.r::name, ''public.my_plan()''::regprocedure, ''EXECUTE'')::text, ''/'' order by r.o) from (values (1, ''anon''), (2, ''public''), (3, ''authenticated''), (4, ''service_role'')) as r(o, r)',
             'ok', 'false/false/true/false', null),
        (51, 'admin', 'Every role (besides the owner) holding EXECUTE on my_plan: authenticated only',
             'select coalesce(string_agg(case when x.grantee = 0 then ''PUBLIC'' else pg_get_userbyid(x.grantee)::text end, '','' order by 1), ''(none)'') from pg_proc pp, aclexplode(pp.proacl) x where pp.oid = ''public.my_plan()''::regprocedure and x.privilege_type = ''EXECUTE'' and x.grantee <> pp.proowner',
             'ok', 'authenticated', null),
        (52, 'admin', 'anon may still execute exactly the 5 functions it could before',
             'select coalesce(string_agg(x.sig, '', '' order by x.sig collate "C"), ''(none)'') from (select pn.nspname::text || ''.'' || pp.proname::text || ''('' || oidvectortypes(pp.proargtypes) || '')'' as sig from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname = ''public'' and has_function_privilege(''anon'', pp.oid, ''EXECUTE'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'')) x',
             'ok', 'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), public.profiles_set_updated_at(), public.rls_auto_enable()', null),
        (53, 'admin', 'my_plan: definer / volatility / search_path / owner / body',
             'select format(''%s/%s/%s/%s/%s'', pp.prosecdef::text, pp.provolatile::text, coalesce(array_to_string(pp.proconfig, '',''), ''unset''), pg_get_userbyid(pp.proowner)::text, case when md5(replace(pp.prosrc, E''\r'', '''')) = ''3c585a9795ba0e8a7ef5cf353c834534'' then ''repo'' else ''differs'' end) from pg_proc pp where pp.oid = ''public.my_plan()''::regprocedure',
             'ok', 'true/s/search_path=""/postgres/repo', null),
        (54, 'admin', 'The bodies of Phases 119-123 (and the functions anon uses) are unchanged',
             'select coalesce(string_agg(w.sig, '', '' order by w.sig collate "C"), ''(none)'') from (values (''private.plan_limit(text,text)'', ''c7dc3c48e802b658a532a847743f79b7''), (''private.plan_switch(text,text)'', ''443dd1074c1262f901c2fd1652637a13''), (''private.plans_set_updated_at()'', ''1c4318bee4240d4113d86fad7eb15623''), (''private.plan_entitlements_set_updated_at()'', ''1c4318bee4240d4113d86fad7eb15623''), (''private.subscription_grants_plan(text,timestamptz,timestamptz)'', ''1b3e0ea3ca4994a3f90df2233d3f8caa''), (''private.user_plan(uuid,timestamptz)'', ''c49f4eafe2ccb339fa580da5c2aa7a90''), (''private.org_plan(uuid,timestamptz)'', ''1dd41d1bf1146a15c7a71aab37134a8d''), (''private.subscriptions_set_updated_at()'', ''1c4318bee4240d4113d86fad7eb15623''), (''private.subscriptions_check_audience()'', ''5e4d0bce93543b3c5881532dcfd7c634''), (''private.subscriptions_keep_holder()'', ''aa72b668c7d4717545a74e28729de148''), (''private.plan_provider_prices_set_updated_at()'', ''1c4318bee4240d4113d86fad7eb15623''), (''private.org_seat_limit(uuid)'', ''fe24a3451ba179124dba99478d3e2285''), (''private.vault_limits(uuid,uuid)'', ''fb5d73c62dc91811d3cb67ad4fe83c3e''), (''private.share_limits(uuid,uuid)'', ''2602e2ced426e8ce5abe060c2e7d938c''), (''public.import_vault_deals(jsonb)'', ''f7ad913f26599f00d53216e79276ef63''), (''private.api_key_error(text)'', ''9fe1d3990fc5e2ee9bb232974337d31d''), (''public.create_api_key(text,integer)'', ''fa414a15c3f3d7cc217874397c015dde''), (''public.revoke_api_key(uuid)'', ''88f3b115563e40d9a994ac01539dca9d''), (''public.check_api_key(text)'', ''2d252cfa7a1ecf735d8ce8af6b458fb3''), (''public.open_share_link(text)'', ''8229e466baaa5227fae94593f3d90f24''), (''public.handle_new_user()'', ''ff192c46a773299446456f875a46cfad'')) as w(sig, m) left join pg_proc pp on pp.oid = to_regprocedure(w.sig) where pp.oid is null or md5(replace(pp.prosrc, E''\r'', '''')) <> w.m',
             'ok', '(none)', null),
        (55, 'admin', 'my_plan writes nothing (no insert, update, delete, perform, execute or set_config in its body)',
             'select (pp.provolatile = ''s'' and pp.prosrc !~* ''\m(insert|update|delete|truncate|perform|execute|set_config)\M'')::text from pg_proc pp where pp.oid = ''public.my_plan()''::regprocedure',
             'ok', 'true', null),
        (56, 'admin', 'private.licence_move_log: RLS on / no policy / no privilege for anon, authenticated, service_role, PUBLIC',
             'select c.relrowsecurity::text || ''/'' || (select count(*) from pg_policy po where po.polrelid = c.oid)::text || ''/'' || coalesce((select string_agg(r.r || '':'' || p.p, '','') from (values (''anon''), (''authenticated''), (''service_role''), (''public'')) as r(r) cross join (values (''SELECT''), (''INSERT''), (''UPDATE''), (''DELETE''), (''TRUNCATE''), (''REFERENCES''), (''TRIGGER'')) as p(p) where has_table_privilege(r.r, c.oid, p.p)), ''none'') from pg_class c where c.oid = ''private.licence_move_log''::regclass',
             'ok', 'true/0/none', null),
        (57, 'admin', 'Schema private: anon has no USAGE, authenticated has',
             'select has_schema_privilege(''anon'', ''private'', ''USAGE'')::text || ''/'' || has_schema_privilege(''authenticated'', ''private'', ''USAGE'')::text',
             'ok', 'false/true', null),
        (58, 'admin', 'Only the 3 limit functions, create_api_key, check_api_key and my_plan call plan_limit / plan_switch',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and pp.proname not in (''plan_limit'', ''plan_switch'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\m(plan_limit|plan_switch)\M''',
             'ok', 'private.org_seat_limit, private.share_limits, private.vault_limits, public.check_api_key, public.create_api_key, public.my_plan', null),
        (59, 'admin', 'Only the same 6 name a Phase 120 table or function (besides user_plan / org_plan)',
             'select coalesce(string_agg(pn.nspname::text || ''.'' || pp.proname::text, '', '' order by pn.nspname::text collate "C", pp.proname::text collate "C"), ''(none)'') from pg_proc pp join pg_namespace pn on pn.oid = pp.pronamespace where pn.nspname in (''public'', ''private'') and pp.proname not in (''user_plan'', ''org_plan'') and not exists (select 1 from pg_depend d where d.classid = ''pg_proc''::regclass and d.objid = pp.oid and d.deptype = ''e'') and pp.prosrc ~* ''\m(subscriptions|plan_provider_prices|subscription_grants_plan|user_plan|org_plan)\M''',
             'ok', 'private.org_seat_limit, private.share_limits, private.vault_limits, public.check_api_key, public.create_api_key, public.my_plan', null),

        -- ---- (f) The licence move and its undo ----
        (60, 'admin', 'Setup (admin): the real active licences are set aside (inactive) and the move log is emptied, for this test only',
             'with h as (update public.licenses l set status = ''inactive'' where lower(btrim(coalesce(l.status::text, ''''))) = ''active'' returning 1), m as (delete from private.licence_move_log returning 1) select ''set aside''',
             'ok', 'set aside',
             'select not exists (select 1 from public.licenses l where lower(btrim(coalesce(l.status::text, ''''))) = ''active'') and not exists (select 1 from private.licence_move_log)'),
        (61, 'admin', 'Setup (admin): M1 gets 2 active licences, found by email only (user_id NULL), made 40 and 10 days ago',
             format(v_lic, '40 days', v_m1) || '; ' || format(v_lic, '10 days', v_m1), 'ok', null,
             format('select (select count(*) from public.licenses l where l.user_id is null and lower(btrim(l.email)) = (select lower(btrim(u.email)) from auth.users u where u.id = %s) and l.status = ''active'') = 2', v_m1)),
        (62, 'admin', 'The plan is set the way RUN_3b_move.sql sets it: enterprise',
             'select set_config(''phase124.plan'', ''enterprise'', true)', 'ok', 'enterprise', null),
        (63, 'admin', 'The move: ONE subscription for M1 (enterprise, active, start = earliest licence, no end, manual, no provider ids) and ONE log row (2 licences)',
             v_move, 'ok', null,
             format('select (select count(*) from public.subscriptions s where s.user_id = %1$s) = 1 and (select count(*) from private.licence_move_log) = 1 and exists (select 1 from public.subscriptions s join private.licence_move_log m on m.subscription_id = s.id and m.user_id = s.user_id where s.user_id = %1$s and s.plan_id = ''enterprise'' and s.status = ''active'' and s.current_period_start = now() - interval ''40 days'' and s.current_period_end is null and not s.cancel_at_period_end and s.provider = ''manual'' and s.provider_customer_id is null and s.provider_subscription_id is null and s.provider_price_id is null and m.plan_id = ''enterprise'' and m.licences_seen = 2)', v_m1)),
        (64, 'admin', 'The move says it moved 1 person',
             'select current_setting(''phase124.moved_now'', true)', 'ok', '1', null),
        (65, 'm1', 'M1 now gets enterprise from my_plan',
             v_mp, 'ok', 'enterprise:true:true:true', null),
        (66, 'admin', 'Running the move a second time does nothing and says so',
             v_move, 'ok', null,
             format('select (select count(*) from public.subscriptions s where s.user_id = %s) = 1 and (select count(*) from private.licence_move_log) = 1 and current_setting(''phase124.moved_now'', true) = ''0''', v_m1)),
        (67, 'admin', 'The move never changed the licences (still 2, active, plan basic, user_id NULL)',
             format('select format(''%%s/%%s/%%s'', count(*), count(*) filter (where l.user_id is null), count(*) filter (where l.plan = ''basic'' and l.status = ''active'')) from public.licenses l where lower(btrim(l.email)) = (select lower(btrim(u.email)) from auth.users u where u.id = %s)', v_m1),
             'ok', '2/2/2', null),
        (68, 'admin', 'undo_move: deletes exactly the listed subscription and the log row',
             v_undo, 'ok', null,
             format('select not exists (select 1 from public.subscriptions s where s.user_id = %s) and not exists (select 1 from private.licence_move_log) and current_setting(''phase124.undo_listed'', true) = ''1'' and current_setting(''phase124.undo_deleted'', true) = ''1''', v_m1)),
        (69, 'm1', 'After the undo M1 is Free again',
             v_mp, 'ok', 'free:false:false:false', null),
        (70, 'admin', 'undo_move a second time deletes nothing',
             v_undo, 'ok', null,
             'select current_setting(''phase124.undo_listed'', true) = ''0'' and current_setting(''phase124.undo_deleted'', true) = ''0'''),
        (71, 'admin', 'Setup (admin): M2 also gets an active licence (now two people)',
             format(v_lic, '5 days', v_m2), 'ok', null, null),
        (72, 'admin', 'Two people: the move STOPS and creates nothing',
             v_move, 'P0001', 'belong to 2 people',
             format('select not exists (select 1 from public.subscriptions s where s.user_id in (%s, %s)) and not exists (select 1 from private.licence_move_log)', v_m1, v_m2)),
        (73, 'admin', 'Setup (admin): M2''s licence is inactive again',
             format(v_lst, 'inactive', v_m2), 'ok', null, null),
        (74, 'admin', 'Setup (admin): M1 already holds a live subscription (manual Pro)',
             format('insert into public.subscriptions (user_id, organization_id, plan_id, status, current_period_start, current_period_end, provider) values (%s, null, ''pro'', ''active'', now() - interval ''1 day'', null, ''manual'')', v_m1),
             'ok', null, null),
        (75, 'admin', 'A person with a live subscription: the move STOPS and creates nothing',
             v_move, 'P0001', 'already has a live subscription',
             format('select (%s) = ''pro:active'' and not exists (select 1 from private.licence_move_log)', format(v_subs, v_m1))),
        (76, 'admin', 'Setup (admin): M1''s Pro subscription is canceled',
             format('update public.subscriptions s set status = ''canceled'' where s.user_id = %s', v_m1), 'ok', null, null),
        (77, 'admin', 'Setup (admin): an active licence whose email matches no account',
             format('insert into public.licenses (email, plan, status, created_at, license_key) values (%L, ''basic'', ''active'', now(), ''NF-PROOF124-'' || upper(md5(random()::text)))',
                    'phase124-proof-nobody-' || v_tag || '@example.invalid'),
             'ok', null, null),
        (78, 'admin', 'A licence with no account: the move STOPS and creates nothing',
             v_move, 'P0001', 'have no account',
             format('select (%s) = ''pro:canceled'' and not exists (select 1 from private.licence_move_log)', format(v_subs, v_m1))),
        (79, 'admin', 'Setup (admin): that licence and M1''s are inactive; MU (email NOT confirmed) gets an active licence',
             format('update public.licenses l set status = ''inactive'' where l.email = %L', 'phase124-proof-nobody-' || v_tag || '@example.invalid')
               || '; ' || format(v_lst, 'inactive', v_m1) || '; ' || format(v_lic, '3 days', v_mu),
             'ok', null, null),
        (80, 'admin', 'A person whose email is not confirmed: the move STOPS and creates nothing',
             v_move, 'P0001', 'email is not confirmed',
             format('select not exists (select 1 from public.subscriptions s where s.user_id = %s) and not exists (select 1 from private.licence_move_log)', v_mu)),
        (81, 'admin', 'Setup (admin): MU''s licence is inactive; M1''s 2 licences are active again',
             format(v_lst, 'inactive', v_mu) || '; ' || format(v_lst, 'active', v_m1), 'ok', null, null),
        (82, 'admin', 'Setup (admin): the plan is set to team (an organization-only plan)',
             'select set_config(''phase124.plan'', ''team'', true)', 'ok', 'team', null),
        (83, 'admin', 'A plan a person may not hold: the move STOPS and creates nothing',
             v_move, 'P0001', 'cannot be given to a person',
             format('select (%s) = ''pro:canceled'' and not exists (select 1 from private.licence_move_log)', format(v_subs, v_m1))),
        (84, 'admin', 'Setup (admin): the plan is set to an unknown id',
             'select set_config(''phase124.plan'', ''nope124'', true)', 'ok', 'nope124', null),
        (85, 'admin', 'An unknown plan: the move STOPS and creates nothing',
             v_move, 'P0001', 'is not in public.plans',
             'select not exists (select 1 from private.licence_move_log)'),
        (86, 'admin', 'Setup (admin): the plan is set to an empty text',
             'select set_config(''phase124.plan'', '''', true)', 'ok', '', null),
        (87, 'admin', 'No plan: the move STOPS and creates nothing',
             v_move, 'P0001', 'no plan is set',
             'select not exists (select 1 from private.licence_move_log)'),
        (88, 'admin', 'Setup (admin): plan enterprise again; M1''s licences inactive (no active licence at all)',
             'with u as (' || format(v_lst, 'inactive', v_m1) || ' returning 1) select set_config(''phase124.plan'', ''enterprise'', true) || ''/'' || (select count(*) from u)::text',
             'ok', 'enterprise/2', null),
        (89, 'admin', 'No active licence: the move STOPS and creates nothing',
             v_move, 'P0001', 'there is no active licence',
             'select not exists (select 1 from private.licence_move_log)'),
        (90, 'admin', 'Setup (admin): M1''s licences active again; the plan is set to pro',
             format(v_lst, 'active', v_m1) || '; select set_config(''phase124.plan'', ''pro'', true)', 'ok', null, null),
        (91, 'admin', 'The plan setting is used: the move gives M1 pro (beside the canceled row)',
             v_move, 'ok', null,
             format('select (%s) = ''pro:active,pro:canceled'' and (select m.plan_id || '':'' || m.licences_seen::text from private.licence_move_log m) = ''pro:2''', format(v_subs, v_m1))),
        (92, 'm1', 'M1 gets pro from my_plan (calculators_pro false: its row was removed in step 40)',
             v_mp, 'ok', 'pro:true:false:true', null),
        (93, 'admin', 'undo_move removes exactly the moved row and keeps the canceled one',
             v_undo, 'ok', null,
             format('select (%s) = ''pro:canceled'' and not exists (select 1 from private.licence_move_log)', format(v_subs, v_m1))),
        (94, 'admin', 'Setup (admin): M1 is banned until tomorrow',
             format('update auth.users u set banned_until = now() + interval ''1 day'' where u.id = %s', v_m1), 'ok', null, null),
        (95, 'admin', 'A banned person: the move STOPS and creates nothing',
             v_move, 'P0001', 'banned or soft-deleted',
             format('select (%s) = ''pro:canceled'' and not exists (select 1 from private.licence_move_log)', format(v_subs, v_m1)))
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
    elsif v_step.s_actor = 'nouid' then
      perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'aal', 'aal1')::text, true);
      set local role authenticated;
    elsif v_step.s_actor = 'junk' then
      perform set_config('request.jwt.claims', jsonb_build_object('sub', 'not-a-uuid', 'role', 'authenticated', 'aal', 'aal1')::text, true);
      perform set_config('request.jwt.claim.sub', 'not-a-uuid', true);
      set local role authenticated;
    else
      v_claims := jsonb_build_object('sub', v_users ->> v_step.s_actor, 'role', 'authenticated', 'aal', 'aal1');
      perform set_config('request.jwt.claims', v_claims::text, true);
      perform set_config('request.jwt.claim.sub', v_users ->> v_step.s_actor, true);
      set local role authenticated;
    end if;

    if v_outcome is null then
      begin
        if v_step.s_value is null or v_step.s_want <> 'ok' then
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
          or (v_step.s_want ~ '^[0-9A-Z]{5}$' and v_state = v_step.s_want and coalesce(v_hint, '') <> all (v_keys)
              and (v_step.s_value is null or strpos(v_msg, v_step.s_value) > 0))
        ) then
          v_outcome := format('expected %s%s, got %s %s %s', v_step.s_want,
                              case when v_step.s_value is not null then ' "' || v_step.s_value || '"' else '' end,
                              v_state, coalesce(nullif(v_hint, ''), '-'), v_msg);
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
                                     case when v_step.s_want = 'ok' and v_step.s_value is not null then ' [result: ' || v_step.s_value || ']' else '' end);
    else
      v_fails := v_fails + 1;
      v_report := v_report || format(E'\n%s FAIL %s: %s', v_step.s_no, v_step.s_label, v_outcome);
    end if;
  end loop;

  -- This error is intentional: it shows the results and undoes everything.
  raise exception 'PHASE 124 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
