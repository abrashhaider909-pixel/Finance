// Phase 134: POST /api/account/delete
//
// A signed-in person deletes their OWN account, for good. Who they are comes only from their
// verified Supabase login. The body only confirms it: {"email": "<their exact email>"}.
// The same checks apply to everyone, admins and billing test users included.
//   answer    200 {"ok": true}
// Design, and what stays behind: docs/billing/PHASE134_ACCOUNT_DELETION.md
//
// Errors: body {"error": <code>, "message": <short text>}.
//   405 method_not_allowed
//   401 not_signed_in
//   403 two_step_required     they use an authenticator app and have not entered a code
//   400 email_mismatch        the body is not exactly {"email": <their email>}
//   409 active_subscription   a live subscription, from any provider (manual included)
//   409 sole_owner            the only owner of an organization, with or without other members:
//                             without them it would be left with nobody able to open or delete it
//   502 delete_failed         Supabase did not delete the account
//   503 not_configured, unavailable   (fails closed: nothing is deleted)
//
// Settings (server only): SUPABASE_URL and SUPABASE_ANON_KEY (or their VITE_ names) and
// SUPABASE_SERVICE_ROLE_KEY.
// Logs: a fixed reason and an HTTP status number. Never an email, id, token or body.
import { randomUUID } from "node:crypto";
import { LIVE, bearerToken, callJson, httpsUrl, nonEmpty, readBody, verifiedUser } from "../billing/polar-checkout.js";

export const config = { api: { bodyParser: false } };

const ERRORS = Object.freeze({
  method_not_allowed: [405, "Use POST."],
  not_signed_in: [401, "Please sign in first."],
  two_step_required: [403, "Enter a code from your authenticator app first."],
  email_mismatch: [400, "That is not the email address of your account."],
  active_subscription: [
    409,
    "You still have a plan. Cancel it under Billing first. If you have already cancelled, you can delete your account when the paid period ends.",
  ],
  sole_owner: [
    409,
    "You are the only owner of an organization. Make someone else an owner, or delete the organization, first.",
  ],
  delete_failed: [502, "Your account could not be deleted. Please try again later."],
  not_configured: [503, "Account deletion is not configured."],
  unavailable: [503, "Account deletion is temporarily unavailable. Please try again later."],
});

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function logLine(log, status, reason, upstreamStatus) {
  log.error(`Account delete: ${status} reason=${reason} upstream_status=${upstreamStatus ?? "none"}`);
}

function refuse(res, log, code, reason = code, upstreamStatus = null) {
  const [status, message] = ERRORS[code];
  logLine(log, status, reason, upstreamStatus);
  if (status === 405) res.setHeader("Allow", "POST");
  return sendJson(res, status, { error: code, message });
}

/** True only for a body that is exactly {"email": <this email>}. */
async function confirmsEmail(req, email) {
  try {
    const body = JSON.parse(await readBody(req));
    return Object.keys(body).length === 1 && nonEmpty(email) !== null && body.email === email;
  } catch {
    return false;
  }
}

/** Did this login enter an authenticator code? Only for a token Supabase has already accepted. */
function enteredCode(token) {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).aal === "aal2";
  } catch {
    return false;
  }
}

/**
 * The route, with its outside world passed in (tests give a fake fetch and env).
 * @param {{ fetch?: typeof fetch, env?: Record<string, string | undefined>, log?: Pick<Console, "error"> }} deps
 */
