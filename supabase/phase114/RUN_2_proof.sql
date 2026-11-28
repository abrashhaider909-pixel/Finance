-- RUN 2: Phase 114 proof. Run AFTER RUN_1_migration.sql and verify.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away (the 3 pretend
-- users, their profiles, organizations, memberships and invitations).
-- Expected message: "PHASE 114 PROOF: 66 PASS, 0 FAIL" followed by 66 lines.
--
-- Pretend users A, B and C are created inside this script only, with
-- @example.invalid emails. Each step runs as one of them through
-- "set local role authenticated" plus a fake auth.uid() in request.jwt.claims,
-- so RLS and grants are really tested. The anon steps run as "set local role anon".
--
-- Lines marked "(expected refusal)" are steps that MUST fail. Each is caught and
-- reported as PASS only when it fails the right way:
--   * a key such as not_allowed / last_owner  -> the Phase 114 error HINT must match;
--   * 42501                                   -> permission denied by Postgres itself:
--                                                SQLSTATE 42501 and a hint that is NOT a
--                                                Phase 114 key (empty, or Postgres' own
--                                                "Grant the required privileges ..." text).
--                                                Every Phase 114 refusal carries a key like
--                                                not_allowed, so it can never count here.
-- No token or secret is printed.

begin;

do $proof$
declare
  u_a        uuid := gen_random_uuid();
  u_b        uuid := gen_random_uuid();
  u_c        uuid := gen_random_uuid();
  tag        text := substr(md5(random()::text), 1, 10);
  e_a        text;
  e_b        text;
  e_c        text;
  e_x        text;
  v_org      uuid;
  v_org2     uuid;
  v_inv_b    uuid;
  v_inv_c1   uuid;
  v_inv_c2   uuid;
  v_tok_b    text;
  v_tok_c1   text;
  v_tok_c2   text;
  v_hash     bytea;
  v_name     text;
  v_status   text;
  v_role     text;
  v_cap_orgs uuid[] := '{}';
  v_n1       bigint;
  v_n2       bigint;
  v_n3       bigint;
  v_k        int;
  v_r        text;
  v_case     record;
  v_state    text;
  v_hint     text;
  v_msg      text;
  report     text := '';
  passes     int  := 0;
  fails      int  := 0;
