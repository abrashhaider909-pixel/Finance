-- Phase 108 checks. Part A is read-only. Part B changes nothing (it always rolls back).
-- The Supabase SQL Editor shows only the last result, so run each query on its own
-- (highlight it, then Run).

-- =========================================================================
-- PART A - read-only. Run A5 BEFORE the migration too and keep the output.
-- =========================================================================

-- A1. profiles columns and defaults
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'profiles'
order by ordinal_position;

-- A2. profiles constraints and indexes
select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.profiles'::regclass
order by conname;

select indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename = 'profiles'
order by indexname;

-- A3. RLS on/off
-- Expect relrowsecurity = true for all three.
select relname, relrowsecurity, relforcerowsecurity
from pg_class
where oid in ('public.profiles'::regclass, 'public.licenses'::regclass,
              'public.saved_calculations'::regclass);

-- A4. Policies
-- Expect profiles: only "Users can view own profile" (SELECT) and
--   "Users can update own profile" (UPDATE), both auth.uid() = id.
-- Expect licenses: no rows.
-- Expect saved_calculations: every policy limited to auth.uid() = user_id.
select tablename, policyname, cmd, roles, qual as using_expr, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'licenses', 'saved_calculations')
order by tablename, policyname;

-- A5. Table grants for anon / authenticated
-- Expect profiles: authenticated SELECT only. licenses: no rows.
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('profiles', 'licenses', 'saved_calculations')
  and grantee in ('anon', 'authenticated', 'PUBLIC')
order by table_name, grantee, privilege_type;

-- A6. Column grants on profiles
-- Expect authenticated UPDATE on full_name only, plus SELECT on every column.
select grantee, column_name, privilege_type
from information_schema.column_privileges
where table_schema = 'public' and table_name = 'profiles'
  and grantee in ('anon', 'authenticated', 'PUBLIC')
  and privilege_type <> 'SELECT'
order by grantee, column_name;

-- A7. Triggers on auth.users and public.profiles
-- Expect on_auth_user_created (unchanged), on_auth_user_email_changed,
-- profiles_set_updated_at.
select tgrelid::regclass as on_table, tgname, pg_get_triggerdef(oid) as definition
from pg_trigger
where tgrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
  and not tgisinternal
order by on_table, tgname;

-- A8. Functions: security definer + search_path
-- Expect handle_new_user and handle_user_email_change: prosecdef = true,
-- proconfig = {search_path=""}. profiles_set_updated_at: {search_path=""}.
select proname, prosecdef, proconfig, pg_get_functiondef(oid) as definition
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('handle_new_user', 'handle_user_email_change', 'profiles_set_updated_at')
order by proname;

-- A9. Data health. Expect all three counts = 0.
select
  (select count(*) from auth.users u
    where not exists (select 1 from public.profiles p where p.id = u.id)) as users_without_profile,
  (select count(*) from public.profiles p
    where not exists (select 1 from auth.users u where u.id = p.id))     as profiles_without_user,
  (select count(*) from (select lower(email) from public.profiles
     where email is not null group by lower(email) having count(*) > 1) d) as duplicate_emails;

-- =========================================================================
-- PART B - proof as a signed-in user. Needs at least 2 profiles.
-- Run the whole block (BEGIN through ROLLBACK) at once.
--
-- It ALWAYS ends with an ERROR on purpose. The error message holds the
-- results, and the error guarantees every change is thrown away.
-- Look for: "PHASE 108 PROOF: 9 PASS, 0 FAIL".
-- Tests 2, 4, 5, 6, 7 and 9 are EXPECTED TO FAIL with permission denied (42501);
-- each one is caught and reported as PASS when it fails that way.
-- =========================================================================
begin;

do $proof$
declare
  me        uuid;
  other     uuid;
  n         bigint;
  stamp     timestamptz;
  report    text := '';
  passes    int  := 0;
  fails     int  := 0;
begin
  select id into me    from public.profiles order by id limit 1;
  select id into other from public.profiles where id <> me order by id limit 1;
  if me is null or other is null then
    raise exception 'PHASE 108 PROOF: needs at least 2 profiles';
  end if;

  -- Pretend to be the signed-in user "me".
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

  -- 5. EXPECTED TO FAIL: update own billing / license columns.
  begin
    update public.profiles
       set lemon_customer_id = 'x', is_pro = true, subscription_status = 'active',
           tier = 'pro', license_key = 'x'
     where id = me;
    fails := fails + 1;   report := report || E'\n5 FAIL update billing columns was allowed';
  exception when insufficient_privilege then
    passes := passes + 1; report := report || E'\n5 PASS update billing columns denied';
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
