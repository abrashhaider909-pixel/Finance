import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useCooldown } from "../hooks/useCooldown";
import type { useTurnstile } from "../hooks/useTurnstile";
import { CAPTCHA_FAILED, TOO_MANY_ATTEMPTS, authErrorKind } from "../lib/authErrors";
import { captchaArgs } from "../lib/turnstile";

/** Supabase accepts one confirmation email per person every 60 seconds (its default). */
export const RESEND_COOLDOWN_MS = 60_000;
export const RESEND_WAIT = "You can ask for another email 60 seconds after the last one.";
export const RESEND_DONE =
  "If this email address still needs to be confirmed, a new link is on its way. Check your inbox and spam folder. If nothing arrives within a few minutes, we may have reached our email limit: try again in an hour.";
export const RESEND_LIMIT = "Too many emails were sent. Wait a minute and try again. If it still fails, try again in an hour.";
export const RESEND_FAILED = "We could not send the email. Please try again in a few minutes.";
export const RESEND_OFFLINE = "We could not reach the server. Check your internet connection and try again.";

/**
 * Phase 135: "Resend confirmation email", on Signup and on Login.
 *
 * Supabase reports an email limit or a sending failure only when it really has an email to send,
 * so those errors would tell a stranger that the address is registered. They are shown only with
 * `passwordProven` (Login: Supabase says "not confirmed" only after the right password). Without it
 * the person sees RESEND_DONE, which covers both. The errors that do not depend on the account
 * (security check, requests from this IP, no connection) are always shown.
 */
export default function ResendConfirmation({ email, captcha, blocked, passwordProven = false, onRateLimit }: {
  email: string;
  captcha: ReturnType<typeof useTurnstile>;
  /** The page's own reasons to wait: security check, rate limit, another request. */
  blocked: boolean;
  passwordProven?: boolean;
  /** Too many requests from this IP: the page pauses its own button too. */
  onRateLimit: () => void;
}) {
  const { resendConfirmation } = useAuth();
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { coolingDown, start } = useCooldown(RESEND_COOLDOWN_MS);

  // Signing up has just sent an email, so the first wait starts now.
  useEffect(() => {
    if (!passwordProven) start();
  }, [passwordProven, start]);

  async function handleResend() {
    setNotice(null);
    setError(null);
    setSending(true);
    try {
      await resendConfirmation(email, ...captchaArgs(captcha.token));
      setNotice(RESEND_DONE);
      start();
    } catch (cause) {
      const kind = authErrorKind(cause);
      const { code, name, status } = cause as { code?: unknown; name?: unknown; status?: unknown };
      if (kind === "captcha") {
        setError(CAPTCHA_FAILED);
      } else if (name === "AuthRetryableFetchError" && status === 0) {
        setError(RESEND_OFFLINE);
      } else {
        start();
        if (code === "over_request_rate_limit") {
          setError(TOO_MANY_ATTEMPTS);
          onRateLimit();
        } else if (passwordProven) {
          setError(kind ? RESEND_LIMIT : RESEND_FAILED);
        } else {
          setNotice(RESEND_DONE);
        }
      }
    } finally {
      captcha.reset();
      setSending(false);
    }
  }

  return (
    <div>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {notice ? <p className="auth-success" role="status">{notice}</p> : null}
      <button
        className="button-secondary auth-submit"
        type="button"
        onClick={() => void handleResend()}
        disabled={sending || coolingDown || blocked}
      >
        {sending ? "Sending…" : "Resend confirmation email"}
      </button>
      {coolingDown ? <p className="auth-field-hint">{RESEND_WAIT}</p> : null}
    </div>
  );
}
