/**
 * Phase 119 plan seed: a safety check that the plan catalogue seeded by the migration
 * matches what the app uses today. Reads the lines between PLAN SEED START and END in
 * supabase/migrations/20261129100000_phase119_plans.sql.
 *
 * Since Phase 121 the database limit functions read the catalogue (everyone without a
 * live subscription is on Free; supabase/migrations/20261129120000_phase121_plan_limits.sql).
 * This test makes sure the Free plan gives everyone exactly the limits the app shows.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEAL_SIZE_LIMIT_KB, ORG_DEAL_LIMIT, PERSONAL_DEAL_LIMIT } from "../../lib/vault";
import {
  SHARE_CREATED_PER_DAY,
  SHARE_EXPIRY_DAYS,
  SHARE_LINKS_PER_DEAL,
  SHARE_OPEN_ORG_LIMIT,
  SHARE_OPEN_PERSONAL_LIMIT,
} from "../../lib/shareLinks";
import { OWNED_ORG_LIMIT } from "../../lib/organizations";

const MIGRATION = "../../../../supabase/migrations/20261129100000_phase119_plans.sql";

type Kind = "limit" | "switch";
type Audience = "personal" | "organization" | "both";
type Entitlement = { key: string; kind: Kind; unit: string | null; scope: Audience };
type PlanValue = { plan: string; key: string; value: string };

/** The three seed inserts, read from the lines between PLAN SEED START and END. */
function readSeed() {
  const sql = readFileSync(fileURLToPath(new URL(MIGRATION, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
  const start = sql.indexOf("-- PLAN SEED START");
  const end = sql.indexOf("-- PLAN SEED END");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const seed = sql.slice(start, end);

  const plansAt = seed.indexOf("insert into public.plans ");
  const entitlementsAt = seed.indexOf("insert into public.entitlements ");
  const valuesAt = seed.indexOf("insert into public.plan_entitlements ");
  expect(plansAt).toBeGreaterThan(-1);
  expect(entitlementsAt).toBeGreaterThan(plansAt);
  expect(valuesAt).toBeGreaterThan(entitlementsAt);

  // ('free', 'Free', '...', 'both', true, true, 10),
  const plans = new Map<string, Audience>();
  const planLine = /^\s*\('([a-z][a-z0-9_]*)',\s*'[^']*',\s*'(?:[^']|'')*',\s*'(personal|organization|both)',/gm;
  for (const m of seed.slice(plansAt, entitlementsAt).matchAll(planLine)) {
    plans.set(m[1], m[2] as Audience);
  }

  // ('vault.personal_deals', 'limit', 'count', 'personal', '...'),
  const entitlements: Entitlement[] = [];
  const entitlementLine = /^\s*\('([a-z][a-z0-9_.]*)',\s*'(limit|switch)',\s*(null|'[a-z]+'),\s*'(personal|organization|both)',/gm;
  for (const m of seed.slice(entitlementsAt, valuesAt).matchAll(entitlementLine)) {
    entitlements.push({
      key: m[1],
      kind: m[2] as Kind,
      unit: m[3] === "null" ? null : m[3].slice(1, -1),
      scope: m[4] as Audience,
    });
  }

  // ('free', 'vault.personal_deals', '500'),
  const values: PlanValue[] = [];
  const valueLine = /^\s*\('([a-z][a-z0-9_]*)',\s*'([a-z][a-z0-9_.]*)',\s*'([^']*)'\)/gm;
  for (const m of seed.slice(valuesAt).matchAll(valueLine)) {
    values.push({ plan: m[1], key: m[2], value: m[3] });
  }

  return { plans, entitlements, values };
}

const { plans, entitlements, values } = readSeed();
const kindOf = new Map(entitlements.map((e) => [e.key, e.kind]));

/** One value of one plan, as written in the seed ('500', 'unlimited', 'true', ...). */
function valueOf(plan: string, key: string): string | undefined {
  return values.find((v) => v.plan === plan && v.key === key)?.value;
}

describe("the Phase 119 plan seed", () => {
  it("has exactly the 5 plans, 13 entitlements and 56 values", () => {
    expect([...plans.keys()]).toEqual(["free", "basic", "pro", "team", "enterprise"]);
    expect(entitlements).toHaveLength(13);
    expect(new Set(entitlements.map((e) => e.key)).size).toBe(13);
    expect(values).toHaveLength(56);
  });

  it("has one value per plan and entitlement, only for known plans and entitlements", () => {
    const pairs = values.map((v) => `${v.plan}:${v.key}`);
    expect(new Set(pairs).size).toBe(values.length);
    for (const v of values) {
      expect(plans.has(v.plan), `unknown plan ${v.plan}`).toBe(true);
      expect(kindOf.has(v.key), `unknown entitlement ${v.key}`).toBe(true);
    }
  });

  it("gives every plan exactly the entitlements its audience fits", () => {
    for (const [plan, audience] of plans) {
      const expected = entitlements
        .filter((e) => audience === "both" || e.scope === "both" || e.scope === audience)
        .map((e) => e.key)
        .sort();
      const actual = values.filter((v) => v.plan === plan).map((v) => v.key).sort();
      expect(actual, `entitlements of plan ${plan}`).toEqual(expected);
    }
  });

  it("never gives a limit both a number and unlimited, and never gives a switch a number", () => {
    for (const v of values) {
      if (kindOf.get(v.key) === "limit") {
        // Exactly one of: a whole number (0 or more), or the word unlimited.
        expect(v.value, `${v.plan}:${v.key}`).toMatch(/^(?:\d+|unlimited)$/);
      } else {
        expect(v.value, `${v.plan}:${v.key}`).toMatch(/^(?:true|false)$/);
      }
    }
    // A limit has a unit; a switch has none (same rule as entitlements_unit_check).
    for (const e of entitlements) {
      if (e.kind === "limit") expect(e.unit, e.key).toMatch(/^(?:count|bytes|days)$/);
      else expect(e.unit, e.key).toBeNull();
    }
  });
});

describe("the Free plan gives exactly what the app uses today", () => {
  it("has the Vault caps of lib/vault.ts", () => {
    expect(valueOf("free", "vault.personal_deals")).toBe(String(PERSONAL_DEAL_LIMIT));
    expect(valueOf("free", "vault.org_deals")).toBe(String(ORG_DEAL_LIMIT));
    expect(valueOf("free", "vault.deal_bytes")).toBe(String(DEAL_SIZE_LIMIT_KB * 1024));
  });

  it("has the sharing caps of lib/shareLinks.ts", () => {
    expect(valueOf("free", "share.enabled")).toBe("true");
    expect(valueOf("free", "share.links_per_deal")).toBe(String(SHARE_LINKS_PER_DEAL));
    expect(valueOf("free", "share.open_personal")).toBe(String(SHARE_OPEN_PERSONAL_LIMIT));
    expect(valueOf("free", "share.open_org")).toBe(String(SHARE_OPEN_ORG_LIMIT));
    expect(valueOf("free", "share.created_per_day")).toBe(String(SHARE_CREATED_PER_DAY));
  });

  it("allows links as long as the longest link-day choice, and every choice fits", () => {
    const maxDays = Number(valueOf("free", "share.max_days"));
    expect(maxDays).toBe(Math.max(...SHARE_EXPIRY_DAYS));
    for (const days of SHARE_EXPIRY_DAYS) expect(days).toBeLessThanOrEqual(maxDays);
  });

  it("has no seat limit (like an organization with no seat_limit today)", () => {
    expect(valueOf("free", "org.seats")).toBe("unlimited");
  });

  it("does not hold the owned-organizations cap, which stays a fixed safety limit", () => {
    expect(OWNED_ORG_LIMIT).toBe(10);
    // The only organization entitlement is seats; nothing about owning organizations.
    expect(entitlements.filter((e) => e.key.startsWith("org.")).map((e) => e.key)).toEqual(["org.seats"]);
    expect(entitlements.some((e) => /own/.test(e.key))).toBe(false);
  });
});
