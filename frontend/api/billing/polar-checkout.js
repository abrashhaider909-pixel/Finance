// Phase 127: POST /api/billing/polar-checkout
//
// A signed-in person asks for a Polar checkout for Basic or Pro. The SERVER decides
// everything that matters: the person (from their verified Supabase login token), the Polar
// product, its currency and the success URL. The browser only names the plan:
//   request   POST, Authorization: Bearer <Supabase access token>, body {"plan":"basic"|"pro"}
//   answer    200 {"url": "https://...polar.sh/..."}   nothing else, never a Polar response
//
// Errors (body {"error": <code>, "message": <short text>}, never details):
//   405 method_not_allowed   anything but POST
//   401 not_signed_in        no token, or Supabase does not accept it
//   400 invalid_request      body is not exactly {"plan": "<text>"}
//   400 plan_not_available   any plan but basic / pro (enterprise, free, team, junk)
//   409 already_subscribed   public.my_plan() says the person already has a paid plan, or
//                            (Phase 132) they have a live subscription with any provider
//   503 billing_not_configured   a setting is missing or wrong (which one is not said)
//   503 billing_unavailable  Supabase could not be asked (fails closed)
//   502 checkout_failed      Polar refused, timed out or answered something unexpected
//
// Settings (secrets are server only; never VITE_ / NEXT_PUBLIC_):
//   SUPABASE_URL, SUPABASE_ANON_KEY   to check the login token and call public.my_plan()
//                                     AS THE PERSON.
//                                     If unset, VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
//                                     are used (Phase 127c): both are public by design.
//   SUPABASE_SERVICE_ROLE_KEY         secret, only to look for a live subscription (Phase 132)
//   POLAR_SERVER                      "production" or "sandbox": API base URL and products
//   POLAR_ACCESS_TOKEN                secret, organization access token of that environment
//   POLAR_CHECKOUT_SUCCESS_URL        fixed https URL Polar sends the buyer to afterwards
//
// Polar API (read 1 Dec 2026):
//   https://polar.sh/docs/api-reference/checkouts/create-session   POST /v1/checkouts/ -> 201
//   https://polar.sh/docs/api-reference/introduction               base URLs, Bearer OAT
//   https://polar.sh/docs/api-reference/versioning                 Polar-Version header
//   https://polar.sh/docs/features/checkout/session                external_customer_id, metadata
// The redirect to the success URL is NOT proof of payment: only the webhook (later phase)
// grants a plan. This route writes nothing anywhere.
//
// Logs: only a fixed reason, an HTTP status number and (Phase 127e) the Supabase host, path
// and short error code, each reduced to a safe shape. Never a token, a body or a user id.
//
// Phase 127d: every 401 and 503 also carries a header "X-Billing-Reason: <code>" (the body is
// unchanged) and writes exactly ONE log line with the same code and the HTTP status Supabase
// gave (or "none"). The codes are fixed words, never secrets:
//   401  no_token               no Authorization header reached the server
//   401  bad_token_shape        a header came, but not "Bearer <token>"
//   401  supabase_rejected      Supabase /auth/v1/user answered 400/401/403/404
//   401  supabase_no_user       Supabase answered OK but without a usable user id
//   503  server_not_configured  Supabase URL / anon key / service key missing, or URL not https
//   503  polar_not_configured   a Polar setting is missing or wrong
//   503  supabase_unreachable   the login check did not answer (network / timeout)
//   503  supabase_error         the login check answered another error (5xx, 429, ...)
//   503  plan_unreadable        public.my_plan() could not be read
//   503  subscription_unreadable  the person's subscriptions could not be read (Phase 132)
// Phase 132: the 409 for a live subscription does the same, with the code already_subscribed.
import { polarProductForPlan } from "../_lib/polarProducts.js";

export const config = { api: { bodyParser: false } };

export const POLAR_API_BASE = Object.freeze({
  production: "https://api.polar.sh/v1",
  sandbox: "https://sandbox-api.polar.sh/v1",
});
/** Pinned so a quarterly Polar release cannot change this call under us. */
export const POLAR_API_VERSION = "2026-10";
/** The only plans this route sells. Enterprise is granted by hand; free and team are not sold. */
export const SELLABLE_PLANS = Object.freeze(["basic", "pro"]);

// A person with one of these cannot get a second subscription (database rule, Phase 120).
export const LIVE = ["trialing", "active", "past_due", "paused"];

const TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 1024;
const MAX_TOKEN_LENGTH = 8192;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/;

