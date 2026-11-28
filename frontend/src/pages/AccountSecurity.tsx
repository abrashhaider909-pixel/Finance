import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Factor } from "@supabase/supabase-js";
import { useAuth } from "../context/AuthContext";
import { listTotpFactors, MFA_ENROLL_PATH, removeFactor } from "../lib/mfa";
import { MFA_LOST_DEVICE } from "./MfaVerify";
import { announceSignedOut } from "../components/DeviceDataNotice";
import { IDLE_LIMIT_MS } from "../lib/idle";

export const MFA_OFF_NOTICE = "Two-step sign-in is off. Add an authenticator app to protect your account with a code as well as your password.";
export const MFA_BACKUP_TIP = "Tip: add a second device, such as a backup phone or a password manager, so you can still sign in if you lose one.";

export const SESSIONS_EXPLAINER =
  "Our sign-in provider (Supabase) does not let the app list the devices you are signed in on, so we cannot show a device list or sign out one device on its own. You can sign out every other device, or every device including this one.";
export const SESSIONS_DELAY_NOTE =
  "A device that is open right now can stay signed in until its current access expires (up to one hour). After that it must sign in again.";
export const OTHERS_SIGNED_OUT = "Your other devices have been signed out. This device stays signed in.";
export const GLOBAL_SIGN_OUT_CONFIRM = "Log out of all devices, including this one? You will need to sign in again everywhere.";
export const GLOBAL_SIGN_OUT_INCOMPLETE_PATH = "/login?reason=signout-incomplete";

/** Lists the person's authenticator apps and lets them add or remove one, and signs out other devices. */
export default function AccountSecurity() {
  const { refreshAal, signOut } = useAuth();
  const navigate = useNavigate();
  const [sessionBusy, setSessionBusy] = useState<"others" | "global" | null>(null);
  const [sessionStatus, setSessionStatus] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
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

  async function handleSignOutOthers() {
    setSessionError(null);
    setSessionStatus(null);
    setSessionBusy("others");
    try {
      await signOut("others");
      setSessionStatus(OTHERS_SIGNED_OUT);
    } catch (cause) {
      setSessionError(cause instanceof Error ? cause.message : "Unable to sign out your other devices.");
    } finally {
      setSessionBusy(null);
    }
  }

  async function handleSignOutEverywhere() {
    if (!window.confirm(GLOBAL_SIGN_OUT_CONFIRM)) return;
    setSessionError(null);
    setSessionStatus(null);
    setSessionBusy("global");
    let path = "/login";
    try {
      await signOut("global");
    } catch {
      // This device is signed out either way; the other devices may not be.
      path = GLOBAL_SIGN_OUT_INCOMPLETE_PATH;
    }
    navigate(path, { replace: true });
    announceSignedOut();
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
      <section className="saved-calculation-card" aria-labelledby="sessions-title" style={{ marginBottom: 20 }}>
        <h2 id="sessions-title">Signed-in devices</h2>
        <p>{SESSIONS_EXPLAINER}</p>
        <p className="auth-field-hint">{SESSIONS_DELAY_NOTE}</p>
        <p className="auth-field-hint">
          On every device you are signed out automatically after {Math.round(IDLE_LIMIT_MS / 60_000)} minutes without activity.
        </p>
        {sessionError ? <p className="auth-error" role="alert">{sessionError}</p> : null}
        {sessionStatus ? <p className="auth-success" role="status">{sessionStatus}</p> : null}
        <div className="paywall-actions">
          <button className="button-secondary" type="button" onClick={() => void handleSignOutOthers()} disabled={sessionBusy !== null}>
            {sessionBusy === "others" ? "Signing out other devices…" : "Log out other devices"}
          </button>
          <button className="button-primary" type="button" onClick={() => void handleSignOutEverywhere()} disabled={sessionBusy !== null}>
            {sessionBusy === "global" ? "Signing out…" : "Log out of all devices"}
          </button>
        </div>
      </section>
      <p><Link to="/dashboard">Back to your dashboard</Link></p>
    </div>
  );
}
