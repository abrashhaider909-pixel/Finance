// Phase 129: POST /api/billing/polar-webhook
//
// Polar sends a message here when a subscription changes. This route checks the signature,
// translates the message into our words and hands it to ONE database function,
// public.billing_apply_event (Phase 129) -> private.apply_billing_event (Phase 128). That
// function decides the plan from our own price table; nothing in the message can name a plan.
// Design: docs/billing/PHASE129_POLAR_WEBHOOK.md
//
// Answers (header "X-Billing-Reason: <code>" on every error; the body never has details):
//   200  recorded, or nothing to do (Polar must not send it again)
//   400  unreadable_body, invalid_json
//   401  no_signature_headers, bad_timestamp, bad_signature
//   405  method_not_allowed
//   500  database_failed, database_timeout, unexpected_error   (Polar tries again later)
//   503  server_not_configured, polar_not_configured
//
// Settings (server only; never VITE_ / NEXT_PUBLIC_, except the public Supabase URL):
//   POLAR_WEBHOOK_SECRET        the signing secret Polar shows for this webhook endpoint
//   POLAR_SERVER                "production" -> provider polar, "sandbox" -> polar_sandbox
//   SUPABASE_URL                (if unset: VITE_SUPABASE_URL, as in polar-checkout.js)
//   SUPABASE_SERVICE_ROLE_KEY   the only role that may call the database function
//
// Logs: one line per message with the event type, a result word and a reason code. Never the
// body, a person, an id, the signature or a secret.
//
// Polar docs (read 3 Dec 2026):
//   https://polar.sh/docs/integrate/webhooks/delivery   signature, retries, 10 s limit
//   https://polar.sh/docs/integrate/webhooks/events     when each event is sent
import crypto from "node:crypto";
import { polarProvider } from "../_lib/polarProducts.js";

// The signature covers the exact bytes Polar sent, so the body must not be parsed for us.
export const config = { api: { bodyParser: false } };

export const REASON_HEADER = "X-Billing-Reason";
const MAX_BODY_BYTES = 1_000_000;
const MAX_CLOCK_DIFFERENCE_SECONDS = 5 * 60;
const MIN_SECRET_LENGTH = 24; // Polar's secrets are longer; this stops placeholders.
const DATABASE_TIMEOUT_MS = 7_000; // Polar gives up after 10 seconds.

/**
 * The events we act on. Polar also sends subscription.updated along with every other
 * subscription event (paused, resumed, cycled, ...), so those changes arrive too.
 */
export const HANDLED_EVENTS = Object.freeze([
  "subscription.created",
  "subscription.updated",
  "subscription.active",
  "subscription.canceled",
  "subscription.uncanceled",
  "subscription.revoked",
  "subscription.past_due",
]);

/**
 * Polar's status word -> ours. Not listed (incomplete, incomplete_expired, trial_ended, or a
 * word Polar adds later): nothing is written.
 */
export const STATUS_MAP = Object.freeze({
  trialing: "trialing",
  active: "active",
  past_due: "past_due",
  paused: "paused",
  canceled: "canceled",
  // All payment retries failed: access has ended. Ignoring it would leave the row "live", so
  // the person would keep the plan unpaid and could not buy again.
  unpaid: "canceled",
});

/** Every answer of the database function. All of them mean: do not send it again. */
const DATABASE_RESULTS = new Set([
  "applied",
  "duplicate",
  "ignored_sandbox",
  "ignored_stale",
  "ignored_unhandled_type",
  "ignored_unknown_product",
  "ignored_unknown_user",
  "rejected",
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

const nonEmpty = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
// The text is passed on unchanged: a JS Date would drop the microseconds that order events.
const isoTime = (value) =>
  typeof value === "string" && ISO_TIME.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;

function send(res, status, payload, reason) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (reason) res.setHeader(REASON_HEADER, reason);
  res.end(JSON.stringify(payload));
}

async function readRawBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("too large");
    chunks.push(buffer);
  }
  if (size === 0) throw new Error("empty");
  return Buffer.concat(chunks);
}

/**
 * The signing keys one secret can mean, in the order they are tried:
 *   1. created on or after 8 Sep 2026: drop "whsec_", base64-decode the rest
 *   2. created before that: the whole secret text as UTF-8 bytes. (Polar's SDK base64-encodes
 *      the text and the Standard Webhooks library decodes it again: the same bytes.)
 */
export function signingKeys(secret) {
  const keys = [];
  const encoded = /^whsec_([A-Za-z0-9+/]+={0,2})$/.exec(secret)?.[1];
  if (encoded) keys.push(Buffer.from(encoded, "base64"));
  keys.push(Buffer.from(secret, "utf8"));
  return keys;
}

/** null if the message really comes from Polar, else the reason code. */
export function signatureProblem(headers, rawBody, secret, nowMs) {
  const id = headers?.["webhook-id"];
  const timestamp = headers?.["webhook-timestamp"];
  const signature = headers?.["webhook-signature"];
  if (!nonEmpty(id) || !nonEmpty(timestamp) || !nonEmpty(signature)) return "no_signature_headers";

  if (!/^\d{1,12}$/.test(timestamp)) return "bad_timestamp";
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > MAX_CLOCK_DIFFERENCE_SECONDS) return "bad_timestamp";

  const supplied = signature
    .split(" ")
    .filter((entry) => /^v1,[A-Za-z0-9+/]{43}=$/.test(entry))
    .map((entry) => Buffer.from(entry.slice(3), "base64"));
  const matches = signingKeys(secret).some((key) => {
    const expected = crypto.createHmac("sha256", key).update(`${id}.${timestamp}.`).update(rawBody).digest();
    return supplied.some((candidate) => crypto.timingSafeEqual(candidate, expected));
  });
  return matches ? null : "bad_signature";
}

