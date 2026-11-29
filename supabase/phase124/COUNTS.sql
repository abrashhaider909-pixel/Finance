-- Phase 124 counts: the live licences, before anything is built. Paste all of it into the
-- Supabase SQL editor and click Run, then save the output.
-- Read-only: ONE SELECT. It writes nothing, creates nothing (no table, view or function)
-- and changes no setting. Output: n, check_name, value.
--
-- COUNTS AND COLUMN NAMES ONLY. No email, licence key, token, order id, customer id or
-- user id is ever printed. Account and licence ids are compared inside the queries only.
--
-- Why it is built this way:
--   * The live public.licenses table does NOT have every column the old migrations add, so
--     every licence and profile column is read as to_jsonb(row) ->> 'column': a missing
--     column reads as NULL instead of failing. When a row depends on a column that is not
--     there, its value ends with "[column missing: ...]", so a NULL count is not mistaken
--     for a real one. Row 1 lists the columns that really exist.
--   * Each count is a query in text, run through query_to_xml only when every table it
--     needs exists (to_regclass). A missing table gives "missing (schema.table)" instead
--     of an error.
--   * "ACTIVE" means status = 'active', exactly what the live check
--     (frontend/api/license/_license_check.py) accepts. Other statuses, for example
--     'claimed', show in row 3 but are not active.
--   * "The person" behind an active licence = its user_id when that account exists, else
--     the ONE account whose lower(email) equals the licence email, else nobody.
--
-- Rows (the numbers follow section 3 of the Phase 124 audit, questions 1-13):
--   1      columns that exist (names only)                         question 1
--   2-4    licence rows; by status:plan; ACTIVE count              question 2
--   5      ACTIVE: user_id set / NULL                              question 3
--   6-7    ACTIVE: account match by email; confirmed emails        question 4
--   8-10   user_id: account exists; emails agree; mismatch         question 5
--   11     distinct people behind the ACTIVE licences              question 6
--   12-13  which columns are filled (ACTIVE, then all)             question 7
--   14     tier and plan disagree                                  question 8
--   15     ACTIVE older than 31 days, by plan                      question 9
--   16-18  public.subscriptions, live rows of these people,
--          public.plan_provider_prices (expect 0, 0, 0)            question 10
--   19-20  profiles paid without a licence, and the reverse        question 11
--   21-22  organization membership of these people, by role        question 12
--   23     public.noorfinance_licenses by status                   question 13
--   24-25  the key hard-coded in migration 20261010110000: is it on an ACTIVE licence
--          (true / false), and on any licence (count by status). Compared by md5 of the
--          two strings in that file (its lines 11 and 12), so the key is not copied here.

