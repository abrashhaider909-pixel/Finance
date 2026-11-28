import { useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";

export const CHANGE_EMAIL_SENT =
  "Check your inbox for a confirmation link. If asked, also confirm from your current address. Your sign-in email stays the same until the change is confirmed.";

/** Lets a signed-in person request an email change. Supabase sends the confirmation emails. */
export default function ChangeEmailCard() {
  const { user, configurationError, changeEmail } = useAuth();
  const [newEmail, setNewEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const currentEmail = user?.email ?? null;
  const pendingEmail = user?.new_email ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const requested = newEmail.trim();
    if (currentEmail && requested.toLowerCase() === currentEmail.toLowerCase()) {
      setError("That is already your email address.");
      return;
    }
    setSubmitting(true);
    try {
      await changeEmail(requested);
      setNewEmail("");
      setNotice(CHANGE_EMAIL_SENT);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to change your email. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="saved-calculation-card" aria-labelledby="change-email-title" style={{ marginBottom: 20 }}>
      <h2 id="change-email-title">Email address</h2>
      <p>Signed in as <strong>{currentEmail ?? "—"}</strong></p>
      {pendingEmail ? <p className="auth-config-notice" role="status">Waiting for confirmation of {pendingEmail}.</p> : null}
      {configurationError ? <p className="auth-config-notice" role="status">{configurationError}</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {notice ? <p className="auth-success" role="status">{notice}</p> : null}
      <form className="auth-form" onSubmit={handleSubmit}>
        <label>
          New email
          <input type="email" autoComplete="email" required value={newEmail} onChange={(event) => setNewEmail(event.target.value)} />
        </label>
        <button className="button-primary" type="submit" disabled={submitting || Boolean(configurationError)}>
          {submitting ? "Sending…" : "Change Email"}
        </button>
      </form>
    </section>
  );
}