const ERRORS = Object.freeze({
  method_not_allowed: [405, "Use POST."],
  not_signed_in: [401, "Please sign in first."],
  invalid_request: [400, "Send only the plan you want."],
  plan_not_available: [400, "This plan cannot be bought online."],
  already_subscribed: [409, "You already have a paid plan."],
  billing_not_configured: [503, "Billing is not configured."],
  billing_unavailable: [503, "Billing is temporarily unavailable. Please try again later."],
  checkout_failed: [502, "Checkout could not be started. Please try again later."],
});

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

export const REASON_HEADER = "X-Billing-Reason";

function fail(res, code, reason) {
  const [status, message] = ERRORS[code];
  if (status === 405) res.setHeader("Allow", "POST");
  if (reason) res.setHeader(REASON_HEADER, reason);
  return sendJson(res, status, { error: code, message });
}

// Phase 127e: the log line also names WHERE the Supabase call went and Supabase's own short
// error code, so a 404 explains itself. Each part is reduced to a safe fixed shape first:
//   supabase_host  host name only (never scheme, user:password, port, path or query)
//   supabase_path  path only (never the query string or #fragment)
//   supabase_code  "error_code" (or else "code") from an ERROR body: letters, digits, _ only,
//                  at most 40 characters; anything else, or no such field, is "none".
// The message text and the body itself are never logged. "none" = no call was made;
// "invalid" = the value did not fit the safe shape.
const SAFE_HOST = /^[a-z0-9.-]{1,253}$/;
const SAFE_PATH = /^\/[A-Za-z0-9/._-]{0,199}$/;
const SAFE_CODE = /^[A-Za-z0-9_]{1,40}$/;
// A word that LOOKS like a key is never logged even if it fits SAFE_CODE: Polar tokens
// (polar_...), Supabase keys (sb_publishable_ / sb_secret_), JWTs (eyJ...).
const KEY_LIKE = /^(polar_|sb_|eyj)/i;

/**
 * Supabase's short error code from a parsed error body, or "none". Never any other text.
 * `secrets` are values this request holds (token, keys): a code found inside one is dropped.
 */
export function supabaseErrorCode(data, secrets = []) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "none";
  for (const key of ["error_code", "code"]) {
    const value = data[key];
    if (typeof value !== "string" || !SAFE_CODE.test(value) || KEY_LIKE.test(value)) continue;
    if (secrets.some((secret) => typeof secret === "string" && secret !== "" && secret.includes(value))) continue;
    return value;
  }
  return "none";
}

/** { host, path } of the URL that was called, each a safe word, "invalid" or "none". */
export function calledUrlParts(calledUrl) {
  if (typeof calledUrl !== "string") return { host: "none", path: "none" };
  try {
    const url = new URL(calledUrl);
    return {
      host: SAFE_HOST.test(url.hostname) ? url.hostname : "invalid",
      path: SAFE_PATH.test(url.pathname) ? url.pathname : "invalid",
    };
  } catch {
    return { host: "invalid", path: "invalid" };
  }
}

/**
 * A 401 / 409 / 503 with its reason, plus ONE log line: the reason, Supabase's status number, and
 * (Phase 127e) the host, path and short error code of the Supabase call. `call` is
 * { status, url, data } or null when Supabase was not called; `secrets` as in supabaseErrorCode.
 */
function failWithReason(res, log, code, reason, call = null, secrets = []) {
  const status = ERRORS[code][0];
  const { host, path } = calledUrlParts(call?.url);
  // Only an error answer's body is looked at; a 2xx body (the user record) never is.
  const isError = typeof call?.status === "number" && (call.status < 200 || call.status > 299);
  const errorCode = isError ? supabaseErrorCode(call.data, secrets) : "none";
  log.error(
    `Polar checkout: ${status} reason=${reason} supabase_status=${call?.status ?? "none"}` +
      ` supabase_host=${host} supabase_path=${path} supabase_code=${errorCode}`,
  );
  return fail(res, code, reason);
}

// Phase 130: the "export"s below let polar-portal.js (and, since Phase 134,
// ../account/delete.js) use the very same login check.
export const nonEmpty = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);

export function httpsUrl(value, maxLength = 2083) {
  const text = nonEmpty(value);
  if (!text || text.length > maxLength) return null;
  try {
    return new URL(text).protocol === "https:" ? text : null;
  } catch {
    return null;
  }
}

