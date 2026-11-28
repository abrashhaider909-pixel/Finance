-- RUN 1: Phase 117 Vault migration. Run once, AFTER BEFORE.sql. Safe to run twice.
-- Copy of migrations/20261128160000_phase117_vault.sql (unchanged below).
-- Read the Messages / Notices after it runs: they say whether deals and shared_links were dropped.

-- Phase 117: Vault in the database. One table of saved deals, personal or shared
-- with an organization, written only through SECURITY DEFINER functions.
-- Safe to run twice. Undo: supabase/phase117/undo.sql
-- Checks: supabase/phase117/verify.sql (read-only). Proof: supabase/phase117/RUN_2_proof.sql
--
-- NEW (additive):
--   * public.vault_deals                         the Vault. A deal is personal
--              (organization_id null, created_by = the person) or belongs to an
--              organization (organization_id set; created_by = who made it, or null
--              once that account is deleted).
--   * private.vault_limits(user, org)            the ONLY place the caps are read:
--              500 personal deals per person, 2000 deals per organization,
--              256 KB (262144 bytes) per deal, inputs + results together (as text).
--              Plans change only this body later. The parameters are there so a
--              plan can give one person or one organization a different cap.
--   * private.vault_tags_ok / vault_clean_tags / vault_problem / vault_error /
--     vault_lock / vault_deal_for_change / vault_deals_set_updated_at
--                                                internal helpers (nobody may call them)
--   * private.vault_delete_personal_deals + trigger on auth.users (BEFORE DELETE):
--              deleting an account deletes that person's PERSONAL deals first; the
--              foreign key then sets created_by to null on their ORGANIZATION deals,
--              which stay. (One foreign key cannot both cascade and set null, so the
--              trigger does the personal half. It runs before the foreign key.)
--   * public.create_vault_deal / update_vault_deal / delete_vault_deal / import_vault_deals
--                                                the only way the app writes deals
--   * private.copy_saved_calculations_to_vault() run by the admin in the SQL editor:
--              copies every saved_calculations row into vault_deals as a personal
--              deal. Safe to re-run: a row already copied is skipped (client_id =
--              'saved_calculations:<id>'). NOT run by this migration (step 3 of the plan).
-- CHANGED (approved):
--   * private.org_can(uuid, text): EXECUTE granted to authenticated, as the Phase 115
--              header asks, because the organization policy calls it. anon still has
--              no EXECUTE (and no USAGE on schema private). Its body is not changed.
--   * public.saved_calculations grants: anon loses everything; authenticated keeps only
--              SELECT, INSERT, UPDATE, DELETE (its existing RLS policies are not
--              changed). TRUNCATE ignores RLS, so it is removed. The table is NOT
--              dropped (decision D1). Skipped with a notice if the table is missing.
--   * public.deals and public.shared_links (dead Phase 18 tables, no RLS): each is
--              dropped ONLY if it is empty. A table with rows is kept, unchanged,
--              and a WARNING names it and its row count. Missing tables: nothing to do.
-- No other table, column, function, trigger, index, policy or grant is changed.
-- private.raise_error is NOT changed. Vault refusals use private.vault_error, which
-- sends the key in HINT, like raise_error does.
--
-- Who may do what (decision D2, from the Phase 115 role table):
--   personal deal      only the person who owns it: see, edit, delete. Nobody else
--                      can even see it (other people get not_found).
--   organization deal  view_vault   (owner, admin, member): see every deal of the org.
--                      edit_vault   (owner, admin, member): create deals, edit/delete OWN.
--                      manage_vault (owner, admin):         edit/delete ANYONE's deal.
--                      Not a member: not_found. A member without the right: not_allowed.
--   Leaving an organization: your deals stay in it (you lose access, the org keeps them).
--   Deleting an organization: its deals are deleted with it.
--
-- Error keys (HINT): not_signed_in (from Phase 114), not_found, not_allowed,
--   invalid_deal, deal_too_big, vault_full, import_too_big.

begin;

-- 1. The caps: the ONLY place they are read -------------------------------------
create or replace function private.vault_limits(p_user uuid, p_org uuid)
returns table (vl_user_deals integer, vl_org_deals integer, vl_deal_bytes integer)
language sql
stable
set search_path = ''
as $function$
  select 500, 2000, 262144;
$function$;

