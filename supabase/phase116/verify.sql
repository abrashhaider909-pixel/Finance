-- Phase 116 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- Row 0 is the summary: expect "55 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "function private.org_seat_limit(...) does not exist" or
-- "column seat_limit does not exist", RUN_1 has not run.
-- The behaviour tests (seat counting, who may read or write) come in RUN_2_proof.sql.
-- Note: row "organizations with a seat_limit set" expects 0 right after RUN_1
-- (decision D1: no limit for anyone). It will show more once limits are set on purpose.

with
fn(sig, want_definer, want_volatility, want_auth) as (
  values
    -- Phase 116: new or replaced.
    ('private.org_seat_limit(uuid)',                 false, 'stable',    false),
    ('private.org_seat_counts(uuid,text)',           false, 'stable',    false),
    ('public.get_org_seats(uuid)',                   true,  'stable',    true),
    ('public.create_invitation(uuid,text,text)',     true,  'volatile',  true),
    ('public.accept_invitation(text)',               true,  'volatile',  true),
    -- Phase 115: must be unchanged.
    ('private.role_permissions()',                   false, 'immutable', false),
    ('private.role_can(text,text)',                  false, 'immutable', false),
    ('private.org_can(uuid,text)',                   true,  'stable',    true),  -- authenticated since Phase 117
    ('public.transfer_ownership(uuid,uuid)',         true,  'volatile',  true),
    ('public.change_member_role(uuid,uuid,text)',    true,  'volatile',  true),
    -- Phase 114: must be unchanged.
    ('public.create_organization(text)',             true,  'volatile',  true),
    ('public.rename_organization(uuid,text)',        true,  'volatile',  true),
    ('public.delete_organization(uuid)',             true,  'volatile',  true),
    ('public.revoke_invitation(uuid)',               true,  'volatile',  true),
    ('public.preview_invitation(text)',              true,  'stable',    true),
    ('public.remove_member(uuid,uuid)',              true,  'volatile',  true),
    ('public.leave_organization(uuid)',              true,  'volatile',  true),
    ('public.list_org_members(uuid)',                true,  'stable',    true),
    ('private.my_org_ids()',                         true,  'stable',    true),
    ('private.org_role(uuid)',                       true,  'stable',    true),
    ('private.memberships_keep_an_owner()',          true,  'volatile',  false),
    ('private.raise_error(text)',                    false, 'volatile',  false),
    ('private.require_uid()',                        false, 'stable',    false),
    ('private.hash_token(text)',                     false, 'immutable', false),
    ('private.lock_org(uuid,uuid)',                  false, 'volatile',  false),
    ('private.organizations_set_updated_at()',       false, 'volatile',  false)
),
fc as (
  select fn.*, to_regprocedure(fn.sig) as oid from fn
),
src as (
  select
    (select pp.prosrc from pg_proc pp where pp.oid = to_regprocedure('public.create_invitation(uuid,text,text)')) as src_create,
    (select pp.prosrc from pg_proc pp where pp.oid = to_regprocedure('public.accept_invitation(text)'))           as src_accept,
    (select pp.prosrc from pg_proc pp where pp.oid = to_regprocedure('public.get_org_seats(uuid)'))               as src_seats,
    (select pp.prosrc from pg_proc pp where pp.oid = to_regprocedure('private.org_seat_counts(uuid,text)'))       as src_counts
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
t(name) as (
  values ('organizations'), ('memberships'), ('invitations')
),
tc as (
  select t.name, to_regclass('public.' || t.name) as oid from t
),
checks(sec, item, expected, actual) as (
  -- 1. Every function: definer, volatility, search_path = '', anon never,
  --    PUBLIC never, authenticated only where expected.
  select 1, ('function ' || fc.sig)::text,
         format('definer=%s %s search_path=search_path="" anon=false public=false authenticated=%s',
                fc.want_definer::text, fc.want_volatility, fc.want_auth::text)::text,
         case when fc.oid is null then 'missing'
              else format('definer=%s %s search_path=%s anon=%s public=%s authenticated=%s',
                          pp.prosecdef::text,
                          case pp.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                          coalesce(array_to_string(pp.proconfig, ','), 'unset'),
                          has_function_privilege('anon', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('public', fc.oid, 'EXECUTE')::text,
                          has_function_privilege('authenticated', fc.oid, 'EXECUTE')::text)
         end
    from fc left join pg_proc pp on pp.oid = fc.oid

  union all
  -- 2. The seat checks come LAST: after every Phase 114 check, before any write.
  select 2, 'create_invitation: seat check after invite_limit and before the first write', 'true',
         coalesce((select (position('raise_error(''invite_limit'')' in s.src_create) > 0
                       and position('private.org_seat_limit(p_org)' in s.src_create)
                           > position('raise_error(''invite_limit'')' in s.src_create)
                       and position('raise_error(''seat_limit'')' in s.src_create)
                           > position('private.org_seat_limit(p_org)' in s.src_create)
                       and position('update public.invitations i' in s.src_create)
                           > position('raise_error(''seat_limit'')' in s.src_create))::text
                     from src s), 'missing')

  union all
  select 2, 'create_invitation: all 5 Phase 114 error keys still raised', '5',
         coalesce((select count(*)::text
                     from src s,
                          unnest(array['not_allowed', 'invalid_role', 'invalid_email',
                                       'already_member', 'invite_limit']) as k(key_name)
                    where position('raise_error(''' || k.key_name || ''')' in s.src_create) > 0), 'missing')

  union all
  select 2, 'create_invitation: still locks the organization first and skips the replaced email', 'true',
         coalesce((select (position('private.lock_org(p_org, v_uid)' in s.src_create) > 0
                       and position('private.lock_org(p_org, v_uid)' in s.src_create)
                           < position('private.org_seat_limit(p_org)' in s.src_create)
                       and position('private.org_seat_counts(p_org, v_email)' in s.src_create) > 0)::text
                     from src s), 'missing')

  union all
  select 2, 'accept_invitation: seat check after already_member and before the insert', 'true',
         coalesce((select (position('raise_error(''already_member'')' in s.src_accept) > 0
                       and position('private.org_seat_limit(v_org)' in s.src_accept)
                           > position('raise_error(''already_member'')' in s.src_accept)
                       and position('raise_error(''seat_limit'')' in s.src_accept)
                           > position('private.org_seat_limit(v_org)' in s.src_accept)
                       and position('insert into public.memberships' in s.src_accept)
                           > position('raise_error(''seat_limit'')' in s.src_accept))::text
                     from src s), 'missing')

  union all
  select 2, 'accept_invitation: all 7 Phase 114 error keys still raised', '7',
         coalesce((select count(*)::text
                     from src s,
                          unnest(array['invite_invalid', 'invite_wrong_email', 'invite_revoked',
                                       'invite_used', 'invite_expired', 'email_not_confirmed',
                                       'already_member']) as k(key_name)
                    where position('raise_error(''' || k.key_name || ''')' in s.src_accept) > 0), 'missing')

  union all
  select 2, 'accept_invitation: still locks the organization row before the seat check', 'true',
         coalesce((select (position('o.id = v_org for update' in s.src_accept) > 0
                       and position('o.id = v_org for update' in s.src_accept)
                           < position('private.org_seat_limit(v_org)' in s.src_accept))::text
                     from src s), 'missing')

  union all
  select 2, 'get_org_seats: members only (not_found otherwise)', 'true',
         coalesce((select (position('raise_error(''not_found'')' in s.src_seats) > 0
                       and position('m.user_id = v_uid' in s.src_seats) > 0)::text
                     from src s), 'missing')

  union all
  select 2, 'org_seat_counts: open = not accepted, not cancelled, not expired', 'true',
         coalesce((select (position('i.accepted_at is null' in s.src_counts) > 0
                       and position('i.revoked_at is null' in s.src_counts) > 0
                       and position('i.expires_at > now()' in s.src_counts) > 0)::text
                     from src s), 'missing')

  union all
  -- 3. The column.
  select 3, 'organizations.seat_limit', 'integer nullable=true default=none',
         coalesce((select format('%s nullable=%s default=%s',
                                 format_type(pa.atttypid, pa.atttypmod),
                                 (not pa.attnotnull)::text,
                                 coalesce(pg_get_expr(ad.adbin, ad.adrelid), 'none'))
                     from pg_attribute pa
                     left join pg_attrdef ad on ad.adrelid = pa.attrelid and ad.adnum = pa.attnum
                    where pa.attrelid = to_regclass('public.organizations')
                      and pa.attname = 'seat_limit' and not pa.attisdropped), 'missing')

  union all
  select 3, 'check constraint organizations_seat_limit_check (1 to 1000)', 'present',
         coalesce((select 'present' from pg_constraint pc
                    where pc.conrelid = to_regclass('public.organizations')
                      and pc.conname = 'organizations_seat_limit_check'
                      and pc.contype = 'c'), 'missing')

  union all
  select 3, 'organizations with a seat_limit set (D1: none right after RUN_1)', '0',
         (select count(*)::text from public.organizations o where o.seat_limit is not null)

  union all
  -- 4. Nobody writes the column from the browser; members may read it.
  select 4, 'authenticated on organizations.seat_limit', 'select=true insert=false update=false',
         format('select=%s insert=%s update=%s',
                has_column_privilege('authenticated', 'public.organizations', 'seat_limit', 'SELECT')::text,
                has_column_privilege('authenticated', 'public.organizations', 'seat_limit', 'INSERT')::text,
                has_column_privilege('authenticated', 'public.organizations', 'seat_limit', 'UPDATE')::text)

  union all
  select 4, 'anon on organizations.seat_limit', 'select=false insert=false update=false',
         format('select=%s insert=%s update=%s',
                has_column_privilege('anon', 'public.organizations', 'seat_limit', 'SELECT')::text,
                has_column_privilege('anon', 'public.organizations', 'seat_limit', 'INSERT')::text,
                has_column_privilege('anon', 'public.organizations', 'seat_limit', 'UPDATE')::text)

  union all
  -- 5. Phase 114 tables otherwise unchanged: privileges, policies, triggers.
  select 5, 'authenticated table privileges on ' || tc.name,
         case tc.name when 'invitations' then 'none' else 'SELECT' end,
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                    where has_table_privilege('authenticated', tc.oid, ap.p)), 'none')
    from tc

  union all
  select 5, 'anon privileges on ' || tc.name, 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap
                    where has_table_privilege('anon', tc.oid, ap.p)), 'none')
    from tc

  union all
  select 5, 'policies on ' || tc.name, '1 policy, cmd SELECT, roles authenticated',
         (select format('%s policy, cmd %s, roles %s', count(*),
                        coalesce(string_agg(distinct pl.cmd, ','), '-'),
                        coalesce(string_agg(distinct array_to_string(pl.roles, ','), ','), '-'))
            from pg_policies pl
           where pl.schemaname = 'public' and pl.tablename = tc.name)
    from tc

  union all
  select 5, 'trigger ' || x.tg, 'enabled',
         coalesce((select case when tr.tgenabled <> 'D' then 'enabled' else 'disabled' end
                     from pg_trigger tr
                    where tr.tgname = x.tg and tr.tgrelid = to_regclass(x.tbl) and not tr.tgisinternal),
                  'missing')
    from (values ('organizations_set_updated_at', 'public.organizations'),
                 ('memberships_keep_an_owner',    'public.memberships')) as x(tg, tbl)

  union all
  -- 6. The helpers, called here as the SQL editor admin, for an organization that does not exist.
  select 6, 'org_seat_limit for a random organization', 'null',
         coalesce(private.org_seat_limit(gen_random_uuid())::text, 'null')

  union all
  select 6, 'org_seat_counts for a random organization (members/open)', '0/0',
         (select sc.sc_members || '/' || sc.sc_open_invites
            from private.org_seat_counts(gen_random_uuid(), null) sc)

  union all
  -- 7. Schema private: usable by authenticated (for the RLS helpers), not by anon.
  select 7, 'schema private usage', 'anon=false authenticated=true',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  -- 8. Data health. Can become > 0 only if a last owner's auth account was deleted.
  select 8, 'organizations without an owner', '0',
         (select count(*) from public.organizations o
           where not exists (select 1 from public.memberships m
                              where m.organization_id = o.id and m.role = 'owner'))::text
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- 9. The private schema must not be exposed through the API (info if not set here).
  select 9, 'schema private not exposed through the API', 'not exposed', s.v,
         s.v not like '%private%'
    from (select coalesce((select string_agg(c, '; ')
                             from pg_roles r, unnest(r.rolconfig) c
                            where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                          'not set here: check Settings > API > Exposed schemas') as v) s
)
select 0 as sec, 'SUMMARY' as item, 'all ok' as expected,
       format('%s ok, %s not ok', count(*) filter (where ok), count(*) filter (where not ok)) as actual,
       bool_and(ok) as ok
  from results
union all
select sec, item, expected, actual, ok from results
order by sec, item;
