import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { AUTH_PATHS, readAuthRedirectParams } from "../lib/authRedirect";
import { MIN_PASSWORD_LENGTH, passwordError } from "../lib/passwordRules";

export const RESET_LINK_INVALID =
  "This reset link is invalid or has expired. Reset links work once and only for a limited time.";

/**
 * The reset email links here. Supabase signs the person in from the link
 * (detectSessionInUrl), so a session means the link worked. An error in the
 * URL, or no session once loading ends, means it did not.
 */
export default function ResetPassword() {
  const { user, loading, configurationError, updatePassword } = useAuth();
  const [linkFailed] = useState(() => readAuthRedirectParams().hasError);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const ruleError = passwordError(password, confirmPassword);
    if (ruleError) {
      setError(ruleError);
      return;
    }
    setSubmitting(true);
    try {
      await updatePassword(password);
      setPassword("");
      setConfirmPassword("");
      setDone(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update your password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const header = (
    <>
      <Link className="auth-brand" to="/">
        <span className="brand-mark" aria-hidden="true">N</span>
        <span>NoorFinance</span>
      </Link>
      <p className="eyebrow">ACCOUNT HELP</p>
      <h1>Choose a new password</h1>
    </>
  );

  if (!linkFailed && loading) return <div className="auth-loading" role="status">Checking your reset link…</div>;

  if (linkFailed || !user) {
    return (
      <div className="auth-page">
        <section className="auth-card">
          {header}
          <p className="auth-error" role="alert">{RESET_LINK_INVALID}</p>
          <p className="auth-switch"><Link to={AUTH_PATHS.forgotPassword}>Request a new reset link</Link></p>
        </section>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        {header}
        {done ? (
          <>
            <p className="auth-success" role="status">Your password has been updated.</p>
            <p className="auth-switch"><Link to="/dashboard">Go to your dashboard</Link></p>
          </>
        ) : (
          <>
            <p className="auth-intro">Enter a new password for {user.email ?? "your account"}.</p>
            {configurationError ? <p className="auth-config-notice" role="status">{configurationError}</p> : null}
            {error ? <p className="auth-error" role="alert">{error}</p> : null}
            <form className="auth-form" onSubmit={handleSubmit}>
              <label>
                New Password
                <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={password} onChange={(event) => setPassword(event.target.value)} />
                <span className="auth-field-hint">At least {MIN_PASSWORD_LENGTH} characters.</span>
              </label>
              <label>
                Confirm New Password
                <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
              </label>
              <button className="button-primary auth-submit" type="submit" disabled={submitting || Boolean(configurationError)}>
                {submitting ? "Saving…" : "Update Password"}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
