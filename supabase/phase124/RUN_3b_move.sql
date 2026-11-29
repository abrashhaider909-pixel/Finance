-- RUN 3b: Phase 124 licence move. Run by hand ONCE, AFTER RUN_1_migration.sql, verify.sql,
-- RUN_2_proof.sql and RUN_3a_preview.sql (3a must say the move would go ahead).
-- Paste all of it and click Run. ONE transaction: it either does everything or nothing.
--
-- What it does: finds the ONE person behind the ACTIVE licences (exactly as COUNTS.sql and
-- RUN_3a_preview.sql find them: the licence's user_id when that account exists, else the one
-- account whose lower(email) equals the licence email) and gives that person ONE row in
-- public.subscriptions:
--   user_id = that person, plan_id = the plan set below, status 'active',
--   current_period_start = the earliest created_at of the active licences,
--   current_period_end NULL (no end), cancel_at_period_end false,
--   provider 'manual', provider_customer_id / provider_subscription_id / provider_price_id NULL.
-- It writes what it created to private.licence_move_log (the undo list for undo_move.sql).
--
-- It STOPS WITH AN ERROR, changes nothing and guesses nothing, unless ALL of these hold:
--   * the plan below is in public.plans, is active, and a person may hold it (not 'team')
--   * there is at least one active licence, and every active licence has a person
--   * all active licences belong to exactly ONE person
--   * that person's email is confirmed, and the account is not banned or soft-deleted
--   * that person has no live subscription (trialing, active, past_due, paused)
-- Running it a second time does nothing and says so (private.licence_move_log already has
-- a row). It never changes public.licenses or public.profiles (checked before it commits).
--
-- Result: one row  people_moved | plan_id | licences_seen | result
--   first run:  1 | enterprise | 2 | moved: 1 subscription created
--   again:      0 | enterprise | 2 | already moved earlier: nothing was done
-- No email, key or id is printed. Undo: undo_move.sql.
--
-- The block between "do $move$" and "$move$;" is copied unchanged into RUN_2_proof.sql,
-- which runs it in a rolled-back test.

begin;

-- >>> THE PLAN TO GRANT. Change 'enterprise' here and only here (for example 'pro' or 'basic'). <<<
select set_config('phase124.plan', 'enterprise', true);

do $move$
declare
  v_plan      text := nullif(btrim(coalesce(current_setting('phase124.plan', true), '')), '');
  v_audience  text;
  v_active    boolean;
  v_licences  integer;
  v_nobody    integer;
  v_people    integer;
  v_person    uuid;
  v_start     timestamptz;
  v_confirmed boolean;
  v_live_ok   boolean;
  v_live      integer;
  v_sub       uuid;
  v_before    text;
  v_after     text;
