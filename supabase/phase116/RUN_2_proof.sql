-- RUN 2: Phase 116 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the 6 pretend
-- users, their profiles, the organization, memberships and invitations).
-- Expected message: "PHASE 116 PROOF: 50 PASS, 0 FAIL" followed by 50 lines.
--
-- Pretend users A to F are created inside this script only, with
-- @example.invalid emails. Each step runs as one of them through
-- "set local role authenticated" plus a fake auth.uid() in request.jwt.claims,
-- so RLS and grants are really tested. The anon steps run as "set local role anon".
-- Steps marked "(admin)" run as this SQL editor session: that is how a limit is
-- set today (and how the plans code will set it later, as service_role).
--
-- Starting point: A owner, B admin. C, E and F join later through real invitations.
-- D is never a member (the outsider). x1 to x6 are invitation emails nobody owns.
-- Seats are shown as limit/members/open ("none" = no limit). A seat is every member,
-- owner included, plus every open invitation (not accepted, not cancelled, not expired).
--
-- Expected refusals are reported as PASS only when they fail the right way:
--   * a key such as seat_limit / not_found -> the error HINT must be that key;
--   * 42501 or 23514 -> that SQLSTATE and a hint that is NOT a Phase 114/116 key
--              (Postgres adds its own hint, or none). Every Phase 114/116
--              refusal carries a key, so it can never count here.
-- Steps that show "members:" also check the full member list afterwards, so a
-- refusal is proven to have changed nothing (and nobody was removed).
-- Invite tokens are kept only in a transaction-local setting (proof116.tok_*),
-- used by the accept steps, and never printed.
--
-- AFTER this proof passes, run the Phase 114 and Phase 115 proofs again
-- (supabase/phase114/RUN_2_proof.sql, supabase/phase115/RUN_2_proof.sql). They must
-- still pass unchanged: with seat_limit null (the default) nothing they test changes.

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
  v_e_c       text;
  v_e_e       text;
  v_e_f       text;
  v_x1        text;
  v_x2        text;
  v_x3        text;
  v_x4        text;
  v_x5        text;
  v_x6        text;
  v_org       uuid;
  v_seats_sql text;
  v_n         bigint;
  v_ok        boolean;
  v_r         text;
  v_snap      text;
  v_step      record;
  v_state     text;
  v_hint      text;
  v_msg       text;
  v_outcome   text;
  v_report    text := '';
  v_passes    int  := 0;
  v_fails     int  := 0;
  v_keys      text[] := array[
    'not_signed_in', 'email_not_confirmed', 'not_allowed', 'not_found', 'not_member',
    'invalid_name', 'invalid_email', 'invalid_role', 'org_limit', 'invite_limit',
    'last_owner', 'already_member', 'invite_invalid', 'invite_expired', 'invite_used',
    'invite_revoked', 'invite_wrong_email', 'seat_limit'];
  -- Member lists used below (letter:role, in letter order).
  v_s2  text := 'a:owner,b:admin';
  v_s3  text := 'a:owner,b:admin,c:member';
  v_s3e text := 'a:owner,b:admin,e:member';
  v_s4  text := 'a:owner,b:admin,e:member,f:member';
