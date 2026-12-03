/**
 * Phase 130: Polar sends buyers here after payment (/billing/thanks). Arriving here proves
 * nothing: the page only waits for the plan to change in the database.
 * Polar's token in the address is removed before the app starts (lib/billingThanksUrl.ts).
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ContactEmail } from "../components/LegalPage";
import { useAuth } from "../context/AuthContext";
import { loadFreshPlan } from "../lib/billing";
import { planName } from "../lib/plan";

export const CHECK_EVERY_MS = 3_000;
export const STOP_AFTER_MS = 60_000;

export default function BillingThanks() {
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  const [planId, setPlanId] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  // Links from this page tell other sites nothing about where the visitor came from. Removing the
  // tag does not undo it in browsers, so the normal policy is put back first.
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.append(meta);
    return () => {
      meta.content = "strict-origin-when-cross-origin";
      meta.remove();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    setPlanId(null);
    setTimedOut(false);
    let stopped = false;
    let checking = false;

    async function check(id: string) {
      if (checking) return; // the last answer is still on its way
      checking = true;
      const { plan } = await loadFreshPlan(id);
      checking = false;
      if (stopped || plan.planId === "free") return;
      stop();
      setPlanId(plan.planId);
    }
    const timer = setInterval(() => void check(userId), CHECK_EVERY_MS);
    const limit = setTimeout(() => {
      stop();
      setTimedOut(true);
    }, STOP_AFTER_MS);
    function stop() {
      stopped = true;
      clearInterval(timer);
      clearTimeout(limit);
    }
    void check(userId);
    return stop;
  }, [userId]);

  let title = "Thank you, we are activating your plan";
  let body;
  if (loading) {
    title = "Thank you";
    body = <p className="auth-intro" role="status">Checking your session…</p>;
  } else if (!userId) {
    title = "Thank you";
    body = (
      <>
        <p className="auth-intro">Please sign in to see your plan.</p>
        <p className="auth-switch">
          <Link to={`/login?next=${encodeURIComponent("/billing/thanks")}`}>Sign in</Link>
        </p>
      </>
    );
  } else if (planId) {
    title = "Thank you";
    body = (
      <>
        <p className="auth-success" role="status">Your plan is active: {planName(planId)}</p>
        <Link className="button-primary" to="/dashboard">Go to Dashboard</Link>
      </>
    );
  } else if (timedOut) {
    body = (
      <p className="auth-intro" role="status">
        Still processing: refresh in a minute, or contact support at <ContactEmail />.
      </p>
    );
  } else {
    body = <p className="auth-intro" role="status">This usually takes a few seconds.</p>;
  }

  return (
    <div className="auth-page">
      <section className="auth-card" aria-labelledby="billing-thanks-title">
        <p className="eyebrow">BILLING</p>
        <h1 id="billing-thanks-title">{title}</h1>
        {body}
      </section>
    </div>
  );
}
