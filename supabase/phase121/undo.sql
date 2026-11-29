-- Phase 121 undo for 20261129120000_phase121_plan_limits.sql.
-- Run only to roll back. Safe to run twice.
--
-- ORDER: run THIS file BEFORE any Phase 120 or Phase 119 undo. Since Phase 121 the three
-- limit functions call private.user_plan / private.org_plan (Phase 120) and
-- private.plan_limit / private.plan_switch (Phase 119). Postgres does not track those
-- calls as dependencies, so a Phase 120 or 119 undo run first would succeed and then
-- EVERY save, share and invite would fail with "function ... does not exist".
--
-- What it does: puts back the 4 bodies exactly as Phases 116, 117 and 118 wrote them
-- (copied verbatim from those migrations), then checks the md5 of each body:
--   private.org_seat_limit(uuid)       0a962cab583ae1303d189c6648f9af9b  (Phase 116)
--   private.vault_limits(uuid,uuid)    fd8aa74a46d0465370b25575dda21ff2  (Phase 117)
--   public.import_vault_deals(jsonb)   758d5d4b571201508567f98a9a647646  (Phase 117)
--   private.share_limits(uuid,uuid)    e3bb1f46f5734ff69108b0b86ac5d4e3  (Phase 118)
-- If any md5 differs, the check raises an error and the whole undo is rolled back.
-- "create or replace" keeps each function's owner and grants, so no grant is touched.
-- No table, row, policy or trigger is touched (Phase 121 changed none). Subscriptions
-- and plans stay; they are simply no longer read.
-- Afterwards: phase121/BEFORE.sql should show the same rows as your first run (rows 15
-- and 95 back to the Phase 116-118 values), and phase120/verify.sql row 13 lists the 4
-- functions again (its md5 list now names the Phase 121 bodies).

begin;

-- 1. private.org_seat_limit: the Phase 116 (migrations/20261128150000_phase116_team.sql) body, verbatim.
create or replace function private.org_seat_limit(p_org uuid)
returns integer
language sql
stable
set search_path = ''
as $function$
  select o.seat_limit
    from public.organizations o
   where o.id = p_org;
$function$;

-- 2. private.vault_limits: the Phase 117 (migrations/20261128160000_phase117_vault.sql) body, verbatim.
create or replace function private.vault_limits(p_user uuid, p_org uuid)
returns table (vl_user_deals integer, vl_org_deals integer, vl_deal_bytes integer)
language sql
stable
set search_path = ''
as $function$
  select 500, 2000, 262144;
$function$;

-- 3. public.import_vault_deals: the Phase 117 (migrations/20261128160000_phase117_vault.sql) body, verbatim.
create or replace function public.import_vault_deals(p_deals jsonb)
returns table (imported_count integer, skipped_count integer, failed_count integer, failures jsonb)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid      uuid := private.require_uid();
  v_limits   record;
  v_count    integer;
  v_item     jsonb;
  v_index    integer;
  v_client   text;
  v_type     text;
  v_title    text;
  v_inputs   jsonb;
  v_results  jsonb;
  v_tags     text[];
  v_created  timestamptz;
  v_problem  text;
  v_imported integer := 0;
  v_skipped  integer := 0;
  v_failed   integer := 0;
  v_failures jsonb   := '[]'::jsonb;
