import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { MIN_PASSWORD_LENGTH, passwordError } from "../lib/passwordRules";
import { RATE_LIMIT_COOLDOWN_MS, friendlyAuthError } from "../lib/authErrors";
import { captchaArgs } from "../lib/turnstile";
import { useTurnstile } from "../hooks/useTurnstile";
import { useCooldown } from "../hooks/useCooldown";
import TurnstileWidget from "../components/TurnstileWidget";
import { LEGAL_PATHS } from "../lib/legal";

export default function Signup() {
  const { user, loading, authError, configurationError, signUp, resendConfirmation } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const requestedNext = new URLSearchParams(location.search).get("next");
  const nextPath = requestedNext?.startsWith("/") && !requestedNext.startsWith("//")
    ? requestedNext
    : "/dashboard";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  // One check serves both buttons: it resets after each attempt and solves again.
  const captcha = useTurnstile();
  const cooldown = useCooldown(RATE_LIMIT_COOLDOWN_MS);
  const blocked = Boolean(configurationError) || !captcha.ready || cooldown.coolingDown;

  if (loading) return <div className="auth-loading" role="status">Checking your session…</div>;
  if (user) return <Navigate to={nextPath} replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const ruleError = passwordError(password, confirmPassword);
    if (ruleError) {
      setError(ruleError);
      return;
    }

    setSubmitting(true);
    try {
      const signedIn = await signUp(email.trim(), password, ...captchaArgs(captcha.token));
      if (signedIn) {
        navigate(nextPath, { replace: true });
      } else {
        setPendingEmail(email.trim());
        setNotice("Account created. Check your email for a confirmation link before signing in.");
      }
    } catch (cause) {
      showError(cause, "Unable to create your account. Please try again.");
    } finally {
      captcha.reset();
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (!pendingEmail) return;
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      await resendConfirmation(pendingEmail, ...captchaArgs(captcha.token));
      setNotice(`We sent a new confirmation link to ${pendingEmail}.`);
    } catch (cause) {
      showError(cause, "Unable to resend the confirmation email. Please try again.");
    } finally {
      captcha.reset();
      setResending(false);
    }
  }

  function showError(cause: unknown, fallback: string) {
    const friendly = friendlyAuthError(cause, fallback);
    setError(friendly.message);
    if (friendly.cooldown) cooldown.start();
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" to="/">
          <span className="brand-mark" aria-hidden="true">N</span>
          <span>NoorFinance</span>
        </Link>
        <p className="eyebrow">JOIN NOORFINANCE</p>
        <h1>Create your account</h1>
        <p className="auth-intro">Save your calculations and access your workspace.</p>
        {configurationError ? <p className="auth-config-notice" role="status">{configurationError}</p> : null}
        {authError ? <p className="auth-error" role="alert">{authError}</p> : null}
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        {notice ? <p className="auth-success" role="status">{notice}</p> : null}
        {pendingEmail ? (
          <button className="button-secondary auth-submit" type="button" onClick={handleResend} disabled={resending || blocked}>
            {resending ? "Sending…" : "Resend confirmation email"}
          </button>
        ) : null}
        <form className="auth-form" onSubmit={handleSubmit}>
          <label>
            Email
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label>
            Password
            <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={password} onChange={(event) => setPassword(event.target.value)} />
            <span className="auth-field-hint">At least {MIN_PASSWORD_LENGTH} characters.</span>
          </label>
          <label>
            Confirm Password
            <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </label>
          <TurnstileWidget ref={captcha.ref} onToken={captcha.setToken} />
          <button className="button-primary auth-submit" type="submit" disabled={submitting || blocked}>
            {submitting ? "Creating account…" : "Create Account"}
          </button>
        </form>
        <p className="auth-legal">
          By creating an account you agree to the <Link to={LEGAL_PATHS.terms}>Terms of Service</Link> and{" "}
          <Link to={LEGAL_PATHS.privacy}>Privacy Policy</Link>.
        </p>
        <p className="auth-switch">Already have an account? <Link to={`/login?next=${encodeURIComponent(nextPath)}`}>Sign in</Link></p>
      </section>
    </div>
  );
}
