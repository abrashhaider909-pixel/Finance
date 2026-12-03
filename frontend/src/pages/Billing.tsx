/**
 * Phase 130: the customer's billing page (/billing). App.tsx adds the route only while the
 * billing flag is on, and only for signed-in people.
 *
 * The plan comes from my_plan, which already applies the 7-day grace rule. This page never
 * works out dates for that rule itself: it only says whether the plan is still there.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useAdmin } from "../hooks/useAdmin";
import {
  loadFreshPlan,
  loadOwnSubscription,
  openBillingPortal,
  type PortalError,
  type Subscription,
} from "../lib/billing";
import { planName } from "../lib/plan";

export const PORTAL_MESSAGES: Record<PortalError, string> = {
  not_signed_in: "Please sign out, sign in again and retry.",
  no_subscription: "We could not find a subscription to manage for your account.",
  manual_plan: "Your plan is managed directly with us. Please contact us to change it.",
  unavailable: "Billing is not available right now. Please try again later.",
  failed: "We could not open the billing page. Please try again in a minute.",
};

const STATUS_WORDS: Record<string, string> = {
  trialing: "Free trial",
  active: "Active",
  past_due: "Payment problem",
};

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** What the person should know about a subscription that is not simply running, or null. */
function noticeFor(subscription: Subscription, isFree: boolean): string | null {
  const name = planName(subscription.plan_id);
  if (subscription.status === "past_due") {
    return isFree
      ? `Your last payment did not go through, so your ${name} plan has stopped. Update your payment method to get it back.`
      : `Your last payment did not go through. You still have ${name} for now. Please update your payment method soon to keep it.`;
  }
  if (subscription.status === "paused") return `Your ${name} plan is paused.`;
  return isFree ? `Your ${name} plan has ended.` : null;
}

type Loaded = { userId: string; planId: string; subscription: Subscription | null };

export default function Billing() {
  const { user } = useAuth();
  const { isAdmin } = useAdmin();
  const userId = user?.id ?? null;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [portalError, setPortalError] = useState<PortalError | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoadFailed(false);
    Promise.all([loadFreshPlan(userId), loadOwnSubscription(userId)])
      .then(([{ plan, error }, subscription]) => {
        if (!active) return;
        // On an error the plan is only a "Free" placeholder: never show it as a fact here.
        if (error) setLoadFailed(true);
        else setLoaded({ userId, planId: plan.planId, subscription });
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  async function manage() {
    setOpening(true);
    setPortalError(null);
    setPortalError(await openBillingPortal());
    setOpening(false);
  }

  let body;
  if (loadFailed) {
    body = <p className="page-error" role="alert">We could not load your billing details. Please refresh the page.</p>;
  } else if (!loaded || loaded.userId !== userId) {
    body = <p className="saved-loading" role="status">Loading your billing details…</p>;
  } else {
    const { subscription } = loaded;
    const isPolar = subscription?.provider === "polar" || subscription?.provider === "polar_sandbox";
    // Admins have Enterprise everywhere else in the app (usePlan), with or without a subscription.
    const planId = isAdmin && !isPolar ? "enterprise" : loaded.planId;
    const isFree = planId === "free";
    const isManual = !isFree && !isPolar;
    const notice = subscription && !isManual ? noticeFor(subscription, isFree) : null;
    const running = subscription?.status === "active" || subscription?.status === "trialing";

    body = (
      <section className="saved-calculation-card" aria-label="Your plan">
        <p className="eyebrow">CURRENT PLAN</p>
        <h2><span className={`subscription-plan-badge subscription-plan-${planId}`}>{planName(planId)}</span></h2>
        {notice ? <p className="auth-config-notice" role="status">{notice}</p> : null}
        {isManual ? <p>Your plan is managed directly with us.</p> : null}
        {isFree ? (
          <p>You are on the Free plan. <Link to="/pricing">See pricing</Link></p>
        ) : null}
        {subscription && isPolar && !isFree ? (
          <dl className="saved-results-preview">
            <div><dt>Status</dt><dd>{STATUS_WORDS[subscription.status] ?? "Ended"}</dd></div>
            {subscription.current_period_end && subscription.cancel_at_period_end && running ? (
              <div><dt>Cancellation</dt><dd>Cancels on {formatDate(subscription.current_period_end)}</dd></div>
            ) : subscription.current_period_end && running ? (
              <div><dt>Renewal</dt><dd>Renews on {formatDate(subscription.current_period_end)}</dd></div>
            ) : null}
          </dl>
        ) : null}
        {portalError ? <p className="page-error" role="alert">{PORTAL_MESSAGES[portalError]}</p> : null}
        {isPolar ? (
          <button className="button-primary" type="button" disabled={opening} onClick={() => void manage()}>
            {opening ? "Opening…" : "Manage subscription"}
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <p className="eyebrow">YOUR ACCOUNT</p>
        <h1>Billing</h1>
        <p><Link to="/dashboard">Back to Dashboard</Link></p>
      </div>
      {body}
    </div>
  );
}
