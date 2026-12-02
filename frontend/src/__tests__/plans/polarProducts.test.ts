/**
 * Phase 126: Polar product id -> plan (frontend/api/_lib/polarProducts.js).
 * Phase 127b: the two sandbox (test) products, provider polar_sandbox.
 * Pure functions: no network, no database, no real setting is read (env is passed in).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  POLAR_PRODUCTS,
  POLAR_PROVIDERS,
  planForPolarProduct,
  polarProductForPlan,
  polarProvider,
} from "../../../api/_lib/polarProducts.js";

const BASIC = "91975944-394a-4261-b617-ff04996532ee";
const PRO = "fcd758c4-4c64-4197-9de2-db35404aa72f";
// Phase 127b: the sandbox.polar.sh test products.
const SB_BASIC = "62b21d7d-19aa-4660-8ef1-28c9767558c9";
const SB_PRO = "c31919a0-0c12-47ae-8cae-224dfe20bf33";
// Made up: shaped like a Polar id, but in neither environment.
const SANDBOX_ONLY = "00000000-0000-4000-8000-000000000000";

const PRODUCTION = { POLAR_SERVER: "production" };
const SANDBOX = { POLAR_SERVER: "sandbox" };

const MIGRATION = "../../../../supabase/migrations/20261201100000_phase126_polar_products.sql";
const SANDBOX_MIGRATION = "../../../../supabase/migrations/20261201130000_phase127b_polar_sandbox_products.sql";

type Row = { provider: string; productId: string; planId: string; billingInterval: string; isActive: string };

/** The rows of a migration's one and only insert, read from the file. */
function migrationRows(relativePath: string): Row[] {
  const sql = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
  // The migration's only insert. (The table name is not written out here on purpose:
  // subscriptionsIsolation.test.ts checks that no app or api file names it yet.)
  const insertAt = sql.indexOf("insert into public.");
  expect(sql.indexOf("insert into public.", insertAt + 1)).toBe(-1);
  const conflictAt = sql.indexOf("on conflict (provider, provider_price_id) do nothing;");
  expect(insertAt).toBeGreaterThan(-1);
  expect(conflictAt).toBeGreaterThan(insertAt);
  return [
    ...sql
      .slice(insertAt, conflictAt)
      .matchAll(/\('([a-z_]+)',\s*'([^']+)',\s*'([a-z]+)',\s*'([a-z]+)',\s*(true|false)\)/g),
  ].map((m) => ({ provider: m[1], productId: m[2], planId: m[3], billingInterval: m[4], isActive: m[5] }));
}

describe("planForPolarProduct (production)", () => {
  it("maps the Basic product to basic, monthly", () => {
    expect(planForPolarProduct(BASIC, PRODUCTION)).toEqual({
      provider: "polar",
      productId: BASIC,
      planId: "basic",
      billingInterval: "month",
    });
  });

  it("maps the Pro product to pro, monthly", () => {
    expect(planForPolarProduct(PRO, PRODUCTION)).toEqual({
      provider: "polar",
      productId: PRO,
      planId: "pro",
      billingInterval: "month",
    });
  });

  it("gives no plan for an unknown product id", () => {
    expect(planForPolarProduct(SANDBOX_ONLY, PRODUCTION)).toBeNull();
    expect(planForPolarProduct("prod_unknown", PRODUCTION)).toBeNull();
  });

  it("gives no plan for an empty or blank product id", () => {
    expect(planForPolarProduct("", PRODUCTION)).toBeNull();
    expect(planForPolarProduct("   ", PRODUCTION)).toBeNull();
  });

  it("gives no plan for a missing or non-text product id", () => {
    for (const bad of [undefined, null, 0, 123, true, {}, [BASIC], { id: BASIC }]) {
      expect(planForPolarProduct(bad, PRODUCTION)).toBeNull();
    }
  });

  it("does not clean up ids: padded or upper-case ids give no plan", () => {
    expect(planForPolarProduct(` ${BASIC}`, PRODUCTION)).toBeNull();
    expect(planForPolarProduct(`${PRO}\n`, PRODUCTION)).toBeNull();
    expect(planForPolarProduct(BASIC.toUpperCase(), PRODUCTION)).toBeNull();
  });

  it("is not fooled by object property names", () => {
    for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"]) {
      expect(planForPolarProduct(name, PRODUCTION)).toBeNull();
    }
  });
});

