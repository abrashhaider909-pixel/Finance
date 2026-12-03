/**
 * Phase 129: reads the "billing door" migration as text and checks its safety rules.
 * No database is used.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FILE = "../../../../supabase/migrations/20261203130000_phase129_billing_door.sql";
const sql = readFileSync(fileURLToPath(new URL(FILE, import.meta.url)), "utf8")
  .replace(/\r\n/g, "\n")
  .replace(/--.*$/gm, "")
  .toLowerCase();

const FUNCTION = "public.billing_apply_event";

describe("Phase 129 migration", () => {
  it("has one function: SECURITY DEFINER with an empty search_path", () => {
    const created = [...sql.matchAll(/create (?:or replace )?function\s+([a-z_.]+)/g)].map((m) => m[1]);
    expect(created).toEqual([FUNCTION]);
    const header = sql.slice(sql.indexOf(`function ${FUNCTION}`), sql.indexOf("as $function$"));
    expect(header).toContain("security definer");
    expect(header).toContain("set search_path = ''");
  });

  it("only calls the Phase 128 function", () => {
    const body = sql.split("$function$")[1];
    expect(body.trim()).toMatch(/^select private\.apply_billing_event\([a-z_,\s]+\);$/);
  });

  it("revokes everything first and grants only to service_role", () => {
    const revokes = [...sql.matchAll(/^revoke all on function ([a-z_.]+)\([^)]*\)\s+from ([^;]+);/gm)];
    expect(revokes.map((m) => [m[1], m[2]])).toEqual([[FUNCTION, "public, anon, authenticated, service_role"]]);
    const grants = [...sql.matchAll(/^grant ([^(]+)\([^)]*\)\s+to ([^;]+);/gm)];
    expect(grants.map((m) => [m[1], m[2]])).toEqual([[`execute on function ${FUNCTION}`, "service_role"]]);
    expect(sql.match(/\bgrant\b/g)).toHaveLength(1);
  });

  it("drops, alters and writes nothing that exists", () => {
    expect(sql).not.toMatch(/\b(drop|alter|truncate|insert|update|delete)\b/);
    expect(sql.match(/\bcreate\b/g)).toHaveLength(1);
  });
});