export async function handleAccountDelete(req, res, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const env = deps.env ?? process.env;
  const log = deps.log ?? console;

  if (req.method !== "POST") return refuse(res, log, "method_not_allowed");

  const supabaseUrl = httpsUrl(nonEmpty(env.SUPABASE_URL) ?? env.VITE_SUPABASE_URL)?.replace(/\/+$/, "");
  const anonKey = nonEmpty(env.SUPABASE_ANON_KEY) ?? nonEmpty(env.VITE_SUPABASE_ANON_KEY);
  const serviceKey = nonEmpty(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!supabaseUrl || !anonKey || !serviceKey) return refuse(res, log, "not_configured");

  const bearer = bearerToken(req);
  if (!bearer.token) return refuse(res, log, "not_signed_in", bearer.reason);
  const login = await verifiedUser(fetchImpl, { url: supabaseUrl, anonKey }, bearer.token);
  if (!login.ok) {
    const code = login.code === "not_signed_in" ? "not_signed_in" : "unavailable";
    return refuse(res, log, code, login.reason, login.call.status);
  }
  const { userId, user } = login;
  const usesTwoStep = user.factors?.some((factor) => factor.status === "verified");
  if (usesTwoStep && !enteredCode(bearer.token)) return refuse(res, log, "two_step_required");
  if (!(await confirmsEmail(req, user.email))) return refuse(res, log, "email_mismatch");

  // The service role skips row security: the filters below are what keep every call to this person.
  const asService = (path, method, body) =>
    callJson(fetchImpl, `${supabaseUrl}${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  /** Rows of a table, or null if they cannot be read. */
  const rows = async (table, filters) => {
    try {
      const result = await asService(`/rest/v1/${table}?${new URLSearchParams(filters)}`, "GET");
      return result.ok && Array.isArray(result.data) ? result.data : null;
    } catch {
      return null;
    }
  };

  const subscriptions = await rows("subscriptions", { select: "status", user_id: `eq.${userId}` });
  if (!subscriptions) return refuse(res, log, "unavailable", "subscriptions_unreadable");
  if (subscriptions.some((row) => LIVE.includes(row.status))) return refuse(res, log, "active_subscription");

  const owned = await rows("memberships", { select: "organization_id", user_id: `eq.${userId}`, role: "eq.owner" });
  if (!owned) return refuse(res, log, "unavailable", "memberships_unreadable");
  if (owned.length > 0) {
    const ids = owned.map((row) => row.organization_id);
    const others = await rows("memberships", {
      select: "organization_id",
      organization_id: `in.(${ids.join(",")})`,
      user_id: `neq.${userId}`,
      role: "eq.owner",
    });
    if (!others) return refuse(res, log, "unavailable", "memberships_unreadable");
    const shared = new Set(others.map((row) => row.organization_id));
    if (ids.some((id) => !shared.has(id))) return refuse(res, log, "sole_owner");
  }

  // The live profiles table has no link to auth.users, so the database does not delete this row.
  // It goes first: if a step fails, the person can simply try again (an account works without a
  // profile). The other way round, a failure would leave their email behind for good.
  let profile;
  try {
    profile = await asService(`/rest/v1/profiles?id=eq.${userId}`, "DELETE");
  } catch {
    return refuse(res, log, "delete_failed", "profile_unreachable");
  }
  if (!profile.ok) return refuse(res, log, "delete_failed", "profile_error", profile.status);

  let deleted;
  try {
    deleted = await asService(`/auth/v1/admin/users/${userId}`, "DELETE");
  } catch {
    return refuse(res, log, "delete_failed", "supabase_unreachable");
  }
  if (!deleted.ok) return refuse(res, log, "delete_failed", "supabase_error", deleted.status);

  // Organizations keep the invitations they sent, but not this person's address. The account is
  // already gone, so a failure is only logged.
  const invited = new URLSearchParams({ email: `eq.${user.email.toLowerCase()}` });
  try {
    const result = await asService(`/rest/v1/invitations?${invited}`, "PATCH", {
      email: `deleted-${randomUUID()}@deleted.invalid`,
    });
    if (!result.ok) logLine(log, "cleanup", "invitations_left", result.status);
  } catch {
    logLine(log, "cleanup", "invitations_left");
  }
  return sendJson(res, 200, { ok: true });
}

export default async function handler(req, res) {
  try {
    return await handleAccountDelete(req, res);
  } catch {
    // Never echo the error: it could hold request details.
    if (!res.headersSent) return refuse(res, console, "delete_failed", "unexpected_error");
  }
}
