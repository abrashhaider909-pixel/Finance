-- RUN 2: Phase 115 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the 7 pretend
-- users, their profiles, organizations, memberships and invitations).
-- Expected message: "PHASE 115 PROOF: 77 PASS, 0 FAIL" followed by 77 lines.
--
-- Pretend users A to G are created inside this script only, with
-- @example.invalid emails. Each step runs as one of them through
-- "set local role authenticated" plus a fake auth.uid() in request.jwt.claims,
-- so RLS and grants are really tested. The anon steps run as "set local role anon".
-- The org_can lines (O...) run as the admin with the fake auth.uid(), because
-- org_can is executable by authenticated since Phase 117 (step 65 proves that); 66-67 prove role_can and role_permissions are not.
--
-- Starting point: A owner; B and E admins; C, D, F, G members. F also owns 10
-- other organizations (the cap). D is removed in step 21 and is an outsider after.
-- The cap on making someone an owner: steps 49 (refused at 10) and 70-73
-- (allowed at 9, a no-op at 10 is not refused, then F goes back to member).
--
-- Expected refusals are reported as PASS only when they fail the right way:
--   * a key such as not_allowed / last_owner -> the error HINT must be that key;
--   * 42501 -> SQLSTATE 42501 and a hint that is NOT a Phase 114/115 key
--              (Postgres adds its own hint, or none). Every Phase 114/115
--              refusal carries a key, so it can never count here.
-- Steps that show "members:" also check the full member list afterwards, so a
-- refusal is proven to have changed nothing.
-- Note: with the approved rule, an admin may manage Members only, so the only
-- role change an admin can make is Member -> Member (no change), step 19.
-- No token or secret is printed.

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
  v_nowhere   uuid := gen_random_uuid();
  v_users     jsonb;
  v_e_x       text;
  v_org       uuid;
  v_cap_org   uuid;
  v_k         int;
  v_n         bigint;
  v_n2        bigint;
  v_ok        boolean;
  v_r         text;
  v_snap      text;
  v_expected  jsonb;
  v_perm      record;
  v_step      record;
  v_who       record;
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
    'invite_revoked', 'invite_wrong_email'];
  -- Member lists used below (letter:role, in letter order).
  v_s0 text := 'a:owner,b:admin,c:member,d:member,e:admin,f:member,g:member';
  v_s1 text := 'a:owner,b:admin,c:member,e:admin,f:member,g:member';
