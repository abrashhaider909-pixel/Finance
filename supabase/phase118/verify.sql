-- Phase 118 checks. Read-only: one SELECT, changes nothing. (It calls
-- public.open_share_link three times with tokens that cannot exist, so no row matches
-- and nothing is counted.)
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- The LAST row is the summary: expect "66 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "relation public.vault_share_links does not exist" or
-- "function private.share_limits(...) does not exist", RUN_1 has not run.
-- The behaviour tests (who shares, sees and revokes what, caps, the public read) are
-- in RUN_2_proof.sql.
--
-- Booleans are always printed as the words true / false, and tables always with their
-- schema (public.x, auth.users), so expected and actual are written the same way.
--
-- Rows that can be "not ok" for a reason that is NOT a bug in this migration:
--   * 5 "functions in public that anon may execute": expected is the exact list of the
--     4 old trigger functions that BEFORE.sql row 5 already showed (handle_new_user,
--     handle_user_email_change, profiles_set_updated_at, rls_auto_enable) plus
--     public.open_share_link(text). Anything more or less: tell the developer.
-- Section 8 rows are information only (always ok), except the exposed-schemas row.

with
fn(sig, want_definer, want_volatility, want_auth, want_anon) as (
  values
    -- Phase 118: new.
    ('private.share_limits(uuid,uuid)',                                   false, 'stable',    false, false),
    ('private.share_error(text)',                                         false, 'volatile',  false, false),
    ('private.share_deal_for_link(uuid,uuid)',                            false, 'volatile',  false, false),
    ('private.share_link_for_change(uuid,uuid)',                          false, 'volatile',  false, false),
    ('private.purge_share_links()',                                       false, 'volatile',  false, false),
    ('public.create_share_link(uuid,integer,text)',                       true,  'volatile',  true,  false),
    ('public.revoke_share_link(uuid)',                                    true,  'volatile',  true,  false),
    ('public.revoke_deal_share_links(uuid)',                              true,  'volatile',  true,  false),
    ('public.open_share_link(text)',                                      true,  'volatile',  true,  true ),
    -- Phase 117: must be unchanged.
    ('private.vault_limits(uuid,uuid)',                                   false, 'stable',    false, false),
    ('private.vault_tags_ok(text[])',                                     false, 'immutable', false, false),
    ('private.vault_clean_tags(text[])',                                  false, 'immutable', false, false),
    ('private.vault_problem(text,text,jsonb,jsonb,text[],integer)',       false, 'immutable', false, false),
    ('private.vault_error(text)',                                         false, 'volatile',  false, false),
    ('private.vault_lock(uuid,uuid)',                                     false, 'volatile',  false, false),
    ('private.vault_deal_for_change(uuid,uuid)',                          false, 'volatile',  false, false),
    ('private.vault_deals_set_updated_at()',                              false, 'volatile',  false, false),
    ('private.vault_delete_personal_deals()',                             true,  'volatile',  false, false),
    ('private.copy_saved_calculations_to_vault()',                        true,  'volatile',  false, false),
    ('public.create_vault_deal(uuid,text,text,jsonb,jsonb,text[])',       true,  'volatile',  true,  false),
    ('public.update_vault_deal(uuid,text,text[],jsonb,jsonb)',            true,  'volatile',  true,  false),
    ('public.delete_vault_deal(uuid)',                                    true,  'volatile',  true,  false),
    ('public.import_vault_deals(jsonb)',                                  true,  'volatile',  true,  false),
    -- Phases 114-115 helpers Phase 118 reuses: must be unchanged.
    ('private.org_can(uuid,text)',                                        true,  'stable',    true,  false),
    ('private.org_role(uuid)',                                            true,  'stable',    true,  false),
    ('private.hash_token(text)',                                          false, 'immutable', false, false),
    ('private.require_uid()',                                             false, 'stable',    false, false)
),
fc as (
  select fn.*, to_regprocedure(fn.sig) as oid from fn
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
sl as (
  select to_regclass('public.vault_share_links') as oid
),
vd as (
  select to_regclass('public.vault_deals') as oid
),
pol as (
  select pl.policyname, pl.cmd, pl.roles, coalesce(pl.qual, '') as qual, coalesce(pl.with_check, '') as with_check
    from pg_policies pl
   where pl.schemaname = 'public' and pl.tablename = 'vault_share_links'
),
vpol as (
  select pl.policyname, pl.cmd, pl.roles, coalesce(pl.qual, '') as qual
    from pg_policies pl
   where pl.schemaname = 'public' and pl.tablename = 'vault_deals'
),
-- A foreign key of vault_share_links, by column: "schema.table on delete action".
fk as (
  select pa.attname,
         rn.nspname || '.' || rc.relname || ' on delete '
           || case pc.confdeltype when 'c' then 'cascade' when 'n' then 'set null'
                                  when 'r' then 'restrict' when 'a' then 'no action' else pc.confdeltype::text end as target
    from pg_constraint pc
    join sl on pc.conrelid = sl.oid
    join pg_attribute pa on pa.attrelid = pc.conrelid and pa.attnum = pc.conkey[1]
    join pg_class rc on rc.oid = pc.confrelid
    join pg_namespace rn on rn.oid = rc.relnamespace
   where pc.contype = 'f' and cardinality(pc.conkey) = 1
),
allfn as (
  select pn.nspname || '.' || pp.proname || '(' || oidvectortypes(pp.proargtypes) || ')' as sig,
         pn.nspname,
         has_function_privilege('anon', pp.oid, 'EXECUTE') as anon_can,
         exists (select 1 from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = pp.oid and d.deptype = 'e') as from_ext
    from pg_proc pp
    join pg_namespace pn on pn.oid = pp.pronamespace
   where pn.nspname in ('public', 'private')
),
checks(sec, item, expected, actual) as (
  -- 1. Every function: definer, volatility, search_path = '', PUBLIC never,
  --    anon and authenticated only where expected.
  select 1, ('function ' || fc.sig)::text,
         format('definer=%s %s search_path=search_path="" anon=%s public=false authenticated=%s',
                fc.want_definer::text, fc.want_volatility, fc.want_anon::text, fc.want_auth::text)::text,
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
  select 1, 'owner of the 4 Phase 118 app functions (create, open, revoke deal, revoke link)',
         'postgres,postgres,postgres,postgres',
         coalesce((select string_agg(coalesce(pg_get_userbyid(pp.proowner)::text, 'missing'), ',' order by x.sig collate "C")
                     from (values ('public.create_share_link(uuid,integer,text)'), ('public.open_share_link(text)'),
                                  ('public.revoke_deal_share_links(uuid)'), ('public.revoke_share_link(uuid)')) as x(sig)
                     left join pg_proc pp on pp.oid = to_regprocedure(x.sig)), 'missing')

  union all
  -- 2. The table.
  select 2, 'public.vault_share_links columns (name:type:nullable)',
         'id:uuid:not null, deal_id:uuid:not null, organization_id:uuid:null, created_by:uuid:null, '
         || 'token_hash:bytea:not null, snap_calculator_type:text:not null, snap_title:text:not null, '
         || 'snap_inputs:jsonb:not null, snap_results:jsonb:not null, '
         || 'created_at:timestamp with time zone:not null, expires_at:timestamp with time zone:not null, '
         || 'revoked_at:timestamp with time zone:null, view_count:integer:not null, '
         || 'last_viewed_at:timestamp with time zone:null',
         coalesce((select string_agg(format('%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod),
                                            case when pa.attnotnull then 'not null' else 'null' end),
                                     ', ' order by pa.attnum)
                     from pg_attribute pa, sl
                    where pa.attrelid = sl.oid and pa.attnum > 0 and not pa.attisdropped), 'missing')

  union all
  select 2, 'public.vault_share_links check constraints',
         'vault_share_links_calculator_type_check,vault_share_links_expiry_check,vault_share_links_inputs_check,'
         || 'vault_share_links_owner_check,vault_share_links_results_check,vault_share_links_revoked_check,'
         || 'vault_share_links_title_check,vault_share_links_token_hash_check,vault_share_links_view_count_check',
         coalesce((select string_agg(pc.conname::text, ',' order by pc.conname::text collate "C")
                     from pg_constraint pc, sl
                    where pc.conrelid = sl.oid and pc.contype = 'c'), 'none')

  union all
  select 2, 'expiry check: after created_at and at most 90 days after it', 'true',
         coalesce((select (pg_get_constraintdef(pc.oid) like '%expires_at > created_at%'
                       and pg_get_constraintdef(pc.oid) like '%90 days%')::text
                     from pg_constraint pc, sl
                    where pc.conrelid = sl.oid and pc.conname = 'vault_share_links_expiry_check'), 'missing')

  union all
  select 2, 'owner check: personal (org null and created_by set) or organization', 'true',
         coalesce((select (pg_get_constraintdef(pc.oid) like '%organization_id IS NULL%'
                       and pg_get_constraintdef(pc.oid) like '%created_by IS NOT NULL%'
                       and pg_get_constraintdef(pc.oid) like '%organization_id IS NOT NULL%')::text
                     from pg_constraint pc, sl
                    where pc.conrelid = sl.oid and pc.conname = 'vault_share_links_owner_check'), 'missing')

  union all
  select 2, 'foreign key deal_id', 'public.vault_deals on delete cascade',
         coalesce((select fk.target from fk where fk.attname = 'deal_id'), 'missing')

  union all
  select 2, 'foreign key organization_id', 'public.organizations on delete cascade',
         coalesce((select fk.target from fk where fk.attname = 'organization_id'), 'missing')

  union all
  select 2, 'foreign key created_by', 'auth.users on delete set null',
         coalesce((select fk.target from fk where fk.attname = 'created_by'), 'missing')

  union all
  select 2, 'token_hash is unique and exactly 32 bytes', 'true',
         coalesce((select (exists (select 1 from pg_constraint pc
                                    where pc.conrelid = sl.oid and pc.contype = 'u'
                                      and pc.conname = 'vault_share_links_token_hash_key')
                       and exists (select 1 from pg_constraint pc
                                    where pc.conrelid = sl.oid and pc.conname = 'vault_share_links_token_hash_check'
                                      and pg_get_constraintdef(pc.oid) like '%octet_length(token_hash) = 32%'))::text
                     from sl where sl.oid is not null), 'missing')

  union all
  select 2, 'public.vault_share_links indexes (besides the primary key)',
         'vault_share_links_created_by_idx,vault_share_links_deal_idx,vault_share_links_org_idx,'
         || 'vault_share_links_token_hash_key(unique)',
         coalesce((select string_agg(ic.relname::text || case when ix.indisunique then '(unique)' else '' end,
                                     ',' order by ic.relname::text collate "C")
                     from pg_index ix
                     join pg_class ic on ic.oid = ix.indexrelid, sl
                    where ix.indrelid = sl.oid and not ix.indisprimary), 'none')

  union all
  select 2, 'public.vault_share_links RLS enabled', 'true',
         coalesce((select c.relrowsecurity::text from pg_class c, sl where c.oid = sl.oid), 'missing')

  union all
  select 2, 'public.vault_share_links policies', '2 policies, cmd SELECT, roles authenticated',
         (select format('%s policies, cmd %s, roles %s', count(*),
                        coalesce(string_agg(distinct pol.cmd, ','), '-'),
                        coalesce(string_agg(distinct array_to_string(pol.roles, ','), ','), '-'))
            from pol)

  union all
  select 2, 'personal policy: organization_id IS NULL and created_by = (select auth.uid())', 'true',
         coalesce((select (pol.qual like '%organization_id IS NULL%'
                       and pol.qual ~* 'created_by = \(\s*select\s+auth\.uid\(\)')::text
                     from pol where pol.policyname = 'Deal owners can view their personal share links'), 'missing')

  union all
  select 2, 'organization policy: (select private.org_can(organization_id, ''create_share_link''))', 'true',
         coalesce((select (pol.qual like '%organization_id IS NOT NULL%'
                       and pol.qual ~* '\(\s*select\s+private\.org_can\('
                       and pol.qual like '%''create_share_link''%')::text
                     from pol where pol.policyname = 'Owners and admins can view organization share links'), 'missing')

  union all
  select 2, 'triggers on public.vault_share_links', 'none',
         coalesce((select string_agg(tr.tgname::text, ',' order by tr.tgname::text collate "C")
                     from pg_trigger tr, sl
                    where tr.tgrelid = sl.oid and not tr.tgisinternal), 'none')

  union all
  -- 3. Grants: the browser may read some columns only; anon nothing.
  select 3, 'authenticated table-level privileges on public.vault_share_links', 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, sl
                    where has_table_privilege('authenticated', sl.oid, ap.p)), 'none')

  union all
  select 3, 'columns authenticated may SELECT on public.vault_share_links',
         'id,deal_id,organization_id,created_by,created_at,expires_at,revoked_at,view_count,last_viewed_at',
         coalesce((select string_agg(pa.attname::text, ',' order by pa.attnum)
                     from pg_attribute pa, sl
                    where pa.attrelid = sl.oid and pa.attnum > 0 and not pa.attisdropped
                      and has_column_privilege('authenticated', sl.oid, pa.attname::text, 'SELECT')), 'none')

  union all
  select 3, 'authenticated may SELECT token_hash or any snap_ column', 'false',
         coalesce((select bool_or(has_column_privilege('authenticated', sl.oid, pa.attname::text, 'SELECT'))::text
                     from pg_attribute pa, sl
                    where pa.attrelid = sl.oid
                      and (pa.attname = 'token_hash' or pa.attname::text like 'snap\_%')), 'missing')

  union all
  select 3, 'authenticated has no column-level write on public.vault_share_links', 'insert=false update=false',
         format('insert=%s update=%s',
                has_any_column_privilege('authenticated', 'public.vault_share_links', 'INSERT')::text,
                has_any_column_privilege('authenticated', 'public.vault_share_links', 'UPDATE')::text)

  union all
  select 3, 'anon privileges on public.vault_share_links', 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, sl
                    where has_table_privilege('anon', sl.oid, ap.p)), 'none')

  union all
  select 3, 'anon has no column-level privilege on public.vault_share_links', 'select=false insert=false update=false',
         format('select=%s insert=%s update=%s',
                has_any_column_privilege('anon', 'public.vault_share_links', 'SELECT')::text,
                has_any_column_privilege('anon', 'public.vault_share_links', 'INSERT')::text,
                has_any_column_privilege('anon', 'public.vault_share_links', 'UPDATE')::text)

  union all
  select 3, 'PUBLIC privileges on public.vault_share_links', 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, sl
                    where has_table_privilege('public', sl.oid, ap.p)), 'none')

  union all
  select 3, 'service_role privileges on public.vault_share_links (no TRUNCATE, REFERENCES, TRIGGER)',
         'DELETE,INSERT,SELECT,UPDATE',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, sl
                    where has_table_privilege('service_role', sl.oid, ap.p)), 'none')

  union all
  -- 4. The caps, read through the one function.
  select 4, 'share_limits (on/per deal/per person/per organization/per day/default days/max days/choices)',
         'true/5/50/200/100/7/30/{1,7,30}',
         (select concat_ws('/', x.sl_enabled::text, x.sl_links_per_deal, x.sl_open_per_user, x.sl_open_per_org,
                           x.sl_created_per_day, x.sl_default_days, x.sl_max_days, x.sl_day_choices::text)
            from private.share_limits(gen_random_uuid(), gen_random_uuid()) x)

  union all
  -- 5. What anon can reach.
  -- Exact sorted list: the 4 old trigger functions anon could already execute before
  -- Phase 118 (BEFORE.sql row 5), plus open_share_link, and nothing else.
  select 5, 'functions in public that anon may execute (not from an extension)',
         'public.handle_new_user(), public.handle_user_email_change(), public.open_share_link(text), '
         || 'public.profiles_set_updated_at(), public.rls_auto_enable()',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'public' and a.anon_can and not a.from_ext), '(none)')

  union all
  -- Those 4 old ones return trigger / event_trigger, so they cannot be called through the API.
  select 5, 'the 4 old anon-executable functions return trigger or event_trigger', 'true',
         coalesce((select (count(*) = 4 and bool_and(pp.prorettype in ('trigger'::regtype, 'event_trigger'::regtype)))::text
                     from pg_proc pp
                    where pp.oid in (to_regprocedure('public.handle_new_user()'),
                                     to_regprocedure('public.handle_user_email_change()'),
                                     to_regprocedure('public.profiles_set_updated_at()'),
                                     to_regprocedure('public.rls_auto_enable()'))), 'missing')

  union all
  select 5, 'functions in private that anon may execute', '(none)',
         coalesce((select string_agg(a.sig, ', ' order by a.sig collate "C")
                     from allfn a where a.nspname = 'private' and a.anon_can), '(none)')

  union all
  select 5, 'schema private usage', 'anon=false authenticated=true',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  select 5, 'public.open_share_link returns exactly these columns',
         'TABLE(calculator_type text, title text, inputs jsonb, results jsonb, '
         || 'shared_at timestamp with time zone, expires_at timestamp with time zone)',
         coalesce(pg_get_function_result(to_regprocedure('public.open_share_link(text)')), 'missing')

  union all
  select 5, 'open_share_link: malformed / unknown / null token give zero rows', 'malformed=0 unknown=0 null=0',
         format('malformed=%s unknown=%s null=%s',
                (select count(*) from public.open_share_link('not-a-token')),
                (select count(*) from public.open_share_link(md5(random()::text) || md5(random()::text))),
                (select count(*) from public.open_share_link(null)))

  union all
  -- 6. Phase 117's vault_deals policies and grants are unchanged.
  select 6, 'public.vault_deals policies (name [cmd] roles)',
         'Members can view organization deals [SELECT] authenticated | Owners can view their personal deals [SELECT] authenticated',
         coalesce((select string_agg(format('%s [%s] %s', vpol.policyname, vpol.cmd, array_to_string(vpol.roles, ',')),
                                     ' | ' order by vpol.policyname::text collate "C")
                     from vpol), 'none')

  union all
  select 6, 'public.vault_deals policy rules (personal: own; organization: view_vault)', 'true',
         coalesce((select (bool_or(vpol.policyname = 'Owners can view their personal deals'
                                   and vpol.qual like '%organization_id IS NULL%'
                                   and vpol.qual ~* 'created_by = \(\s*select\s+auth\.uid\(\)')
                       and bool_or(vpol.policyname = 'Members can view organization deals'
                                   and vpol.qual ~* '\(\s*select\s+private\.org_can\('
                                   and vpol.qual like '%''view_vault''%'))::text
                     from vpol), 'missing')

  union all
  select 6, 'public.vault_deals grants', 'authenticated=SELECT anon=none public=none service_role=DELETE,INSERT,SELECT,UPDATE',
         format('authenticated=%s anon=%s public=%s service_role=%s',
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, vd
                           where has_table_privilege('authenticated', vd.oid, ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, vd
                           where has_table_privilege('anon', vd.oid, ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, vd
                           where has_table_privilege('public', vd.oid, ap.p)), 'none'),
                coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, vd
                           where has_table_privilege('service_role', vd.oid, ap.p)), 'none'))

  union all
  -- 7. Data health.
  select 7, 'links whose organization is not their deal''s organization', '0',
         (select count(*)::text from public.vault_share_links s
            join public.vault_deals d on d.id = s.deal_id
           where s.organization_id is distinct from d.organization_id)

  union all
  select 7, 'personal links not made by the deal''s owner', '0',
         (select count(*)::text from public.vault_share_links s
            join public.vault_deals d on d.id = s.deal_id
           where s.organization_id is null and s.created_by is distinct from d.created_by)

  union all
  select 7, 'deals with more open links than the per-deal cap', '0',
         (select count(*)::text from (
            select s.deal_id from public.vault_share_links s
             where s.revoked_at is null and s.expires_at > now()
             group by s.deal_id
            having count(*) > (select x.sl_links_per_deal from private.share_limits(null, null) x)) y)
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- 8. Information only.
  select 8, 'info: public.deals (Phase 18)', 'info',
         case when to_regclass('public.deals') is null then 'missing'
              else 'kept: ' || (xpath('/row/c/text()',
                                      query_to_xml('select count(*) as c from public.deals', false, true, '')))[1]::text
                   || ' rows' end,
         true
  union all
  select 8, 'info: public.shared_links (Phase 18)', 'info',
         case when to_regclass('public.shared_links') is null then 'missing'
              else 'kept: ' || (xpath('/row/c/text()',
                                      query_to_xml('select count(*) as c from public.shared_links', false, true, '')))[1]::text
                   || ' rows' end,
         true
  union all
  select 8, 'schema private not exposed through the API', 'not exposed', s.v,
         s.v not like '%private%'
    from (select coalesce((select string_agg(c, '; ')
                             from pg_roles r, unnest(r.rolconfig) c
                            where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%'),
                          'not set here: check Settings > API > Exposed schemas') as v) s
)
select sec, item, expected, actual, ok::text as ok from results
union all
select 99 as sec, 'SUMMARY' as item,
       format('%s ok, 0 not ok', count(*)) as expected,
       format('%s ok, %s not ok', count(*) filter (where ok), count(*) filter (where not ok)) as actual,
       bool_and(ok)::text as ok
  from results
order by sec, item;