begin
  e_a := 'phase114-proof-a-' || tag || '@example.invalid';
  e_b := 'phase114-proof-b-' || tag || '@example.invalid';
  e_c := 'phase114-proof-c-' || tag || '@example.invalid';
  e_x := 'phase114-proof-x-' || tag || '@example.invalid';

  -- ===== Setup (as the admin): 3 pretend users with confirmed emails =====
  begin
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values
      (u_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', e_a, now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      (u_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', e_b, now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      (u_c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', e_c, now(), '{}'::jsonb, '{}'::jsonb, now(), now());
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    raise exception 'PHASE 114 PROOF: could not create the 3 pretend users (% %)', v_state, v_msg;
  end;

  -- H1. The 3 pretend users exist with confirmed emails.
  select count(*) into v_n1 from auth.users u
   where u.id in (u_a, u_b, u_c) and u.email_confirmed_at is not null;
  if v_n1 = 3 then passes := passes + 1; report := report || E'\nH1 PASS 3 pretend users with confirmed emails';
  else fails := fails + 1; report := report || format(E'\nH1 FAIL pretend users found: %s (expected 3)', v_n1); end if;

  -- H2. They belong to no organization yet.
  select count(*) into v_n1 from public.memberships m where m.user_id in (u_a, u_b, u_c);
  if v_n1 = 0 then passes := passes + 1; report := report || E'\nH2 PASS pretend users have no memberships yet';
  else fails := fails + 1; report := report || format(E'\nH2 FAIL pretend users have %s memberships (expected 0)', v_n1); end if;

  -- ===================== act as A =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_a::text, true);
  set local role authenticated;

  -- 1. A creates an organization and is its owner.
  begin
    v_org := public.create_organization('  Phase 114 proof org  ');
    select m.role into v_role from public.memberships m where m.organization_id = v_org and m.user_id = u_a;
    select o.name into v_name from public.organizations o where o.id = v_org;
    if v_role = 'owner' and v_name = 'Phase 114 proof org' then
      passes := passes + 1; report := report || E'\n1 PASS A creates an org (name trimmed) and is its owner';
    else
      fails := fails + 1; report := report || format(E'\n1 FAIL A creates an org: role=%s name=%s', v_role, v_name);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n1 FAIL A creates an org: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 2. A sees exactly 1 organization and 1 membership (RLS).
  begin
    select count(*) into v_n1  from public.organizations;
    select count(*) into v_n2 from public.memberships;
    if v_n1 = 1 and v_n2 = 1 then
      passes := passes + 1; report := report || E'\n2 PASS A sees 1 org and 1 membership';
    else
      fails := fails + 1; report := report || format(E'\n2 FAIL A sees %s orgs and %s memberships', v_n1, v_n2);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n2 FAIL A reads: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 3. A invites B as admin; a 64-hex token comes back once.
  begin
    select x.invitation_id, x.invite_token into v_inv_b, v_tok_b
      from public.create_invitation(v_org, upper(e_b), 'admin') x;
    if v_tok_b ~ '^[0-9a-f]{64}$' then
      passes := passes + 1; report := report || E'\n3 PASS A invites B as admin (64-hex token returned)';
    else
      fails := fails + 1; report := report || E'\n3 FAIL A invites B: token missing or wrong format';
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n3 FAIL A invites B: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 4. A (owner) can read the invitation through RLS, with the email lower-cased.
  begin
    select count(*) into v_n1 from public.invitations i where i.id = v_inv_b and i.email = e_b and i.role = 'admin';
    if v_n1 = 1 then passes := passes + 1; report := report || E'\n4 PASS A reads the invitation (email lower-cased, role admin)';
    else fails := fails + 1; report := report || format(E'\n4 FAIL A sees %s matching invitations (expected 1)', v_n1); end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n4 FAIL A reads invitation: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 5-6 (expected refusals). A cannot read token_hash.
  for v_case in select * from (values
    ('5', 'A cannot select invitations.token_hash',
           format('select token_hash from public.invitations where id = %L', v_inv_b), '42501'),
    ('6', 'A cannot select * from invitations (includes token_hash)',
           'select * from public.invitations', '42501')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- ===================== as the admin: inspect the stored hash =====================
  reset role;

  -- 7. Stored hash is sha256(token), is not the token, and the token is stored nowhere.
  select i.token_hash into v_hash from public.invitations i where i.id = v_inv_b;
  select count(*) into v_n1 from public.invitations inv_row where strpos(row_to_json(inv_row)::text, v_tok_b) > 0;
  if v_hash is not null
     and octet_length(v_hash) = 32
     and v_hash = sha256(convert_to(v_tok_b, 'UTF8'))
     and v_hash <> convert_to(v_tok_b, 'UTF8')
     and v_n1 = 0 then
    passes := passes + 1; report := report || E'\n7 PASS stored token_hash = sha256(token), differs from token, token not stored';
  else
    fails := fails + 1; report := report || format(E'\n7 FAIL token storage: hash_len=%s rows_containing_token=%s', octet_length(v_hash), v_n1);
  end if;

  -- ===================== act as C (outsider) =====================
  perform set_config('request.jwt.claims', json_build_object('sub', u_c, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_c::text, true);
  set local role authenticated;

  -- 8-10. C sees nothing of A's organization.
  begin
    select count(*) into v_n1  from public.organizations;
    select count(*) into v_n2 from public.memberships;
    select count(*) into v_n3 from public.invitations i where i.organization_id = v_org;
    if v_n1 = 0 then passes := passes + 1; report := report || E'\n8 PASS C sees 0 organizations';
    else fails := fails + 1; report := report || format(E'\n8 FAIL C sees %s organizations', v_n1); end if;
    if v_n2 = 0 then passes := passes + 1; report := report || E'\n9 PASS C sees 0 memberships';
    else fails := fails + 1; report := report || format(E'\n9 FAIL C sees %s memberships', v_n2); end if;
    if v_n3 = 0 then passes := passes + 1; report := report || E'\n10 PASS C sees 0 invitations';
    else fails := fails + 1; report := report || format(E'\n10 FAIL C sees %s invitations', v_n3); end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 3; report := report || format(E'\n8-10 FAIL C reads: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 11. C previews B's token: wrong_email, and the org name is NOT shown.
  begin
    select x.org_name, x.invite_status into v_name, v_status from public.preview_invitation(v_tok_b) x;
    if v_status = 'wrong_email' and v_name is null then
      passes := passes + 1; report := report || E'\n11 PASS C preview of B''s token: wrong_email, no org name';
    else
      fails := fails + 1; report := report || format(E'\n11 FAIL C preview: status=%s name_shown=%s', v_status, (v_name is not null)::text);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n11 FAIL C preview: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 12-15 (expected refusals) as C.
  for v_case in select * from (values
    ('12', 'C cannot accept B''s token',            format('select public.accept_invitation(%L)', v_tok_b), 'invite_wrong_email'),
    ('13', 'C cannot list the org''s members',      format('select * from public.list_org_members(%L)', v_org), 'not_found'),
    ('14', 'C cannot rename the org',               format('select public.rename_organization(%L, %L)', v_org, 'hacked'), 'not_found'),
    ('15', 'C cannot invite into the org',        format('select * from public.create_invitation(%L, %L, %L)', v_org, e_x, 'member'), 'not_found')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- ===================== act as B (invitee) =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_b::text, true);
  set local role authenticated;

  -- 16. B previews the token: valid, org name and role shown.
  begin
    select x.org_name, x.invite_role, x.invite_status into v_name, v_role, v_status
      from public.preview_invitation(v_tok_b) x;
    if v_status = 'valid' and v_name = 'Phase 114 proof org' and v_role = 'admin' then
      passes := passes + 1; report := report || E'\n16 PASS B preview: valid, org name and role admin shown';
    else
      fails := fails + 1; report := report || format(E'\n16 FAIL B preview: status=%s role=%s', v_status, v_role);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n16 FAIL B preview: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 17. B accepts and becomes admin.
  begin
    v_org2 := public.accept_invitation(v_tok_b);
    select m.role into v_role from public.memberships m where m.organization_id = v_org and m.user_id = u_b;
    if v_org2 = v_org and v_role = 'admin' then
      passes := passes + 1; report := report || E'\n17 PASS B accepts and is admin';
    else
      fails := fails + 1; report := report || format(E'\n17 FAIL B accept: same_org=%s role=%s', (v_org2 = v_org)::text, v_role);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n17 FAIL B accept: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 18 (expected refusal). The same link works only once.
  for v_case in select * from (values
    ('18', 'B cannot accept the same link twice', format('select public.accept_invitation(%L)', v_tok_b), 'invite_used')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- 19. B (a member) lists members: exactly A owner and B admin, with emails.
  begin
    select string_agg(case when x.member_id = u_a and x.member_email = e_a then 'A'
                           when x.member_id = u_b and x.member_email = e_b then 'B'
                           else '?' end || ':' || x.member_role, ',' order by x.member_role desc)
      into v_r
      from public.list_org_members(v_org) x;
    if v_r = 'A:owner,B:admin' then
      passes := passes + 1; report := report || E'\n19 PASS B lists members: A owner, B admin';
    else
      fails := fails + 1; report := report || format(E'\n19 FAIL B lists members: %s (expected A:owner,B:admin)', v_r);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n19 FAIL B lists members: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- ===================== act as A: an invite for C, then expire it (as the admin) =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_a::text, true);
  set local role authenticated;
  begin
    select x.invitation_id, x.invite_token into v_inv_c1, v_tok_c1
      from public.create_invitation(v_org, e_c, 'member') x;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\nS1 FAIL setup: A invites C: %s %s %s', v_state, v_hint, v_msg);
  end;

  reset role;
  update public.invitations
     set created_at = now() - interval '2 days',
         expires_at = now() - interval '1 day'
   where id = v_inv_c1;

  -- ===================== act as C =====================
  perform set_config('request.jwt.claims', json_build_object('sub', u_c, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_c::text, true);
  set local role authenticated;

  -- 20 (expected refusal). An expired invite fails.
  for v_case in select * from (values
    ('20', 'C cannot accept an expired invite', format('select public.accept_invitation(%L)', v_tok_c1), 'invite_expired')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- ===================== act as A: re-invite C, then revoke =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_a::text, true);
  set local role authenticated;

  -- 21. A re-invites C (replaces the expired one), then revokes it: both are revoked.
  begin
    select x.invitation_id, x.invite_token into v_inv_c2, v_tok_c2
      from public.create_invitation(v_org, e_c, 'member') x;
    perform public.revoke_invitation(v_inv_c2);
    select count(*) into v_n1 from public.invitations i
     where i.id in (v_inv_c1, v_inv_c2) and i.revoked_at is not null;
    if v_n1 = 2 then
      passes := passes + 1; report := report || E'\n21 PASS A re-invites C (old link revoked) and revokes the new one';
    else
      fails := fails + 1; report := report || format(E'\n21 FAIL revoked invitations for C: %s (expected 2)', v_n1);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n21 FAIL re-invite/revoke: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- ===================== act as C =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_c, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_c::text, true);
  set local role authenticated;

  -- 22-23 (expected refusals). Revoked invites fail.
  for v_case in select * from (values
    ('22', 'C cannot accept a revoked invite',          format('select public.accept_invitation(%L)', v_tok_c2), 'invite_revoked'),
    ('23', 'C cannot accept the replaced (old) invite', format('select public.accept_invitation(%L)', v_tok_c1), 'invite_revoked')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- ===================== act as B (admin) =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_b::text, true);
  set local role authenticated;

  -- 24-28 (expected refusals). An admin cannot touch the owner or escalate.
  for v_case in select * from (values
    ('24', 'B (admin) cannot remove A (owner)',   format('select public.remove_member(%L, %L)', v_org, u_a), 'not_allowed'),
    ('25', 'B (admin) cannot demote A (owner)',   format('select public.change_member_role(%L, %L, %L)', v_org, u_a, 'member'), 'not_allowed'),
    ('26', 'B (admin) cannot make B owner',       format('select public.change_member_role(%L, %L, %L)', v_org, u_b, 'owner'), 'not_allowed'),
    ('27', 'B (admin) cannot invite an admin',    format('select * from public.create_invitation(%L, %L, %L)', v_org, e_x, 'admin'), 'not_allowed'),
    ('28', 'B (admin) cannot delete the org',     format('select public.delete_organization(%L)', v_org), 'not_allowed')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- 29. B (admin) CAN invite a member.
  begin
    select count(*) into v_n1 from public.create_invitation(v_org, e_x, 'member') x where x.invite_token ~ '^[0-9a-f]{64}$';
    if v_n1 = 1 then passes := passes + 1; report := report || E'\n29 PASS B (admin) invites a member';
    else fails := fails + 1; report := report || E'\n29 FAIL B (admin) invite: no valid token'; end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n29 FAIL B (admin) invite: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- ===================== act as A (last owner) =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_a::text, true);
  set local role authenticated;

  -- 30-32 (expected refusals). The last owner cannot leave or step down.
  for v_case in select * from (values
    ('30', 'A (last owner) cannot leave',          format('select public.leave_organization(%L)', v_org), 'last_owner'),
    ('31', 'A (last owner) cannot demote self',    format('select public.change_member_role(%L, %L, %L)', v_org, u_a, 'admin'), 'last_owner'),
    ('32', 'A (last owner) cannot remove self',    format('select public.remove_member(%L, %L)', v_org, u_a), 'last_owner')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- 33. A promotes B to owner.
  begin
    perform public.change_member_role(v_org, u_b, 'owner');
    select m.role into v_role from public.memberships m where m.organization_id = v_org and m.user_id = u_b;
    if v_role = 'owner' then passes := passes + 1; report := report || E'\n33 PASS A promotes B to owner';
    else fails := fails + 1; report := report || format(E'\n33 FAIL B role after promotion: %s', v_role); end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n33 FAIL A promotes B: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 34. Now A can leave, and then sees no organizations.
  begin
    perform public.leave_organization(v_org);
    select count(*) into v_n1 from public.organizations;
    if v_n1 = 0 then passes := passes + 1; report := report || E'\n34 PASS A leaves after B became owner; A sees 0 orgs';
    else fails := fails + 1; report := report || format(E'\n34 FAIL A still sees %s orgs after leaving', v_n1); end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n34 FAIL A leaves: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 35 (expected refusal). A former member cannot list members.
  for v_case in select * from (values
    ('35', 'A (left) cannot list members', format('select * from public.list_org_members(%L)', v_org), 'not_found')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- ===================== act as B (now owner): direct writes =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_b::text, true);
  set local role authenticated;

  -- 36-44 (expected refusals). Even an owner cannot write to the tables directly.
  for v_case in select * from (values
    ('36', 'direct INSERT into organizations', 'insert into public.organizations (name) values (''direct'')', '42501'),
    ('37', 'direct INSERT into memberships',
           format('insert into public.memberships (organization_id, user_id, role) values (%L, %L, ''owner'')', v_org, u_c), '42501'),
    ('38', 'direct INSERT into invitations',
           format('insert into public.invitations (organization_id, email, role, token_hash) values (%L, %L, ''member'', decode(repeat(''ab'', 32), ''hex''))', v_org, e_x), '42501'),
    ('39', 'direct UPDATE of organizations',
           format('update public.organizations set name = ''direct'' where id = %L', v_org), '42501'),
    ('40', 'direct UPDATE of memberships',
           format('update public.memberships set role = ''member'' where organization_id = %L', v_org), '42501'),
    ('41', 'direct UPDATE of invitations',
           format('update public.invitations set revoked_at = now() where organization_id = %L', v_org), '42501'),
    ('42', 'direct DELETE from organizations',
           format('delete from public.organizations where id = %L', v_org), '42501'),
    ('43', 'direct DELETE from memberships',
           format('delete from public.memberships where organization_id = %L', v_org), '42501'),
    ('44', 'direct DELETE from invitations',
           format('delete from public.invitations where organization_id = %L', v_org), '42501')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- ===================== act as anon =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;

  -- 45-48m (expected refusals). anon cannot read any table or call any function.
  for v_case in select * from (values
    ('45',  'anon cannot read organizations', 'select count(*) from public.organizations', '42501'),
    ('46',  'anon cannot read memberships',   'select count(*) from public.memberships',   '42501'),
    ('47',  'anon cannot read invitations',   'select count(*) from public.invitations',   '42501'),
    ('48a', 'anon cannot call create_organization', 'select public.create_organization(''x'')', '42501'),
    ('48b', 'anon cannot call rename_organization', 'select public.rename_organization(null::uuid, null::text)', '42501'),
    ('48c', 'anon cannot call delete_organization', 'select public.delete_organization(null::uuid)', '42501'),
    ('48d', 'anon cannot call create_invitation',   'select * from public.create_invitation(null::uuid, null::text, null::text)', '42501'),
    ('48e', 'anon cannot call revoke_invitation',   'select public.revoke_invitation(null::uuid)', '42501'),
    ('48f', 'anon cannot call preview_invitation',  'select * from public.preview_invitation(null::text)', '42501'),
    ('48g', 'anon cannot call accept_invitation',   'select public.accept_invitation(null::text)', '42501'),
    ('48h', 'anon cannot call change_member_role',  'select public.change_member_role(null::uuid, null::uuid, null::text)', '42501'),
    ('48i', 'anon cannot call remove_member',       'select public.remove_member(null::uuid, null::uuid)', '42501'),
    ('48j', 'anon cannot call leave_organization',  'select public.leave_organization(null::uuid)', '42501'),
    ('48k', 'anon cannot call list_org_members',    'select * from public.list_org_members(null::uuid)', '42501'),
    ('48l', 'anon cannot call private.my_org_ids',  'select private.my_org_ids()', '42501'),
    ('48m', 'anon cannot call private.org_role',    'select private.org_role(null::uuid)', '42501')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- ===================== act as C: the 10-owned-orgs cap =====================
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_c, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_c::text, true);
  set local role authenticated;

  -- 49. C creates 10 organizations.
  begin
    for v_k in 1..10 loop
      v_cap_orgs := array_append(v_cap_orgs, public.create_organization('Phase 114 cap ' || v_k));
    end loop;
    select count(*) into v_n1 from public.organizations;
    if v_n1 = 10 then passes := passes + 1; report := report || E'\n49 PASS C creates 10 orgs';
    else fails := fails + 1; report := report || format(E'\n49 FAIL C sees %s orgs after creating 10', v_n1); end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n49 FAIL C creates 10 orgs: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- 50 (expected refusal). The 11th is blocked.
  for v_case in select * from (values
    ('50', 'C cannot create an 11th owned org', 'select public.create_organization(''Phase 114 cap 11'')', 'org_limit')
  ) as x(case_id, case_label, case_sql, case_want) loop
    begin
      execute v_case.case_sql;
      fails := fails + 1; report := report || format(E'\n%s FAIL %s (it was allowed)', v_case.case_id, v_case.case_label);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      if (v_case.case_want ~ '^[a-z_]+$' and coalesce(v_hint, '') = v_case.case_want)
         or (v_case.case_want !~ '^[a-z_]+$' and v_state = v_case.case_want and coalesce(v_hint, '') !~ '^[a-z_]+$') then
        passes := passes + 1; report := report || format(E'\n%s PASS %s (expected refusal %s)', v_case.case_id, v_case.case_label, v_case.case_want);
      else
        fails := fails + 1; report := report || format(E'\n%s FAIL %s: expected %s, got %s %s', v_case.case_id, v_case.case_label, v_case.case_want, v_state, coalesce(nullif(v_hint, ''), '-'));
      end if;
    end;
  end loop;

  -- ===================== 51. B (owner) deletes the org: cascade =====================
  reset role;
  select count(*) into v_n1  from public.memberships m where m.organization_id = v_org;
  select count(*) into v_n2 from public.invitations i where i.organization_id = v_org;

  perform set_config('request.jwt.claims', json_build_object('sub', u_b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_b::text, true);
  set local role authenticated;
  begin
    perform public.delete_organization(v_org);
    v_msg := null;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    v_msg := format('%s %s %s', v_state, v_hint, v_msg);
  end;

  reset role;
  select (select count(*) from public.organizations o where o.id = v_org)
       + (select count(*) from public.memberships m where m.organization_id = v_org)
       + (select count(*) from public.invitations i where i.organization_id = v_org)
    into v_n3;
  if v_msg is null and v_n1 >= 1 and v_n2 = 4 and v_n3 = 0 then
    passes := passes + 1; report := report || format(E'\n51 PASS deleting the org removed it, %s membership(s) and %s invitations', v_n1, v_n2);
  else
    fails := fails + 1; report := report || format(E'\n51 FAIL delete org: error=%s before m=%s i=%s, left after=%s', coalesce(v_msg, '-'), v_n1, v_n2, v_n3);
  end if;

  -- ===================== 52. Deleting the auth user who is the last owner (as the admin) =====================
  begin
    delete from auth.users u where u.id = u_c;
    select count(*) into v_n1  from public.memberships m where m.user_id = u_c;
    select count(*) into v_n2 from public.organizations o where o.id = any (v_cap_orgs);
    select count(*) into v_n3 from public.organizations o
     where o.id = any (v_cap_orgs)
       and not exists (select 1 from public.memberships m where m.organization_id = o.id and m.role = 'owner');
    if v_n1 = 0 and v_n2 = 10 and v_n3 = 10 then
      passes := passes + 1; report := report || E'\n52 PASS deleting last owner C is allowed (memberships gone, 10 orgs left ownerless)';
    else
      fails := fails + 1; report := report || format(E'\n52 FAIL after deleting C: memberships=%s orgs=%s ownerless=%s', v_n1, v_n2, v_n3);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    fails := fails + 1; report := report || format(E'\n52 FAIL deleting auth user C: %s %s %s', v_state, v_hint, v_msg);
  end;

  -- This error is intentional: it shows the results and undoes everything.
  raise exception 'PHASE 114 PROOF: % PASS, % FAIL%', passes, fails, report;
end
$proof$;

rollback;
