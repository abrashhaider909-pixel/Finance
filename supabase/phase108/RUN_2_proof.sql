-- RUN 2: Phase 108 proof. Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- Changes nothing: it ALWAYS ends with an ERROR on purpose. The error message
-- holds the results, and the error throws every change away.
-- Expected message: "PHASE 108 PROOF: 19 PASS, 0 FAIL" followed by 19 lines.
-- Tests 2, 4, 5c, 5d, 6, 7 and 9 are EXPECTED TO FAIL with permission denied (42501);
-- each is caught and reported as PASS when it fails that way.
-- Test 5a/5b read the live column list, so no column names are hardcoded there.
-- Needs at least 2 profiles.

begin;

do $proof$
declare
  me        uuid;
  other     uuid;
  n         bigint;
  flag      boolean;
  stamp     timestamptz;
  col       text;
  cols      text;
  checked   int;
  open_cols int;
  report    text := '';
  passes    int  := 0;
  fails     int  := 0;
begin
  -- ===== Health checks (run as the admin, before pretending to be a user) =====

  -- H1. Every auth user has a profile. Expected 0.
  select count(*) into n from auth.users u
   where not exists (select 1 from public.profiles p where p.id = u.id);
  if n = 0 then passes := passes + 1; report := report || E'\nH1 PASS users_without_profile = 0';
  else fails := fails + 1; report := report || format(E'\nH1 FAIL users_without_profile = %s (expected 0)', n); end if;

  -- H2. Every profile belongs to an auth user. Expected 0.
  select count(*) into n from public.profiles p
   where not exists (select 1 from auth.users u where u.id = p.id);
  if n = 0 then passes := passes + 1; report := report || E'\nH2 PASS profiles_without_user = 0';
  else fails := fails + 1; report := report || format(E'\nH2 FAIL profiles_without_user = %s (expected 0)', n); end if;

  -- H3. No duplicate emails (case-insensitive). Expected 0.
  select count(*) into n from (
    select lower(email) from public.profiles
     where email is not null group by lower(email) having count(*) > 1) d;
  if n = 0 then passes := passes + 1; report := report || E'\nH3 PASS duplicate_emails = 0';
  else fails := fails + 1; report := report || format(E'\nH3 FAIL duplicate_emails = %s (expected 0)', n); end if;

  -- H4-H6. RLS on. Expected true.
  select relrowsecurity into flag from pg_class where oid = 'public.profiles'::regclass;
  if flag then passes := passes + 1; report := report || E'\nH4 PASS profiles RLS on = true';
  else fails := fails + 1; report := report || format(E'\nH4 FAIL profiles RLS on = %s (expected true)', flag); end if;

  select relrowsecurity into flag from pg_class where oid = 'public.licenses'::regclass;
  if flag then passes := passes + 1; report := report || E'\nH5 PASS licenses RLS on = true';
  else fails := fails + 1; report := report || format(E'\nH5 FAIL licenses RLS on = %s (expected true)', flag); end if;

  select relrowsecurity into flag from pg_class where oid = 'public.saved_calculations'::regclass;
  if flag then passes := passes + 1; report := report || E'\nH6 PASS saved_calculations RLS on = true';
  else fails := fails + 1; report := report || format(E'\nH6 FAIL saved_calculations RLS on = %s (expected true)', flag); end if;

  -- H7. licenses has no anon/authenticated privileges (direct or via PUBLIC). Expected none.
  select count(*) into n
    from unnest(array['anon', 'authenticated']) as r(role_name)
   where has_table_privilege(r.role_name, 'public.licenses',
           'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');
  if n = 0 then passes := passes + 1; report := report || E'\nH7 PASS licenses anon/authenticated grants = none';
  else fails := fails + 1; report := report || format(E'\nH7 FAIL licenses: %s of anon/authenticated still have privileges (expected none)', n); end if;

  -- ===== Pretend to be a signed-in user =====
  select id into me    from public.profiles order by id limit 1;
  select id into other from public.profiles where id <> me order by id limit 1;
  if me is null or other is null then
    raise exception 'PHASE 108 PROOF: needs at least 2 profiles%', report;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', me, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', me::text, true);
  set local role authenticated;

  -- 1. EXPECTED TO WORK: update own full_name (1 row), updated_at set by trigger.
  update public.profiles set full_name = 'Phase 108 test' where id = me;
  get diagnostics n = row_count;
  select updated_at into stamp from public.profiles where id = me;
  if n = 1 and stamp = now() then
    passes := passes + 1; report := report || E'\n1 PASS update own full_name (1 row, updated_at set)';
  else
    fails := fails + 1;   report := report || format(E'\n1 FAIL update own full_name: rows=%s updated_at=%s', n, stamp);
  end if;

  -- 2. EXPECTED TO FAIL: update own plan.
  begin
    update public.profiles set plan = 'pro' where id = me;
    fails := fails + 1;   report := report || E'\n2 FAIL update own plan was allowed';
  exception when insufficient_privilege then
    passes := passes + 1; report := report || E'\n2 PASS update own plan denied';
  end;

  -- 3. EXPECTED TO WORK BUT CHANGE 0 ROWS: update another user's full_name.
  update public.profiles set full_name = 'Phase 108 hack' where id = other;
  get diagnostics n = row_count;
  if n = 0 then
    passes := passes + 1; report := report || E'\n3 PASS update other user changed 0 rows';
  else
    fails := fails + 1;   report := report || format(E'\n3 FAIL update other user changed %s rows', n);
  end if;

  -- 4. EXPECTED TO FAIL: insert a profile with plan 'pro'.
  begin
    insert into public.profiles (id, email, plan)
    values (gen_random_uuid(), 'phase108-test@example.invalid', 'pro');
    fails := fails + 1;   report := report || E'\n4 FAIL insert with plan pro was allowed';
  exception when insufficient_privilege then
    passes := passes + 1; report := report || E'\n4 PASS insert with plan pro denied';
  end;

  -- 5a. The ONLY column authenticated may UPDATE is full_name (read from the live table).
  select coalesce(string_agg(c.column_name::text, ', ' order by c.column_name), '(none)')
    into cols
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'profiles'
     and has_column_privilege('authenticated', 'public.profiles', c.column_name, 'UPDATE');
  if cols = 'full_name' then
    passes := passes + 1; report := report || E'\n5a PASS updatable columns for authenticated: full_name';
  else
    fails := fails + 1;   report := report || format(E'\n5a FAIL updatable columns for authenticated: %s (expected only full_name)', cols);
  end if;

  -- 5b. Every other column is protected (not UPDATE-able). One FAIL line per open column.
  checked := 0;
  open_cols := 0;
  for col in
    select c.column_name::text
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = 'profiles'
       and c.column_name <> 'full_name'
     order by c.ordinal_position
  loop
    checked := checked + 1;
    if has_column_privilege('authenticated', 'public.profiles', col, 'UPDATE') then
      open_cols := open_cols + 1;
      fails := fails + 1; report := report || format(E'\n5b FAIL column %s is still updatable by authenticated', col);
    end if;
  end loop;
  if checked > 0 and open_cols = 0 then
    passes := passes + 1; report := report || format(E'\n5b PASS protected columns checked: %s (none updatable)', checked);
  else
    fails := fails + 1;   report := report || format(E'\n5b FAIL protected columns checked: %s (%s updatable)', checked, open_cols);
  end if;

  -- 5c. EXPECTED TO FAIL: real attempt to set own subscription_tier.
  begin
    update public.profiles set subscription_tier = 'pro' where id = me;
    fails := fails + 1;   report := report || E'\n5c FAIL update subscription_tier was allowed';
  exception
    when insufficient_privilege then
      passes := passes + 1; report := report || E'\n5c PASS update subscription_tier denied';
    when others then
      fails := fails + 1;   report := report || format(E'\n5c FAIL update subscription_tier: unexpected error %s %s', sqlstate, sqlerrm);
  end;

  -- 5d. EXPECTED TO FAIL: real attempt to set own is_subscribed.
  begin
    update public.profiles set is_subscribed = true where id = me;
    fails := fails + 1;   report := report || E'\n5d FAIL update is_subscribed was allowed';
  exception
    when insufficient_privilege then
      passes := passes + 1; report := report || E'\n5d PASS update is_subscribed denied';
    when others then
      fails := fails + 1;   report := report || format(E'\n5d FAIL update is_subscribed: unexpected error %s %s', sqlstate, sqlerrm);
  end;

  -- 6. EXPECTED TO FAIL: update own email or status.
  begin
    update public.profiles set email = 'phase108-test@example.invalid', status = 'active' where id = me;
    fails := fails + 1;   report := report || E'\n6 FAIL update email/status was allowed';
  exception when insufficient_privilege then
    passes := passes + 1; report := report || E'\n6 PASS update email/status denied';
  end;

  -- 7. EXPECTED TO FAIL: delete own profile.
  begin
    delete from public.profiles where id = me;
    fails := fails + 1;   report := report || E'\n7 FAIL delete own profile was allowed';
  exception when insufficient_privilege then
    passes := passes + 1; report := report || E'\n7 PASS delete own profile denied';
  end;

  -- 8. EXPECTED TO WORK: a user sees exactly one profile (their own).
  select count(*) into n from public.profiles;
  if n = 1 then
    passes := passes + 1; report := report || E'\n8 PASS user sees only own profile';
  else
    fails := fails + 1;   report := report || format(E'\n8 FAIL user sees %s profiles', n);
  end if;

  -- 9. EXPECTED TO FAIL: signed-in user reads licenses.
  begin
    select count(*) into n from public.licenses;
    fails := fails + 1;   report := report || format(E'\n9 FAIL user can read licenses (%s rows visible)', n);
  exception when insufficient_privilege then
    passes := passes + 1; report := report || E'\n9 PASS licenses read denied';
  end;

  -- This error is intentional: it shows the results and undoes everything.
  raise exception 'PHASE 108 PROOF: % PASS, % FAIL%', passes, fails, report;
end
$proof$;

rollback;