begin
  v_users := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c,
                                'd', v_u_d, 'e', v_u_e, 'f', v_u_f);
  v_e_c := 'phase116-proof-c-' || v_tag || '@example.invalid';
  v_e_e := 'phase116-proof-e-' || v_tag || '@example.invalid';
  v_e_f := 'phase116-proof-f-' || v_tag || '@example.invalid';
  v_x1  := 'phase116-proof-x1-' || v_tag || '@example.invalid';
  v_x2  := 'phase116-proof-x2-' || v_tag || '@example.invalid';
  v_x3  := 'phase116-proof-x3-' || v_tag || '@example.invalid';
  v_x4  := 'phase116-proof-x4-' || v_tag || '@example.invalid';
  v_x5  := 'phase116-proof-x5-' || v_tag || '@example.invalid';
  v_x6  := 'phase116-proof-x6-' || v_tag || '@example.invalid';

  -- ===== Setup (as the admin): 6 pretend users with confirmed emails =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select (k.value)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           'phase116-proof-' || k.key || '-' || v_tag || '@example.invalid', now(),
           '{}'::jsonb, '{}'::jsonb, now(), now()
      from jsonb_each_text(v_users) k;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 116 PROOF: could not create the 6 pretend users (% %)', v_state, v_msg;
  end;

  -- A creates the organization (through the real function, as A).
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_u_a, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_u_a::text, true);
    set local role authenticated;
    v_org := public.create_organization('Phase 116 proof org');
    reset role;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    raise exception 'PHASE 116 PROOF: A could not create the organization (% % %)', v_state, v_hint, v_msg;
  end;

  -- B is added directly as admin (setup only; invitations are proven below and in Phase 114).
  reset role;
  insert into public.memberships (organization_id, user_id, role)
  values (v_org, v_u_b, 'admin');

  -- The seats line, read as whoever runs the step: limit/members/open.
  v_seats_sql := format('select concat_ws(''/'', coalesce(gs.seat_limit::text, ''none''), gs.member_count, gs.open_invite_count) from public.get_org_seats(%L) gs', v_org);

  -- H1. The 6 pretend users exist with confirmed emails.
  select count(*) into v_n from auth.users u
   where u.id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f) and u.email_confirmed_at is not null;
  if v_n = 6 then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS 6 pretend users with confirmed emails';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users found: %s (expected 6)', v_n); end if;

  -- H2. Starting members.
  select coalesce(string_agg(k.key || ':' || mm.role, ',' order by k.key), '') into v_snap
    from jsonb_each_text(v_users) k
    join public.memberships mm on mm.user_id = (k.value)::uuid and mm.organization_id = v_org;
  if v_snap = v_s2 then v_passes := v_passes + 1; v_report := v_report || format(E'\nH2 PASS starting members %s', v_snap);
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL starting members %s (expected %s)', v_snap, v_s2); end if;

  -- H3. A new organization has no limit (decision D1).
  select count(*) into v_n from public.organizations og where og.id = v_org and og.seat_limit is null;
  if v_n = 1 then v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS a new organization starts with seat_limit null (no limit)';
  else v_fails := v_fails + 1; v_report := v_report || E'\nH3 FAIL a new organization does not start with seat_limit null'; end if;

  -- ===================== Steps, in order =====================
  -- s_actor: letter a-f (as that user, role authenticated), 'anon', or 'admin'
  --          (this SQL editor session, nobody signed in).
  -- s_want:  'ok', an error key, or a SQLSTATE ('42501', '23514').
  -- s_snap:  the expected member list afterwards (null = not checked).
  -- s_value: the expected single value the step returns (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_id, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_snap, st.s_value, st.s_extra
      from (values
        -- ---- N. No limit (seat_limit null): behaviour as before ----
        (10, '10', 'b', 'B (admin) reads seats: no limit, 2 members, 0 open',
             v_seats_sql, 'ok', v_s2, 'none/2/0'::text, null::text),
        (11, '11', 'a', 'A (owner) invites x1 (member)',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x1, 'member'), 'ok', v_s2, null,
             format('select exists (select 1 from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.accepted_at is null and iv.revoked_at is null)', v_org, v_x1)),
        (12, '12', 'b', 'B (admin) invites x2 (member)',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x2, 'member'), 'ok', v_s2, null, null),
        (13, '13', 'a', 'A (owner) invites x3 (admin)',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x3, 'admin'), 'ok', v_s2, null, null),
        (14, '14', 'a', 'A reads seats: no limit, 2 members, 3 open',
             v_seats_sql, 'ok', v_s2, 'none/2/3', null),
        (15, '15', 'a', 'A cancels the invitation for x2',
             format('select public.revoke_invitation((select iv.id from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.accepted_at is null and iv.revoked_at is null))', v_org, v_x2),
             'ok', v_s2, null,
             format('select exists (select 1 from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.revoked_at is not null)', v_org, v_x2)),
        (16, '16', 'admin', 'Setup (admin): the invitation for x3 is made expired (8 days old, ended yesterday)',
             format('update public.invitations iv set created_at = now() - interval ''8 days'', expires_at = now() - interval ''1 day'' where iv.organization_id = %L and iv.email = %L and iv.accepted_at is null and iv.revoked_at is null', v_org, v_x3),
             'ok', v_s2, null,
             format('select (select iv.expires_at <= now() from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.accepted_at is null and iv.revoked_at is null)', v_org, v_x3)),
        (17, '17', 'b', 'B reads seats: cancelled x2 and expired x3 do not count (only x1 is open)',
             v_seats_sql, 'ok', v_s2, 'none/2/1', null),
        -- ---- L. A limit of 3 ----
        (20, '20', 'admin', 'Admin sets seat_limit = 3 (the way a plan will)',
             format('update public.organizations og set seat_limit = 3 where og.id = %L', v_org), 'ok', v_s2, null,
             format('select (select og.seat_limit from public.organizations og where og.id = %L) = 3', v_org)),
        (21, '21', 'a', 'A reads seats: 3 of 3 used (2 members + x1)',
             v_seats_sql, 'ok', v_s2, '3/2/1', null),
        (22, '22', 'a', 'A cannot invite x4: it would be the 4th seat',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x4, 'member'), 'seat_limit', v_s2, null,
             format('select not exists (select 1 from public.invitations iv where iv.organization_id = %L and iv.email = %L)', v_org, v_x4)),
        (23, '23', 'b', 'B (admin) cannot invite x4 either',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x4, 'member'), 'seat_limit', v_s2, null, null),
        (24, '24', 'a', 'A re-invites x1 while full: the old link is replaced, not counted twice',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x1, 'member'), 'ok', v_s2, null,
             format('select (select count(*) from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.accepted_at is null and iv.revoked_at is null) = 1 and (select count(*) from public.invitations iv where iv.organization_id = %L and iv.email = %L) = 2', v_org, v_x1, v_org, v_x1)),
        (25, '25', 'a', 'A reads seats: still 3 of 3 used',
             v_seats_sql, 'ok', v_s2, '3/2/1', null),
        (26, '26', 'a', 'A cancels the invitation for x1: one seat free',
             format('select public.revoke_invitation((select iv.id from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.accepted_at is null and iv.revoked_at is null))', v_org, v_x1),
             'ok', v_s2, null, null),
        (27, '27', 'a', 'A invites C (member): the 3rd seat',
             format('select set_config(''proof116.tok_c'', (select ci.invite_token from public.create_invitation(%L, %L, ''member'') ci), true)', v_org, v_e_c),
             'ok', v_s2, null, null),
        (28, '28', 'a', 'A cannot invite x4: it would be the 4th seat (2 members + C invited)',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x4, 'member'), 'seat_limit', v_s2, null, null),
        (29, '29', 'c', 'C accepts: 3 members, limit 3',
             'select public.accept_invitation(current_setting(''proof116.tok_c'', true))', 'ok', v_s3, null,
             format('select exists (select 1 from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.accepted_by = %L and iv.accepted_at is not null)', v_org, v_e_c, v_u_c)),
        (30, '30', 'c', 'C (member) reads seats: 3 of 3 used, 0 open',
             v_seats_sql, 'ok', v_s3, '3/3/0', null),
        (31, '31', 'c', 'C (member) can read the seat_limit column (read-only): 3',
             format('select coalesce(og.seat_limit::text, ''none'') from public.organizations og where og.id = %L', v_org),
             'ok', v_s3, '3', null),
        (32, '32', 'a', 'A cannot invite x4: the 3 members alone fill the limit',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x4, 'member'), 'seat_limit', v_s3, null, null),
        (33, '33', 'admin', 'Admin cannot set seat_limit = 0 (allowed: 1 to 1000 or null)',
             format('update public.organizations og set seat_limit = 0 where og.id = %L', v_org), '23514', v_s3, null,
             format('select (select og.seat_limit from public.organizations og where og.id = %L) = 3', v_org)),
        -- ---- A. The limit is lowered after invitations were sent ----
        (40, '40', 'admin', 'Admin raises seat_limit to 5',
             format('update public.organizations og set seat_limit = 5 where og.id = %L', v_org), 'ok', v_s3, null,
             format('select (select og.seat_limit from public.organizations og where og.id = %L) = 5', v_org)),
        (41, '41', 'a', 'A invites E (member): seat 4 of 5',
             format('select set_config(''proof116.tok_e'', (select ci.invite_token from public.create_invitation(%L, %L, ''member'') ci), true)', v_org, v_e_e),
             'ok', v_s3, null, null),
        (42, '42', 'a', 'A invites x5 (member): seat 5 of 5',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x5, 'member'), 'ok', v_s3, null, null),
        (43, '43', 'a', 'A reads seats: 5 of 5 used',
             v_seats_sql, 'ok', v_s3, '5/3/2', null),
        (44, '44', 'admin', 'Admin lowers seat_limit to 3 (below 3 members + 2 open)',
             format('update public.organizations og set seat_limit = 3 where og.id = %L', v_org), 'ok', v_s3, null,
             format('select (select og.seat_limit from public.organizations og where og.id = %L) = 3', v_org)),
        (45, '45', 'a', 'A reads seats: over the limit, and nobody was removed',
             v_seats_sql, 'ok', v_s3, '3/3/2', null),
        (46, '46', 'e', 'E cannot accept: a 4th member would pass the limit of 3',
             'select public.accept_invitation(current_setting(''proof116.tok_e'', true))', 'seat_limit', v_s3, null,
             format('select exists (select 1 from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.accepted_at is null and iv.revoked_at is null)', v_org, v_e_e)),
        (47, '47', 'a', 'A cannot invite x6 while over the limit',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x6, 'member'), 'seat_limit', v_s3, null, null),
        (48, '48', 'a', 'A cannot renew the link for x5 while over the limit (the old link stays)',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_x5, 'member'), 'seat_limit', v_s3, null,
             format('select (select count(*) from public.invitations iv where iv.organization_id = %L and iv.email = %L) = 1 and exists (select 1 from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.accepted_at is null and iv.revoked_at is null)', v_org, v_x5, v_org, v_x5)),
        (49, '49', 'a', 'A (owner) removes C: 2 members',
             format('select public.remove_member(%L, %L)', v_org, v_u_c), 'ok', v_s2, null, null),
        (50, '50', 'e', 'E accepts now: 3 members, limit 3',
             'select public.accept_invitation(current_setting(''proof116.tok_e'', true))', 'ok', v_s3e, null, null),
        (51, '51', 'admin', 'Admin sets seat_limit back to null (no limit)',
             format('update public.organizations og set seat_limit = null where og.id = %L', v_org), 'ok', v_s3e, null,
             format('select (select og.seat_limit from public.organizations og where og.id = %L) is null', v_org)),
        (52, '52', 'a', 'A invites F (member) with no limit',
             format('select set_config(''proof116.tok_f'', (select ci.invite_token from public.create_invitation(%L, %L, ''member'') ci), true)', v_org, v_e_f),
             'ok', v_s3e, null, null),
        (53, '53', 'f', 'F accepts with no limit',
             'select public.accept_invitation(current_setting(''proof116.tok_f'', true))', 'ok', v_s4, null, null),
        (54, '54', 'b', 'B reads seats: no limit, 4 members, 1 open (x5)',
             v_seats_sql, 'ok', v_s4, 'none/4/1', null),
        -- ---- P. Who may write or read the limit ----
        (60, '60', 'b', 'B (admin) cannot UPDATE seat_limit directly',
             format('update public.organizations set seat_limit = 1000 where id = %L', v_org), '42501', v_s4, null,
             format('select (select og.seat_limit from public.organizations og where og.id = %L) is null', v_org)),
        (61, '61', 'a', 'A (owner) cannot UPDATE seat_limit directly',
             format('update public.organizations set seat_limit = 1000 where id = %L', v_org), '42501', v_s4, null,
             format('select (select og.seat_limit from public.organizations og where og.id = %L) is null', v_org)),
        (62, '62', 'anon', 'anon cannot UPDATE seat_limit',
             format('update public.organizations set seat_limit = 1000 where id = %L', v_org), '42501', v_s4, null, null),
        (63, '63', 'd', 'D (outsider) gets not_found from get_org_seats',
             v_seats_sql, 'not_found', v_s4, null, null),
        (64, '64', 'd', 'D (outsider) cannot see the organization row (0 rows)',
             format('select count(*)::text from public.organizations og where og.id = %L', v_org), 'ok', v_s4, '0', null),
        (65, '65', 'anon', 'anon cannot call get_org_seats',
             v_seats_sql, '42501', null, null, null),
        (66, '66', 'a', 'get_org_seats for an organization that does not exist: not_found',
             format('select * from public.get_org_seats(%L)', v_nowhere), 'not_found', null, null, null),
        (67, '67', 'b', 'authenticated cannot call private.org_seat_limit',
             format('select private.org_seat_limit(%L)', v_org), '42501', null, null, null),
        (68, '68', 'b', 'authenticated cannot call private.org_seat_counts',
             format('select * from private.org_seat_counts(%L, null)', v_org), '42501', null, null, null),
        (69, '69', 'anon', 'anon cannot call private.org_seat_limit',
             'select private.org_seat_limit(null::uuid)', '42501', null, null, null)
      ) as st(s_no, s_id, s_actor, s_label, s_sql, s_want, s_snap, s_value, s_extra)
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
        v_outcome := format('expected %s, got %s %s', v_step.s_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;

    -- Follow-up checks run as the admin.
    reset role;
    if v_outcome is null and v_step.s_snap is not null then
      select coalesce(string_agg(k.key || ':' || mm.role, ',' order by k.key), '') into v_snap
        from jsonb_each_text(v_users) k
        join public.memberships mm on mm.user_id = (k.value)::uuid and mm.organization_id = v_org;
      if v_snap is distinct from v_step.s_snap then
        v_outcome := format('members are %s, expected %s', v_snap, v_step.s_snap);
      end if;
    end if;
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
      v_report := v_report || format(E'\n%s PASS %s%s%s%s', v_step.s_id, v_step.s_label,
                                     case when v_step.s_want <> 'ok' then format(' (expected refusal %s)', v_step.s_want) else '' end,
                                     case when v_step.s_value is not null then ' [result: ' || v_step.s_value || ']' else '' end,
                                     case when v_step.s_snap is not null then ' [members: ' || v_step.s_snap || ']' else '' end);
    else
      v_fails := v_fails + 1;
      v_report := v_report || format(E'\n%s FAIL %s: %s', v_step.s_id, v_step.s_label, v_outcome);
    end if;
  end loop;

  -- This error is intentional: it shows the results and undoes everything.
  raise exception 'PHASE 116 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
