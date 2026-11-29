/**
 * Phase 122 API keys: nothing in the app uses them yet.
 *
 * Phase 122 adds public.api_keys and the functions public.create_api_key and
 * public.revoke_api_key (supabase/migrations/20261129150000_phase122_api_keys.sql). It is
 * database only: the backend starts checking keys in Phase 123, and the app gets its
 * screens later. This test fails if any file under frontend/src or frontend/api starts
 * reading or writing them before then.
 *
 * The page name ApiKeysPage, the /api-keys route and the words "API key" in copy or
 * comments are fine; only the table and the new function names count.
 *
 * Phase 123 adds public.check_api_key (supabase/migrations/20261129170000_phase123_api_key_check.sql).
 * Only the FastAPI backend may call it (service_role), with its own secret key
 * BACKEND_SUPABASE_SECRET_KEY. Neither may ever appear in frontend/src or frontend/api.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Vitest runs from the frontend folder (where vitest.config.ts is).
const FRONTEND = resolve(process.cwd());
const ROOTS = ["src", "api"];
const SKIP_DIRS = new Set(["node_modules", "dist", "__pycache__"]);
const EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|cjs|py)$/;
const THIS_FILE = "src/__tests__/plans/apiKeysIsolation.test.ts";

const rel = (f: string) => relative(FRONTEND, f).replace(/\\/g, "/");

/** Ways code could reach the new table or functions. */
const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "new functions", re: /\b(create_api_key|revoke_api_key)\b/ },
  { name: "the table name as a string", re: /["'`]api_keys["'`]/ },
  { name: "public.api_keys", re: /\bpublic\.api_keys\b/ },
  { name: "REST path", re: /rest\/v1\/api_keys\b/ },
  { name: "Phase 123 backend-only check", re: /\bcheck_api_key\b/ },
  { name: "the backend's secret key setting", re: /\bBACKEND_SUPABASE_SECRET_KEY\b/ },
];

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

describe("Phase 122 API keys are not used by the app yet", () => {
  const files = ROOTS.flatMap((root) => sourceFiles(join(FRONTEND, root))).filter((f) => rel(f) !== THIS_FILE);

  it("scans the app and API source files", () => {
    expect(existsSync(join(FRONTEND, "vitest.config.ts"))).toBe(true);
    expect(existsSync(join(FRONTEND, THIS_FILE))).toBe(true);
    expect(files.some((f) => f.endsWith("ApiKeysPage.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("simple.js"))).toBe(true);
    expect(files.some((f) => f.endsWith("_license_check.py"))).toBe(true);
    expect(files.length).toBeGreaterThan(50);
  });

  it("the patterns catch real references and ignore the page name and plain words", () => {
    expect(matches('supabase.from("api_keys").select("name")')).toEqual(["the table name as a string"]);
    expect(matches("await db(`rest/v1/api_keys?user_id=eq.1`)")).toEqual(["REST path"]);
    expect(matches("select * from public.api_keys")).toEqual(["public.api_keys"]);
    expect(matches('client.rpc("create_api_key", { p_name: "x" })')).toContain("new functions");
    expect(matches('client.rpc("revoke_api_key", { p_key_id: id })')).toContain("new functions");
    expect(matches('client.rpc("check_api_key", { p_key_hash: h })')).toEqual(["Phase 123 backend-only check"]);
    expect(matches("fetch(`${url}/rest/v1/rpc/check_api_key`)")).toEqual(["Phase 123 backend-only check"]);
    expect(matches("process.env.BACKEND_SUPABASE_SECRET_KEY")).toEqual(["the backend's secret key setting"]);
    expect(matches("const checkApiKeyName = 1;")).toEqual([]);
    expect(matches('import ApiKeysPage from "./ApiKeysPage";')).toEqual([]);
    expect(matches('<Route path="/api-keys" />')).toEqual([]);
    expect(matches("Create an API key to use the API.")).toEqual([]);
  });

  it("no file under frontend/src or frontend/api references the new table or functions (incl. check_api_key)", () => {
    const found = files
      .map((f) => ({ file: rel(f), hits: matches(readFileSync(f, "utf8")) }))
      .filter((r) => r.hits.length > 0);
    expect(found).toEqual([]);
  });
});
