import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Factor } from "@supabase/supabase-js";
import { useAuth } from "../context/AuthContext";
import { listTotpFactors, MFA_ENROLL_PATH, removeFactor } from "../lib/mfa";
import { MFA_LOST_DEVICE } from "./MfaVerify";

export const MFA_OFF_NOTICE = "Two-step sign-in is off. Add an authenticator app to protect your account with a code as well as your password.";
export const MFA_BACKUP_TIP = "Tip: add a second device, such as a backup phone or a password manager, so you can still sign in if you lose one.";

/** Lists the person's authenticator apps and lets them add or remove one. */
export default function AccountSecurity() {
  const { refreshAal } = useAuth();
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { verified } = await listTotpFactors();
      setFactors(verified);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your authenticator apps.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleRemove(factor: Factor) {
    const last = factors?.length === 1;
    const message = last
      ? "Remove your only authenticator app? This turns off two-step sign-in for your account."
      : `Remove “${factor.friendly_name || "Authenticator app"}”?`;
    if (!window.confirm(message)) return;
    setError(null);
    setRemovingId(factor.id);
    try {
      await removeFactor(factor.id);
      await refreshAal();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to remove this authenticator app.");
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <p className="eyebrow">ACCOUNT SECURITY</p>
        <h1>Two-step sign-in</h1>
        <p>Optional. When it is on, you enter a code from your authenticator app after your password.</p>
      </div>
      <section className="saved-calculation-card" aria-labelledby="mfa-devices-title" style={{ marginBottom: 20 }}>
        <h2 id="mfa-devices-title">Authenticator apps</h2>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        {factors === null && !error ? <p className="saved-loading" role="status">Loading your authenticator apps…</p> : null}
        {factors !== null && !factors.length ? <p>{MFA_OFF_NOTICE}</p> : null}
        {factors?.length ? (
          <ul style={{ listStyle: "none", padding: 0, margin: "0 0 16px" }}>
            {factors.map((factor) => (
              <li key={factor.id} className="saved-card-heading" style={{ marginBottom: 12 }}>
                <div>
                  <strong>{factor.friendly_name || "Authenticator app"}</strong>
                  <div>Added <time dateTime={factor.created_at}>{new Date(factor.created_at).toLocaleDateString()}</time></div>
                </div>
                <button
                  className="saved-delete-button"
                  type="button"
                  onClick={() => void handleRemove(factor)}
                  disabled={removingId !== null}
                  aria-label={`Remove ${factor.friendly_name || "Authenticator app"}`}
                >
                  {removingId === factor.id ? "Removing…" : "Remove"}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {factors !== null ? (
          <Link className="button-primary" to={MFA_ENROLL_PATH}>
            {factors.length ? "Add Another Authenticator App" : "Set Up Authenticator App"}
          </Link>
        ) : null}
        {factors?.length ? <p className="auth-field-hint">{MFA_BACKUP_TIP}</p> : null}
        <p className="auth-field-hint">{MFA_LOST_DEVICE}</p>
      </section>
      <p><Link to="/dashboard">Back to your dashboard</Link></p>
    </div>
  );
}
