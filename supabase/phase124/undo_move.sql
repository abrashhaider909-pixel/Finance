-- Phase 124 undo of the licence move (RUN_3b_move.sql). Run only to roll the move back.
-- Paste all of it and click Run, in the SQL editor (as postgres: service_role has no
-- DELETE on public.subscriptions, on purpose). Safe to run twice: the second run deletes
-- nothing and says so.
--
-- What it does, in ONE transaction:
--   * deletes EXACTLY the subscriptions listed in private.licence_move_log (matched by
--     their id AND their person AND provider 'manual'), nothing else;
--   * then deletes the log rows.
-- public.licenses and public.profiles are never touched (the move never changed them).
-- Afterwards the person is back on Free until another subscription is added, and
-- RUN_3b_move.sql may be run again.
--
-- Result: one row  listed | deleted | log_rows_left
--   after a move:  1 | 1 | 0          second run:  0 | 0 | 0
--
-- The block between "do $undo$" and "$undo$;" is copied unchanged into RUN_2_proof.sql,
-- which runs it in a rolled-back test.

begin;

do $undo$
declare
  v_listed  integer;
  v_deleted integer;
begin
  perform set_config('phase124.undo_listed', '0', false);
  perform set_config('phase124.undo_deleted', '0', false);

  if to_regclass('private.licence_move_log') is null then
    raise exception 'PHASE 124 UNDO MOVE STOPPED: private.licence_move_log does not exist (RUN_1 was not run, or undo.sql already ran). Nothing was changed.';
  end if;

  lock table private.licence_move_log in exclusive mode;
  select count(*) into v_listed from private.licence_move_log;

  with gone as (
    delete from public.subscriptions s
     using private.licence_move_log m
     where s.id = m.subscription_id
       and s.user_id = m.user_id
       and s.provider = 'manual'
    returning s.id
  )
  select count(*) into v_deleted from gone;

  -- Every listed subscription must be gone now (deleted here, or already gone before).
  if exists (select 1 from public.subscriptions s join private.licence_move_log m on m.subscription_id = s.id) then
    raise exception 'PHASE 124 UNDO MOVE STOPPED: a listed subscription no longer matches its log row. Nothing was changed.';
  end if;

  delete from private.licence_move_log;

  perform set_config('phase124.undo_listed', v_listed::text, false);
  perform set_config('phase124.undo_deleted', v_deleted::text, false);
  raise notice 'PHASE 124 UNDO MOVE: % listed, % subscription(s) deleted.', v_listed, v_deleted;
end
$undo$;

commit;

-- The summary (one row; no email, key or id).
select coalesce(nullif(current_setting('phase124.undo_listed', true), ''), '0')::int as listed,
       coalesce(nullif(current_setting('phase124.undo_deleted', true), ''), '0')::int as deleted,
       (select count(*) from private.licence_move_log)::int as log_rows_left;
