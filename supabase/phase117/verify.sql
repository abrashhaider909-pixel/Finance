-- Phase 117 checks. Read-only: one SELECT, changes nothing.
-- Run AFTER RUN_1_migration.sql. Paste all of it and click Run.
-- Row 0 is the summary: expect "80 ok, 0 not ok". Every other row shows
-- expected vs actual; look at the rows where ok = false.
-- If it stops with "relation public.vault_deals does not exist" or
-- "function private.vault_limits(...) does not exist", RUN_1 has not run.
-- The behaviour tests (who sees and changes what, caps, import, copy) are in RUN_2_proof.sql.
--
-- Rows that can be "not ok" for a reason that is NOT a bug in the migration:
--   * "public.deals" / "public.shared_links": "kept: N rows" means the table held rows,
--     so it was NOT dropped on purpose. Tell the developer.
--   * "saved_calculations exists": "missing" means there is nothing to copy or close.
-- Section 10 rows are information only (always ok): how many saved_calculations rows
-- have been copied so far. Right after RUN_1 the copy has not run yet.

with
fn(sig, want_definer, want_volatility, want_auth) as (
  values
    -- Phase 117: new.
    ('private.vault_limits(uuid,uuid)',                                   false, 'stable',    false),
    ('private.vault_tags_ok(text[])',                                     false, 'immutable', false),
    ('private.vault_clean_tags(text[])',                                  false, 'immutable', false),
    ('private.vault_problem(text,text,jsonb,jsonb,text[],integer)',       false, 'immutable', false),
    ('private.vault_error(text)',                                         false, 'volatile',  false),
    ('private.vault_lock(uuid,uuid)',                                     false, 'volatile',  false),
    ('private.vault_deal_for_change(uuid,uuid)',                          false, 'volatile',  false),
    ('private.vault_deals_set_updated_at()',                              false, 'volatile',  false),
    ('private.vault_delete_personal_deals()',                             true,  'volatile',  false),
    ('private.copy_saved_calculations_to_vault()',                        true,  'volatile',  false),
    ('public.create_vault_deal(uuid,text,text,jsonb,jsonb,text[])',       true,  'volatile',  true),
    ('public.update_vault_deal(uuid,text,text[],jsonb,jsonb)',            true,  'volatile',  true),
    ('public.delete_vault_deal(uuid)',                                    true,  'volatile',  true),
    ('public.import_vault_deals(jsonb)',                                  true,  'volatile',  true),
    -- Phase 115: grant changed (authenticated may now execute; needed by the policy).
    ('private.org_can(uuid,text)',                                        true,  'stable',    true),
    -- Phase 116: must be unchanged.
    ('private.org_seat_limit(uuid)',                                      false, 'stable',    false),
    ('private.org_seat_counts(uuid,text)',                                false, 'stable',    false),
    ('public.get_org_seats(uuid)',                                        true,  'stable',    true),
    ('public.create_invitation(uuid,text,text)',                          true,  'volatile',  true),
    ('public.accept_invitation(text)',                                    true,  'volatile',  true),
    -- Phase 115: must be unchanged.
    ('private.role_permissions()',                                        false, 'immutable', false),
    ('private.role_can(text,text)',                                       false, 'immutable', false),
    ('public.transfer_ownership(uuid,uuid)',                              true,  'volatile',  true),
    ('public.change_member_role(uuid,uuid,text)',                         true,  'volatile',  true),
    -- Phase 114: must be unchanged.
    ('public.create_organization(text)',                                  true,  'volatile',  true),
    ('public.rename_organization(uuid,text)',                             true,  'volatile',  true),
    ('public.delete_organization(uuid)',                                  true,  'volatile',  true),
    ('public.revoke_invitation(uuid)',                                    true,  'volatile',  true),
    ('public.preview_invitation(text)',                                   true,  'stable',    true),
    ('public.remove_member(uuid,uuid)',                                   true,  'volatile',  true),
    ('public.leave_organization(uuid)',                                   true,  'volatile',  true),
    ('public.list_org_members(uuid)',                                     true,  'stable',    true),
    ('private.my_org_ids()',                                              true,  'stable',    true),
    ('private.org_role(uuid)',                                            true,  'stable',    true),
    ('private.memberships_keep_an_owner()',                               true,  'volatile',  false),
    ('private.raise_error(text)',                                         false, 'volatile',  false),
    ('private.require_uid()',                                             false, 'stable',    false),
    ('private.hash_token(text)',                                          false, 'immutable', false),
    ('private.lock_org(uuid,uuid)',                                       false, 'volatile',  false),
    ('private.organizations_set_updated_at()',                            false, 'volatile',  false)
),
fc as (
  select fn.*, to_regprocedure(fn.sig) as oid from fn
),
all_privs(p) as (
  values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
),
vd as (
  select to_regclass('public.vault_deals') as oid
),
sc as (
  select to_regclass('public.saved_calculations') as oid
),
pol as (
  select pl.policyname, pl.cmd, pl.roles, coalesce(pl.qual, '') as qual, coalesce(pl.with_check, '') as with_check
    from pg_policies pl
   where pl.schemaname = 'public' and pl.tablename = 'vault_deals'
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
  select 1, 'service_role may execute private.vault_tags_ok (the CHECK constraint uses it)', 'true',
         has_function_privilege('service_role', 'private.vault_tags_ok(text[])', 'EXECUTE')::text

  union all
  -- 2. The table.
  select 2, 'vault_deals columns (name:type:nullable)',
         'id:uuid:not null, organization_id:uuid:null, created_by:uuid:null, calculator_type:text:not null, '
         || 'title:text:not null, inputs:jsonb:not null, results:jsonb:not null, tags:text[]:not null, '
         || 'client_id:text:null, created_at:timestamp with time zone:not null, '
         || 'updated_at:timestamp with time zone:not null',
         coalesce((select string_agg(format('%s:%s:%s', pa.attname, format_type(pa.atttypid, pa.atttypmod),
                                            case when pa.attnotnull then 'not null' else 'null' end),
                                     ', ' order by pa.attnum)
                     from pg_attribute pa, vd
                    where pa.attrelid = vd.oid and pa.attnum > 0 and not pa.attisdropped), 'missing')

  union all
  select 2, 'vault_deals check constraints',
         'vault_deals_calculator_type_check,vault_deals_client_id_check,vault_deals_inputs_check,'
         || 'vault_deals_owner_check,vault_deals_results_check,vault_deals_tags_check,vault_deals_title_check',
         coalesce((select string_agg(pc.conname, ',' order by pc.conname)
                     from pg_constraint pc, vd
                    where pc.conrelid = vd.oid and pc.contype = 'c'), 'none')

  union all
  select 2, 'owner check: personal (org null and created_by set) or organization', 'true',
         coalesce((select (pg_get_constraintdef(pc.oid) like '%organization_id IS NULL%'
                       and pg_get_constraintdef(pc.oid) like '%created_by IS NOT NULL%'
                       and pg_get_constraintdef(pc.oid) like '%organization_id IS NOT NULL%')::text
                     from pg_constraint pc, vd
                    where pc.conrelid = vd.oid and pc.conname = 'vault_deals_owner_check'), 'missing')

  union all
  select 2, 'foreign key organization_id', 'public.organizations on delete cascade',
         coalesce((select (select rn.nspname || '.' || rc.relname
                             from pg_class rc join pg_namespace rn on rn.oid = rc.relnamespace
                            where rc.oid = pc.confrelid) || ' on delete '
                          || case pc.confdeltype when 'c' then 'cascade' when 'n' then 'set null'
                                                 when 'r' then 'restrict' when 'a' then 'no action' else pc.confdeltype::text end
                     from pg_constraint pc, vd
                    where pc.conrelid = vd.oid and pc.contype = 'f'
                      and pc.conkey = array[(select pa.attnum from pg_attribute pa
                                              where pa.attrelid = vd.oid and pa.attname = 'organization_id')]::int2[]),
                  'missing')

  union all
  select 2, 'foreign key created_by', 'auth.users on delete set null',
         coalesce((select pc.confrelid::regclass::text || ' on delete '
                          || case pc.confdeltype when 'c' then 'cascade' when 'n' then 'set null'
                                                 when 'r' then 'restrict' when 'a' then 'no action' else pc.confdeltype::text end
                     from pg_constraint pc, vd
                    where pc.conrelid = vd.oid and pc.contype = 'f'
                      and pc.conkey = array[(select pa.attnum from pg_attribute pa
                                              where pa.attrelid = vd.oid and pa.attname = 'created_by')]::int2[]),
                  'missing')

  union all
  select 2, 'vault_deals indexes (besides the primary key)',
         'vault_deals_client_uidx(unique),vault_deals_created_by_idx,vault_deals_org_idx,vault_deals_personal_idx',
         coalesce((select string_agg(ic.relname || case when ix.indisunique then '(unique)' else '' end,
                                     ',' order by ic.relname)
                     from pg_index ix
                     join pg_class ic on ic.oid = ix.indexrelid, vd
                    where ix.indrelid = vd.oid and not ix.indisprimary), 'none')

  union all
  select 2, 'unique client index is per (created_by, client_id), only where client_id is set', 'true',
         coalesce((select (pg_get_indexdef(ix.indexrelid) like '%(created_by, client_id)%'
                       and pg_get_indexdef(ix.indexrelid) like '%WHERE (client_id IS NOT NULL)%')::text
                     from pg_index ix
                     join pg_class ic on ic.oid = ix.indexrelid
                    where ic.relname = 'vault_deals_client_uidx'
                      and ix.indrelid = (select vd.oid from vd)), 'missing')

  union all
  select 2, 'vault_deals RLS enabled', 'true',
         coalesce((select c.relrowsecurity::text from pg_class c, vd where c.oid = vd.oid), 'missing')

  union all
  select 2, 'vault_deals policies', '2 policies, cmd SELECT, roles authenticated',
         (select format('%s policies, cmd %s, roles %s', count(*),
                        coalesce(string_agg(distinct pol.cmd, ','), '-'),
                        coalesce(string_agg(distinct array_to_string(pol.roles, ','), ','), '-'))
            from pol)

  union all
  select 2, 'personal policy: organization_id IS NULL and created_by = (select auth.uid())', 'true',
         coalesce((select (pol.qual like '%organization_id IS NULL%'
                       and pol.qual ~* 'created_by = \(\s*select\s+auth\.uid\(\)')::text
                     from pol where pol.policyname = 'Owners can view their personal deals'), 'missing')

  union all
  select 2, 'organization policy: (select private.org_can(organization_id, ''view_vault''))', 'true',
         coalesce((select (pol.qual like '%organization_id IS NOT NULL%'
                       and pol.qual ~* '\(\s*select\s+private\.org_can\('
                       and pol.qual like '%''view_vault''%')::text
                     from pol where pol.policyname = 'Members can view organization deals'), 'missing')

  union all
  select 2, 'trigger vault_deals_set_updated_at', 'enabled, before update, for each row',
         coalesce((select concat_ws(', ',
                            case when tr.tgenabled <> 'D' then 'enabled' else 'disabled' end,
                            case when tr.tgtype & 2 = 2 then 'before' else 'after' end
                              || case when tr.tgtype & 16 = 16 then ' update' else '' end
                              || case when tr.tgtype & 8 = 8 then ' delete' else '' end
                              || case when tr.tgtype & 4 = 4 then ' insert' else '' end,
                            case when tr.tgtype & 1 = 1 then 'for each row' else 'for each statement' end)
                     from pg_trigger tr, vd
                    where tr.tgrelid = vd.oid and tr.tgname = 'vault_deals_set_updated_at' and not tr.tgisinternal),
                  'missing')

  union all
  select 2, 'trigger vault_delete_personal_deals on auth.users', 'enabled, before delete, for each row',
         coalesce((select concat_ws(', ',
                            case when tr.tgenabled <> 'D' then 'enabled' else 'disabled' end,
                            case when tr.tgtype & 2 = 2 then 'before' else 'after' end
                              || case when tr.tgtype & 16 = 16 then ' update' else '' end
                              || case when tr.tgtype & 8 = 8 then ' delete' else '' end
                              || case when tr.tgtype & 4 = 4 then ' insert' else '' end,
                            case when tr.tgtype & 1 = 1 then 'for each row' else 'for each statement' end)
                     from pg_trigger tr
                    where tr.tgrelid = 'auth.users'::regclass and tr.tgname = 'vault_delete_personal_deals'
                      and not tr.tgisinternal), 'missing')

  union all
  -- 3. Grants on vault_deals: browser SELECT only, anon nothing, no TRUNCATE for anyone.
  select 3, 'authenticated privileges on vault_deals', 'SELECT',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, vd
                    where has_table_privilege('authenticated', vd.oid, ap.p)), 'none')

  union all
  select 3, 'anon privileges on vault_deals', 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, vd
                    where has_table_privilege('anon', vd.oid, ap.p)), 'none')

  union all
  select 3, 'PUBLIC privileges on vault_deals', 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, vd
                    where has_table_privilege('public', vd.oid, ap.p)), 'none')

  union all
  select 3, 'service_role privileges on vault_deals (no TRUNCATE, REFERENCES, TRIGGER)', 'DELETE,INSERT,SELECT,UPDATE',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, vd
                    where has_table_privilege('service_role', vd.oid, ap.p)), 'none')

  union all
  select 3, 'anon has no column-level privilege on vault_deals', 'select=false insert=false update=false',
         format('select=%s insert=%s update=%s',
                has_any_column_privilege('anon', 'public.vault_deals', 'SELECT')::text,
                has_any_column_privilege('anon', 'public.vault_deals', 'INSERT')::text,
                has_any_column_privilege('anon', 'public.vault_deals', 'UPDATE')::text)

  union all
  select 3, 'authenticated has no column-level write on vault_deals', 'insert=false update=false',
         format('insert=%s update=%s',
                has_any_column_privilege('authenticated', 'public.vault_deals', 'INSERT')::text,
                has_any_column_privilege('authenticated', 'public.vault_deals', 'UPDATE')::text)

  union all
  -- 4. The caps, read through the one function.
  select 4, 'vault_limits (personal deals / organization deals / bytes per deal)', '500/2000/262144',
         (select concat_ws('/', vl.vl_user_deals, vl.vl_org_deals, vl.vl_deal_bytes)
            from private.vault_limits(gen_random_uuid(), gen_random_uuid()) vl)

  union all
  select 4, 'size check: exactly 262144 bytes is fine, one more is deal_too_big', 'fine/deal_too_big',
         coalesce(private.vault_problem('Bond', 'x', jsonb_build_object('b', repeat('x', 262133)), '{}'::jsonb,
                                        '{}'::text[], 262144), 'fine')
         || '/' ||
         coalesce(private.vault_problem('Bond', 'x', jsonb_build_object('b', repeat('x', 262134)), '{}'::jsonb,
                                        '{}'::text[], 262144), 'fine')

  union all
  select 4, 'tag rules: cleaned tags / 20 tags ok / 21 tags / 51-character tag', 'x|y/true/false/false',
         array_to_string(private.vault_clean_tags(array[' x ', 'y', '', 'x', null]), '|')
         || '/' || private.vault_tags_ok(array(select 't' || g from generate_series(1, 20) g))::text
         || '/' || private.vault_tags_ok(array(select 't' || g from generate_series(1, 21) g))::text
         || '/' || private.vault_tags_ok(array[repeat('t', 51)])::text

  union all
  -- 5. saved_calculations: anon closed, TRUNCATE gone, the app's four rights kept.
  select 5, 'saved_calculations exists', 'yes',
         case when (select sc.oid from sc) is null then 'missing' else 'yes' end

  union all
  select 5, 'saved_calculations RLS enabled', 'true',
         coalesce((select c.relrowsecurity::text from pg_class c, sc where c.oid = sc.oid), 'missing')

  union all
  select 5, 'authenticated privileges on saved_calculations', 'DELETE,INSERT,SELECT,UPDATE',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, sc
                    where sc.oid is not null and has_table_privilege('authenticated', sc.oid, ap.p)), 'none')

  union all
  select 5, 'anon privileges on saved_calculations', 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, sc
                    where sc.oid is not null and has_table_privilege('anon', sc.oid, ap.p)), 'none')

  union all
  select 5, 'PUBLIC privileges on saved_calculations', 'none',
         coalesce((select string_agg(ap.p, ',' order by ap.p) from all_privs ap, sc
                    where sc.oid is not null and has_table_privilege('public', sc.oid, ap.p)), 'none')

  union all
  select 5, 'anon has no column-level privilege on saved_calculations', 'false',
         coalesce((select (has_any_column_privilege('anon', sc.oid, 'SELECT')
                        or has_any_column_privilege('anon', sc.oid, 'INSERT')
                        or has_any_column_privilege('anon', sc.oid, 'UPDATE'))::text
                     from sc where sc.oid is not null), 'false')

  union all
  select 5, 'saved_calculations policies that do not mention auth.uid()', '0',
         (select count(*)::text from pg_policies pl
           where pl.schemaname = 'public' and pl.tablename = 'saved_calculations'
             and coalesce(pl.qual, '') || coalesce(pl.with_check, '') not like '%auth.uid()%')

  union all
  -- 6. The dead Phase 18 tables: dropped if they were empty.
  select 6, 'public.deals (Phase 18)', 'missing',
         case when to_regclass('public.deals') is null then 'missing'
              else 'kept: ' || (xpath('/row/c/text()',
                                      query_to_xml('select count(*) as c from public.deals', false, true, '')))[1]::text
                   || ' rows' end

  union all
  select 6, 'public.shared_links (Phase 18)', 'missing',
         case when to_regclass('public.shared_links') is null then 'missing'
              else 'kept: ' || (xpath('/row/c/text()',
                                      query_to_xml('select count(*) as c from public.shared_links', false, true, '')))[1]::text
                   || ' rows' end

  union all
  -- 7. The Phase 115 role table still says what Phase 117 relies on.
  select 7, 'role table: member view/edit/manage, admin manage, owner manage', 'true/true/false/true/true',
         concat_ws('/', private.role_can('member', 'view_vault')::text, private.role_can('member', 'edit_vault')::text,
                        private.role_can('member', 'manage_vault')::text, private.role_can('admin', 'manage_vault')::text,
                        private.role_can('owner', 'manage_vault')::text)

  union all
  select 7, 'org_can for an organization nobody here belongs to', 'false',
         private.org_can(gen_random_uuid(), 'view_vault')::text

  union all
  -- 8. Schema private: usable by authenticated (for the RLS helpers), not by anon.
  select 8, 'schema private usage', 'anon=false authenticated=true',
         format('anon=%s authenticated=%s',
                has_schema_privilege('anon', 'private', 'USAGE')::text,
                has_schema_privilege('authenticated', 'private', 'USAGE')::text)

  union all
  -- 9. Data health.
  select 9, 'organizations without an owner', '0',
         (select count(*) from public.organizations o
           where not exists (select 1 from public.memberships m
                              where m.organization_id = o.id and m.role = 'owner'))::text

  union all
  select 9, 'people over the personal cap', '0',
         (select count(*)::text from (
            select d.created_by from public.vault_deals d
             where d.organization_id is null
             group by d.created_by
            having count(*) > (select vl.vl_user_deals from private.vault_limits(d.created_by, null) vl)) x)

  union all
  select 9, 'organizations over the organization cap', '0',
         (select count(*)::text from (
            select d.organization_id from public.vault_deals d
             where d.organization_id is not null
             group by d.organization_id
            having count(*) > (select vl.vl_org_deals from private.vault_limits(null, d.organization_id) vl)) x)
),
results as (
  select sec, item, expected, actual, (expected = actual) as ok from checks
  union all
  -- 10. Information only (always ok): how far the copy from saved_calculations has got.
  select 10, 'info: saved_calculations rows / copied into vault_deals so far', 'info',
         case when to_regclass('public.saved_calculations') is null then 'no saved_calculations table'
              else (xpath('/row/c/text()',
                          query_to_xml('select count(*) as c from public.saved_calculations', false, true, '')))[1]::text
                   || ' / ' ||
                   (select count(*)::text from public.vault_deals d where d.client_id like 'saved_calculations:%')
         end,
         true
  union all
  -- 11. The private schema must not be exposed through the API (info if not set here).
  select 11, 'schema private not exposed through the API', 'not exposed', s.v,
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