describe("planForPolarProduct (sandbox and settings)", () => {
  it("never accepts a production product id in the sandbox", () => {
    expect(planForPolarProduct(BASIC, SANDBOX)).toBeNull();
    expect(planForPolarProduct(PRO, SANDBOX)).toBeNull();
  });

  it("gives no plan for an unknown id in the sandbox", () => {
    expect(planForPolarProduct(SANDBOX_ONLY, SANDBOX)).toBeNull();
    expect(planForPolarProduct("prod_unknown", SANDBOX)).toBeNull();
  });

  it("gives no plan when POLAR_SERVER is missing or not exactly production / sandbox", () => {
    for (const env of [
      {},
      { POLAR_SERVER: "" },
      { POLAR_SERVER: "Production" },
      { POLAR_SERVER: " production" },
      { POLAR_SERVER: "live" },
      { POLAR_SERVER: "polar" },
      { POLAR_SERVER: "__proto__" },
    ]) {
      expect(planForPolarProduct(BASIC, env)).toBeNull();
    }
  });

  it("polarProvider names the two environments and nothing else", () => {
    expect(polarProvider("production")).toBe("polar");
    expect(polarProvider("sandbox")).toBe("polar_sandbox");
    expect(polarProvider(undefined)).toBeNull();
    expect(polarProvider("toString")).toBeNull();
    expect(POLAR_PROVIDERS).toEqual({ production: "polar", sandbox: "polar_sandbox" });
  });
});

describe("planForPolarProduct (sandbox products, Phase 127b)", () => {
  it("maps the sandbox Basic product to basic, monthly, under polar_sandbox", () => {
    expect(planForPolarProduct(SB_BASIC, SANDBOX)).toEqual({
      provider: "polar_sandbox",
      productId: SB_BASIC,
      planId: "basic",
      billingInterval: "month",
    });
  });

  it("maps the sandbox Pro product to pro, monthly, under polar_sandbox", () => {
    expect(planForPolarProduct(SB_PRO, SANDBOX)).toEqual({
      provider: "polar_sandbox",
      productId: SB_PRO,
      planId: "pro",
      billingInterval: "month",
    });
  });

  it("never accepts a sandbox product id in production", () => {
    expect(planForPolarProduct(SB_BASIC, PRODUCTION)).toBeNull();
    expect(planForPolarProduct(SB_PRO, PRODUCTION)).toBeNull();
  });

  it("gives no plan for an empty, blank or non-text id in the sandbox", () => {
    for (const bad of ["", "   ", undefined, null, 0, true, {}, [SB_BASIC], { id: SB_BASIC }]) {
      expect(planForPolarProduct(bad, SANDBOX)).toBeNull();
    }
  });

  it("does not clean up sandbox ids either: padded or upper-case ids give no plan", () => {
    expect(planForPolarProduct(` ${SB_BASIC}`, SANDBOX)).toBeNull();
    expect(planForPolarProduct(`${SB_PRO}\n`, SANDBOX)).toBeNull();
    expect(planForPolarProduct(SB_BASIC.toUpperCase(), SANDBOX)).toBeNull();
  });

  it("is not fooled by object property names in the sandbox", () => {
    for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"]) {
      expect(planForPolarProduct(name, SANDBOX)).toBeNull();
    }
  });

  it("gives no plan for a sandbox id when POLAR_SERVER is missing or not exactly sandbox", () => {
    for (const env of [{}, { POLAR_SERVER: "" }, { POLAR_SERVER: "Sandbox" }, { POLAR_SERVER: "sandbox " },
      { POLAR_SERVER: "polar_sandbox" }, { POLAR_SERVER: "test" }]) {
      expect(planForPolarProduct(SB_BASIC, env)).toBeNull();
      expect(planForPolarProduct(SB_PRO, env)).toBeNull();
    }
  });

  it("polarProductForPlan picks the sandbox product in the sandbox and the production one in production", () => {
    expect(polarProductForPlan("basic", SANDBOX)).toEqual({
      provider: "polar_sandbox", productId: SB_BASIC, planId: "basic", billingInterval: "month", currency: "pkr",
    });
    expect(polarProductForPlan("pro", SANDBOX)).toEqual({
      provider: "polar_sandbox", productId: SB_PRO, planId: "pro", billingInterval: "month", currency: "pkr",
    });
    expect(polarProductForPlan("basic", PRODUCTION)?.productId).toBe(BASIC);
    expect(polarProductForPlan("pro", PRODUCTION)?.productId).toBe(PRO);
    for (const plan of ["enterprise", "free", "team", "", "constructor"]) {
      expect(polarProductForPlan(plan, SANDBOX)).toBeNull();
    }
  });
});