begin
  perform set_config('phase124.moved_now', '0', false);

  -- 1. The plan to grant.
  if v_plan is null then
    raise exception 'PHASE 124 MOVE STOPPED: no plan is set (the set_config line at the top). Nothing was changed.';
  end if;
  select p.audience, p.is_active into v_audience, v_active
    from public.plans p
   where p.id = v_plan;
  if not found then
    raise exception 'PHASE 124 MOVE STOPPED: plan % is not in public.plans. Nothing was changed.', v_plan;
  end if;
  if v_audience not in ('personal', 'both') or not v_active then
    raise exception 'PHASE 124 MOVE STOPPED: plan % cannot be given to a person (audience %, active %). Nothing was changed.',
      v_plan, v_audience, v_active;
  end if;

  -- 2. Only once: a second run does nothing.
  lock table private.licence_move_log in exclusive mode;
  if exists (select 1 from private.licence_move_log) then
    raise notice 'PHASE 124 MOVE: already moved earlier. Nothing was done.';
    return;
  end if;

  -- 3. The person behind the active licences (the same rule as COUNTS.sql).
  with lic as (
    select nullif(lower(btrim(x.j ->> 'user_id')), '') as uid,
           coalesce(lower(btrim(x.j ->> 'email')), '') as em,
           nullif(btrim(x.j ->> 'created_at'), '')::timestamptz as created
      from (select to_jsonb(l) as j from public.licenses l) x
     where lower(btrim(coalesce(x.j ->> 'status', ''))) = 'active'
  ),
  res as (
    select lic.created,
           case when lic.uid is not null
                     and exists (select 1 from auth.users u where u.id::text = lic.uid) then lic.uid
                when (select count(*) from auth.users u
                       where lic.em <> '' and lower(btrim(coalesce(u.email, ''))) = lic.em) = 1
                  then (select u.id::text from auth.users u
                         where lic.em <> '' and lower(btrim(coalesce(u.email, ''))) = lic.em)
           end as person
      from lic
  )
  select count(*), count(*) filter (where res.person is null), count(distinct res.person),
         min(res.person)::uuid, min(res.created)
    into v_licences, v_nobody, v_people, v_person, v_start
    from res;

  if v_licences = 0 then
    raise exception 'PHASE 124 MOVE STOPPED: there is no active licence. Nothing was changed.';
  end if;
  if v_nobody > 0 then
    raise exception 'PHASE 124 MOVE STOPPED: % active licence(s) have no account (no user_id, and not exactly one account with the same email). Nothing was changed.',
      v_nobody;
  end if;
  if v_people <> 1 then
    raise exception 'PHASE 124 MOVE STOPPED: the active licences belong to % people, not exactly 1. Nothing was changed.',
      v_people;
  end if;

  select (u.email_confirmed_at is not null),
         ((u.banned_until is null or u.banned_until <= now()) and u.deleted_at is null)
    into v_confirmed, v_live_ok
    from auth.users u
   where u.id = v_person;
  if not coalesce(v_confirmed, false) then
    raise exception 'PHASE 124 MOVE STOPPED: the person''s email is not confirmed. Nothing was changed.';
  end if;
  if not coalesce(v_live_ok, false) then
    raise exception 'PHASE 124 MOVE STOPPED: the person''s account is banned or soft-deleted. Nothing was changed.';
  end if;

  select count(*) into v_live
    from public.subscriptions s
   where s.user_id = v_person
     and s.status in ('trialing', 'active', 'past_due', 'paused');
  if v_live > 0 then
    raise exception 'PHASE 124 MOVE STOPPED: the person already has a live subscription. Nothing was changed.';
  end if;

  -- 4. The move. Licences and the person's profile must be exactly the same afterwards.
  select md5(coalesce((select string_agg(to_jsonb(l)::text, ',' order by to_jsonb(l)::text) from public.licenses l), '')
             || ' | ' || coalesce((select to_jsonb(p)::text from public.profiles p where p.id = v_person), ''))
    into v_before;

  insert into public.subscriptions (user_id, organization_id, plan_id, status,
                                    current_period_start, current_period_end, cancel_at_period_end,
                                    provider, provider_customer_id, provider_subscription_id, provider_price_id)
  values (v_person, null, v_plan, 'active', v_start, null, false, 'manual', null, null, null)
  returning id into v_sub;

  insert into private.licence_move_log (subscription_id, user_id, plan_id, licences_seen)
  values (v_sub, v_person, v_plan, v_licences);

  select md5(coalesce((select string_agg(to_jsonb(l)::text, ',' order by to_jsonb(l)::text) from public.licenses l), '')
             || ' | ' || coalesce((select to_jsonb(p)::text from public.profiles p where p.id = v_person), ''))
    into v_after;
  if v_after is distinct from v_before then
    raise exception 'PHASE 124 MOVE STOPPED: public.licenses or the person''s profile changed during the move. Nothing was changed.';
  end if;

  perform set_config('phase124.moved_now', '1', false);
  raise notice 'PHASE 124 MOVE: 1 person moved to plan %, % licence(s) seen.', v_plan, v_licences;
end
$move$;

commit;

-- The summary (one row; no email, key or id).
select coalesce(nullif(current_setting('phase124.moved_now', true), ''), '0')::int as people_moved,
       (select l.plan_id from private.licence_move_log l order by l.moved_at limit 1) as plan_id,
       (select l.licences_seen from private.licence_move_log l order by l.moved_at limit 1) as licences_seen,
       case when current_setting('phase124.moved_now', true) = '1' then 'moved: 1 subscription created'
            else 'already moved earlier: nothing was done' end as result;
