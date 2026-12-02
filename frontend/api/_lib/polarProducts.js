// Polar product id -> our plan (Phase 126). Server-side only: files under api/_lib are not
// routes, and the app (src/) never imports this file.
// Design: docs/billing/PHASE126_POLAR_PRODUCTS.md, docs/billing/PHASE127B_POLAR_SANDBOX_PRODUCTS.md
//
// The database rows added by supabase/migrations/20261201100000_phase126_polar_products.sql
// (production) and 20261201130000_phase127b_polar_sandbox_products.sql (sandbox)
// are the truth the webhook will read (Phase 127+). This file mirrors them so
// code and tests can check a product id without a database call; a test makes sure the two
// never drift apart.
//
// Config (server-side only, not secret):
//   POLAR_SERVER  "production" (polar.sh) or "sandbox" (sandbox.polar.sh). Anything else,
//                 or missing: no plan at all (fails closed, never guesses production).
//
// Fails closed: an unknown, empty, non-text or padded id, an id from the other environment,
// or a missing / wrong POLAR_SERVER gives null. null must never grant anything.

/** The `provider` value we store for each Polar environment. */
export const POLAR_PROVIDERS = Object.freeze({
  production: "polar",
  sandbox: "polar_sandbox",
});

const entry = (planId, billingInterval, currency, amountMinor) =>
  Object.freeze({ planId, billingInterval, currency, amountMinor });

/**
 * Known products per provider. currency / amountMinor are information only (for logs and
 * reading); they never decide the plan. amountMinor assumes Polar uses the smallest unit
 * (2,499 PKR = 249900): UNCONFIRMED until seen in a real payload.
 */
export const POLAR_PRODUCTS = Object.freeze({
  polar: Object.freeze({
    "91975944-394a-4261-b617-ff04996532ee": entry("basic", "month", "pkr", 249900),
    "fcd758c4-4c64-4197-9de2-db35404aa72f": entry("pro", "month", "pkr", 549900),
  }),
  // Phase 127b: TEST products on sandbox.polar.sh (private, monthly, PKR). Only used when
  // POLAR_SERVER=sandbox. Mirrors supabase/migrations/20261201130000_phase127b_polar_sandbox_products.sql.
  polar_sandbox: Object.freeze({
    "62b21d7d-19aa-4660-8ef1-28c9767558c9": entry("basic", "month", "pkr", 249900),
    "c31919a0-0c12-47ae-8cae-224dfe20bf33": entry("pro", "month", "pkr", 549900),
  }),
});

/** The provider name for a POLAR_SERVER value, or null if it is not exactly one we know. */
export function polarProvider(server) {
  if (typeof server !== "string") return null;
  return Object.hasOwn(POLAR_PROVIDERS, server) ? POLAR_PROVIDERS[server] : null;
}

/**
 * The plan for a Polar product id, or null.
 * @returns {{ provider: string, productId: string, planId: string, billingInterval: string } | null}
 */
export function planForPolarProduct(productId, env = process.env) {
  const provider = polarProvider(env?.POLAR_SERVER);
  if (!provider) return null;
  if (typeof productId !== "string" || productId === "" || productId !== productId.trim()) return null;
  const products = POLAR_PRODUCTS[provider];
  if (!Object.hasOwn(products, productId)) return null;
  const { planId, billingInterval } = products[productId];
  return { provider, productId, planId, billingInterval };
}

/**
 * Phase 127: the ONE Polar product to sell for a plan, for checkout. The reverse of
 * planForPolarProduct. Only the server calls this; the browser only names the plan.
 * Fails closed (null): missing / wrong POLAR_SERVER, a plan that is not exactly a known
 * plan id, no product for it in this environment, or more than one (never guesses which).
 * @returns {{ provider: string, productId: string, planId: string, billingInterval: string, currency: string } | null}
 */
export function polarProductForPlan(planId, env = process.env) {
  const provider = polarProvider(env?.POLAR_SERVER);
  if (!provider) return null;
  if (typeof planId !== "string" || planId === "") return null;
  const products = POLAR_PRODUCTS[provider];
  const matches = Object.keys(products).filter((id) => products[id].planId === planId);
  if (matches.length !== 1) return null;
  const productId = matches[0];
  const { billingInterval, currency } = products[productId];
  return { provider, productId, planId, billingInterval, currency };
}
