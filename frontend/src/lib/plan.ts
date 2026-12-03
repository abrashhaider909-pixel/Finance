/**
 * The signed-in person's plan, read from the database (public.my_plan, Phase 124).
 *
 * One rpc call per signed-in user, shared by every component: a small in-memory cache
 * keyed by user id, plus de-duplication of a call that is still running. Nothing is ever
 * written to localStorage or sessionStorage: the database is the only truth.
 *
 * Fails closed: any error, a missing row, an unknown plan id or a value that is not a
 * boolean gives Free (every switch false). Errors are not cached, so the next page that
 * asks tries again.
 */
import { supabase } from "./supabaseClient";

export type Plan = {
  planId: string;
  calculatorsBasic: boolean;
  calculatorsPro: boolean;
  apiAccess: boolean;
};

export type PlanResult = { plan: Plan; error: string | null };

export const FREE_PLAN: Plan = Object.freeze({
  planId: "free",
  calculatorsBasic: false,
  calculatorsPro: false,
  apiAccess: false,
});

/** The plans the database knows (Phase 119). Anything else is treated as Free. */
export const KNOWN_PLAN_IDS: readonly string[] = ["free", "basic", "pro", "team", "enterprise"];

/** "basic" -> "Basic", for showing to people. */
export function planName(planId: string): string {
  return planId.charAt(0).toUpperCase() + planId.slice(1);
}

const PLAN_ERROR = "Unable to check your plan. Showing the Free plan for now.";

const cache = new Map<string, PlanResult>();
const inFlight = new Map<string, Promise<PlanResult>>();
// Bumped by clearPlanCache, so a call that started before a sign-out never fills the cache.
let generation = 0;

/** Read one my_plan row. Returns null for anything that is not exactly the expected shape. */
export function parsePlanRow(data: unknown): Plan | null {
  const row: unknown = Array.isArray(data) ? (data.length === 1 ? data[0] : null) : data;
  if (!row || typeof row !== "object") return null;
  const value = row as Record<string, unknown>;
  if (typeof value.plan_id !== "string" || !KNOWN_PLAN_IDS.includes(value.plan_id)) return null;
  if (
    typeof value.calculators_basic !== "boolean" ||
    typeof value.calculators_pro !== "boolean" ||
    typeof value.api_access !== "boolean"
  ) {
    return null;
  }
  return {
    planId: value.plan_id,
    calculatorsBasic: value.calculators_basic,
    calculatorsPro: value.calculators_pro,
    apiAccess: value.api_access,
  };
}

/** The plan already loaded for this user, if any. */
export function cachedPlan(userId: string): PlanResult | undefined {
  return cache.get(userId);
}

/** Load the plan once per user; callers that ask while it is loading share the same call. */
export function loadPlan(userId: string): Promise<PlanResult> {
  const cached = cache.get(userId);
  if (cached) return Promise.resolve(cached);
  const running = inFlight.get(userId);
  if (running) return running;

  const startedIn = generation;
  const call = (async (): Promise<PlanResult> => {
    try {
      if (!supabase) return { plan: FREE_PLAN, error: PLAN_ERROR };
      const { data, error } = await supabase.rpc("my_plan");
      if (error) return { plan: FREE_PLAN, error: PLAN_ERROR };
      const plan = parsePlanRow(data);
      return plan ? { plan, error: null } : { plan: FREE_PLAN, error: PLAN_ERROR };
    } catch {
      return { plan: FREE_PLAN, error: PLAN_ERROR };
    }
  })().then((result) => {
    if (startedIn === generation) {
      inFlight.delete(userId);
      if (result.error === null) cache.set(userId, result);
    }
    return result;
  });
  inFlight.set(userId, call);
  return call;
}

/** Forget every loaded plan (sign-out, account switch). */
export function clearPlanCache(): void {
  generation += 1;
  cache.clear();
  inFlight.clear();
}
