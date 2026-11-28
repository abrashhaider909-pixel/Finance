// Shared email helper for Vercel functions. Files under api/_lib are not routes.
//
// Config (server-side only):
//   RESEND_API_KEY     Resend API key. Never logged or returned.
//   RESEND_FROM_EMAIL  The only place the sender address comes from. Switching to
//                      your own domain later is a change to this one variable.
//   APP_BASE_URL       Optional. Base for links in emails (e.g. activate page).
//                      Falls back to DEFAULT_APP_BASE_URL if unset or not a safe URL.
//
// Nothing here uses console.*, so no key, token or license key can reach the logs.

export const DEFAULT_APP_BASE_URL = "https://noorfinance.vercel.app";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const REQUIRED = ["RESEND_API_KEY", "RESEND_FROM_EMAIL"];
const SIMPLE_EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

/** Names of required variables that are missing or blank. Names only, never values. */
export function missingEmailConfig(env = process.env) {
  return REQUIRED.filter((name) => !clean(env[name]));
}

/** APP_BASE_URL when it is a safe http(s) origin, otherwise the default. No trailing slash. */
export function appBaseUrl(env = process.env) {
  const raw = clean(env.APP_BASE_URL);
  if (!raw) return DEFAULT_APP_BASE_URL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return DEFAULT_APP_BASE_URL;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const allowed = url.protocol === "https:" || (url.protocol === "http:" && local);
  if (!allowed || url.username || url.password || url.search || url.hash) return DEFAULT_APP_BASE_URL;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** Absolute app link for a path such as "/activate". */
export function appUrl(path, env = process.env) {
  const suffix = String(path ?? "").startsWith("/") ? path : `/${path ?? ""}`;
  return `${appBaseUrl(env)}${suffix}`;
}

/** Subject, HTML and text for the license email. Every value is escaped. */
export function licenseEmail({ plan, licenseKey }, env = process.env) {
  const activateUrl = appUrl("/activate", env);
  const planText = String(plan ?? "");
  return {
    subject: `Your NoorFinance ${planText} license`,
    html:
      `<p>Thank you for your purchase. Your NoorFinance ${escapeHtml(planText)} plan is ready.</p>` +
      `<p>License key: <code>${escapeHtml(licenseKey)}</code></p>` +
      `<p>Activate it at <a href="${escapeHtml(activateUrl)}">${escapeHtml(activateUrl)}</a>.</p>`,
    text:
      `Thank you for your purchase. Your NoorFinance ${planText} plan is ready.\n\n` +
      `License key: ${String(licenseKey ?? "")}\n\n` +
      `Activate it at ${activateUrl}`,
  };
}

/**
 * Send one email through Resend. Never throws.
 * Returns { ok: true, id } or { ok: false, error } where error is safe to log
 * (it holds variable names or an HTTP status, never secrets or message content).
 */
export async function sendEmail({ to, subject, html, text }, { env = process.env, fetchImpl = fetch } = {}) {
  const missing = missingEmailConfig(env);
  if (missing.length) return { ok: false, error: `Email is not configured. Missing: ${missing.join(", ")}.` };

  const recipient = clean(to);
  if (!SIMPLE_EMAIL.test(recipient)) return { ok: false, error: "Recipient email address is not valid." };
  if (!clean(subject) || (!clean(html) && !clean(text))) {
    return { ok: false, error: "Email needs a subject and a body." };
  }

  let response;
  try {
    response = await fetchImpl(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${clean(env.RESEND_API_KEY)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: clean(env.RESEND_FROM_EMAIL), to: recipient, subject, html, text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, error: "Email provider could not be reached." };
  }

  if (!response.ok) return { ok: false, error: `Email provider rejected the request (HTTP ${response.status}).` };
  const body = await response.json().catch(() => null);
  return { ok: true, id: typeof body?.id === "string" ? body.id : null };
}
