-- Phase 108 undo for 20261128120000_phase108_profiles_account.sql.
-- Run only to roll back. Safe to run twice.
-- Not undone on purpose:
--   * the licenses lock-down (undoing it would reopen public access);
--   * new columns and back-filled rows (additive only: no drops, no deletes).
--     Optional column drops are listed, commented out, at the end.
--
-- Step 3 restores the Supabase default table grants. Before running the
-- migration, save the output of verify.sql query A5; if it differed, adjust
-- step 3 to match it.

begin;

-- 1. Sign-up function: the exact live text from before Phase 108.
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $function$
begin
  insert into public.profiles (id, email, plan) values (new.id, new.email, 'free') on conflict (id) do nothing;
  return new;
end;
$function$;
-- CREATE OR REPLACE already removes the SET search_path; this makes sure.
alter function public.handle_new_user() reset search_path;

-- 2. Insert policy, as it was live.
drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles
  for insert
  with check (auth.uid() = id);

-- 3. Table grants (Supabase defaults). This reopens plan/billing edits.
grant select, insert, update, delete on table public.profiles to anon, authenticated;

-- 4. Email-sync trigger and function.
drop trigger if exists on_auth_user_email_changed on auth.users;
drop function if exists public.handle_user_email_change();

-- 5. updated_at trigger and function.
drop trigger if exists profiles_set_updated_at on public.profiles;
drop function if exists public.profiles_set_updated_at();

-- 6. Unique email index.
drop index if exists public.profiles_email_lower_uidx;

-- 7. Check constraints.
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles drop constraint if exists profiles_full_name_length_check;

commit;

-- Optional, NOT run by default (would delete data in these columns):
-- alter table public.profiles drop column if exists full_name;
-- alter table public.profiles drop column if exists status;
-- created_at / updated_at may have existed before Phase 108; do not drop them.
