import { useEffect, useState, type ReactNode } from "react";
import Paywall from "./Paywall";
import { useCalculatorAccess, type RequiredLevel } from "../hooks/useCalculatorAccess";

/**
 * A calculator route: shown when the person's plan has the level it needs ("basic" ->
 * calculators_basic, "pro" -> calculators_pro), or, on a Basic-level calculator, when a
 * person without calculators_basic still has their one free calculation. While the plan is
 * loading only a neutral line is shown (no calculator, no paywall flash).
 */
export default function PlanGate({
  children,
  requiredLevel = "basic",
}: {
  children: ReactNode;
  requiredLevel?: RequiredLevel;
}) {
  const { loading, isFree, canUseFreeCalculation, hasAccess } = useCalculatorAccess();
  const [showPaywall, setShowPaywall] = useState(false);

  useEffect(() => {
    const show = () => setShowPaywall(true);
    window.addEventListener("subscription:paywall", show);
    return () => window.removeEventListener("subscription:paywall", show);
  }, []);

  if (loading) {
    return <div role="status" style={{ padding: "40px", textAlign: "center" }}>Loading...</div>;
  }
  const allowed =
    hasAccess(requiredLevel) || (isFree && requiredLevel === "basic" && canUseFreeCalculation);
  if (!allowed) {
    return <Paywall tier={requiredLevel} />;
  }

  return (
    <>
      {children}
      {showPaywall ? <Paywall tier={requiredLevel} onClose={() => setShowPaywall(false)} /> : null}
    </>
  );
}
