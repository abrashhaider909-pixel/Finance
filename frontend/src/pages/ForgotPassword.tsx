import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { CAPTCHA_FAILED, RATE_LIMIT_COOLDOWN_MS, TOO_MANY_ATTEMPTS, authErrorKind } from "../lib/authErrors";
import { captchaArgs } from "../lib/turnstile";
import { useTurnstile } from "../hooks/useTurnstile";
import { useCooldown } from "../hooks/useCooldown";
import TurnstileWidget from "../components/TurnstileWidget";

// Shown after every request, whatever happened, so the page never reveals who has an
// account. (A send failure can only happen for a real account, so it is not shown either.)
// The only exceptions are a failed security check and the per-IP request limit: both are
// decided before Supabase looks up the email. Email-sending limits stay hidden.
export const RESET_REQUESTED_NOTICE =
  "If an account exists for that email, we have sent a link to reset your password. Check your inbox and spam folder. If nothing arrives within a few minutes, try again.";

export default function ForgotPassword() {
  const { configurationError, requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const captcha = useTurnstile();
  const cooldown = useCooldown(RATE_LIMIT_COOLDOWN_MS);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setError(null);
    setSubmitting(true);
    try {
      await requestPasswordReset(email.trim(), ...captchaArgs(captcha.token));
      setNotice(RESET_REQUESTED_NOTICE);
    } catch (cause) {
      const kind = authErrorKind(cause);
      const ipLimited = (cause as { code?: unknown } | null)?.code === "over_request_rate_limit";
      if (kind === "captcha") {
        setError(CAPTCHA_FAILED);
      } else if (ipLimited) {
        setError(TOO_MANY_ATTEMPTS);
        cooldown.start();
      } else {
        // Deliberately not shown: see RESET_REQUESTED_NOTICE.
        setNotice(RESET_REQUESTED_NOTICE);
      }
    } finally {
      captcha.reset();
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" to="/">
          <span className="brand-mark" aria-hidden="true">N</span>
          <span>NoorFinance</span>
        </Link>
        <p className="eyebrow">ACCOUNT HELP</p>
        <h1>Reset your password</h1>
        <p className="auth-intro">Enter your account email and we will send you a reset link.</p>
        {configurationError ? <p className="auth-config-notice" role="status">{configurationError}</p> : null}
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        {notice ? <p className="auth-success" role="status">{notice}</p> : null}
        <form className="auth-form" onSubmit={handleSubmit}>
          <label>
            Email
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <TurnstileWidget ref={captcha.ref} onToken={captcha.setToken} />
          <button className="button-primary auth-submit" type="submit" disabled={submitting || Boolean(configurationError) || !captcha.ready || cooldown.coolingDown}>
            {submitting ? "Sending…" : "Send Reset Link"}
          </button>
        </form>
        <p className="auth-switch">Remembered it? <Link to="/login">Sign in</Link></p>
      </section>
    </div>
  );
}
