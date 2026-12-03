/**
 * Phase 128: reads the billing events migration as text and checks its safety rules.
 * No database is used. (Phase 120 table names are not written here on purpose:
 * plans/subscriptionsIsolation.test.ts checks that no app file names them.)
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FILE = "../../../../supabase/migrations/20261203100000_phase128_billing_events.sql";
const sql = readFileSync(fileURLToPath(new URL(FILE, import.meta.url)), "utf8")
  .replace(/\r\n/g, "\n")
  .replace(/--.*$/gm, "")
  .toLowerCase();

const TABLES = ["public.billing_events", "public.billing_test_users"];
const FUNCTION = "private.apply_billing_event";

describe("Phase 128 migration", () => {
  it("turns RLS on for both new tables and adds no policy", () => {
    for (const table of TABLES) {
      expect(sql).toContain(`create table if not exists ${table} (`);
      expect(sql).toContain(`alter table ${table} enable row level security;`);
    }
    expect(sql).not.toMatch(/\bpolicy\b/);
  });

  it("has one function: SECURITY DEFINER with a fixed search_path", () => {
    const created = [...sql.matchAll(/create (?:or replace )?function\s+([a-z_.]+)/g)].map((m) => m[1]);
    expect(created).toEqual([FUNCTION]);
    const header = sql.slice(sql.indexOf(`function ${FUNCTION}`), sql.indexOf("as $function$"));
    expect(header).toContain("security definer");
    expect(header).toContain("set search_path = ''");
  });

  it("revokes everything from the browser roles and grants only to service_role", () => {
    const revokes = [...sql.matchAll(/^revoke all on ([\s\S]*?)\s+from ([^;]+);/gm)];
    expect(revokes).toHaveLength(2);
    for (const revoke of revokes) expect(revoke[2]).toBe("public, anon, authenticated, service_role");
    expect(revokes[0][1]).toBe(`table ${TABLES.join(", ")}`);
    expect(revokes[1][1]).toContain(`function ${FUNCTION}(`);

    const grants = [...sql.matchAll(/^grant [\s\S]*?\s+to ([^;]+);/gm)];
    expect(grants.map((g) => g[1])).toEqual(["service_role", "service_role"]);
  });

  it("drops nothing and alters only its own two tables", () => {
    expect(sql).not.toMatch(/\b(drop|truncate)\b/);
    expect(sql).not.toMatch(/\bdelete from\b/);
    const altered = [...sql.matchAll(/\balter\s+([^;]+);/g)].map((m) => m[1]);
    expect(altered).toEqual(TABLES.map((table) => `table ${table} enable row level security`));
  });
});
