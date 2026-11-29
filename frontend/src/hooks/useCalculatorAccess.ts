import { useCallback, useState } from "react";
import { usePlan } from "./usePlan";

/** The level a calculator needs: "basic" -> calculators_basic, "pro" -> calculators_pro. */
export type RequiredLevel = "basic" | "pro";

// The one free calculation per browser for people without calculators_basic. This is a
// usage counter, not a plan: the plan itself is never stored in the browser.
const FREE_CALCULATION_COUNT_KEY = "noorfinance-free-calculation-count";

function readFreeCalculationCount(): number {
  try {
    const value = Number(window.localStorage.getItem(FREE_CALCULATION_COUNT_KEY) ?? "0");
    return Number.isInteger(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

/**
 * What the calculators may do, from the person's plan (usePlan) plus the free-run rule:
 * without calculators_basic a person gets one calculation on a Basic-level calculator.
 */
export function useCalculatorAccess() {
  const plan = usePlan();
  const [freeCalculationsUsed, setFreeCalculationsUsed] = useState(readFreeCalculationCount);
  const isFree = !plan.calculatorsBasic;

  const hasAccess = useCallback(
    (level: RequiredLevel): boolean => (level === "pro" ? plan.calculatorsPro : plan.calculatorsBasic),
    [plan.calculatorsBasic, plan.calculatorsPro],
  );

  const consumeFreeCalculation = useCallback((): boolean => {
    if (!isFree) return true;
    const used = readFreeCalculationCount();
    if (used >= 1) {
      window.dispatchEvent(new Event("subscription:paywall"));
      return false;
    }
    const next = used + 1;
    try {
      window.localStorage.setItem(FREE_CALCULATION_COUNT_KEY, String(next));
    } catch {
      // Storage blocked: the run still counts for this page.
    }
    setFreeCalculationsUsed(next);
    return true;
  }, [isFree]);

  return {
    planId: plan.planId,
    loading: plan.loading,
    isFree,
    isPro: plan.calculatorsPro,
    hasAccess,
    freeCalculationsUsed,
    canUseFreeCalculation: freeCalculationsUsed < 1,
    consumeFreeCalculation,
  };
}
