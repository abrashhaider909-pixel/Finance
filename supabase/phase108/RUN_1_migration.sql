-- RUN 1: Phase 108 profiles migration. Run once. Safe to run twice.
-- Copy of migrations/20261128120000_phase108_profiles_account.sql (unchanged below).

-- Phase 108: account foundation for public.profiles.
-- Additive and safe to run twice. Undo: supabase/phase108/undo.sql
-- Checks: supabase/phase108/verify.sql
--
-- After this migration a signed-in user can read only their own profile and can
-- change only full_name. Plan, tier, is_pro, subscription_status,
-- lemon_customer_id, license_key, email, status, id and the timestamps are
-- written only by the database (sign-up trigger) or the service role (webhook).
-- Plans move to a subscriptions table and roles to a roles table in later phases.

begin;

-- 1. New columns ------------------------------------------------------------
alter table public.profiles
  add column if not exists full_name  text,
  add column if not exists status     text        not null default 'active',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- 2. Check constraints (drop if exists, then add) ---------------------------
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles
  add constraint profiles_status_check check (status in ('active', 'suspended'));

alter table public.profiles drop constraint if exists profiles_full_name_length_check;
alter table public.profiles
  add constraint profiles_full_name_length_check
  check (full_name is null or char_length(full_name) <= 200);

-- 3. Unique email (case-insensitive), only when there are no duplicates -----
do $$
begin
  if exists (
    select 1
    from public.profiles
    where email is not null
    group by lower(email)
    having count(*) > 1
  ) then
    raise notice 'profiles: duplicate emails found, unique index profiles_email_lower_uidx NOT created';
  else
    create unique index if not exists profiles_email_lower_uidx
      on public.profiles (lower(email));
  end if;
end
$$;

-- 4. updated_at is set by the database on every update ----------------------
create or replace function public.profiles_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.profiles_set_updated_at();

-- 5. Permissions: read own row, change only full_name -----------------------
-- Revoking table privileges also removes any column privileges.
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name) on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

-- Profiles are created only by the sign-up trigger, never by the browser.
-- The "Users can view own profile" and "Users can update own profile"
-- policies stay as they are: they limit users to their own row.
drop policy if exists "Users can insert own profile" on public.profiles;

-- 6. Sign-up function: same name, replaced in place --------------------------
-- The trigger on_auth_user_created is not changed.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_full_name text;
begin
  begin
    v_full_name := nullif(
      btrim(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 200)),
      ''
    );

    insert into public.profiles (id, email, plan, full_name)
    values (new.id, new.email, 'free', v_full_name)
    on conflict do nothing;
  exception when others then
    -- Never block sign-up. A missing profile is filled by the back-fill below.
    raise warning 'handle_new_user: profile not created for user % (% %)',
      new.id, sqlstate, sqlerrm;
  end;
  return new;
end;
$function$;

-- 7. Keep profiles.email in sync when a user changes their email ------------
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  begin
    update public.profiles
       set email = new.email
     where id = new.id;
  exception when others then
    -- Never block an email change.
    raise warning 'handle_user_email_change: profile email not synced for user % (% %)',
      new.id, sqlstate, sqlerrm;
  end;
  return new;
end;
$function$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- 8. Back-fill: a profile for every auth user that has none -----------------
-- Inserts only; never changes an existing row.
insert into public.profiles (id, email, plan, full_name)
select
  u.id,
  u.email,
  'free',
  nullif(btrim(left(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), 200)), '')
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict do nothing;

commit;
