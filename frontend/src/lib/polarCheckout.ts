/**
 * Phase 127: start a Polar checkout from the browser. NOT used by any page yet.
 *
 * Behind the flag VITE_BILLING_POLAR_ENABLED, which is OFF unless it is exactly "true".
 * While it is off, startPolarCheckout does nothing (no network call, no redirect), so the
 * live site behaves exactly as before. The Pricing page is switched over in a later phase.
 *
 * The browser only says WHICH plan. Our server (/api/billing/polar-checkout) reads the
 * person from their login token and decides the Polar product, price, currency and success
 * URL. We only follow a link that really points at polar.sh.
 */
import { supabase } from "./supabaseClient";

export type PaidPlan = "basic" | "pro";
export const POLAR_CHECKOUT_PATH = "/api/billing/polar-checkout";
const PAID_PLANS: readonly string[] = ["basic", "pro"];
const TIMEOUT_MS = 15_000;

export type CheckoutError =
  | "disabled"
  | "invalid_plan"
  | "not_signed_in"
  | "already_subscribed"
  | "unavailable"
  | "failed";
export type CheckoutResult = { ok: true } | { ok: false; error: CheckoutError };

/** The flag. Off unless it is exactly "true" (any case, spaces ignored). */
export function isPolarCheckoutEnabled(flag: string | undefined = import.meta.env.VITE_BILLING_POLAR_ENABLED): boolean {
  return typeof flag === "string" && flag.trim().toLowerCase() === "true";
}

/** True only for an https link on polar.sh or one of its subdomains. */
export function isPolarCheckoutUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2083) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      (url.hostname === "polar.sh" || url.hostname.endsWith(".polar.sh"))
    );
  } catch {
    return false;
  }
}

export async function sessionAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export type CheckoutDeps = {
  enabled?: boolean;
  getAccessToken?: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  redirect?: (url: string) => void;
};

/** Ask our server for a checkout for this plan, then send the browser to it. */
export async function startPolarCheckout(plan: PaidPlan, deps: CheckoutDeps = {}): Promise<CheckoutResult> {
  if (!(deps.enabled ?? isPolarCheckoutEnabled())) return { ok: false, error: "disabled" };
  if (!PAID_PLANS.includes(plan)) return { ok: false, error: "invalid_plan" };

  let token: string | null;
  try {
    token = await (deps.getAccessToken ?? sessionAccessToken)();
  } catch {
    token = null;
  }
  if (!token) return { ok: false, error: "not_signed_in" };

  const fetchImpl = deps.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(POLAR_CHECKOUT_PATH, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ plan }),
      signal: controller.signal,
    });
  } catch {
    return { ok: false, error: "failed" };
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 401) return { ok: false, error: "not_signed_in" };
  if (response.status === 409) return { ok: false, error: "already_subscribed" };
  if (response.status === 503) return { ok: false, error: "unavailable" };
  if (!response.ok) return { ok: false, error: "failed" };

  let url: unknown;
  try {
    url = ((await response.json()) as { url?: unknown } | null)?.url;
  } catch {
    return { ok: false, error: "failed" };
  }
  if (!isPolarCheckoutUrl(url)) return { ok: false, error: "failed" };
  (deps.redirect ?? ((target: string) => window.location.assign(target)))(url);
  return { ok: true };
}