/** True only for an https link on polar.sh or one of its subdomains (sandbox.polar.sh). */
export function isPolarCheckoutUrl(value) {
  if (typeof value !== "string" || value.length > 2083) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      (url.hostname === "polar.sh" || url.hostname.endsWith(".polar.sh"))
    );
  } catch {
    return false;
  }
}

/** { token } | { reason: "no_token" | "bad_token_shape" }. */
export function bearerToken(req) {
  const header = req.headers?.authorization;
  if (header === undefined || header === null || header === "") return { reason: "no_token" };
  if (typeof header !== "string" || header.length > MAX_TOKEN_LENGTH + 7) return { reason: "bad_token_shape" };
  const match = BEARER.exec(header);
  return match ? { token: match[1] } : { reason: "bad_token_shape" };
}

export async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("too large");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The plan named in the body, or null if the body is not exactly {"plan": "<text>"}. */
function planFromBody(raw) {
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "plan" || typeof body.plan !== "string") return null;
  return body.plan;
}

/** Everything this route needs from the settings, or null if anything is missing / wrong. */
function polarSettings(env, plan) {
  const server = env.POLAR_SERVER;
  if (!Object.hasOwn(POLAR_API_BASE, server ?? "")) return null;
  const token = nonEmpty(env.POLAR_ACCESS_TOKEN);
  const successUrl = httpsUrl(env.POLAR_CHECKOUT_SUCCESS_URL);
  const product = polarProductForPlan(plan, env);
  if (!token || !successUrl || !product || product.planId !== plan) return null;
  return { base: POLAR_API_BASE[server], token, successUrl, product };
}

export async function callJson(fetchImpl, url, init) {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, ok: response.ok, data };
}

/**
 * The person behind the token: { ok: true, userId, user } | { ok: false, code, reason, status }.
 * code "not_signed_in" (Supabase refused the token) or "billing_unavailable"; reason is the
 * Phase 127d code; status is Supabase's HTTP status (null if it did not answer).
 */
