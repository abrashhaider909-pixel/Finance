-- RUN 1: Phase 122 API keys migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261129150000_phase122_api_keys.sql (unchanged below).
-- It adds 1 table (public.api_keys) and 3 functions; it changes nothing that exists.

-- Phase 122: API keys, part 1 (database only). A signed-in person whose plan has the
-- api.access switch can create, list and revoke personal API keys. The key is shown ONCE
-- when it is created; only its sha256 hash is stored. Nothing checks keys yet: the
-- backend starts doing that in Phase 123. No app or backend code changes.
-- Safe to run twice. Undo: supabase/phase122/undo.sql (run it BEFORE any Phase 121, 120 or 119 undo)
-- Checks: supabase/phase122/verify.sql (read-only). Proof: supabase/phase122/RUN_2_proof.sql
--
-- NEW (additive only; no existing table, column, function, trigger, policy or grant
-- is changed):
--   * public.api_keys   one row per key. The owner is a person (user_id, D1); keys of an
--              organization are a later phase. Stores the first 12 characters of the
--              key (key_prefix, so the owner can tell keys apart, D4) and sha256(key)
--              (key_hash, D3), never the key. Deleting the account deletes its keys
--              (on delete cascade, D13); there is no trigger on auth.users.
--              Hard ceiling: a key can never last longer than 366 days (CHECK).
--   * private.api_key_error(key)   refusals for API keys (key in HINT):
--              api_not_on_plan, api_key_limit, invalid_key_name, invalid_key_expiry,
--              mfa_required, not_found.
--              not_signed_in comes from private.require_uid, email_not_confirmed from
--              private.raise_error (both Phase 114, unchanged).
--   * public.create_api_key(name, days)   returns the plain key ONCE (D6). In order:
--              signed in; email confirmed; if the person has a VERIFIED MFA factor, the
--              session must be aal2 (mfa_required); the person's OWN plan has api.access
--              (private.plan_switch(private.user_plan(uid), 'api.access'), else
--              api_not_on_plan; an organization's plan never counts); a name of 1 to 100
--              characters after trimming; 30, 90 or 365 days (default 90, no "never",
--              D9); then, one creator at a time per person, the fixed caps (D11):
--              10 open keys (not revoked, not expired) and 20 keys created in the last
--              24 hours, else api_key_limit.
--   * public.revoke_api_key(key id)       revokes one of the caller's own keys (D8).
--              Someone else's key or no such key: not_found. Revoking twice changes
--              nothing. Works on any plan (also Free) and never asks for MFA.
--
-- The key: 'nfk_' + 64 lower-case hex characters (68 in all) from two random UUIDs
-- (244 random bits), as the Phase 114 invitations and Phase 118 share links (D2).
-- Hashed with private.hash_token (Phase 114, unchanged): sha256 of the whole key.
--
-- Who may do what:
--   anon           nothing (no table privilege, no function, no USAGE on schema private).
--   authenticated  SELECT on public.api_keys, every column EXCEPT key_hash, own rows only
--                  (RLS, D5). That is how keys are listed (D7). No writes: keys are made
--                  and revoked only through the 2 functions above.
--   service_role   SELECT, INSERT, UPDATE, DELETE on public.api_keys (Phase 123 sets
--                  last_used_at). No TRUNCATE, REFERENCES or TRIGGER.
--   EXECUTE        create_api_key / revoke_api_key: authenticated only (revoked from
--                  PUBLIC and anon explicitly). api_key_error: nobody but the owner.
--
-- When a plan is lost (D12): keys are NOT deleted. Creating new keys is refused; listing
-- and revoking still work. Phase 123 will refuse a key whose owner's plan has no
-- api.access at the time of the request.
-- last_used_at (D10) stays empty until Phase 123.
--
-- NOT changed (and checked by verify.sql): every function of Phases 108-121 (including
-- private.hash_token, private.require_uid, private.raise_error, private.user_plan,
-- private.plan_switch), every table, policy and grant, the triggers on auth.users,
-- public.open_share_link and the anon list, licences, the webhook and all app code.

begin;

-- 0. What this file needs must be in place ---------------------------------------------
do $phase122$
begin
  if to_regprocedure('private.require_uid()') is null
     or to_regprocedure('private.raise_error(text)') is null
     or to_regprocedure('private.hash_token(text)') is null
     or to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.plan_switch(text,text)') is null
     or to_regprocedure('auth.uid()') is null
     or to_regprocedure('auth.jwt()') is null
     or to_regclass('auth.users') is null
     or to_regclass('auth.mfa_factors') is null then
    raise exception 'Phase 122: run the Phase 114-121 migrations first (a function or table it needs is missing).';
  end if;
end
$phase122$;

-- 1. Refusals. Same shape as private.share_error: the key goes in HINT. ----------------
create or replace function private.api_key_error(p_key text)
returns void
language plpgsql
set search_path = ''
as $function$
declare
  v_msg  text;
  v_code text;
begin
  case p_key
    when 'api_not_on_plan'    then v_msg := 'API keys are not available on your plan.';                        v_code := 'P0001';
    when 'api_key_limit'      then v_msg := 'Too many API keys. Revoke some keys first, or try again tomorrow.'; v_code := 'P0001';
    when 'invalid_key_name'   then v_msg := 'API key names must be 1 to 100 characters.';                      v_code := '22023';
    when 'invalid_key_expiry' then v_msg := 'Choose how long the key works: 30, 90 or 365 days.';              v_code := '22023';
    when 'mfa_required'       then v_msg := 'Enter a code from your authenticator app first.';                 v_code := '42501';
    when 'not_found'          then v_msg := 'API key not found.';                                              v_code := 'P0002';
    else                           v_msg := 'Something went wrong.';                                           v_code := 'P0001';
  end case;
  raise exception using message = v_msg, errcode = v_code, hint = p_key;
end;
$function$;

-- 2. The table ------------------------------------------------------------------------
create table if not exists public.api_keys (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null,
  name         text        not null,
  key_prefix   text        not null,
  key_hash     bytea       not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz null,
  last_used_at timestamptz null,
  constraint api_keys_user_fkey
    foreign key (user_id) references auth.users (id)
    on update restrict on delete cascade,
  constraint api_keys_key_hash_key unique (key_hash),
  constraint api_keys_key_hash_check check (octet_length(key_hash) = 32),
  constraint api_keys_key_prefix_check check (key_prefix ~ '^nfk_[0-9a-f]{8}$'),
  constraint api_keys_name_check
    check (name = btrim(name) and char_length(name) between 1 and 100),
  constraint api_keys_expiry_check
    check (expires_at > created_at and expires_at <= created_at + interval '366 days'),
  constraint api_keys_revoked_check
    check (revoked_at is null or revoked_at >= created_at),
  constraint api_keys_last_used_check
    check (last_used_at is null or last_used_at >= created_at)
);

-- For the foreign key (cascade), the read policy, the caps and the list.
create index if not exists api_keys_user_idx
  on public.api_keys (user_id, created_at desc);

-- 3. Read access: RLS (the browser gets SELECT on some columns only) ----------------
alter table public.api_keys enable row level security;

drop policy if exists "People can view their own API keys" on public.api_keys;
create policy "People can view their own API keys"
  on public.api_keys
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- 4. App functions ----------------------------------------------------------------------

-- Makes a key. p_days null = the default (90). The plain key is returned once and never
-- stored. Only auth.uid() is used: no user id is passed in.
create or replace function public.create_api_key(p_name text, p_days integer default null)
returns table (key_id uuid, api_key text, prefix text, key_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid     uuid := private.require_uid();
  v_name    text;
  v_days    integer;
  v_count   integer;
  v_key     text;
  v_id      uuid;
  v_expires timestamptz;
begin
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    perform private.raise_error('email_not_confirmed');
  end if;

  -- A person with a verified authenticator must have entered a code this session.
  if exists (select 1 from auth.mfa_factors f
              where f.user_id = v_uid and f.status::text = 'verified')
     and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    perform private.api_key_error('mfa_required');
  end if;

  -- The person's own plan only (D1): an organization's plan never counts.
  if not coalesce(private.plan_switch(private.user_plan(v_uid), 'api.access'), false) then
    perform private.api_key_error('api_not_on_plan');
  end if;

  v_name := btrim(p_name);
  if v_name is null or char_length(v_name) not between 1 and 100 then
    perform private.api_key_error('invalid_key_name');
  end if;

  v_days := coalesce(p_days, 90);
  if v_days not in (30, 90, 365) then
    perform private.api_key_error('invalid_key_expiry');
  end if;

  -- One creator at a time per person, so two calls at once cannot both pass the caps.
  perform pg_advisory_xact_lock(hashtextextended('api_keys:user:' || v_uid::text, 0));

  select count(*)::integer into v_count
    from public.api_keys k
   where k.user_id = v_uid
     and k.revoked_at is null
     and k.expires_at > now();
  if v_count >= 10 then
    perform private.api_key_error('api_key_limit');
  end if;

  select count(*)::integer into v_count
    from public.api_keys k
   where k.user_id = v_uid
     and k.created_at > now() - interval '1 day';
  if v_count >= 20 then
    perform private.api_key_error('api_key_limit');
  end if;

  -- 'nfk_' + 64 hex characters from two random UUIDs (244 random bits).
  v_key := 'nfk_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.api_keys as k (user_id, name, key_prefix, key_hash, expires_at)
  values (v_uid, v_name, left(v_key, 12), private.hash_token(v_key), now() + make_interval(days => v_days))
  returning k.id, k.expires_at into v_id, v_expires;

  key_id         := v_id;
  api_key        := v_key;
  prefix         := left(v_key, 12);
  key_expires_at := v_expires;
  return next;
end;
$function$;

-- Revokes one of the caller's own keys. Revoking a key that is already revoked changes
-- nothing. No plan check and no MFA check: anyone may always switch a key off.
create or replace function public.revoke_api_key(p_key_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid     uuid := private.require_uid();
  v_revoked timestamptz;
begin
  select k.revoked_at into v_revoked
    from public.api_keys k
   where k.id = p_key_id
     and k.user_id = v_uid
     for update;
  if not found then
    perform private.api_key_error('not_found');
  end if;
  if v_revoked is null then
    update public.api_keys k
       set revoked_at = now()
     where k.id = p_key_id;
  end if;
end;
$function$;

-- 5. Grants ------------------------------------------------------------------------
-- New tables and functions get default privileges, so everything is revoked first.
revoke all on table public.api_keys from public, anon, authenticated, service_role;
-- Every column except key_hash.
grant select (id, user_id, name, key_prefix, created_at, expires_at, revoked_at, last_used_at)
  on table public.api_keys to authenticated;
grant select, insert, update, delete on table public.api_keys to service_role;

revoke all on function private.api_key_error(text) from public, anon, authenticated;

revoke all on function
  public.create_api_key(text, integer),
  public.revoke_api_key(uuid)
  from public, anon, authenticated;
grant execute on function
  public.create_api_key(text, integer),
  public.revoke_api_key(uuid)
  to authenticated;

-- Tell the API to pick up the new table and functions (sent on commit).
notify pgrst, 'reload schema';

commit;
