/**
 * Phase 132: the Buy button on the Basic and Pro cards of the Pricing page.
 *
 * It only names the plan. Our server decides the person, the product and the price, and
 * refuses anyone who already has a plan, whatever this button shows.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { usePlan } from "../hooks/usePlan";
import { planName } from "../lib/plan";
import { startPolarCheckout, type CheckoutError, type PaidPlan } from "../lib/polarCheckout";

/** Buying is open only when the flag is exactly "true". */
export const isBuyingOpen = () => import.meta.env.VITE_BILLING_POLAR_ENABLED === "true";

const FAILED = "We could not open the payment page. You have not been charged. Please try again in a minute.";

export const BUY_MESSAGES: Record<CheckoutError, string> = {
  already_subscribed: "Your account already has a subscription, so you cannot buy another one.",
  unavailable: "Buying is not available right now. You have not been charged. Please try again later.",
  not_signed_in: "We could not confirm your login. Please sign out, sign in again and retry.",
  failed: FAILED,
  invalid_plan: FAILED,
  disabled: FAILED,
};

type Props = {
  plan: PaidPlan;
  className: string;
  /** Shared by all Buy buttons on the page, so only one payment page can be opening. */
  opening: boolean;
  setOpening: (opening: boolean) => void;
};

export default function BuyPlanButton({ plan, className, opening, setOpening }: Props) {
  const { user } = useAuth();
  const { planId, loading } = usePlan();
  const navigate = useNavigate();
  const [error, setError] = useState<CheckoutError | null>(null);

  // The browser's Back button can bring this page back exactly as it was left: still "opening".
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [setOpening]);

  if (user && !loading && planId !== "free") {
    return <Link className={className} to="/billing">See your plan</Link>;
  }

  async function buy() {
    if (!user) {
      navigate("/login?next=/pricing");
      return;
    }
    setOpening(true);
    setError(null);
    const result = await startPolarCheckout(plan);
    if (result.ok) return; // The browser is leaving for the payment page: stay disabled.
    setError(result.error);
    setOpening(false);
  }

  return (
    <>
      <button className={className} type="button" disabled={loading || opening} onClick={() => void buy()}>
        {opening ? "Please wait…" : `Buy ${planName(plan)}`}
      </button>
      {error ? (
        <p className="page-error" role="alert">
          {BUY_MESSAGES[error]}
          {error === "already_subscribed" ? <> <Link to="/billing">Open the Billing page</Link></> : null}
        </p>
      ) : null}
    </>
  );
}
