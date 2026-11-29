-- RUN 1: Phase 123 API key check migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261129170000_phase123_api_key_check.sql (unchanged below).
-- It adds 1 function (public.check_api_key, service_role only); it changes nothing that exists.

-- Phase 123: the backend checks API keys (database part). One new function that only the
-- backend (service_role) may call. It takes the sha256 of a key, never the key itself:
-- the backend hashes the key, so the plain key never reaches the database or its logs.
-- Safe to run twice. Undo: supabase/phase123/undo.sql (run it BEFORE any Phase 122, 121,
-- 120 or 119 undo). Checks: supabase/phase123/verify.sql (read-only).
-- Proof: supabase/phase123/RUN_2_proof.sql
--
-- NEW (additive only; no existing table, column, function, trigger, policy or grant
-- is changed):
--   * public.check_api_key(p_key_hash text)   (D1)
--       p_key_hash = sha256 of the whole key 'nfk_' + 64 hex, written as 64 lower-case hex
--       characters (the same as encode(private.hash_token(key), 'hex')).
--       Always returns exactly ONE row: (status, key_id, user_id, plan_id, key_expires_at).
--         status 'invalid'  the hash is not 64 lower-case hex, OR no key has this hash, OR
--                           the key is revoked, OR expired, OR its owner is banned
--                           (auth.users.banned_until in the future) or soft-deleted
--                           (auth.users.deleted_at set). All of these take the SAME path
--                           (one query) and return the same row: no hint whether a key
--                           exists. The other 4 columns are null.
--         status 'no_plan'  a live key whose owner's OWN plan has no api.access right now
--                           (private.plan_switch(private.user_plan(uid), 'api.access')).
--                           The other 4 columns are null.
--         status 'ok'       the key works: key_id, user_id, plan_id and key_expires_at are set.
--       Only on 'ok': last_used_at is set to now(), but only if it is empty or older than
--       1 minute (D10 of Phase 122), so a busy key writes at most once a minute, also
--       when several backend processes run.
--       SECURITY DEFINER, search_path '', owner postgres, VOLATILE (it writes).
--       Checked on EVERY call: nothing is cached anywhere, so a revoke, an expiry, a ban
--       or a lost plan takes effect on the very next request.
--
-- Who may do what:
--   anon, authenticated, PUBLIC   may NOT execute public.check_api_key (revoked explicitly).
--   service_role                  EXECUTE on public.check_api_key, nothing else new.
--   The anon list stays exactly: handle_new_user, handle_user_email_change,
--   open_share_link(text), profiles_set_updated_at, rls_auto_enable.
--   Schema private stays unexposed; no grant on public.api_keys changes.
--
-- NOT changed (and checked by verify.sql): every function of Phases 108-122 (including
-- create_api_key, revoke_api_key, private.hash_token, private.user_plan,
-- private.plan_switch), every table, policy and grant, the triggers on auth.users,
-- licences, the webhook and all app code.

begin;

-- 0. What this file needs must be in place ---------------------------------------------
do $phase123$
begin
  if to_regclass('public.api_keys') is null
     or to_regprocedure('public.create_api_key(text,integer)') is null
     or to_regprocedure('private.user_plan(uuid,timestamptz)') is null
     or to_regprocedure('private.plan_switch(text,text)') is null
     or to_regclass('auth.users') is null then
    raise exception 'Phase 123: run the Phase 114-122 migrations first (a function or table it needs is missing).';
  end if;
  if (select count(*) from information_schema.columns c
       where c.table_schema = 'auth' and c.table_name = 'users'
         and c.column_name in ('banned_until', 'deleted_at')) <> 2 then
    raise exception 'Phase 123: auth.users has no banned_until / deleted_at column. Nothing was changed.';
  end if;
end
$phase123$;

-- 1. The check ----------------------------------------------------------------------------
create or replace function public.check_api_key(p_key_hash text)
returns table (status text, key_id uuid, user_id uuid, plan_id text, key_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id      uuid;
  v_user    uuid;
  v_expires timestamptz;
  v_plan    text;
begin
  status := 'invalid';

  -- The backend sends sha256(key) as 64 lower-case hex characters, never the key.
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    return next;
    return;
  end if;

  -- Unknown, revoked, expired, banned and soft-deleted all fail this one query the same way.
  select k.id, k.user_id, k.expires_at
    into v_id, v_user, v_expires
    from public.api_keys k
    join auth.users u on u.id = k.user_id
   where k.key_hash = decode(p_key_hash, 'hex')
     and k.revoked_at is null
     and k.expires_at > now()
     and (u.banned_until is null or u.banned_until <= now())
     and u.deleted_at is null;
  if not found then
    return next;
    return;
  end if;

  -- The person's own plan, checked on every call (an organization's plan never counts).
  v_plan := private.user_plan(v_user);
  if not coalesce(private.plan_switch(v_plan, 'api.access'), false) then
    status := 'no_plan';
    return next;
    return;
  end if;

  -- At most one write a minute per key.
  update public.api_keys k
     set last_used_at = now()
   where k.id = v_id
     and (k.last_used_at is null or k.last_used_at < now() - interval '1 minute');

  status         := 'ok';
  key_id         := v_id;
  user_id        := v_user;
  plan_id        := v_plan;
  key_expires_at := v_expires;
  return next;
end;
$function$;

-- 2. Grants ------------------------------------------------------------------------
-- New functions get default privileges (PUBLIC, and on Supabase anon / authenticated),
-- so everything is revoked first. Only the backend's service_role may call it.
revoke all on function public.check_api_key(text) from public, anon, authenticated, service_role;
grant execute on function public.check_api_key(text) to service_role;

-- Tell the API to pick up the new function (sent on commit).
notify pgrst, 'reload schema';

commit;
