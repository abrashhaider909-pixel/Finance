import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  cancelEnrollment,
  listTotpFactors,
  MFA_SECURITY_PATH,
  normaliseCode,
  removeUnverifiedFactors,
  startTotpEnrollment,
  verifyTotpCode,
  type TotpEnrollment,
} from "../lib/mfa";
import { MFA_CODE_INVALID } from "./MfaVerify";

export const MFA_ENROLLED =
  "Two-step sign-in is on. You will be asked for a code from this app when you sign in. Other devices signed in to your account were signed out.";

/**
 * Adds an authenticator app. The factor stays "unverified" until the first code
 * is confirmed; it is removed if the person cancels, leaves the page or closes
 * the tab, and any left over from an earlier visit is removed on arrival.
 */
export default function MfaEnroll() {
  const { configurationError, refreshAal } = useAuth();
  const navigate = useNavigate();
  const [friendlyName, setFriendlyName] = useState("Authenticator app");
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // Setup starts only after left-over factors are cleared, so a new one is never removed by mistake.
  const [ready, setReady] = useState(false);
  const pendingFactorId = useRef<string | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    removeUnverifiedFactors()
      .catch(() => undefined)
      .then(() => listTotpFactors())
      .then(({ verified }) => {
        if (active && verified.length) setFriendlyName(`Authenticator app ${verified.length + 1}`);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setReady(true);
      });

    const dropPending = () => {
      const factorId = pendingFactorId.current;
      pendingFactorId.current = null;
      if (factorId) void cancelEnrollment(factorId).catch(() => undefined);
    };
    window.addEventListener("pagehide", dropPending);
    return () => {
      active = false;
      mounted.current = false;
      window.removeEventListener("pagehide", dropPending);
      dropPending();
    };
  }, []);

  async function handleStart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const next = await startTotpEnrollment(friendlyName.trim() || "Authenticator app");
      if (!mounted.current) {
        // The page was left while setup was starting.
        await cancelEnrollment(next.factorId).catch(() => undefined);
        return;
      }
      pendingFactorId.current = next.factorId;
      setEnrollment(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start setup. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enrollment) return;
    setError(null);
    const digits = normaliseCode(code);
    if (!digits) {
      setError(MFA_CODE_INVALID);
      return;
    }
    setBusy(true);
    try {
      await verifyTotpCode(enrollment.factorId, digits);
      // Verified: the factor must not be removed on leave, and the secret and QR code are dropped.
      pendingFactorId.current = null;
      setEnrollment(null);
      setCode("");
      setDone(true);
      await refreshAal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code did not work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    setError(null);
    const factorId = pendingFactorId.current;
    pendingFactorId.current = null;
    setEnrollment(null);
    setCode("");
    if (factorId) {
      try {
        await cancelEnrollment(factorId);
      } catch {
        // Left-over factors are removed the next time this page opens.
      }
    }
    navigate(MFA_SECURITY_PATH);
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <p className="eyebrow">ACCOUNT SECURITY</p>
        <h1>Set up an authenticator app</h1>
        <p>Use an app such as Google Authenticator, Microsoft Authenticator or a password manager.</p>
      </div>
      <section className="saved-calculation-card" style={{ marginBottom: 20 }}>
        {configurationError ? <p className="auth-config-notice" role="status">{configurationError}</p> : null}
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        {done ? (
          <>
            <p className="auth-success" role="status">{MFA_ENROLLED}</p>
            <Link className="button-primary" to={MFA_SECURITY_PATH}>Back to account security</Link>
          </>
        ) : enrollment ? (
          <>
            <h2>1. Scan this QR code</h2>
            <img src={enrollment.qrCode} alt="QR code for your authenticator app" width={200} height={200} />
            <details>
              <summary>Can’t scan it? Enter a setup key instead</summary>
              <p>Setup key: <code>{enrollment.secret}</code></p>
            </details>
            <h2>2. Enter the 6-digit code</h2>
            <form className="auth-form" onSubmit={handleConfirm}>
              <label>
                Authentication code
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={7}
                  required
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </label>
              <button className="button-primary" type="submit" disabled={busy}>
                {busy ? "Checking…" : "Turn On"}
              </button>
              <button className="button-secondary" type="button" onClick={() => void handleCancel()} disabled={busy}>
                Cancel
              </button>
            </form>
          </>
        ) : (
          <form className="auth-form" onSubmit={handleStart}>
            <label>
              Device name
              <input type="text" maxLength={60} required value={friendlyName} onChange={(event) => setFriendlyName(event.target.value)} />
              <span className="auth-field-hint">Helps you tell your devices apart, for example “My phone”.</span>
            </label>
            <button className="button-primary" type="submit" disabled={!ready || busy || Boolean(configurationError)}>
              {busy ? "Starting…" : "Start Setup"}
            </button>
            <Link to={MFA_SECURITY_PATH}>Back to account security</Link>
          </form>
        )}
      </section>
    </div>
  );
}
