import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useAdmin } from "./useAdmin";
import { FREE_PLAN, cachedPlan, clearPlanCache, loadPlan, type Plan, type PlanResult } from "../lib/plan";

export type PlanState = Plan & { loading: boolean; error: string | null };

// Admins keep full access, exactly as before (the old hook gave them Enterprise).
const ADMIN_PLAN: Plan = {
  planId: "enterprise",
  calculatorsBasic: true,
  calculatorsPro: true,
  apiAccess: true,
};

/**
 * The signed-in person's plan from the database (public.my_plan).
 * Signed out: Free, no network call. While loading: every switch false.
 * Any problem: Free, with error set. See lib/plan.ts for the shared cache.
 */
export function usePlan(): PlanState {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin } = useAdmin();
  const userId = user?.id ?? null;
  const [loaded, setLoaded] = useState<{ userId: string; result: PlanResult } | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      // Signed out: nothing of the last person's plan may stay in memory.
      clearPlanCache();
      return;
    }
    if (isAdmin) return;
    let active = true;
    void loadPlan(userId).then((result) => {
      if (active) setLoaded({ userId, result });
    });
    return () => {
      active = false;
    };
  }, [authLoading, userId, isAdmin]);

  if (authLoading) return { ...FREE_PLAN, loading: true, error: null };
  if (!userId) return { ...FREE_PLAN, loading: false, error: null };
  if (isAdmin) return { ...ADMIN_PLAN, loading: false, error: null };

  const result = loaded?.userId === userId ? loaded.result : cachedPlan(userId);
  if (!result) return { ...FREE_PLAN, loading: true, error: null };
  return { ...result.plan, loading: false, error: result.error };
}
