// Phase 130: POST /api/billing/polar-portal
//
// A signed-in person asks for a link to their own Polar customer portal (change card, cancel,
// invoices). The browser sends ONLY its Supabase login token. The body and the query are never
// read, so nobody can name another person. Design: docs/billing/PHASE130_BILLING_PAGE.md
//   answer    200 {"url": "https://...polar.sh/..."}   nothing else, never a Polar response
//
// Errors: body {"error": <code>, "message": <short text>}, header X-Billing-Reason: <reason>.
//   405 method_not_allowed
//   401 not_signed_in           no_token, bad_token_shape, supabase_rejected, supabase_no_user
//   404 no_polar_subscription   no subscription, or not one from the current POLAR_SERVER
//   409 manual_plan             a plan given by us by hand: nothing to manage at Polar
//   502 portal_failed           polar_unreachable, polar_error, polar_bad_answer, unexpected_error
//   503 billing_not_configured  server_not_configured, polar_not_configured, polar_token_scope
//   503 billing_unavailable     supabase_unreachable, supabase_error, subscription_unreadable
//
// Settings (server only): SUPABASE_URL and SUPABASE_ANON_KEY (or their VITE_ names),
// SUPABASE_SERVICE_ROLE_KEY, POLAR_SERVER, and POLAR_ACCESS_TOKEN, which needs the Polar scope
// customer_sessions:write.
//
// The portal link works like a password for that person's billing: it is never logged or cached.
// Logs: one short reason line per error. Never a link, token, body or user id.
import { polarProvider } from "../_lib/polarProducts.js";
import {
  POLAR_API_BASE,
  POLAR_API_VERSION,
  REASON_HEADER,
  bearerToken,
  callJson,
  httpsUrl,
  isPolarCheckoutUrl,
  nonEmpty,
  verifiedUser,
} from "./polar-checkout.js";

export const config = { api: { bodyParser: false } };

const ERRORS = Object.freeze({
  method_not_allowed: [405, "Use POST."],
  not_signed_in: [401, "Please sign in first."],
  no_polar_subscription: [404, "There is no subscription to manage."],
  manual_plan: [409, "Your plan is managed directly with us."],
  portal_failed: [502, "The billing portal could not be opened. Please try again later."],
  billing_not_configured: [503, "Billing is not configured."],
  billing_unavailable: [503, "Billing is temporarily unavailable. Please try again later."],
});

// At most one of a person's rows has one of these (database rule, Phase 120).
const LIVE = ["trialing", "active", "past_due", "paused"];

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function refuse(res, log, code, reason = code, upstreamStatus = null) {
  const [status, message] = ERRORS[code];
  log.error(`Polar portal: ${status} reason=${reason} upstream_status=${upstreamStatus ?? "none"}`);
  if (status === 405) res.setHeader("Allow", "POST");
  res.setHeader(REASON_HEADER, reason);
  return sendJson(res, status, { error: code, message });
}

/**
 * The route, with its outside world passed in (tests give a fake fetch and env).
 * @param {{ fetch?: typeof fetch, env?: Record<string, string | undefined>, log?: Pick<Console, "error"> }} deps
 */
export async function handlePolarPortal(req, res, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const env = deps.env ?? process.env;
  const log = deps.log ?? console;

  if (req.method !== "POST") return refuse(res, log, "method_not_allowed");

  const supabaseUrl = httpsUrl(nonEmpty(env.SUPABASE_URL) ?? env.VITE_SUPABASE_URL)?.replace(/\/+$/, "");
  const anonKey = nonEmpty(env.SUPABASE_ANON_KEY) ?? nonEmpty(env.VITE_SUPABASE_ANON_KEY);
  const serviceKey = nonEmpty(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return refuse(res, log, "billing_not_configured", "server_not_configured");
  }

  const bearer = bearerToken(req);
  if (!bearer.token) return refuse(res, log, "not_signed_in", bearer.reason);
  const user = await verifiedUser(fetchImpl, { url: supabaseUrl, anonKey }, bearer.token);
  if (!user.ok) return refuse(res, log, user.code, user.reason, user.call.status);

  const provider = polarProvider(env.POLAR_SERVER);
  const polarToken = nonEmpty(env.POLAR_ACCESS_TOKEN);
  if (!provider || !polarToken) return refuse(res, log, "billing_not_configured", "polar_not_configured");

  // The service role skips row security, so the user_id filter is what keeps this to one person.
  const query = new URLSearchParams({
    select: "provider,status",
    user_id: `eq.${user.userId}`,
    order: "created_at.desc",
  });
  let found;
  try {
    found = await callJson(fetchImpl, `${supabaseUrl}/rest/v1/subscriptions?${query}`, {
      method: "GET",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: "application/json" },
    });
  } catch {
    return refuse(res, log, "billing_unavailable", "subscription_unreadable");
  }
  if (!found.ok || !Array.isArray(found.data)) {
    return refuse(res, log, "billing_unavailable", "subscription_unreadable", found.status);
  }
  // The live one, else the newest ended one (its invoices are still in the portal).
  const subscription = found.data.find((row) => LIVE.includes(row.status)) ?? found.data[0];
  if (subscription?.provider === "manual") return refuse(res, log, "manual_plan");
  if (subscription?.provider !== provider) return refuse(res, log, "no_polar_subscription");

  let session;
  try {
    session = await callJson(fetchImpl, `${POLAR_API_BASE[env.POLAR_SERVER]}/customer-sessions/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${polarToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Polar-Version": POLAR_API_VERSION,
      },
      body: JSON.stringify({ external_customer_id: user.userId }),
    });
  } catch {
    return refuse(res, log, "portal_failed", "polar_unreachable");
  }
  if (session.status === 401 || session.status === 403) {
    return refuse(res, log, "billing_not_configured", "polar_token_scope", session.status);
  }
  if (!session.ok) return refuse(res, log, "portal_failed", "polar_error", session.status);
  const url = session.data?.customer_portal_url;
  if (!isPolarCheckoutUrl(url)) return refuse(res, log, "portal_failed", "polar_bad_answer", session.status);
  return sendJson(res, 200, { url });
}

export default async function handler(req, res) {
  try {
    return await handlePolarPortal(req, res);
  } catch {
    // Never echo the error: it could hold request details.
    if (!res.headersSent) return refuse(res, console, "portal_failed", "unexpected_error");
  }
}