begin
  v_users := jsonb_build_object('a', v_u_a, 'b', v_u_b, 'c', v_u_c, 'd', v_u_d,
                                'e', v_u_e, 'f', v_u_f, 'g', v_u_g);
  v_e_x := 'phase115-proof-x-' || v_tag || '@example.invalid';

  -- The role table this proof expects: action, owner, admin, member.
  select jsonb_agg(jsonb_build_object('ex_action', t.ex_action, 'ex_owner', t.ex_owner,
                                      'ex_admin', t.ex_admin, 'ex_member', t.ex_member)
                   order by t.ex_no)
    into v_expected
    from (values
      ( 1, 'view_org',          true,  true,  true ),
      ( 2, 'view_members',      true,  true,  true ),
      ( 3, 'leave_org',         true,  true,  true ),
      ( 4, 'view_invitations',  true,  true,  false),
      ( 5, 'revoke_invitation', true,  true,  false),
      ( 6, 'manage_member',     true,  true,  false),
      ( 7, 'manage_admin',      true,  false, false),
      ( 8, 'manage_owner',      true,  false, false),
      ( 9, 'rename_org',        true,  true,  false),
      (10, 'delete_org',        true,  false, false),
      (11, 'view_vault',        true,  true,  true ),
      (12, 'edit_vault',        true,  true,  true ),
      (13, 'manage_vault',      true,  true,  false),
      (14, 'create_share_link', true,  true,  false),
      (15, 'view_billing',      true,  true,  false),
      (16, 'manage_billing',    true,  false, false)
    ) as t(ex_no, ex_action, ex_owner, ex_admin, ex_member);

  -- ===== Setup (as the admin): 7 pretend users with confirmed emails =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select (k.value)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           'phase115-proof-' || k.key || '-' || v_tag || '@example.invalid', now(),
           '{}'::jsonb, '{}'::jsonb, now(), now()
      from jsonb_each_text(v_users) k;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 115 PROOF: could not create the 7 pretend users (% %)', v_state, v_msg;
  end;

  -- A creates the organization (through the real function, as A).
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_u_a, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_u_a::text, true);
    set local role authenticated;
    v_org := public.create_organization('Phase 115 proof org');
    reset role;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    raise exception 'PHASE 115 PROOF: A could not create the organization (% % %)', v_state, v_hint, v_msg;
  end;

  -- F creates 10 organizations of their own (the cap).
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_u_f, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_u_f::text, true);
    set local role authenticated;
    v_cap_org := public.create_organization('Phase 115 cap 1');
    for v_k in 2..10 loop
      perform public.create_organization('Phase 115 cap ' || v_k);
    end loop;
    reset role;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    raise exception 'PHASE 115 PROOF: F could not create 10 organizations (% % %)', v_state, v_hint, v_msg;
  end;

  -- The other members are added directly (setup only; invitations are proven in Phase 114).
  reset role;
  insert into public.memberships (organization_id, user_id, role)
  values (v_org, v_u_b, 'admin'), (v_org, v_u_c, 'member'), (v_org, v_u_d, 'member'),
         (v_org, v_u_e, 'admin'), (v_org, v_u_f, 'member'), (v_org, v_u_g, 'member');

  -- H1. The 7 pretend users exist with confirmed emails.
  select count(*) into v_n from auth.users u
   where u.id in (v_u_a, v_u_b, v_u_c, v_u_d, v_u_e, v_u_f, v_u_g) and u.email_confirmed_at is not null;
  if v_n = 7 then v_passes := v_passes + 1; v_report := v_report || E'\nH1 PASS 7 pretend users with confirmed emails';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH1 FAIL pretend users found: %s (expected 7)', v_n); end if;

  -- H2. Starting members.
  select coalesce(string_agg(k.key || ':' || mm.role, ',' order by k.key), '') into v_snap
    from jsonb_each_text(v_users) k
    join public.memberships mm on mm.user_id = (k.value)::uuid and mm.organization_id = v_org;
  if v_snap = v_s0 then v_passes := v_passes + 1; v_report := v_report || format(E'\nH2 PASS starting members %s', v_snap);
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH2 FAIL starting members %s (expected %s)', v_snap, v_s0); end if;

  -- H3. F owns exactly 10 organizations.
  select count(*) into v_n from public.memberships mm where mm.user_id = v_u_f and mm.role = 'owner';
  if v_n = 10 then v_passes := v_passes + 1; v_report := v_report || E'\nH3 PASS F owns 10 organizations';
  else v_fails := v_fails + 1; v_report := v_report || format(E'\nH3 FAIL F owns %s organizations (expected 10)', v_n); end if;

  -- ===================== R. The role table, every role and action =====================
  -- R0. private.role_permissions() is exactly the expected table (no row missing or extra).
  begin
    select count(*) into v_n from (
      (select rp.perm_action, rp.can_owner, rp.can_admin, rp.can_member
         from private.role_permissions() rp
       except
       select ex.ex_action, ex.ex_owner, ex.ex_admin, ex.ex_member
         from jsonb_to_recordset(v_expected) as ex(ex_action text, ex_owner boolean, ex_admin boolean, ex_member boolean))
      union all
      (select ex.ex_action, ex.ex_owner, ex.ex_admin, ex.ex_member
         from jsonb_to_recordset(v_expected) as ex(ex_action text, ex_owner boolean, ex_admin boolean, ex_member boolean)
       except
       select rp.perm_action, rp.can_owner, rp.can_admin, rp.can_member
         from private.role_permissions() rp)
    ) as diff_rows;
    select count(*) into v_n2 from private.role_permissions() rp;
    if v_n = 0 and v_n2 = jsonb_array_length(v_expected) then
      v_passes := v_passes + 1; v_report := v_report || format(E'\nR0 PASS role table has exactly the %s expected rows', v_n2);
    else
      v_fails := v_fails + 1; v_report := v_report || format(E'\nR0 FAIL role table: %s rows differ, %s rows (expected %s)', v_n, v_n2, jsonb_array_length(v_expected));
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    v_fails := v_fails + 1; v_report := v_report || format(E'\nR0 FAIL role table: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- R1-R16. role_can for every action and every role.
  v_k := 0;
  for v_perm in
    select ex.ex_action, ex.ex_owner, ex.ex_admin, ex.ex_member
      from jsonb_to_recordset(v_expected) as ex(ex_action text, ex_owner boolean, ex_admin boolean, ex_member boolean)
  loop
    v_k := v_k + 1;
    begin
      v_r := format('owner=%s admin=%s member=%s',
                    private.role_can('owner',  v_perm.ex_action),
                    private.role_can('admin',  v_perm.ex_action),
                    private.role_can('member', v_perm.ex_action));
      if v_r = format('owner=%s admin=%s member=%s', v_perm.ex_owner, v_perm.ex_admin, v_perm.ex_member) then
        v_passes := v_passes + 1; v_report := v_report || format(E'\nR%s PASS %s: %s', v_k, v_perm.ex_action, v_r);
      else
        v_fails := v_fails + 1; v_report := v_report || format(E'\nR%s FAIL %s: got %s, expected owner=%s admin=%s member=%s',
                                                             v_k, v_perm.ex_action, v_r, v_perm.ex_owner, v_perm.ex_admin, v_perm.ex_member);
      end if;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
      v_fails := v_fails + 1; v_report := v_report || format(E'\nR%s FAIL %s: %s %s %s', v_k, v_perm.ex_action, v_state, v_hint, v_msg);
    end;
  end loop;

  -- RU. Unknown or missing role or action is always false.
  begin
    select string_agg(x.label, ', ') into v_r
      from (values
        ('owner + no_such_action', private.role_can('owner', 'no_such_action')),
        ('owner + null action',    private.role_can('owner', null)),
        ('null role + view_org',   private.role_can(null, 'view_org')),
        ('superuser + view_org',   private.role_can('superuser', 'view_org')),
        ('OWNER + view_org',       private.role_can('OWNER', 'view_org')),
        ('owner + VIEW_ORG',       private.role_can('owner', 'VIEW_ORG'))
      ) as x(label, got)
     where x.got is distinct from false;
    if v_r is null then
      v_passes := v_passes + 1; v_report := v_report || E'\nRU PASS unknown role, unknown action, null or wrong case: always false';
    else
      v_fails := v_fails + 1; v_report := v_report || format(E'\nRU FAIL not false for: %s', v_r);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    v_fails := v_fails + 1; v_report := v_report || format(E'\nRU FAIL %s %s %s', v_state, v_hint, v_msg);
  end;

  -- ===================== Steps, in order =====================
  -- s_actor: letter a-g (as that user, role authenticated) or 'anon'.
  -- s_want:  'ok', an error key, or '42501'.
  -- s_snap:  the expected member list afterwards (null = not checked).
  -- s_extra: an extra check run as the admin afterwards, must return true (null = none).
  for v_step in
    select st.s_no, st.s_id, st.s_actor, st.s_label, st.s_sql, st.s_want, st.s_snap, st.s_extra
      from (values
        -- ---- B (admin): only Members ----
        (10, '10', 'b', 'B (admin) cannot demote E (admin) to member',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_e, 'member'), 'not_allowed', v_s0, null::text),
        (11, '11', 'b', 'B (admin) cannot remove E (admin)',
             format('select public.remove_member(%L, %L)', v_org, v_u_e), 'not_allowed', v_s0, null),
        (12, '12', 'b', 'B (admin) cannot promote C (member) to admin',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_c, 'admin'), 'not_allowed', v_s0, null),
        (13, '13', 'b', 'B (admin) cannot make C (member) owner',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_c, 'owner'), 'not_allowed', v_s0, null),
        (14, '14', 'b', 'B (admin) cannot demote A (owner)',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_a, 'admin'), 'not_allowed', v_s0, null),
        (15, '15', 'b', 'B (admin) cannot change own role',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_b, 'member'), 'not_allowed', v_s0, null),
        (16, '16', 'b', 'B (admin) cannot invite an admin',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_e_x, 'admin'), 'not_allowed', v_s0, null),
        (17, '17', 'b', 'B (admin) cannot transfer ownership',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_c), 'not_allowed', v_s0, null),
        (18, '18', 'b', 'B (admin) gets invalid_role for a made-up role',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_c, 'superuser'), 'invalid_role', v_s0, null),
        (19, '19', 'b', 'B (admin) may set C (member) to member (allowed, no change)',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_c, 'member'), 'ok', v_s0, null),
        (20, '20', 'b', 'B (admin) invites a member',
             format('select * from public.create_invitation(%L, %L, %L)', v_org, v_e_x, 'member'), 'ok', v_s0,
             format('select exists (select 1 from public.invitations iv where iv.organization_id = %L and iv.email = %L and iv.role = ''member'' and iv.invited_by = %L and iv.accepted_at is null and iv.revoked_at is null)', v_org, v_e_x, v_u_b)),
        (21, '21', 'b', 'B (admin) removes D (member)',
             format('select public.remove_member(%L, %L)', v_org, v_u_d), 'ok', v_s1, null),
        (22, '22', 'b', 'B (admin) renames the org (admins may rename)',
             format('select public.rename_organization(%L, %L)', v_org, 'Phase 115 proof org renamed'), 'ok', v_s1,
             format('select (select og.name from public.organizations og where og.id = %L) = %L', v_org, 'Phase 115 proof org renamed')),
        -- ---- C (member) and D (removed, now an outsider) ----
        (30, '30', 'c', 'C (member) cannot change a role',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_g, 'admin'), 'not_allowed', v_s1, null),
        (31, '31', 'c', 'C (member) cannot transfer ownership',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_g), 'not_allowed', v_s1, null),
        (32, '32', 'c', 'C (member) cannot remove G (member)',
             format('select public.remove_member(%L, %L)', v_org, v_u_g), 'not_allowed', v_s1, null),
        (33, '33', 'd', 'D (outsider) cannot transfer ownership',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_d), 'not_found', v_s1, null),
        (34, '34', 'd', 'D (outsider) cannot change a role',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_c, 'member'), 'not_found', v_s1, null),
        -- ---- Owners: all equal ----
        (40, '40', 'a', 'A (owner) promotes C to admin',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_c, 'admin'), 'ok',
             'a:owner,b:admin,c:admin,e:admin,f:member,g:member', null),
        (41, '41', 'a', 'A (owner) demotes C back to member',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_c, 'member'), 'ok', v_s1, null),
        (42, '42', 'a', 'A (owner) makes G a co-owner',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_g, 'owner'), 'ok',
             'a:owner,b:admin,c:member,e:admin,f:member,g:owner', null),
        (43, '43', 'a', 'A cannot transfer to G (already an owner)',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_g), 'not_allowed',
             'a:owner,b:admin,c:member,e:admin,f:member,g:owner', null),
        (44, '44', 'g', 'G (co-owner) demotes A (owner) to admin: owners are equal',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_a, 'admin'), 'ok',
             'a:admin,b:admin,c:member,e:admin,f:member,g:owner', null),
        (45, '45', 'a', 'A (now admin) cannot transfer ownership',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_c), 'not_allowed',
             'a:admin,b:admin,c:member,e:admin,f:member,g:owner', null),
        (46, '46', 'g', 'G (owner) makes A owner again',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_a, 'owner'), 'ok',
             'a:owner,b:admin,c:member,e:admin,f:member,g:owner', null),
        (47, '47', 'a', 'A (owner) demotes G (co-owner) to member',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_g, 'member'), 'ok', v_s1, null),
        (48, '48', 'a', 'A (only owner again) cannot demote self',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_a, 'admin'), 'last_owner', v_s1, null),
        (49, '49', 'a', 'A (owner) cannot make F an owner (F already owns 10)',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_f, 'owner'), 'org_limit', v_s1,
             format('select (select count(*) from public.memberships mm where mm.user_id = %L and mm.role = ''owner'') = 10', v_u_f)),
        -- ---- transfer_ownership ----
        (50, '50', 'a', 'A cannot transfer to self',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_a), 'not_allowed', v_s1, null),
        (51, '51', 'a', 'A cannot transfer to D (not a member)',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_d), 'not_member', v_s1, null),
        (52, '52', 'a', 'A cannot transfer to nobody (null)',
             format('select public.transfer_ownership(%L, null::uuid)', v_org), 'not_member', v_s1, null),
        (53, '53', 'a', 'A cannot transfer to F (already owns 10)',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_f), 'org_limit', v_s1, null),
        (54, '54', 'a', 'A cannot transfer in an organization that does not exist',
             format('select public.transfer_ownership(%L, %L)', v_nowhere, v_u_c), 'not_found', v_s1, null),
        (55, '55', 'a', 'A transfers to C (member): C owner, A admin',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_c), 'ok',
             'a:admin,b:admin,c:owner,e:admin,f:member,g:member', null),
        (56, '56', 'a', 'A (now admin) cannot make self owner again',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_a, 'owner'), 'not_allowed',
             'a:admin,b:admin,c:owner,e:admin,f:member,g:member', null),
        (57, '57', 'c', 'C transfers to B (admin): B owner, C admin',
             format('select public.transfer_ownership(%L, %L)', v_org, v_u_b), 'ok',
             'a:admin,b:owner,c:admin,e:admin,f:member,g:member', null),
        (58, '58', 'b', 'B (owner) can still remove E (admin)',
             format('select public.remove_member(%L, %L)', v_org, v_u_e), 'ok',
             'a:admin,b:owner,c:admin,f:member,g:member', null),
        (59, '59', 'a', 'A (admin) cannot remove C (admin)',
             format('select public.remove_member(%L, %L)', v_org, v_u_c), 'not_allowed',
             'a:admin,b:owner,c:admin,f:member,g:member', null),
        -- ---- Grants ----
        (60, '60', 'anon', 'anon cannot call transfer_ownership',
             'select public.transfer_ownership(null::uuid, null::uuid)', '42501', null, null),
        (61, '61', 'anon', 'anon cannot call change_member_role',
             'select public.change_member_role(null::uuid, null::uuid, null::text)', '42501', null, null),
        (62, '62', 'anon', 'anon cannot call private.org_can',
             'select private.org_can(null::uuid, null::text)', '42501', null, null),
        (63, '63', 'anon', 'anon cannot call private.role_can',
             'select private.role_can(null::text, null::text)', '42501', null, null),
        (64, '64', 'anon', 'anon cannot call private.role_permissions',
             'select * from private.role_permissions()', '42501', null, null),
        (65, '65', 'b', 'authenticated can call private.org_can (granted in Phase 117)',
             format('select private.org_can(%L, %L)', v_org, 'view_org'), 'ok', null, null),
        (66, '66', 'b', 'authenticated cannot call private.role_can',
             'select private.role_can(''owner'', ''view_org'')', '42501', null, null),
        (67, '67', 'b', 'authenticated cannot call private.role_permissions',
             'select * from private.role_permissions()', '42501', null, null),
        -- ---- The 10-owned cap on promotion: just under it, and a no-op at it ----
        (70, '70', 'f', 'F deletes one of their 10 organizations (now owns 9)',
             format('select public.delete_organization(%L)', v_cap_org), 'ok',
             'a:admin,b:owner,c:admin,f:member,g:member',
             format('select (select count(*) from public.memberships mm where mm.user_id = %L and mm.role = ''owner'') = 9', v_u_f)),
        (71, '71', 'b', 'B (owner) makes F an owner (F owned 9, now 10)',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_f, 'owner'), 'ok',
             'a:admin,b:owner,c:admin,f:owner,g:member',
             format('select (select count(*) from public.memberships mm where mm.user_id = %L and mm.role = ''owner'') = 10', v_u_f)),
        (72, '72', 'b', 'B sets F (owner, owns 10) to owner again: no change, not refused',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_f, 'owner'), 'ok',
             'a:admin,b:owner,c:admin,f:owner,g:member', null),
        (73, '73', 'b', 'B (owner) demotes F (co-owner) back to member',
             format('select public.change_member_role(%L, %L, %L)', v_org, v_u_f, 'member'), 'ok',
             'a:admin,b:owner,c:admin,f:member,g:member', null)
      ) as st(s_no, s_id, s_actor, s_label, s_sql, s_want, s_snap, s_extra)
     order by st.s_no
  loop
    reset role;
    if v_step.s_actor = 'anon' then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      perform set_config('request.jwt.claim.sub', '', true);
      set local role anon;
    else
      perform set_config('request.jwt.claims',
                         json_build_object('sub', v_users ->> v_step.s_actor, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', v_users ->> v_step.s_actor, true);
      set local role authenticated;
    end if;

    v_outcome := null;
    begin
      execute v_step.s_sql;
      if v_step.s_want <> 'ok' then
        v_outcome := 'it was allowed';
      end if;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
      if v_step.s_want = 'ok' then
        v_outcome := format('failed: %s %s %s', v_state, coalesce(nullif(v_hint, ''), '-'), v_msg);
      elsif not (
           (v_step.s_want = any (v_keys) and coalesce(v_hint, '') = v_step.s_want)
        or (v_step.s_want = '42501' and v_state = '42501' and coalesce(v_hint, '') <> all (v_keys))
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
      v_report := v_report || format(E'\n%s PASS %s%s%s', v_step.s_id, v_step.s_label,
                                     case when v_step.s_want <> 'ok' then format(' (expected refusal %s)', v_step.s_want) else '' end,
                                     case when v_step.s_snap is not null then ' [members: ' || v_step.s_snap || ']' else '' end);
    else
      v_fails := v_fails + 1;
      v_report := v_report || format(E'\n%s FAIL %s: %s', v_step.s_id, v_step.s_label, v_outcome);
    end if;
  end loop;

  -- ===================== O. org_can, live, for each person (as the admin) =====================
  -- Members now: A admin, B owner, C admin, F member, G member. D and E are outsiders.
  reset role;
  for v_who in
    select w.w_id, w.w_actor, w.w_role
      from (values
        (1, 'b', 'owner'),
        (2, 'a', 'admin'),
        (3, 'f', 'member'),
        (4, 'd', null::text),
        (5, 'e', null)
      ) as w(w_id, w_actor, w_role)
     order by w.w_id
  loop
    begin
      perform set_config('request.jwt.claims',
                         json_build_object('sub', v_users ->> v_who.w_actor, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', v_users ->> v_who.w_actor, true);
      select string_agg(ex.ex_action, ',') into v_r
        from jsonb_to_recordset(v_expected) as ex(ex_action text, ex_owner boolean, ex_admin boolean, ex_member boolean)
       where private.org_can(v_org, ex.ex_action) is distinct from
             coalesce(case v_who.w_role
                        when 'owner'  then ex.ex_owner
                        when 'admin'  then ex.ex_admin
                        when 'member' then ex.ex_member
                      end, false);
      if v_r is null then
        v_passes := v_passes + 1;
        v_report := v_report || format(E'\nO%s PASS org_can for %s (%s) matches the table for all %s actions',
                                       v_who.w_id, upper(v_who.w_actor), coalesce(v_who.w_role, 'outsider: all false'),
                                       jsonb_array_length(v_expected));
      else
        v_fails := v_fails + 1;
        v_report := v_report || format(E'\nO%s FAIL org_can for %s (%s) wrong for: %s',
                                       v_who.w_id, upper(v_who.w_actor), coalesce(v_who.w_role, 'outsider'), v_r);
      end if;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
      v_fails := v_fails + 1;
      v_report := v_report || format(E'\nO%s FAIL org_can for %s: %s %s %s', v_who.w_id, upper(v_who.w_actor), v_state, v_hint, v_msg);
    end;
  end loop;

  -- O6. Nobody signed in: org_can is false for every action.
  begin
    perform set_config('request.jwt.claims', '{}', true);
    perform set_config('request.jwt.claim.sub', '', true);
    select string_agg(ex.ex_action, ',') into v_r
      from jsonb_to_recordset(v_expected) as ex(ex_action text, ex_owner boolean, ex_admin boolean, ex_member boolean)
     where private.org_can(v_org, ex.ex_action) is distinct from false;
    if v_r is null then
      v_passes := v_passes + 1; v_report := v_report || E'\nO6 PASS org_can with nobody signed in is false for every action';
    else
      v_fails := v_fails + 1; v_report := v_report || format(E'\nO6 FAIL org_can with nobody signed in is not false for: %s', v_r);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    v_fails := v_fails + 1; v_report := v_report || format(E'\nO6 FAIL org_can with nobody signed in: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- This error is intentional: it shows the results and undoes everything.
  raise exception 'PHASE 115 PROOF: % PASS, % FAIL%', v_passes, v_fails, v_report;
end
$proof$;

rollback;
