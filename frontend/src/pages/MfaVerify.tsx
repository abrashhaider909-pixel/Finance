import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import type { Factor } from "@supabase/supabase-js";
import { useAuth } from "../context/AuthContext";
import { announceSignedOut } from "../components/DeviceDataNotice";
import { listTotpFactors, normaliseCode, safeNextPath, verifyTotpCode } from "../lib/mfa";

export const MFA_CODE_INVALID = "Enter the 6-digit code from your authenticator app.";
export const MFA_LOST_DEVICE =
  "Lost your device? Contact NoorFinance support from your account email address and we will help you reset two-step sign-in.";

/** Second sign-in step for people who turned on an authenticator app. */
export default function MfaVerify() {
  const { aalChecking, mfaRequired, refreshAal, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const nextPath = safeNextPath(new URLSearchParams(location.search).get("next"));
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [factorId, setFactorId] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!mfaRequired) return;
    let active = true;
    listTotpFactors()
      .then(({ verified }) => {
        if (!active) return;
        setFactors(verified);
        setFactorId(verified[0]?.id ?? "");
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load your authenticator apps.");
      });
    return () => {
      active = false;
    };
  }, [mfaRequired]);

  if (aalChecking) return <div className="auth-loading" role="status">Checking your session…</div>;
  if (!mfaRequired) return <Navigate to={nextPath} replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const digits = normaliseCode(code);
    if (!digits) {
      setError(MFA_CODE_INVALID);
      return;
    }
    setSubmitting(true);
    try {
      await verifyTotpCode(factorId, digits);
      setCode("");
      await refreshAal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code did not work. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    try {
      await signOut();
      navigate("/login", { replace: true });
      announceSignedOut();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to sign out.");
    }
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" to="/">
          <span className="brand-mark" aria-hidden="true">N</span>
          <span>NoorFinance</span>
        </Link>
        <p className="eyebrow">TWO-STEP SIGN-IN</p>
        <h1>Enter your authenticator code</h1>
        <p className="auth-intro">Open your authenticator app and enter the 6-digit code for NoorFinance.</p>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        {factors === null && !error ? <p className="auth-loading" role="status">Loading your authenticator apps…</p> : null}
        {factors !== null && !factors.length ? (
          <p className="auth-config-notice" role="status">No authenticator app was found for this account.</p>
        ) : null}
        {factors?.length ? (
          <form className="auth-form" onSubmit={handleSubmit}>
            {factors.length > 1 ? (
              <label>
                Authenticator app
                <select value={factorId} onChange={(event) => setFactorId(event.target.value)}>
                  {factors.map((factor) => (
                    <option key={factor.id} value={factor.id}>{factor.friendly_name || "Authenticator app"}</option>
                  ))}
                </select>
              </label>
            ) : null}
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
            <button className="button-primary auth-submit" type="submit" disabled={submitting}>
              {submitting ? "Verifying…" : "Verify"}
            </button>
          </form>
        ) : null}
        <p className="auth-field-hint">{MFA_LOST_DEVICE}</p>
        <button className="button-secondary auth-submit" type="button" onClick={() => void handleSignOut()}>Sign out</button>
      </section>
    </div>
  );
}
