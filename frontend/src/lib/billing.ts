/**
 * Phase 130: what the customer billing pages need. Reads only; plans are changed by the
 * server when Polar reports a payment.
 */
import { clearPlanCache, loadPlan, type PlanResult } from "./plan";
import { isPolarCheckoutEnabled, isPolarCheckoutUrl, sessionAccessToken } from "./polarCheckout";
import { supabase } from "./supabaseClient";

/** The billing pages and links exist only while the Phase 127 flag is on. */
export const isBillingEnabled = () => isPolarCheckoutEnabled();

export const BILLING_PORTAL_PATH = "/api/billing/polar-portal";
const TIMEOUT_MS = 30_000;

export type Subscription = {
  plan_id: string;
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  provider: string;
};

const LIVE = ["trialing", "active", "past_due", "paused"];

/**
 * The person's own subscription: the live one, else the newest ended one, else null.
 * Throws if it cannot be read. The user_id filter matters: people who see an organization's
 * billing may read that organization's rows too.
 */
export async function loadOwnSubscription(userId: string): Promise<Subscription | null> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase
    .from("subscriptions")
    .select("plan_id,status,current_period_end,cancel_at_period_end,provider")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = data as Subscription[];
  return rows.find((row) => LIVE.includes(row.status)) ?? rows[0] ?? null;
}

/** The plan as it is now, not as it was when this tab first asked. */
export function loadFreshPlan(userId: string): Promise<PlanResult> {
  clearPlanCache();
  return loadPlan(userId);
}

export type PortalError = "not_signed_in" | "no_subscription" | "manual_plan" | "unavailable" | "failed";

const ERROR_FOR_STATUS: Record<number, PortalError> = {
  401: "not_signed_in",
  404: "no_subscription",
  409: "manual_plan",
  503: "unavailable",
};

/** Asks our server for the person's Polar portal link and goes there. Null means it worked. */
export async function openBillingPortal(
  redirect: (url: string) => void = (url) => window.location.assign(url),
): Promise<PortalError | null> {
  try {
    const token = await sessionAccessToken();
    if (!token) return "not_signed_in";
    const response = await fetch(BILLING_PORTAL_PATH, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return ERROR_FOR_STATUS[response.status] ?? "failed";
    const { url } = (await response.json()) as { url?: unknown };
    if (!isPolarCheckoutUrl(url)) return "failed";
    redirect(url);
    return null;
  } catch {
    return "failed";
  }
}
