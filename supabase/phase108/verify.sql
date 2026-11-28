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
-- PART B - the signed-in-user proof lives in RUN_2_proof.sql.
-- (It reads the live column list instead of hardcoding columns such as
-- is_pro / tier, which do not exist in the live profiles table.)
-- =========================================================================
