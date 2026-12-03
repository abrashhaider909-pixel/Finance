-- Phase 129 undo: removes ONLY the function public.billing_apply_event. No table, no row and no
-- other function is touched, so no billing history is lost. Run in the Supabase SQL editor.
--
-- First switch the webhook off in the Polar dashboard. Without this function the endpoint
-- answers 500 to every subscription message, and Polar keeps retrying.
-- Run this BEFORE supabase/phase128/undo.sql, if you undo both.
-- Safe to run twice: the second run removes nothing.

begin;

drop function if exists public.billing_apply_event(text, text, text, timestamptz, text, uuid, text, text, timestamptz, boolean);

notify pgrst, 'reload schema';

commit;

-- After: must be null.
-- select to_regproc('public.billing_apply_event');