with
-- The licence base used by most rows. Prefixed to a query only when uses_lic is true.
lic_prefix(t) as (
  values ($p$with lic as (
  select x.j,
         coalesce(nullif(lower(btrim(x.j ->> 'status')), ''), '(none)') as status,
         nullif(lower(btrim(x.j ->> 'tier')), '') as tier_v,
         nullif(lower(btrim(x.j ->> 'plan')), '') as plan_v,
         coalesce(nullif(lower(btrim(x.j ->> 'tier')), ''), nullif(lower(btrim(x.j ->> 'plan')), ''), '(none)') as lplan,
         nullif(lower(btrim(x.j ->> 'user_id')), '') as uid,
         coalesce(lower(btrim(x.j ->> 'email')), '') as em
    from (select to_jsonb(l) as j from public.licenses l) x
),
lic_u as (
  select lic.*,
         (lic.uid is not null and exists (select 1 from auth.users u where u.id::text = lic.uid)) as uid_exists,
         (select count(*) from auth.users u
           where lic.em <> '' and lower(btrim(coalesce(u.email, ''))) = lic.em) as em_n,
         (select min(u.id::text) from auth.users u
           where lic.em <> '' and lower(btrim(coalesce(u.email, ''))) = lic.em) as em_uid
    from lic
),
act as (
  select lic_u.*,
         case when lic_u.uid_exists then lic_u.uid
              when lic_u.em_n = 1 then lic_u.em_uid end as person
    from lic_u
   where lic_u.status = 'active'
)
$p$)
),
-- n, label, tables it needs, uses the licence base?, columns whose absence must be shown
-- ('table.column', schema public), the query (returns one row with one text column c).
dq(n, label, tbls, uses_lic, cols, q) as (
  values
    (2, 'licences: rows (any status)',
     '{}'::text[], true, '{}'::text[],
     $q$select count(*)::text as c from lic$q$),

    (3, 'licences by status:plan (plan = tier, else plan)',
     '{}'::text[], true, array['licenses.status', 'licenses.tier', 'licenses.plan'],
     $q$select coalesce(string_agg(x.k || '=' || x.n, ', ' order by x.k collate "C"), '(none)') as c
          from (select lic.status || ':' || lic.lplan as k, count(*)::text as n
                  from lic group by 1) x$q$),

    (4, 'ACTIVE licences (status = active)',
     '{}'::text[], true, array['licenses.status'],
     $q$select count(*)::text as c from act$q$),

    (5, 'ACTIVE licences: user_id set / user_id NULL',
     '{}'::text[], true, array['licenses.status', 'licenses.user_id'],
     $q$select format('%s set / %s NULL',
                      count(*) filter (where act.uid is not null),
                      count(*) filter (where act.uid is null)) as c
          from act$q$),

    (6, 'ACTIVE licences by lower(email) match in auth.users: exactly 1 / none / more than 1 / licence email blank',
     '{}'::text[], true, array['licenses.status', 'licenses.email'],
     $q$select format('%s exactly 1 / %s none / %s more than 1 / %s blank',
                      count(*) filter (where act.em <> '' and act.em_n = 1),
                      count(*) filter (where act.em <> '' and act.em_n = 0),
                      count(*) filter (where act.em <> '' and act.em_n > 1),
                      count(*) filter (where act.em = '')) as c
          from act$q$),

    (7, 'ACTIVE licences matching exactly 1 account: that account''s email confirmed / not confirmed',
     '{}'::text[], true, array['licenses.status', 'licenses.email'],
     $q$select format('%s confirmed / %s not confirmed',
                      count(*) filter (where to_jsonb(u) ->> 'email_confirmed_at' is not null),
                      count(*) filter (where to_jsonb(u) ->> 'email_confirmed_at' is null)) as c
          from act join auth.users u on u.id::text = act.em_uid
         where act.em_n = 1$q$),

    (8, 'licences with user_id set: account exists / account missing (all | ACTIVE)',
     '{}'::text[], true, array['licenses.status', 'licenses.user_id'],
     $q$select format('all: %s exist, %s missing | active: %s exist, %s missing',
                      count(*) filter (where lic_u.uid is not null and lic_u.uid_exists),
                      count(*) filter (where lic_u.uid is not null and not lic_u.uid_exists),
                      count(*) filter (where lic_u.status = 'active' and lic_u.uid is not null and lic_u.uid_exists),
                      count(*) filter (where lic_u.status = 'active' and lic_u.uid is not null and not lic_u.uid_exists)) as c
          from lic_u$q$),

    (9, 'ACTIVE licences whose user_id account exists: licence email same as account email / differs / licence email blank',
     '{}'::text[], true, array['licenses.status', 'licenses.user_id', 'licenses.email'],
     $q$select format('%s same / %s differ / %s blank',
                      count(*) filter (where act.em <> '' and lower(btrim(coalesce(u.email, ''))) = act.em),
                      count(*) filter (where act.em <> '' and lower(btrim(coalesce(u.email, ''))) <> act.em),
                      count(*) filter (where act.em = '')) as c
          from act join auth.users u on u.id::text = act.uid
         where act.uid_exists$q$),

    (10, 'ACTIVE licences: user_id is one account, the email matches a DIFFERENT single account (count)',
     '{}'::text[], true, array['licenses.status', 'licenses.user_id', 'licenses.email'],
     $q$select count(*)::text as c
          from act
         where act.uid_exists and act.em_n = 1 and act.em_uid <> act.uid$q$),

    (11, 'people behind the ACTIVE licences: distinct people / licences with no person found (distinct emails among them) / people with more than 1 ACTIVE licence',
     '{}'::text[], true, array['licenses.status', 'licenses.user_id', 'licenses.email'],
     $q$select format('%s people / %s licences with no person (%s distinct emails) / %s people with more than 1',
                      (select count(distinct act.person) from act),
                      (select count(*) from act where act.person is null),
                      (select count(distinct act.em) from act where act.person is null and act.em <> ''),
                      (select count(*) from (select act.person from act where act.person is not null
                                              group by act.person having count(*) > 1) y)) as c$q$),

    (12, 'ACTIVE licences: rows where each column is set (missing = column not in the table)',
     '{}'::text[], true, array['licenses.status'],
     $q$select string_agg(cn.col || '=' ||
                case when exists (select 1 from information_schema.columns ic
                                   where ic.table_schema = 'public' and ic.table_name = 'licenses'
                                     and ic.column_name = cn.col)
                     then (select count(*) from act where nullif(btrim(act.j ->> cn.col), '') is not null)::text
                     else 'missing' end,
                ', ' order by cn.ord) as c
          from unnest(array['lemon_order_id', 'license_key', 'subscription_id', 'lemon_customer_id',
                            'variant_id', 'activated_at', 'user_id', 'email', 'tier', 'plan',
                            'created_at', 'claimed_by_email']) with ordinality as cn(col, ord)$q$),

    (13, 'all licences: rows where each column is set (missing = column not in the table)',
     '{}'::text[], true, '{}'::text[],
     $q$select string_agg(cn.col || '=' ||
                case when exists (select 1 from information_schema.columns ic
                                   where ic.table_schema = 'public' and ic.table_name = 'licenses'
                                     and ic.column_name = cn.col)
                     then (select count(*) from lic where nullif(btrim(lic.j ->> cn.col), '') is not null)::text
                     else 'missing' end,
                ', ' order by cn.ord) as c
          from unnest(array['lemon_order_id', 'license_key', 'subscription_id', 'lemon_customer_id',
                            'variant_id', 'activated_at', 'user_id', 'email', 'tier', 'plan',
                            'status', 'created_at', 'claimed_by_email']) with ordinality as cn(col, ord)$q$),

    (14, 'licences: tier and plan both set and disagree (all | ACTIVE)',
     '{}'::text[], true, array['licenses.tier', 'licenses.plan'],
     $q$select format('all: %s | active: %s',
                      count(*) filter (where lic.tier_v is not null and lic.plan_v is not null and lic.tier_v <> lic.plan_v),
                      count(*) filter (where lic.status = 'active' and lic.tier_v is not null
                                         and lic.plan_v is not null and lic.tier_v <> lic.plan_v)) as c
          from lic$q$),

    (15, 'ACTIVE licences by plan: created more than 31 days ago / within 31 days / no created_at',
     '{}'::text[], true, array['licenses.status', 'licenses.created_at'],
     $q$select coalesce(string_agg(format('%s: %s older, %s newer, %s no date', x.lplan, x.o, x.nw, x.nd),
                                   ' | ' order by x.lplan collate "C"), '(none)') as c
          from (select act.lplan,
                       count(*) filter (where nullif(btrim(act.j ->> 'created_at'), '')::timestamptz
                                              < now() - interval '31 days') as o,
                       count(*) filter (where nullif(btrim(act.j ->> 'created_at'), '')::timestamptz
                                              >= now() - interval '31 days') as nw,
                       count(*) filter (where nullif(btrim(act.j ->> 'created_at'), '') is null) as nd
                  from act group by act.lplan) x$q$),

    (16, 'public.subscriptions: rows (by status:plan_id:provider) -- expect 0',
     array['public.subscriptions'], false, '{}'::text[],
     $q$select format('%s rows (%s)',
                      (select count(*) from public.subscriptions),
                      coalesce((select string_agg(x.k || '=' || x.n, ', ' order by x.k collate "C")
                                  from (select s.status || ':' || s.plan_id || ':' || s.provider as k,
                                               count(*)::text as n
                                          from public.subscriptions s group by 1) x), 'none')) as c$q$),

    (17, 'public.subscriptions: LIVE rows held by the people behind the ACTIVE licences -- expect 0',
     array['public.subscriptions'], true, array['licenses.status'],
     $q$select count(*)::text as c
          from public.subscriptions s
         where s.status in ('trialing', 'active', 'past_due', 'paused')
           and s.user_id::text in (select act.person from act where act.person is not null)$q$),

    (18, 'public.plan_provider_prices: rows -- expect 0',
     array['public.plan_provider_prices'], false, '{}'::text[],
     $q$select count(*)::text as c from public.plan_provider_prices$q$),

    (19, 'profiles with a paid plan, tier or is_pro but NO active licence (matched by user_id or email)',
     array['public.profiles'], true,
     array['licenses.status', 'profiles.plan', 'profiles.tier', 'profiles.is_pro', 'profiles.email'],
     $q$select count(*)::text as c
          from (select to_jsonb(p) as j from public.profiles p) pr
         where (lower(btrim(coalesce(pr.j ->> 'plan', ''))) in ('basic', 'pro', 'enterprise')
                or lower(btrim(coalesce(pr.j ->> 'tier', ''))) in ('basic', 'pro', 'enterprise')
                or pr.j ->> 'is_pro' = 'true')
           and not exists (select 1 from act
                            where act.uid = lower(pr.j ->> 'id')
                               or (act.em <> '' and act.em = lower(btrim(coalesce(pr.j ->> 'email', '')))))$q$),

    (20, 'profiles that HAVE an active licence (by user_id or email) but show free (plan and tier free or blank, is_pro not true)',
     array['public.profiles'], true,
     array['licenses.status', 'profiles.plan', 'profiles.tier', 'profiles.is_pro', 'profiles.email'],
     $q$select count(*)::text as c
          from (select to_jsonb(p) as j from public.profiles p) pr
         where coalesce(nullif(lower(btrim(pr.j ->> 'plan')), ''), 'free') = 'free'
           and coalesce(nullif(lower(btrim(pr.j ->> 'tier')), ''), 'free') = 'free'
           and coalesce(pr.j ->> 'is_pro', 'false') <> 'true'
           and exists (select 1 from act
                        where act.uid = lower(pr.j ->> 'id')
                           or (act.em <> '' and act.em = lower(btrim(coalesce(pr.j ->> 'email', '')))))$q$),

    (21, 'people behind the ACTIVE licences: in at least 1 organization / in none',
     array['public.memberships'], true, array['licenses.status'],
     $q$select format('%s in an organization / %s in none',
                      count(*) filter (where exists (select 1 from public.memberships m where m.user_id::text = x.person)),
                      count(*) filter (where not exists (select 1 from public.memberships m where m.user_id::text = x.person))) as c
          from (select distinct act.person from act where act.person is not null) x$q$),

    (22, 'memberships of those people, by role (count per role)',
     array['public.memberships'], true, array['licenses.status'],
     $q$select coalesce(string_agg(x.k || '=' || x.n, ', ' order by x.k collate "C"), '(none)') as c
          from (select coalesce(nullif(lower(btrim(m.role::text)), ''), '(none)') as k, count(*)::text as n
                  from public.memberships m
                 where m.user_id::text in (select act.person from act where act.person is not null)
                 group by 1) x$q$),

    (23, 'public.noorfinance_licenses (old table): rows by status',
     array['public.noorfinance_licenses'], false, array['noorfinance_licenses.status'],
     $q$select coalesce(string_agg(x.k || '=' || x.n, ', ' order by x.k collate "C"), '(no rows)') as c
          from (select coalesce(nullif(lower(btrim(to_jsonb(nl) ->> 'status')), ''), '(none)') as k,
                       count(*)::text as n
                  from public.noorfinance_licenses nl group by 1) x$q$),

    (24, 'an ACTIVE licence has the key hard-coded in migration 20261010110000 (md5 match)',
     '{}'::text[], true, array['licenses.status', 'licenses.license_key'],
     $q$select (exists (select 1 from act
                         where md5(upper(btrim(coalesce(act.j ->> 'license_key', ''))))
                               in ('442da33dfaaabc85ac42dd7f2540e57e', '145a725770f5d6bf4f4f300ffa135c0a')))::text as c$q$),

    (25, 'licences of ANY status with that hard-coded key (count by status)',
     '{}'::text[], true, array['licenses.status', 'licenses.license_key'],
     $q$select coalesce(string_agg(x.k || '=' || x.n, ', ' order by x.k collate "C"), 'none') as c
          from (select lic.status as k, count(*)::text as n
                  from lic
                 where md5(upper(btrim(coalesce(lic.j ->> 'license_key', ''))))
                       in ('442da33dfaaabc85ac42dd7f2540e57e', '145a725770f5d6bf4f4f300ffa135c0a')
                 group by 1) x$q$)
),
cols as (
  select c.table_name::text as tbl, c.column_name::text as col, c.ordinal_position::int as pos
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name in ('licenses', 'profiles', 'noorfinance_licenses', 'subscriptions',
                          'plan_provider_prices', 'memberships')
),
run as (
  select dq.n, dq.label,
         case when mt.what is not null then mt.what
              else coalesce((xpath('/row/c/text()',
                                   query_to_xml(case when dq.uses_lic then lp.t else '' end || dq.q,
                                                false, true, '')))[1]::text, '(null)')
                   || coalesce(' [column missing: ' || mc.what || ']', '')
         end as value
    from dq
    cross join lic_prefix lp
    -- Tables this row needs (the licence base needs public.licenses and auth.users).
    cross join lateral (
      select 'missing (' || string_agg(distinct t.name, ', ') || ')' as what
        from unnest(dq.tbls || case when dq.uses_lic then array['public.licenses', 'auth.users']
                                    else '{}'::text[] end) as t(name)
       where to_regclass(t.name) is null
    ) mt
    -- Columns whose absence would make a count read as NULL.
    cross join lateral (
      select string_agg(k.item, ', ' order by k.ord) as what
        from unnest(dq.cols) with ordinality as k(item, ord)
       where not exists (select 1 from cols
                          where cols.tbl = split_part(k.item, '.', 1)
                            and cols.col = split_part(k.item, '.', 2))
    ) mc
)
select v.n, v.check_name, v.value
  from (
    select 1 as n,
           'columns that exist (licenses | profiles | noorfinance_licenses | subscriptions | plan_provider_prices | memberships)' as check_name,
           (select string_agg(t.tbl || ': ' ||
                              coalesce((select string_agg(cols.col, ',' order by cols.pos)
                                          from cols where cols.tbl = t.tbl), 'missing'),
                              ' | ' order by t.ord)
              from (values ('licenses', 1), ('profiles', 2), ('noorfinance_licenses', 3),
                           ('subscriptions', 4), ('plan_provider_prices', 5), ('memberships', 6)) as t(tbl, ord)) as value
    union all
    select run.n, run.label, run.value from run
  ) as v
 order by v.n;
