import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { getRememberSession } from "../lib/supabaseClient";
import { useAuth } from "../context/AuthContext";
import { verifyPathFor } from "../lib/mfa";
import { IDLE_LIMIT_MS, idleSignedOutMessage } from "../lib/idle";

export const SIGN_OUT_INCOMPLETE =
  "You are signed out on this device, but we could not confirm that your other devices were signed out. Sign in and try again from Account security.";

type LoginLocationState = { from?: { pathname?: string } };

export default function Login() {
  const { user, loading, authError, configurationError, signIn, aalChecking, mfaRequired } = useAuth();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const requestedNext = params.get("next");
  const reason = params.get("reason");
  const nextPath = requestedNext?.startsWith("/") && !requestedNext.startsWith("//")
    ? requestedNext
    : null;
  const state = location.state as LoginLocationState | null;
  const destination = nextPath ?? state?.from?.pathname ?? "/dashboard";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(getRememberSession());
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (loading || (user && aalChecking)) return <div className="auth-loading" role="status">Checking your session…</div>;
  // A person with an authenticator app enters a code before going on; everyone else goes straight on.
  if (user) return <Navigate to={mfaRequired ? verifyPathFor(destination) : destination} replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email.trim(), password, rememberMe);
      localStorage.setItem("user_email", email.trim());
      localStorage.setItem("email", email.trim());
      // signIn sets the user, and the redirect above then runs once the level is known.
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to sign in. Please try again.");
    } finally {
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
        <p className="eyebrow">WELCOME BACK</p>
        <h1>Sign in to your account</h1>
        <p className="auth-intro">Access your saved calculations and workspace.</p>
        {reason === "idle" ? <p className="auth-config-notice" role="status">{idleSignedOutMessage(IDLE_LIMIT_MS)}</p> : null}
        {reason === "signout-incomplete" ? <p className="auth-error" role="alert">{SIGN_OUT_INCOMPLETE}</p> : null}
        {configurationError ? <p className="auth-config-notice" role="status">{configurationError}</p> : null}
        {authError ? <p className="auth-error" role="alert">{authError}</p> : null}
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <form className="auth-form" onSubmit={handleSubmit}>
          <label>
            Email
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label>
            Password
            <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <label className="remember-control">
            <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
            <span>Remember me on this device</span>
          </label>
          <Link className="auth-field-hint" to="/forgot-password">Forgot password?</Link>
          <button className="button-primary auth-submit" type="submit" disabled={submitting || Boolean(configurationError)}>
            {submitting ? "Signing in…" : "Sign In"}
          </button>
        </form>
        <p className="auth-switch">Don’t have an account? <Link to={`/signup?next=${encodeURIComponent(nextPath ?? "/dashboard")}`}>Create account</Link></p>
      </section>
    </div>
  );
}
