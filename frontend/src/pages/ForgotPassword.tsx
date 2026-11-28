import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// Shown after every request, whatever happened, so the page never reveals who has an
// account. (A send failure can only happen for a real account, so it is not shown either.)
export const RESET_REQUESTED_NOTICE =
  "If an account exists for that email, we have sent a link to reset your password. Check your inbox and spam folder. If nothing arrives within a few minutes, try again.";

export default function ForgotPassword() {
  const { configurationError, requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      await requestPasswordReset(email.trim());
    } catch {
      // Deliberately ignored: see RESET_REQUESTED_NOTICE.
    } finally {
      setNotice(RESET_REQUESTED_NOTICE);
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
        {notice ? <p className="auth-success" role="status">{notice}</p> : null}
        <form className="auth-form" onSubmit={handleSubmit}>
          <label>
            Email
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <button className="button-primary auth-submit" type="submit" disabled={submitting || Boolean(configurationError)}>
            {submitting ? "Sending…" : "Send Reset Link"}
          </button>
        </form>
        <p className="auth-switch">Remembered it? <Link to="/login">Sign in</Link></p>
      </section>
    </div>
  );
}
