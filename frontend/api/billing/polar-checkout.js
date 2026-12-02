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
//   409 already_subscribed   public.my_plan() says the person already has a paid plan
//   503 billing_not_configured   a setting is missing or wrong (which one is not said)
//   503 billing_unavailable  Supabase could not be asked (fails closed)
//   502 checkout_failed      Polar refused, timed out or answered something unexpected
//
// Settings (secrets are server only; never VITE_ / NEXT_PUBLIC_):
//   SUPABASE_URL, SUPABASE_ANON_KEY   to check the login token and call public.my_plan()
//                                     AS THE PERSON (no service-role key is used here).
//                                     If unset, VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
//                                     are used (Phase 127c): both are public by design.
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
// Logs: only a fixed reason and an HTTP status number. Never a token, a body or a user id.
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

function fail(res, code) {
  const [status, message] = ERRORS[code];
  if (status === 405) res.setHeader("Allow", "POST");
  return sendJson(res, status, { error: code, message });
}

const nonEmpty = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);

function httpsUrl(value, maxLength = 2083) {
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

function bearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== "string" || header.length > MAX_TOKEN_LENGTH + 7) return null;
  const match = BEARER.exec(header);
  return match ? match[1] : null;
}

async function readBody(req) {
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

async function callJson(fetchImpl, url, init) {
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
 * The person behind the token: { ok: true, userId } | { ok: false, reason }.
 * reason "not_signed_in" (Supabase refused the token) or "billing_unavailable".
 */
async function verifiedUser(fetchImpl, supabase, token) {
  let result;
  try {
    result = await callJson(fetchImpl, `${supabase.url}/auth/v1/user`, {
      method: "GET",
      headers: { apikey: supabase.anonKey, Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
  } catch {
    return { ok: false, reason: "billing_unavailable", log: "login check did not answer" };
  }
  if (result.status === 400 || result.status === 401 || result.status === 403 || result.status === 404) {
    return { ok: false, reason: "not_signed_in" };
  }
  if (!result.ok) return { ok: false, reason: "billing_unavailable", log: `login check HTTP ${result.status}` };
  const id = result.data?.id;
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, reason: "not_signed_in" };
  return { ok: true, userId: id.toLowerCase() };
}

/**
 * The person's own plan id from public.my_plan(), called WITH THEIR TOKEN (Phase 124: it
 * answers only for auth.uid(); service_role may not call it). null if it cannot be read.
 */
async function currentPlanId(fetchImpl, supabase, token) {
  let result;
  try {
    result = await callJson(fetchImpl, `${supabase.url}/rest/v1/rpc/my_plan`, {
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
    return null;
  }
  if (!result.ok) return null;
  const row = Array.isArray(result.data) ? (result.data.length === 1 ? result.data[0] : null) : result.data;
  const planId = row && typeof row === "object" ? row.plan_id : null;
  return typeof planId === "string" && planId !== "" ? planId : null;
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
  if (!supabaseUrl || !anonKey) {
    log.error("Polar checkout: Supabase settings missing");
    return fail(res, "billing_not_configured");
  }
  const supabase = { url: supabaseUrl, anonKey };

  const token = bearerToken(req);
  if (!token) return fail(res, "not_signed_in");
  const user = await verifiedUser(fetchImpl, supabase, token);
  if (!user.ok) {
    if (user.log) log.error("Polar checkout:", user.log);
    return fail(res, user.reason);
  }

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
  if (!settings) {
    log.error("Polar checkout: Polar settings missing or wrong");
    return fail(res, "billing_not_configured");
  }

  const currentPlan = await currentPlanId(fetchImpl, supabase, token);
  if (currentPlan === null) {
    log.error("Polar checkout: could not read the current plan");
    return fail(res, "billing_unavailable");
  }
  if (currentPlan !== "free") return fail(res, "already_subscribed");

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
