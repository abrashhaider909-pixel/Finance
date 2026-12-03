/**
 * Phase 120 subscriptions: only the billing code (Phases 130 and 132) reads them.
 *
 * Phase 120 adds public.subscriptions, public.plan_provider_prices and the internal
 * functions private.user_plan, private.org_plan and private.subscription_grants_plan
 * (supabase/migrations/20261129110000_phase120_subscriptions.sql). They are records only:
 * enforcement is Phase 121. This test fails if any file under frontend/src or
 * frontend/api starts reading or writing them, except the files in MAY_READ_THE_TABLE.
 *
 * The plain word "subscriptions" in copy or comments is fine (the pricing page says
 * "Subscriptions unlock..."); only table references and the new names count.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Vitest runs from the frontend folder (where vitest.config.ts is).
const FRONTEND = resolve(process.cwd());
const ROOTS = ["src", "api"];
const SKIP_DIRS = new Set(["node_modules", "dist", "__pycache__"]);
const EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|cjs|py)$/;
const THIS_FILE = "src/__tests__/plans/subscriptionsIsolation.test.ts";

const rel = (f: string) => relative(FRONTEND, f).replace(/\\/g, "/");

/** Ways code could reach the new tables or functions. */
const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "plan_provider_prices", re: /\bplan_provider_prices\b/ },
  { name: "new private functions", re: /\b(user_plan|org_plan|subscription_grants_plan)\b/ },
  { name: "the table name as a string", re: /["'`]subscriptions["'`]/ },
  { name: "public.subscriptions", re: /\bpublic\.subscriptions\b/ },
  { name: "REST path", re: /rest\/v1\/subscriptions\b/ },
];

/** Phase 130 (the checkout since Phase 132, account deletion since Phase 134): these may name the subscriptions table, and still nothing else in PATTERNS. */
const MAY_READ_THE_TABLE = new Set([
  "api/account/delete.js",
  "api/billing/polar-checkout.js",
  "api/billing/polar-portal.js",
  "src/lib/billing.ts",
  "src/__tests__/billing/accountDelete.test.ts",
  "src/__tests__/billing/polarPortal.test.ts",
  "src/__tests__/billing/billingPages.test.tsx",
  "src/__tests__/plans/polarCheckout.test.ts",
]);
const TABLE_PATTERNS = ["the table name as a string", "public.subscriptions", "REST path"];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (EXTENSIONS.test(entry)) out.push(full);
  }
  return out;
}

function matches(text: string): string[] {
  return PATTERNS.filter((p) => p.re.test(text)).map((p) => p.name);
}

describe("Phase 120 subscriptions are read only by the billing code", () => {
  const files = ROOTS.flatMap((root) => sourceFiles(join(FRONTEND, root))).filter((f) => rel(f) !== THIS_FILE);

  it("scans the app and API source files", () => {
    expect(existsSync(join(FRONTEND, "vitest.config.ts"))).toBe(true);
    expect(existsSync(join(FRONTEND, THIS_FILE))).toBe(true);
    expect(files.some((f) => f.endsWith("useAccount.ts"))).toBe(true);
    expect(files.some((f) => f.endsWith("simple.js"))).toBe(true);
    expect(files.some((f) => f.endsWith("activate.py"))).toBe(true);
    expect(files.length).toBeGreaterThan(50);
  });

  it("the patterns catch real references and ignore the plain word", () => {
    expect(matches('supabase.from("subscriptions").select("plan_id")')).toEqual(["the table name as a string"]);
    expect(matches("await db(`rest/v1/subscriptions?user_id=eq.1`)")).toEqual(["REST path"]);
    expect(matches("select * from public.subscriptions")).toEqual(["public.subscriptions"]);
    expect(matches('client.rpc("user_plan")')).toContain("new private functions");
    expect(matches("plan_provider_prices?provider=eq.x")).toEqual(["plan_provider_prices"]);
    expect(matches("Subscriptions unlock the calculators.")).toEqual([]);
    expect(matches("plans come from subscriptions later")).toEqual([]);
  });

  it("no other file under frontend/src or frontend/api references the new tables or functions", () => {
    const found = files
      .map((f) => ({
        file: rel(f),
        hits: matches(readFileSync(f, "utf8")).filter(
          (hit) => !(MAY_READ_THE_TABLE.has(rel(f)) && TABLE_PATTERNS.includes(hit)),
        ),
      }))
      .filter((r) => r.hits.length > 0);
    expect(found).toEqual([]);
  });
});