/**
 * A verified message -> { args } for the database function, or { skip: reason } when nothing
 * must be written. The plan, and any name or email, are never read.
 */
export function translateEvent(payload, { provider, eventId, timestamp }) {
  if (!HANDLED_EVENTS.includes(payload?.type)) return { skip: "unhandled_event_type" };
  const data = payload.data;

  // Our own user id, sent to Polar by polar-checkout.js.
  const userId = data?.customer?.external_id ?? data?.metadata?.user_id;
  if (typeof userId !== "string" || !UUID.test(userId)) return { skip: "no_valid_user_id" };

  if (typeof data.status !== "string" || !Object.hasOwn(STATUS_MAP, data.status)) {
    return { skip: "status_not_mapped" };
  }

  return {
    args: {
      p_provider: provider,
      p_event_id: eventId,
      p_event_type: payload.type,
      // When the subscription changed, NOT when this was delivered: a late retry of an old
      // message must still look old.
      p_occurred_at:
        isoTime(data.modified_at) ?? isoTime(data.created_at) ?? new Date(Number(timestamp) * 1000).toISOString(),
      p_provider_subscription_id: nonEmpty(data.id),
      p_user_id: userId.toLowerCase(),
      p_polar_product_id: nonEmpty(data.product_id) ?? nonEmpty(data.product?.id),
      p_status: STATUS_MAP[data.status],
      // Phase 131: at a renewal Polar moves current_period_end a whole period ahead BEFORE the
      // payment succeeds. The database's 7 days of grace must count from the failed payment.
      p_current_period_end:
        (data.status === "past_due" ? isoTime(data.past_due_at) : null) ?? isoTime(data.current_period_end),
      p_cancel_at_period_end: typeof data.cancel_at_period_end === "boolean" ? data.cancel_at_period_end : null,
    },
  };
}

/** Calls public.billing_apply_event. Returns its result word; throws for any problem. */
export async function applyBillingEvent(args, { fetch: fetchImpl, url, serviceKey }) {
  const response = await fetchImpl(`${url}/rest/v1/rpc/billing_apply_event`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(DATABASE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("database refused");
  const result = await response.json();
  if (!DATABASE_RESULTS.has(result)) throw new Error("unexpected database answer");
  return result;
}

function httpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * The route, with its outside world passed in (tests give a fake fetch, env and clock).
 * @param {{ fetch?: typeof fetch, env?: Record<string, string | undefined>, now?: () => number }} deps
 */
export async function handlePolarWebhook(req, res, deps = {}) {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;

  let eventType = "none";
  const line = (result, reason) => `Polar webhook: type=${eventType} result=${result} reason=${reason}`;
  const refuse = (status, reason) => {
    console.error(line("refused", reason));
    return send(res, status, { ok: false }, reason);
  };
  const accept = (result, reason) => {
    console.log(line(result, reason));
    return send(res, 200, { ok: true });
  };

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { ok: false }, "method_not_allowed");
  }

  const secret = nonEmpty(env.POLAR_WEBHOOK_SECRET);
  const url = httpsOrigin(nonEmpty(env.SUPABASE_URL) ?? env.VITE_SUPABASE_URL);
  const serviceKey = nonEmpty(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!secret || secret.length < MIN_SECRET_LENGTH || !url || !serviceKey) return refuse(503, "server_not_configured");
  const provider = polarProvider(env.POLAR_SERVER);
  if (!provider) return refuse(503, "polar_not_configured");

  let rawBody;
  try {
    rawBody = await readRawBody(req);
  } catch {
    return refuse(400, "unreadable_body");
  }

  const problem = signatureProblem(req.headers, rawBody, secret, now());
  if (problem) return refuse(401, problem);

  // From here on the message is really from Polar.
  let payload;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return refuse(400, "invalid_json");
  }
  if (typeof payload?.type === "string") eventType = /^[a-z_.]{1,60}$/.test(payload.type) ? payload.type : "other";

  const event = translateEvent(payload, {
    provider,
    eventId: req.headers["webhook-id"],
    timestamp: req.headers["webhook-timestamp"],
  });
  if (event.skip) return accept("skipped", event.skip);

  let result;
  try {
    result = await applyBillingEvent(event.args, { fetch: deps.fetch ?? globalThis.fetch, url, serviceKey });
  } catch (error) {
    return refuse(500, error?.name === "TimeoutError" ? "database_timeout" : "database_failed");
  }
  return accept(result, "database_answer");
}

export default async function handler(req, res) {
  try {
    return await handlePolarWebhook(req, res);
  } catch {
    // Never echo the error: it could hold message details.
    console.error("Polar webhook: type=none result=refused reason=unexpected_error");
    if (!res.headersSent) return send(res, 500, { ok: false }, "unexpected_error");
  }
}
