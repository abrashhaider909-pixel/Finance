/**
 * Phase 133: Polar sends buyers to /billing/thanks?customer_session_token=... That token opens
 * the buyer's Polar account, and we do not need it. This removes everything after the path.
 *
 * It runs as soon as it is imported. main.tsx imports it first, so the router, Supabase and the
 * page never see the token. Nothing here reads, stores, sends or logs the values.
 */
if (/^\/billing\/thanks\/?$/i.test(window.location.pathname)) {
  window.history.replaceState(window.history.state, "", window.location.pathname);
}

export {};
