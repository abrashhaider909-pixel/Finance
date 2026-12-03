/**
 * Friendly wording for the Supabase Auth errors that come from abuse protection.
 * Any other error keeps its own message, as before.
 */

export const TOO_MANY_ATTEMPTS = "Too many attempts. Wait a few minutes and try again.";
export const CAPTCHA_FAILED = "Security check failed. Please retry.";
/** How long the submit button stays disabled after a rate-limit error. */
export const RATE_LIMIT_COOLDOWN_MS = 30_000;

/**
 * "rate-limit": too many requests from this IP (checked before any account lookup).
 * "email-rate-limit": too many emails sent; this can depend on whether the account exists.
 * "captcha": the security check token was missing, expired or rejected.
 */
export type AuthErrorKind = "rate-limit" | "email-rate-limit" | "captcha";

function field(cause: unknown, name: string): unknown {
  return typeof cause === "object" && cause !== null ? (cause as Record<string, unknown>)[name] : undefined;
}

export function authErrorKind(cause: unknown): AuthErrorKind | null {
  const code = field(cause, "code");
  const status = field(cause, "status");
  const message = String(field(cause, "message") ?? "");
  if (code === "captcha_failed" || /captcha/i.test(message)) return "captcha";
  if (code === "over_email_send_rate_limit" || /email rate limit/i.test(message)) return "email-rate-limit";
  if (code === "over_request_rate_limit" || status === 429 || /rate limit/i.test(message)) return "rate-limit";
  return null;
}

/** Sign-in with the right password, but the confirmation link was never opened. */
export function isEmailNotConfirmed(cause: unknown): boolean {
  return field(cause, "code") === "email_not_confirmed" || /email not confirmed/i.test(String(field(cause, "message") ?? ""));
}

/** The message a page shows for an auth error, and whether to start the cooldown. */
export function friendlyAuthError(cause: unknown, fallback: string): { message: string; cooldown: boolean } {
  const kind = authErrorKind(cause);
  if (kind === "captcha") return { message: CAPTCHA_FAILED, cooldown: false };
  if (kind) return { message: TOO_MANY_ATTEMPTS, cooldown: true };
  return { message: cause instanceof Error ? cause.message : fallback, cooldown: false };
}