-- 2. Small helpers ----------------------------------------------------------------
-- Tags: one dimension, at most 20, each 1 to 50 characters with no outer spaces.
-- Used by the table's CHECK constraint, so service_role may execute it (section 10).
create or replace function private.vault_tags_ok(p_tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $function$
  select p_tags is not null
     and coalesce(array_ndims(p_tags), 1) = 1
     and cardinality(p_tags) <= 20
     and not exists (
       select 1
         from unnest(p_tags) as u(t)
        where u.t is null
           or u.t <> btrim(u.t)
           or char_length(u.t) not between 1 and 50);
$function$;

-- Trims every tag, drops empty ones and repeats (first one wins, order kept).
create or replace function private.vault_clean_tags(p_tags text[])
returns text[]
language sql
immutable
set search_path = ''
as $function$
  select coalesce(array_agg(x.t order by x.pos), '{}'::text[])
    from (select btrim(u.t) as t, min(u.pos) as pos
            from unnest(coalesce(p_tags, '{}'::text[])) with ordinality as u(t, pos)
           where coalesce(btrim(u.t), '') <> ''
           group by btrim(u.t)) as x;
$function$;

-- null when the deal is fine, else the error key. p_max_bytes null = size not checked.
create or replace function private.vault_problem(
  p_type      text,
  p_title     text,
  p_inputs    jsonb,
  p_results   jsonb,
  p_tags      text[],
  p_max_bytes integer)
returns text
language sql
immutable
set search_path = ''
as $function$
  select case
    when p_type is null or p_type <> btrim(p_type) or char_length(p_type) not between 1 and 100
      then 'invalid_deal'
    when p_title is null or p_title <> btrim(p_title) or char_length(p_title) not between 1 and 200
      then 'invalid_deal'
    when jsonb_typeof(p_inputs) is distinct from 'object'  then 'invalid_deal'
    when jsonb_typeof(p_results) is distinct from 'object' then 'invalid_deal'
    when not coalesce(private.vault_tags_ok(p_tags), false) then 'invalid_deal'
    when p_max_bytes is not null
     and octet_length(p_inputs::text) + octet_length(p_results::text) > p_max_bytes
      then 'deal_too_big'
  end;
$function$;

-- Vault refusals. Same shape as private.raise_error: the key goes in HINT.
create or replace function private.vault_error(p_key text)
returns void
language plpgsql
set search_path = ''
as $function$
declare
  v_msg  text;
  v_code text;
begin
  case p_key
    when 'not_found'      then v_msg := 'That deal or organization was not found.';               v_code := 'P0002';
    when 'not_allowed'    then v_msg := 'You do not have permission to change this deal.';         v_code := '42501';
    when 'invalid_deal'   then v_msg := 'This deal is missing a title, a calculator or its data.'; v_code := '22023';
    when 'deal_too_big'   then v_msg := 'This deal is too large to save.';                         v_code := '22023';
    when 'vault_full'     then v_msg := 'This vault is full. Delete some deals first.';            v_code := 'P0001';
    when 'import_too_big' then v_msg := 'Too many deals to import at once.';                       v_code := '22023';
    else                       v_msg := 'Something went wrong.';                                   v_code := 'P0001';
  end case;
  raise exception using message = v_msg, errcode = v_code, hint = p_key;
end;
$function$;

-- One writer at a time per personal vault or per organization vault, so two saves
-- at the same moment cannot both pass the cap. Released at the end of the transaction.
create or replace function private.vault_lock(p_user uuid, p_org uuid)
returns void
language sql
volatile
set search_path = ''
as $function$
  select pg_advisory_xact_lock(
           hashtextextended(case when p_org is null then 'vault:user:' || p_user::text
                                 else 'vault:org:' || p_org::text end, 0));
$function$;

-- 3. The table ------------------------------------------------------------------------
create table if not exists public.vault_deals (
  id              uuid        primary key default gen_random_uuid(),
  organization_id uuid        null references public.organizations (id) on delete cascade,
  created_by      uuid        null references auth.users (id) on delete set null,
  calculator_type text        not null,
  title           text        not null,
  inputs          jsonb       not null default '{}'::jsonb,
  results         jsonb       not null default '{}'::jsonb,
  tags            text[]      not null default '{}'::text[],
  client_id       text        null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint vault_deals_owner_check
    check ((organization_id is null and created_by is not null) or organization_id is not null),
  constraint vault_deals_calculator_type_check
    check (calculator_type = btrim(calculator_type) and char_length(calculator_type) between 1 and 100),
  constraint vault_deals_title_check
    check (title = btrim(title) and char_length(title) between 1 and 200),
  constraint vault_deals_inputs_check  check (jsonb_typeof(inputs) = 'object'),
  constraint vault_deals_results_check check (jsonb_typeof(results) = 'object'),
  constraint vault_deals_tags_check    check (private.vault_tags_ok(tags)),
  constraint vault_deals_client_id_check
    check (client_id is null or char_length(client_id) between 1 and 100)
);

-- Import is idempotent per person: one deal per (created_by, client_id).
create unique index if not exists vault_deals_client_uidx
  on public.vault_deals (created_by, client_id)
  where client_id is not null;
create index if not exists vault_deals_created_by_idx
  on public.vault_deals (created_by);
create index if not exists vault_deals_personal_idx
  on public.vault_deals (created_by, created_at desc)
  where organization_id is null;
create index if not exists vault_deals_org_idx
  on public.vault_deals (organization_id, created_at desc)
  where organization_id is not null;

-- 4. updated_at is set by the database on every update ------------------------------
create or replace function private.vault_deals_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists vault_deals_set_updated_at on public.vault_deals;
create trigger vault_deals_set_updated_at
  before update on public.vault_deals
  for each row execute function private.vault_deals_set_updated_at();

-- 5. Deleting an account deletes that person's personal deals -----------------------
-- BEFORE DELETE, so it runs before the foreign key's "set null" (an AFTER action).
-- Organization deals are left for the foreign key: created_by becomes null.
create or replace function private.vault_delete_personal_deals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  delete from public.vault_deals d
   where d.organization_id is null
     and d.created_by = old.id;
  return old;
end;
$function$;

drop trigger if exists vault_delete_personal_deals on auth.users;
create trigger vault_delete_personal_deals
  before delete on auth.users
  for each row execute function private.vault_delete_personal_deals();

-- 6. Read access: RLS (the browser gets SELECT only) ----------------------------------
alter table public.vault_deals enable row level security;

drop policy if exists "Owners can view their personal deals" on public.vault_deals;
create policy "Owners can view their personal deals"
  on public.vault_deals
  for select
  to authenticated
  using (organization_id is null and created_by = (select auth.uid()));

drop policy if exists "Members can view organization deals" on public.vault_deals;
create policy "Members can view organization deals"
  on public.vault_deals
  for select
  to authenticated
  using (organization_id is not null
         and (select private.org_can(organization_id, 'view_vault')));

-- 7. Which deal may the caller change? ------------------------------------------------
-- Locks the organization row (FOR SHARE, the same order as Phase 114: organization
-- first) and then the deal (FOR UPDATE). Returns the deal, or refuses:
--   not_found   no such deal, someone else's personal deal, or not a member
--   not_allowed a member without manage_vault, and not their own deal (or no edit_vault)
create or replace function private.vault_deal_for_change(p_id uuid, p_uid uuid)
returns public.vault_deals
language plpgsql
set search_path = ''
as $function$
declare
  v_org  uuid;
  v_deal public.vault_deals;
begin
  select d.organization_id into v_org
    from public.vault_deals d
   where d.id = p_id;
  if not found then
    perform private.vault_error('not_found');
  end if;
  if v_org is not null then
    perform 1 from public.organizations o where o.id = v_org for share;
  end if;

  select d.* into v_deal
    from public.vault_deals d
   where d.id = p_id
     for update;
  if not found then
    perform private.vault_error('not_found');
  end if;

  if v_deal.organization_id is null then
    if v_deal.created_by is distinct from p_uid then
      perform private.vault_error('not_found');
    end if;
  elsif private.org_role(v_deal.organization_id) is null then
    perform private.vault_error('not_found');
  elsif not (coalesce(private.org_can(v_deal.organization_id, 'manage_vault'), false)
             or (v_deal.created_by is not distinct from p_uid
                 and coalesce(private.org_can(v_deal.organization_id, 'edit_vault'), false))) then
    perform private.vault_error('not_allowed');
  end if;
  return v_deal;
end;
$function$;

-- 8. Write functions (the only way the app changes deals) ----------------------------

-- p_organization_id null = a personal deal. Otherwise you need edit_vault there.
create or replace function public.create_vault_deal(
  p_organization_id uuid,
  p_calculator_type text,
  p_title           text,
  p_inputs          jsonb,
  p_results         jsonb,
  p_tags            text[] default '{}')
returns public.vault_deals
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid     uuid   := private.require_uid();
  v_type    text   := btrim(coalesce(p_calculator_type, ''));
  v_title   text   := btrim(coalesce(p_title, ''));
  v_tags    text[] := private.vault_clean_tags(p_tags);
  v_limits  record;
  v_count   integer;
  v_problem text;
  v_deal    public.vault_deals;
begin
  if p_organization_id is not null then
    perform 1 from public.organizations o where o.id = p_organization_id for share;
    if not found or private.org_role(p_organization_id) is null then
      perform private.vault_error('not_found');
    end if;
    if not coalesce(private.org_can(p_organization_id, 'edit_vault'), false) then
      perform private.vault_error('not_allowed');
    end if;
  end if;

  select vl.* into v_limits from private.vault_limits(v_uid, p_organization_id) vl;
  v_problem := private.vault_problem(v_type, v_title, p_inputs, p_results, v_tags, v_limits.vl_deal_bytes);
  if v_problem is not null then
    perform private.vault_error(v_problem);
  end if;

  perform private.vault_lock(v_uid, p_organization_id);
  if p_organization_id is null then
    select count(*)::integer into v_count
      from public.vault_deals d
     where d.organization_id is null and d.created_by = v_uid;
    if v_count >= v_limits.vl_user_deals then
      perform private.vault_error('vault_full');
    end if;
  else
    select count(*)::integer into v_count
      from public.vault_deals d
     where d.organization_id = p_organization_id;
    if v_count >= v_limits.vl_org_deals then
      perform private.vault_error('vault_full');
    end if;
  end if;

  insert into public.vault_deals (organization_id, created_by, calculator_type, title, inputs, results, tags)
  values (p_organization_id, v_uid, v_type, v_title, p_inputs, p_results, v_tags)
  returning * into v_deal;
  return v_deal;
end;
$function$;

-- Any argument left null keeps its current value. The size is checked only when
-- inputs or results change (a lowered cap never blocks a rename).
create or replace function public.update_vault_deal(
  p_id      uuid,
  p_title   text   default null,
  p_tags    text[] default null,
  p_inputs  jsonb  default null,
  p_results jsonb  default null)
returns public.vault_deals
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid     uuid := private.require_uid();
  v_deal    public.vault_deals;
  v_title   text;
  v_tags    text[];
  v_inputs  jsonb;
  v_results jsonb;
  v_limits  record;
  v_problem text;
begin
  v_deal := private.vault_deal_for_change(p_id, v_uid);

  v_title   := case when p_title is null then v_deal.title else btrim(p_title) end;
  v_tags    := case when p_tags is null then v_deal.tags else private.vault_clean_tags(p_tags) end;
  v_inputs  := coalesce(p_inputs, v_deal.inputs);
  v_results := coalesce(p_results, v_deal.results);

  select vl.* into v_limits from private.vault_limits(v_uid, v_deal.organization_id) vl;
  v_problem := private.vault_problem(
                 v_deal.calculator_type, v_title, v_inputs, v_results, v_tags,
                 case when p_inputs is null and p_results is null then null
                      else v_limits.vl_deal_bytes end);
  if v_problem is not null then
    perform private.vault_error(v_problem);
  end if;

  update public.vault_deals d
     set title   = v_title,
         tags    = v_tags,
         inputs  = v_inputs,
         results = v_results
   where d.id = v_deal.id
  returning d.* into v_deal;
  return v_deal;
end;
$function$;

create or replace function public.delete_vault_deal(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid  uuid := private.require_uid();
  v_deal public.vault_deals;
begin
  v_deal := private.vault_deal_for_change(p_id, v_uid);
  delete from public.vault_deals d where d.id = v_deal.id;
end;
$function$;

-- Imports deals saved in this browser into the caller's PERSONAL vault.
-- p_deals: a JSON array of deals in the browser's shape:
--   { "id" or "client_id", "calculator_type", "title", "inputs", "results",
--     "tags" (optional), "created_at" (optional) }   Anything else (share_token) is ignored.
-- Per deal: skipped if this person already has a deal with that id (so a second run
-- imports nothing twice), failed with a reason if it is not valid, too big, or the
-- vault is full. One bad deal never stops the others.
-- created_at is kept when it is a valid time no more than a day ahead, else now().
-- At most vl_user_deals (500) deals per call, else import_too_big.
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

-- 9. Copy saved_calculations into the Vault (admin only, safe to re-run) -------------
-- Run in the SQL editor: select * from private.copy_saved_calculations_to_vault();
-- Every saved_calculations row becomes a personal deal of its user, with the same
-- title, calculator, inputs, results and created_at. client_id = 'saved_calculations:<id>',
-- so a row already copied is skipped. saved_calculations itself is never changed.
-- Lenient with old data: a missing title uses the calculator name, a title over 200
-- characters is cut to 200, null inputs/results become {}.
-- Returns one row per outcome:
--   copied, already_copied, no_user (the user no longer exists), invalid,
--   too_big (over the size cap), vault_full (that person already has 500), failed.
-- Note: if a person deletes a copied deal and this is run again, it is copied again.
-- Run it before the app stops writing saved_calculations, not after.
create or replace function private.copy_saved_calculations_to_vault()
returns table (copy_outcome text, copy_count integer)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row      record;
  v_uid      uuid;
  v_client   text;
  v_type     text;
  v_title    text;
  v_inputs   jsonb;
  v_results  jsonb;
  v_created  timestamptz;
  v_limits   record;
  v_count    integer;
  v_problem  text;
  v_copied   integer := 0;
  v_already  integer := 0;
  v_no_user  integer := 0;
  v_invalid  integer := 0;
  v_too_big  integer := 0;
  v_full     integer := 0;
  v_failed   integer := 0;
begin
  if to_regclass('public.saved_calculations') is null then
    return query select 'no saved_calculations table'::text, 0;
    return;
  end if;

  -- Holds off app writes to the Vault while copying, so the caps hold.
  lock table public.vault_deals in share row exclusive mode;

  for v_row in execute
    'select s.id::text                  as src_id,
            s.user_id::text             as src_user,
            s.calculator_type::text     as src_type,
            s.title::text               as src_title,
            to_jsonb(s.inputs)          as src_inputs,
            to_jsonb(s.results)         as src_results,
            s.created_at::text          as src_created
       from public.saved_calculations s
      order by s.created_at nulls last, s.id::text'
  loop
    if v_row.src_id is null then
      v_invalid := v_invalid + 1;
      continue;
    end if;
    v_client := 'saved_calculations:' || v_row.src_id;

    v_uid := null;
    begin
      v_uid := v_row.src_user::uuid;
    exception when others then
      v_uid := null;
    end;
    if v_uid is null or not exists (select 1 from auth.users u where u.id = v_uid) then
      v_no_user := v_no_user + 1;
      continue;
    end if;

    if exists (select 1 from public.vault_deals d
                where d.created_by = v_uid and d.client_id = v_client) then
      v_already := v_already + 1;
      continue;
    end if;

    v_type  := btrim(coalesce(v_row.src_type, ''));
    v_title := btrim(left(btrim(coalesce(v_row.src_title, '')), 200));
    if v_title = '' then
      v_title := btrim(left(v_type, 200));
    end if;
    v_inputs  := coalesce(v_row.src_inputs, '{}'::jsonb);
    v_results := coalesce(v_row.src_results, '{}'::jsonb);
    if jsonb_typeof(v_inputs) = 'null' then v_inputs := '{}'::jsonb; end if;
    if jsonb_typeof(v_results) = 'null' then v_results := '{}'::jsonb; end if;

    select vl.* into v_limits from private.vault_limits(v_uid, null) vl;
    v_problem := private.vault_problem(v_type, v_title, v_inputs, v_results, '{}'::text[], v_limits.vl_deal_bytes);
    if v_problem is null then
      select count(*)::integer into v_count
        from public.vault_deals d
       where d.organization_id is null and d.created_by = v_uid;
      if v_count >= v_limits.vl_user_deals then
        v_problem := 'vault_full';
      end if;
    end if;

    if v_problem = 'invalid_deal' then
      v_invalid := v_invalid + 1;
    elsif v_problem = 'deal_too_big' then
      v_too_big := v_too_big + 1;
    elsif v_problem = 'vault_full' then
      v_full := v_full + 1;
    else
      v_created := null;
      begin
        v_created := v_row.src_created::timestamptz;
      exception when others then
        v_created := null;
      end;
      begin
        insert into public.vault_deals
          (organization_id, created_by, calculator_type, title, inputs, results, tags, client_id, created_at)
        values (null, v_uid, v_type, v_title, v_inputs, v_results, '{}'::text[], v_client,
                coalesce(v_created, now()));
        v_copied := v_copied + 1;
      exception when others then
        v_failed := v_failed + 1;
      end;
    end if;
  end loop;

  return query values
    ('copied'::text,   v_copied),
    ('already_copied', v_already),
    ('no_user',        v_no_user),
    ('invalid',        v_invalid),
    ('too_big',        v_too_big),
    ('vault_full',     v_full),
    ('failed',         v_failed);
end;
$function$;

-- 10. Grants ------------------------------------------------------------------------
-- New tables and functions get default privileges, so everything is revoked first.
-- Nobody gets TRUNCATE, REFERENCES or TRIGGER on vault_deals.
revoke all on table public.vault_deals from public, anon, authenticated, service_role;
grant select on table public.vault_deals to authenticated;
grant select, insert, update, delete on table public.vault_deals to service_role;

revoke all on function
  private.vault_limits(uuid, uuid),
  private.vault_tags_ok(text[]),
  private.vault_clean_tags(text[]),
  private.vault_problem(text, text, jsonb, jsonb, text[], integer),
  private.vault_error(text),
  private.vault_lock(uuid, uuid),
  private.vault_deal_for_change(uuid, uuid),
  private.vault_deals_set_updated_at(),
  private.vault_delete_personal_deals(),
  private.copy_saved_calculations_to_vault()
  from public, anon, authenticated;

-- The CHECK constraint calls vault_tags_ok as whoever writes the row. The app writes
-- through the functions above (as their owner); service_role may write directly.
grant execute on function private.vault_tags_ok(text[]) to service_role;

-- Phase 115 note: a policy that uses org_can needs EXECUTE for authenticated.
-- anon keeps nothing (and has no USAGE on schema private).
revoke all on function private.org_can(uuid, text) from public, anon;
grant execute on function private.org_can(uuid, text) to authenticated;

revoke all on function
  public.create_vault_deal(uuid, text, text, jsonb, jsonb, text[]),
  public.update_vault_deal(uuid, text, text[], jsonb, jsonb),
  public.delete_vault_deal(uuid),
  public.import_vault_deals(jsonb)
  from public, anon, authenticated;
grant execute on function
  public.create_vault_deal(uuid, text, text, jsonb, jsonb, text[]),
  public.update_vault_deal(uuid, text, text[], jsonb, jsonb),
  public.delete_vault_deal(uuid),
  public.import_vault_deals(jsonb)
  to authenticated;

-- 11. saved_calculations: close anon and TRUNCATE (table and policies stay) -----------
do $phase117$
declare
  v_rls boolean;
begin
  if to_regclass('public.saved_calculations') is null then
    raise notice 'Phase 117: public.saved_calculations does not exist, grants not changed.';
    return;
  end if;
  revoke all on table public.saved_calculations from public, anon, authenticated;
  grant select, insert, update, delete on table public.saved_calculations to authenticated;

  select c.relrowsecurity into v_rls from pg_class c where c.oid = 'public.saved_calculations'::regclass;
  if not v_rls then
    raise warning 'Phase 117: RLS is OFF on public.saved_calculations. Signed-in users can reach every row. Tell the developer before going on.';
  end if;
end
$phase117$;

-- 12. Dead Phase 18 tables: dropped ONLY when empty ------------------------------------
do $phase117$
declare
  v_n bigint;
begin
  if to_regclass('public.shared_links') is not null then
    lock table public.shared_links in access exclusive mode;
    execute 'select count(*) from public.shared_links' into v_n;
    if v_n = 0 then
      begin
        drop table public.shared_links;
        raise notice 'Phase 117: public.shared_links was empty and has been dropped.';
      exception when dependent_objects_still_exist then
        raise warning 'Phase 117: public.shared_links is empty but NOT dropped: other objects depend on it (%).', sqlerrm;
      end;
    else
      raise warning 'Phase 117: public.shared_links holds % rows and was NOT dropped.', v_n;
    end if;
  end if;

  if to_regclass('public.deals') is not null then
    lock table public.deals in access exclusive mode;
    execute 'select count(*) from public.deals' into v_n;
    if v_n = 0 then
      begin
        drop table public.deals;
        raise notice 'Phase 117: public.deals was empty and has been dropped.';
      exception when dependent_objects_still_exist then
        raise warning 'Phase 117: public.deals is empty but NOT dropped: other objects depend on it (%).', sqlerrm;
      end;
    else
      raise warning 'Phase 117: public.deals holds % rows and was NOT dropped.', v_n;
    end if;
  end if;
end
$phase117$;

-- Tell the API to pick up the new table and functions (sent on commit).
notify pgrst, 'reload schema';

commit;