begin
  if p_deals is null or jsonb_typeof(p_deals) <> 'array' then
    perform private.vault_error('invalid_deal');
  end if;
  select vl.* into v_limits from private.vault_limits(v_uid, null) vl;
  if jsonb_array_length(p_deals) > v_limits.vl_user_deals then
    perform private.vault_error('import_too_big');
  end if;

  perform private.vault_lock(v_uid, null);
  select count(*)::integer into v_count
    from public.vault_deals d
   where d.organization_id is null and d.created_by = v_uid;

  for v_item, v_index in
    select e.value, (e.ordinality - 1)::integer
      from jsonb_array_elements(p_deals) with ordinality as e(value, ordinality)
  loop
    v_problem := null;
    v_client  := null;

    if jsonb_typeof(v_item) is distinct from 'object' then
      v_problem := 'invalid_deal';
    else
      v_client := btrim(coalesce(v_item ->> 'client_id', v_item ->> 'id', ''));
      if char_length(v_client) not between 1 and 100 then
        v_problem := 'invalid_deal';
      end if;
    end if;

    if v_problem is null and exists (
      select 1 from public.vault_deals d
       where d.created_by = v_uid and d.client_id = v_client
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    if v_problem is null then
      v_type    := btrim(coalesce(v_item ->> 'calculator_type', ''));
      v_title   := btrim(coalesce(v_item ->> 'title', ''));
      v_inputs  := v_item -> 'inputs';
      v_results := v_item -> 'results';
      v_tags    := '{}'::text[];
      if coalesce(jsonb_typeof(v_item -> 'tags'), 'null') <> 'null' then
        if jsonb_typeof(v_item -> 'tags') <> 'array'
           or exists (select 1 from jsonb_array_elements(v_item -> 'tags') t
                       where jsonb_typeof(t) <> 'string') then
          v_problem := 'invalid_deal';
        else
          v_tags := private.vault_clean_tags(array(select jsonb_array_elements_text(v_item -> 'tags')));
        end if;
      end if;
    end if;

    if v_problem is null then
      v_problem := private.vault_problem(v_type, v_title, v_inputs, v_results, v_tags, v_limits.vl_deal_bytes);
    end if;
    if v_problem is null and v_count >= v_limits.vl_user_deals then
      v_problem := 'vault_full';
    end if;

    if v_problem is null then
      v_created := null;
      begin
        v_created := (v_item ->> 'created_at')::timestamptz;
      exception when others then
        v_created := null;
      end;
      if v_created is null or v_created > now() + interval '1 day' then
        v_created := now();
      end if;
      begin
        insert into public.vault_deals
          (organization_id, created_by, calculator_type, title, inputs, results, tags, client_id, created_at)
        values (null, v_uid, v_type, v_title, v_inputs, v_results, v_tags, v_client, v_created);
        v_imported := v_imported + 1;
        v_count    := v_count + 1;
      exception when others then
        v_problem := 'invalid_deal';
      end;
    end if;

    if v_problem is not null then
      v_failed   := v_failed + 1;
      v_failures := v_failures || jsonb_build_array(
                      jsonb_build_object('index', v_index, 'client_id', v_client, 'reason', v_problem));
    end if;
  end loop;

  imported_count := v_imported;
  skipped_count  := v_skipped;
  failed_count   := v_failed;
  failures       := v_failures;
  return next;
end;
$function$;

-- 4. private.share_limits: the Phase 118 (migrations/20261128170000_phase118_share_links.sql) body, verbatim.
create or replace function private.share_limits(p_user uuid, p_org uuid)
returns table (sl_enabled         boolean,
               sl_links_per_deal  integer,
               sl_open_per_user   integer,
               sl_open_per_org    integer,
               sl_created_per_day integer,
               sl_default_days    integer,
               sl_max_days        integer,
               sl_day_choices     integer[])
language sql
stable
set search_path = ''
as $function$
  select true, 5, 50, 200, 100, 7, 30, array[1, 7, 30];
$function$;

-- 5. Check: every body is back to its old text (line endings ignored).
do $phase121undo$
declare
  v_bad text;
begin
  select string_agg(w.sig, ', ' order by w.sig collate "C") into v_bad
    from (values
      ('private.org_seat_limit(uuid)',     '0a962cab583ae1303d189c6648f9af9b'),
      ('private.vault_limits(uuid,uuid)',  'fd8aa74a46d0465370b25575dda21ff2'),
      ('public.import_vault_deals(jsonb)', '758d5d4b571201508567f98a9a647646'),
      ('private.share_limits(uuid,uuid)',  'e3bb1f46f5734ff69108b0b86ac5d4e3')
    ) as w(sig, want_md5)
    left join pg_proc pp on pp.oid = to_regprocedure(w.sig)
   where pp.oid is null
      or md5(replace(pp.prosrc, E'\r', '')) <> w.want_md5;
  if v_bad is not null then
    raise exception 'Phase 121 undo: these bodies are not the old text: %. Nothing was changed.', v_bad;
  end if;
end
$phase121undo$;

notify pgrst, 'reload schema';

commit;
