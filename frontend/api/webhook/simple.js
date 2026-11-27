// Payment webhook: the only route that creates licenses.
//
// Provider-neutral flow: verify signature -> read event -> create or revoke license.
// Everything specific to the current provider (Lemon Squeezy) lives in
// SIGNATURE_HEADER and readEvent(). To switch provider, change those two things.
import crypto from "node:crypto";

export const config = { api: { bodyParser: false } };

const SIGNATURE_HEADER = "x-signature"; // hex HMAC-SHA256 of the raw body
const MAX_BODY_BYTES = 1_000_000;
const PLAN_VARIANT_ENV = {
  basic: "LEMONSQUEEZY_BASIC_VARIANT_ID",
  pro: "LEMONSQUEEZY_PRO_VARIANT_ID",
  enterprise: "LEMONSQUEEZY_ENTERPRISE_VARIANT_ID",
};

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readRawBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("Webhook body is too large.");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

export function isValidSignature(rawBody, signature, secret) {
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && crypto.timingSafeEqual(expected, supplied);
}

function text(value) {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

// Lemon Squeezy specific. Returns one of:
//   { action: "create", orderId, email, variantId }  paid, completed order
//   { action: "revoke", orderIds, email }            refund or subscription ended
//   { action: "ignore" }                             anything else
function readEvent(payload) {
  const eventName = payload?.meta?.event_name;
  const data = payload?.data ?? {};
  const attrs = data.attributes ?? {};
  const email = text(attrs.user_email)?.toLowerCase();
  const isTest = attrs.test_mode === true && process.env.LEMONSQUEEZY_ALLOW_TEST_MODE !== "true";
  if (!email || isTest) return { action: "ignore" };

  if (eventName === "order_created" && attrs.status === "paid") {
    const orderId = text(data.id);
    const variantId = text(attrs.first_order_item?.variant_id) ?? text(attrs.variant_id);
    return orderId ? { action: "create", orderId, email, variantId } : { action: "ignore" };
  }
  if (eventName === "order_refunded" && attrs.status === "refunded") {
    const orderIds = [text(data.id)].filter(Boolean);
    return orderIds.length ? { action: "revoke", orderIds, email } : { action: "ignore" };
  }
  if (eventName === "subscription_expired") {
    // Older licenses were keyed by subscription ID, newer ones by order ID.
    const orderIds = [text(attrs.order_id), text(data.id)].filter(Boolean);
    return orderIds.length ? { action: "revoke", orderIds, email } : { action: "ignore" };
  }
  return { action: "ignore" };
}

function planForVariant(variantId) {
  if (!variantId) return null;
  for (const [plan, envName] of Object.entries(PLAN_VARIANT_ENV)) {
    if (text(process.env[envName]) === variantId) return plan;
  }
  return null;
}

async function db(path, method, body, prefer = "return=minimal") {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await fetch(new URL(`/rest/v1/${path}`, process.env.SUPABASE_URL), {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: prefer,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Database request failed with HTTP ${response.status}.`);
  return prefer.includes("return=representation") ? response.json() : null;
}

function profileFilter(email) {
  return `profiles?email=ilike.${encodeURIComponent(email.replace(/[\\%_]/g, "\\$&"))}`;
}

async function setProfilePlan(email, plan) {
  const active = plan !== null;
  await db(profileFilter(email), "PATCH", {
    plan: plan ?? "free",
    tier: plan ?? "free",
    is_pro: plan === "pro" || plan === "enterprise",
    subscription_status: active ? "active" : "inactive",
    updated_at: new Date().toISOString(),
  });
}

async function sendLicenseEmail(to, plan, licenseKey) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM_EMAIL,
      to,
      subject: `Your NoorFinance ${plan} license`,
      html:
        `<p>Thank you for your purchase. Your NoorFinance ${plan} plan is ready.</p>` +
        `<p>License key: <code>${licenseKey}</code></p>` +
        `<p>Activate it at <a href="https://noorfinance.vercel.app/activate">noorfinance.vercel.app/activate</a>.</p>`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`License email failed with HTTP ${response.status}.`);
}

async function createLicense({ orderId, email, variantId }) {
  const plan = planForVariant(variantId);
  if (!plan) throw new Error(`No plan is configured for variant ${variantId}.`);

  const licenseKey = `NF-${plan.toUpperCase()}-${crypto.randomBytes(12).toString("hex").toUpperCase()}`;
  // The unique index on lemon_order_id makes this the duplicate check:
  // a repeated order returns no inserted row.
  const inserted = await db(
    "licenses?on_conflict=lemon_order_id",
    "POST",
    { email, plan, tier: plan, status: "active", lemon_order_id: orderId, license_key: licenseKey, variant_id: variantId },
    "resolution=ignore-duplicates,return=representation",
  );
  if (!Array.isArray(inserted) || inserted.length === 0) return "duplicate";

  try {
    await sendLicenseEmail(email, plan, licenseKey);
  } catch (error) {
    // Undo so the provider's retry can create the license and send the email again.
    await db(`licenses?lemon_order_id=eq.${encodeURIComponent(orderId)}`, "DELETE");
    throw error;
  }
  // The license is created and delivered; a profile sync failure must not trigger
  // a retry (it would be ignored as a duplicate anyway). Activation also sets the profile.
  await setProfilePlan(email, plan).catch((error) => console.error("Profile sync failed:", error.message));
  return "created";
}

async function revokeLicense({ orderIds, email }) {
  const ids = orderIds.map((id) => `"${id.replace(/"/g, "")}"`).join(",");
  await db(`licenses?lemon_order_id=in.(${encodeURIComponent(ids)})`, "PATCH", { status: "inactive" });
  await setProfilePlan(email, null);
  return "revoked";
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }

  // PAYMENT_WEBHOOK_SECRET is preferred; LEMONSQUEEZY_WEBHOOK_SECRET is the legacy name.
  const secret = process.env.PAYMENT_WEBHOOK_SECRET || process.env.LEMONSQUEEZY_WEBHOOK_SECRET;
  const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY", "RESEND_FROM_EMAIL"]
    .filter((name) => !process.env[name]);
  if (!secret) missing.unshift("PAYMENT_WEBHOOK_SECRET (or LEMONSQUEEZY_WEBHOOK_SECRET)");
  if (missing.length) {
    console.error("Payment webhook is missing configuration:", missing.join(", "));
    return sendJson(res, 500, { ok: false, error: "Webhook is not configured." });
  }

  let rawBody;
  try {
    rawBody = await readRawBody(req);
  } catch {
    return sendJson(res, 400, { ok: false, error: "Unable to read webhook body." });
  }

  if (!isValidSignature(rawBody, req.headers[SIGNATURE_HEADER], secret)) {
    return sendJson(res, 401, { ok: false, error: "Invalid webhook signature." });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return sendJson(res, 400, { ok: false, error: "Invalid webhook JSON." });
  }

  const event = readEvent(payload);
  try {
    let result = "ignored";
    if (event.action === "create") result = await createLicense(event);
    if (event.action === "revoke") result = await revokeLicense(event);
    console.log("Payment webhook:", result);
    return sendJson(res, 200, { ok: true, result });
  } catch (error) {
    console.error("Payment webhook failed:", error.message);
    return sendJson(res, 500, { ok: false, error: "Webhook processing failed." });
  }
}