export async function verifiedUser(fetchImpl, supabase, token) {
  const url = `${supabase.url}/auth/v1/user`;
  let result;
  try {
    result = await callJson(fetchImpl, url, {
      method: "GET",
      headers: { apikey: supabase.anonKey, Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
  } catch {
    return { ok: false, code: "billing_unavailable", reason: "supabase_unreachable", call: { status: null, url, data: null } };
  }
  const status = result.status;
  const call = { status, url, data: result.data };
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return { ok: false, code: "not_signed_in", reason: "supabase_rejected", call };
  }
  if (!result.ok) return { ok: false, code: "billing_unavailable", reason: "supabase_error", call };
  const id = result.data?.id;
  if (typeof id !== "string" || !UUID.test(id)) {
    return { ok: false, code: "not_signed_in", reason: "supabase_no_user", call };
  }
  return { ok: true, userId: id.toLowerCase(), user: result.data };
}

/**
 * The person's own plan id from public.my_plan(), called WITH THEIR TOKEN (Phase 124: it
 * answers only for auth.uid(); service_role may not call it). { planId, status }: planId is
 * null if it cannot be read; status is Supabase's HTTP status (null if it did not answer).
 */
async function currentPlanId(fetchImpl, supabase, token) {
  const url = `${supabase.url}/rest/v1/rpc/my_plan`;
  let result;
  try {
    result = await callJson(fetchImpl, url, {
      method: "POST",
      headers: {
        apikey: supabase.anonKey,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: "{}",
    });
  } catch {
    return { planId: null, call: { status: null, url, data: null } };
  }
  const call = { status: result.status, url, data: result.data };
  if (!result.ok) return { planId: null, call };
  const row = Array.isArray(result.data) ? (result.data.length === 1 ? result.data[0] : null) : result.data;
  const planId = row && typeof row === "object" ? row.plan_id : null;
  return { planId: typeof planId === "string" && planId !== "" ? planId : null, call };
}

/**
 * Phase 132: does the person have a live subscription? my_plan says "free" for someone who is
 * paused or past the 7 days of grace, but the database would refuse their second subscription:
 * they would pay and get nothing. { live, call }: live is null if it cannot be read.
 */
async function hasLiveSubscription(fetchImpl, supabaseUrl, serviceKey, userId) {
  // The service role skips row security, so the user_id filter is what keeps this to one person.
  const query = new URLSearchParams({ select: "status", user_id: `eq.${userId}` });
  const url = `${supabaseUrl}/rest/v1/subscriptions?${query}`;
  let result;
  try {
    result = await callJson(fetchImpl, url, {
      method: "GET",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: "application/json" },
    });
  } catch {
    return { live: null, call: { status: null, url, data: null } };
  }
  const call = { status: result.status, url, data: result.data };
  if (!result.ok || !Array.isArray(result.data)) return { live: null, call };
  return { live: result.data.some((row) => LIVE.includes(row?.status)), call };
}

/** Creates the Polar checkout. Returns its URL, or null for any problem (logged by reason only). */
async function createPolarCheckout(fetchImpl, settings, userId, log) {
  const { base, token, successUrl, product } = settings;
  let result;
  try {
    result = await callJson(fetchImpl, `${base}/checkouts/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Polar-Version": POLAR_API_VERSION,
      },
      body: JSON.stringify({
        products: [product.productId],
        external_customer_id: userId,
        metadata: { user_id: userId, plan: product.planId },
        success_url: successUrl,
        currency: product.currency,
        allow_discount_codes: false,
      }),
    });
  } catch (error) {
    log.error("Polar checkout:", error?.name === "TimeoutError" ? "timed out" : "did not answer");
    return null;
  }
  if (result.status !== 201 && result.status !== 200) {
    log.error("Polar checkout: refused with HTTP", result.status);
    return null;
  }
  const url = result.data?.url;
  if (!isPolarCheckoutUrl(url)) {
    log.error("Polar checkout: answer had no usable checkout link");
    return null;
  }
  return url;
}

/**
 * The route, with its outside world passed in (tests give a fake fetch and env).
 * @param {{ fetch?: typeof fetch, env?: Record<string, string | undefined>, log?: Pick<Console, "error"> }} deps
 */
export async function handlePolarCheckout(req, res, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const env = deps.env ?? process.env;
  const log = deps.log ?? console;

  if (req.method !== "POST") return fail(res, "method_not_allowed");

  // Phase 127c: the server names win; if one is unset (empty counts as unset), use the
  // VITE_ name the site already has. Only the URL and the anon key, which are public by design.
  const supabaseUrl = httpsUrl(nonEmpty(env.SUPABASE_URL) ?? env.VITE_SUPABASE_URL)?.replace(/\/+$/, "");
  const anonKey = nonEmpty(env.SUPABASE_ANON_KEY) ?? nonEmpty(env.VITE_SUPABASE_ANON_KEY);
  const serviceKey = nonEmpty(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return failWithReason(res, log, "billing_not_configured", "server_not_configured");
  }
  const supabase = { url: supabaseUrl, anonKey };

  const bearer = bearerToken(req);
  if (!bearer.token) return failWithReason(res, log, "not_signed_in", bearer.reason);
  const token = bearer.token;
  const secrets = [token, anonKey, env.POLAR_ACCESS_TOKEN, serviceKey];
  const user = await verifiedUser(fetchImpl, supabase, token);
  if (!user.ok) return failWithReason(res, log, user.code, user.reason, user.call, secrets);

  let raw;
  try {
    raw = await readBody(req);
  } catch {
    return fail(res, "invalid_request");
  }
  const plan = planFromBody(raw);
  if (plan === null) return fail(res, "invalid_request");
  if (!SELLABLE_PLANS.includes(plan)) return fail(res, "plan_not_available");

  const settings = polarSettings(env, plan);
  if (!settings) return failWithReason(res, log, "billing_not_configured", "polar_not_configured");

  const { planId: currentPlan, call: planCall } = await currentPlanId(fetchImpl, supabase, token);
  if (currentPlan === null) return failWithReason(res, log, "billing_unavailable", "plan_unreadable", planCall, secrets);
  if (currentPlan !== "free") return fail(res, "already_subscribed");

  const { live, call: liveCall } = await hasLiveSubscription(fetchImpl, supabaseUrl, serviceKey, user.userId);
  if (live === null) return failWithReason(res, log, "billing_unavailable", "subscription_unreadable", liveCall, secrets);
  if (live) return failWithReason(res, log, "already_subscribed", "already_subscribed", liveCall, secrets);

  const url = await createPolarCheckout(fetchImpl, settings, user.userId, log);
  if (!url) return fail(res, "checkout_failed");
  return sendJson(res, 200, { url });
}

export default async function handler(req, res) {
  try {
    return await handlePolarCheckout(req, res);
  } catch {
    // Never echo the error: it could hold request details.
    console.error("Polar checkout: unexpected error");
    if (!res.headersSent) return fail(res, "checkout_failed");
  }
}