describe("the product table", () => {
  it("only ever gives basic or pro, once each per environment (Enterprise, free and team are not sold on Polar)", () => {
    for (const products of [POLAR_PRODUCTS.polar, POLAR_PRODUCTS.polar_sandbox]) {
      expect(Object.values(products).map((p) => p.planId).sort()).toEqual(["basic", "pro"]);
    }
    expect(Object.keys(POLAR_PRODUCTS).sort()).toEqual(["polar", "polar_sandbox"]);
  });

  it("each product id appears once across both environments", () => {
    const ids = Object.values(POLAR_PRODUCTS).flatMap((products) => Object.keys(products));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("records the PKR prices as information (minor units, assumption)", () => {
    expect(POLAR_PRODUCTS.polar[BASIC]).toMatchObject({ currency: "pkr", amountMinor: 249900 });
    expect(POLAR_PRODUCTS.polar[PRO]).toMatchObject({ currency: "pkr", amountMinor: 549900 });
    expect(POLAR_PRODUCTS.polar_sandbox[SB_BASIC]).toMatchObject({ currency: "pkr", amountMinor: 249900 });
    expect(POLAR_PRODUCTS.polar_sandbox[SB_PRO]).toMatchObject({ currency: "pkr", amountMinor: 549900 });
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(POLAR_PRODUCTS)).toBe(true);
    expect(Object.isFrozen(POLAR_PRODUCTS.polar)).toBe(true);
    expect(Object.isFrozen(POLAR_PRODUCTS.polar[BASIC])).toBe(true);
    expect(Object.isFrozen(POLAR_PRODUCTS.polar_sandbox)).toBe(true);
    expect(Object.isFrozen(POLAR_PRODUCTS.polar_sandbox[SB_BASIC])).toBe(true);
    expect(Object.isFrozen(POLAR_PROVIDERS)).toBe(true);
  });

  it("the Phase 126 migration inserts only production rows, the Phase 127b one only sandbox rows", () => {
    const production = migrationRows(MIGRATION);
    const sandbox = migrationRows(SANDBOX_MIGRATION);
    expect(production.map((r) => r.provider)).toEqual(["polar", "polar"]);
    expect(sandbox.map((r) => r.provider)).toEqual(["polar_sandbox", "polar_sandbox"]);
    expect(sandbox).toEqual([
      { provider: "polar_sandbox", productId: SB_BASIC, planId: "basic", billingInterval: "month", isActive: "true" },
      { provider: "polar_sandbox", productId: SB_PRO, planId: "pro", billingInterval: "month", isActive: "true" },
    ]);
  });

  it("matches the rows the Phase 126 and Phase 127b migrations insert, exactly", () => {
    const rows = [...migrationRows(MIGRATION), ...migrationRows(SANDBOX_MIGRATION)];

    const fromHelper = Object.entries(POLAR_PRODUCTS).flatMap(([provider, products]) =>
      Object.entries(products).map(([productId, p]) => ({
        provider,
        productId,
        planId: p.planId,
        billingInterval: p.billingInterval,
        isActive: "true",
      })),
    );
    expect(rows).toEqual(fromHelper);
  });
});

describe("where the helper may be used", () => {
  it("is never imported by the app (src/), only by tests", () => {
    const srcDir = join(resolve(process.cwd()), "src");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== "__tests__") walk(path);
        } else if (/\.(ts|tsx|js|jsx)$/.test(name) && readFileSync(path, "utf8").includes("polarProducts")) {
          offenders.push(path);
        }
      }
    };
    walk(srcDir);
    expect(offenders).toEqual([]);
  });
});
