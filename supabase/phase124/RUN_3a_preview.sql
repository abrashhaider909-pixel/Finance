-- RUN 3a: Phase 124 licence move PREVIEW. Run AFTER RUN_1_migration.sql, verify.sql and
-- RUN_2_proof.sql, and BEFORE RUN_3b_move.sql. Paste all of it and click Run.
-- Read-only: ONE SELECT. It writes nothing, creates nothing and changes no setting.
-- COUNTS ONLY: no email, licence key, order id or user id is printed.
--
-- It finds the person behind the ACTIVE licences exactly as COUNTS.sql and RUN_3b_move.sql
-- do (the licence's user_id when that account exists, else the ONE account whose
-- lower(email) equals the licence email), runs the same checks in the same order as
-- RUN_3b_move.sql, and says what RUN_3b would do. Licence columns are read with
-- to_jsonb(row) ->> 'column', so a missing column reads as NULL instead of failing.
--
-- THE PLAN: set it in the "settings" line just below (default 'enterprise'). Use the SAME
-- plan in the set_config line at the top of RUN_3b_move.sql.
--
-- Expected for your data (2 active licences, one person, no subscription yet):
--   1 plan to grant                         enterprise (ok: audience both, active t)
--   2 active licences                       2
--   3 active licences with no person found  0
--   4 people behind the active licences     1
--   5 that person's email confirmed         true
--   6 that person banned or soft-deleted    false
--   7 that person's live subscriptions      0
--   8 rows already in licence_move_log      0
--   9 earliest active licence created_at    set
--  10 VERDICT                               RUN_3b would move 1 person to plan enterprise (2 licences seen)

with
settings as (select 'enterprise'::text as plan_id),   -- <<< THE PLAN TO GRANT
plan_chk as (
  select s.plan_id,
         p.id is not null as known,
         p.audience,
         p.is_active
    from settings s
    left join public.plans p on p.id = nullif(btrim(s.plan_id), '')
),
lic as (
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
),
agg as (
  select count(*) as licences,
         count(*) filter (where res.person is null) as nobody,
         count(distinct res.person) as people,
         case when count(distinct res.person) = 1 then min(res.person) end as person,
         min(res.created) as start
    from res
),
who as (
  select (u.email_confirmed_at is not null) as confirmed,
         not ((u.banned_until is null or u.banned_until <= now()) and u.deleted_at is null) as blocked,
         (select count(*) from public.subscriptions s
           where s.user_id = u.id and s.status in ('trialing', 'active', 'past_due', 'paused')) as live
    from agg join auth.users u on u.id::text = agg.person
),
-- The log table is read only if it exists (RUN_1 made it).
logn as (
  select case when to_regclass('private.licence_move_log') is null then null::bigint
              else (xpath('/row/c/text()',
                          query_to_xml('select count(*) as c from private.licence_move_log', false, true, '')))[1]::text::bigint
         end as n
),
verdict as (
  select case
           when nullif(btrim(pc.plan_id), '') is null then 'RUN_3b would STOP: no plan is set'
           when not pc.known then format('RUN_3b would STOP: plan %s is not in public.plans', pc.plan_id)
           when pc.audience not in ('personal', 'both') or not pc.is_active
             then format('RUN_3b would STOP: plan %s cannot be given to a person', pc.plan_id)
           when logn.n is null then 'RUN_3b would STOP: private.licence_move_log is missing (run RUN_1_migration.sql)'
           when logn.n > 0 then 'RUN_3b would do nothing: already moved earlier'
           when agg.licences = 0 then 'RUN_3b would STOP: there is no active licence'
           when agg.nobody > 0 then format('RUN_3b would STOP: %s active licence(s) have no account', agg.nobody)
           when agg.people <> 1 then format('RUN_3b would STOP: the active licences belong to %s people', agg.people)
           when not coalesce((select who.confirmed from who), false) then 'RUN_3b would STOP: the person''s email is not confirmed'
           when coalesce((select who.blocked from who), true) then 'RUN_3b would STOP: the person''s account is banned or soft-deleted'
           when coalesce((select who.live from who), 0) > 0 then 'RUN_3b would STOP: the person already has a live subscription'
           else format('RUN_3b would move 1 person to plan %s (%s licences seen)', pc.plan_id, agg.licences)
         end as v
    from plan_chk pc, agg, logn
)
select v.n, v.check_name, v.value
  from (
    select 1 as n, 'plan to grant' as check_name,
           (select case when nullif(btrim(pc.plan_id), '') is null then '(not set)'
                        when not pc.known then pc.plan_id || ' (STOP: not in public.plans)'
                        when pc.audience not in ('personal', 'both') or not pc.is_active
                          then format('%s (STOP: audience %s, active %s)', pc.plan_id, pc.audience, pc.is_active)
                        else format('%s (ok: audience %s, active %s)', pc.plan_id, pc.audience, pc.is_active) end
              from plan_chk pc) as value
    union all
    select 2, 'active licences', (select agg.licences::text from agg)
    union all
    select 3, 'active licences with no person found', (select agg.nobody::text from agg)
    union all
    select 4, 'people behind the active licences', (select agg.people::text from agg)
    union all
    select 5, 'that person''s email confirmed', coalesce((select who.confirmed::text from who), 'n/a (not exactly one person)')
    union all
    select 6, 'that person banned or soft-deleted', coalesce((select who.blocked::text from who), 'n/a (not exactly one person)')
    union all
    select 7, 'that person''s live subscriptions', coalesce((select who.live::text from who), 'n/a (not exactly one person)')
    union all
    select 8, 'rows already in private.licence_move_log', coalesce((select logn.n::text from logn), 'missing')
    union all
    select 9, 'earliest active licence created_at (becomes current_period_start)',
           (select case when agg.start is null then 'not set (current_period_start will be NULL)' else 'set' end from agg)
    union all
    select 10, 'VERDICT', (select verdict.v from verdict)
  ) as v
 order by v.n;
