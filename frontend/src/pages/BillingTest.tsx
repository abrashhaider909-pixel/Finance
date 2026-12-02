/**
 * Phase 127c: a hidden TEST page for the Polar SANDBOX checkout.
 *
 * It exists only when VITE_BILLING_POLAR_ENABLED is exactly "true" (App.tsx adds the route
 * only then; Preview deployments only). It is not linked from anywhere. With the flag unset,
 * /billing-test is an unknown URL and shows the Home page, as before.
 *
 * It only calls the Phase 127 helper. Every message is fixed text: no token, server body or
 * Polar answer is ever shown.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { startPolarCheckout, type CheckoutDeps, type CheckoutResult, type PaidPlan } from "../lib/polarCheckout";

export const BILLING_TEST_PATH = "/billing-test";
export const TEST_ONLY_BANNER = "TEST ONLY - Polar sandbox - no real money - fake card details only";
export const SIGN_IN_FIRST = "Please sign in with a free test account to try the test checkout.";
export const REDIRECTING = "Opening the Polar sandbox checkout…";

export const TEST_MESSAGES = Object.freeze({
  not_signed_in: "Your login was not accepted (401). Please sign out, sign in again and retry.",
  already_subscribed:
    "This account already has a plan (409), so it cannot buy another. Use a free test account instead.",
  unavailable:
    "Billing is not configured or not available on this copy of the site (503). Check the Preview settings in Vercel.",
  polar_failed: "Polar could not start the checkout (502). Please try again in a minute.",
  network: "Could not reach the server. Check your internet connection and try again.",
  other: "The checkout could not be started. Please try again later.",
  disabled: "Test checkout is switched off on this copy of the site.",
});

type Message = keyof typeof TEST_MESSAGES;

/** Turns the helper's result (plus what the wrapped fetch saw) into one fixed message. */
export function messageFor(result: CheckoutResult, seen: { threw: boolean; status: number | null }): Message | null {
  if (result.ok) return null;
  switch (result.error) {
    case "not_signed_in":
    case "already_subscribed":
    case "unavailable":
    case "disabled":
      return result.error;
    case "failed":
      if (seen.threw) return "network";
      if (seen.status === 502) return "polar_failed";
      return "other";
    default:
      return "other";
  }
}

type Props = { checkout?: (plan: PaidPlan, deps: CheckoutDeps) => Promise<CheckoutResult> };

export default function BillingTest({ checkout = startPolarCheckout }: Props) {
  const { user, loading } = useAuth();
  const [busy, setBusy] = useState<PaidPlan | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [redirecting, setRedirecting] = useState(false);

  async function start(plan: PaidPlan) {
    setBusy(plan);
    setMessage(null);
    // Records only whether the request failed to send and its status number, never a body.
    const seen = { threw: false, status: null as number | null };
    const fetchImpl: typeof fetch = async (input, init) => {
      try {
        const response = await fetch(input, init);
        seen.status = response.status;
        return response;
      } catch (error) {
        seen.threw = true;
        throw error;
      }
    };
    let result: CheckoutResult;
    try {
      result = await checkout(plan, { fetchImpl });
    } catch {
      result = { ok: false, error: "failed" };
    }
    if (result.ok) {
      setRedirecting(true);
      return; // the browser is leaving for Polar; keep the buttons disabled
    }
    setMessage(messageFor(result, seen));
    setBusy(null);
  }

  let body;
  if (loading) {
    body = <div className="auth-loading" role="status">Checking your session…</div>;
  } else if (!user) {
    body = (
      <>
        <p className="auth-intro">{SIGN_IN_FIRST}</p>
        <p className="auth-switch">
          <Link to={`/login?next=${encodeURIComponent(BILLING_TEST_PATH)}`}>Sign in</Link>
        </p>
      </>
    );
  } else {
    body = (
      <>
        <p className="auth-intro">
          Use a free test account. Accounts that already have a plan are refused.
        </p>
        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
          <button type="button" className="button-primary" disabled={busy !== null} onClick={() => start("basic")}>
            Test Basic checkout
          </button>
          <button type="button" className="button-primary" disabled={busy !== null} onClick={() => start("pro")}>
            Test Pro checkout
          </button>
        </div>
        {redirecting && <p className="auth-success" role="status">{REDIRECTING}</p>}
        {message && <p className="auth-error" role="alert">{TEST_MESSAGES[message]}</p>}
      </>
    );
  }

  return (
    <div className="auth-page">
      <section className="auth-card" aria-labelledby="billing-test-title">
        <p className="eyebrow">BILLING TEST</p>
        <h1 id="billing-test-title">Polar sandbox checkout</h1>
        <div
          role="note"
          aria-label="Test only"
          style={{
            border: "2px solid #b45309",
            background: "#fef3c7",
            color: "#78350f",
            borderRadius: "8px",
            padding: "12px 14px",
            margin: "12px 0 16px",
            fontWeight: 700,
          }}
        >
          {TEST_ONLY_BANNER}
        </div>
        {body}
      </section>
    </div>
  );
}
