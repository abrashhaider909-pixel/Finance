/**
 * Phase 126: Polar product id -> plan (frontend/api/_lib/polarProducts.js).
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
  polarProvider,
} from "../../../api/_lib/polarProducts.js";

const BASIC = "91975944-394a-4261-b617-ff04996532ee";
const PRO = "fcd758c4-4c64-4197-9de2-db35404aa72f";
// Made up: shaped like a Polar id, but in neither environment.
const SANDBOX_ONLY = "00000000-0000-4000-8000-000000000000";

const PRODUCTION = { POLAR_SERVER: "production" };
const SANDBOX = { POLAR_SERVER: "sandbox" };

const MIGRATION = "../../../../supabase/migrations/20261201100000_phase126_polar_products.sql";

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

  it("gives no plan for a sandbox-looking id while there are no sandbox products", () => {
    expect(planForPolarProduct(SANDBOX_ONLY, SANDBOX)).toBeNull();
    expect(Object.keys(POLAR_PRODUCTS.polar_sandbox)).toEqual([]);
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

describe("the product table", () => {
  it("only ever gives basic or pro (Enterprise, free and team are not sold on Polar)", () => {
    const plans = Object.values(POLAR_PRODUCTS).flatMap((products) =>
      Object.values(products).map((p) => p.planId),
    );
    expect(plans.sort()).toEqual(["basic", "pro"]);
  });

  it("each product id appears once across both environments", () => {
    const ids = Object.values(POLAR_PRODUCTS).flatMap((products) => Object.keys(products));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("records the PKR prices as information (minor units, assumption)", () => {
    expect(POLAR_PRODUCTS.polar[BASIC]).toMatchObject({ currency: "pkr", amountMinor: 249900 });
    expect(POLAR_PRODUCTS.polar[PRO]).toMatchObject({ currency: "pkr", amountMinor: 549900 });
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(POLAR_PRODUCTS)).toBe(true);
    expect(Object.isFrozen(POLAR_PRODUCTS.polar)).toBe(true);
    expect(Object.isFrozen(POLAR_PRODUCTS.polar[BASIC])).toBe(true);
    expect(Object.isFrozen(POLAR_PROVIDERS)).toBe(true);
  });

  it("matches the rows the Phase 126 migration inserts, exactly", () => {
    const sql = readFileSync(fileURLToPath(new URL(MIGRATION, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
    // The migration's only insert. (The table name is not written out here on purpose:
    // subscriptionsIsolation.test.ts checks that no app or api file names it yet.)
    const insertAt = sql.indexOf("insert into public.");
    expect(sql.indexOf("insert into public.", insertAt + 1)).toBe(-1);
    const conflictAt = sql.indexOf("on conflict (provider, provider_price_id) do nothing;");
    expect(insertAt).toBeGreaterThan(-1);
    expect(conflictAt).toBeGreaterThan(insertAt);

    const rows = [
      ...sql
        .slice(insertAt, conflictAt)
        .matchAll(/\('([a-z_]+)',\s*'([^']+)',\s*'([a-z]+)',\s*'([a-z]+)',\s*(true|false)\)/g),
    ].map((m) => ({ provider: m[1], productId: m[2], planId: m[3], billingInterval: m[4], isActive: m[5] }));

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
