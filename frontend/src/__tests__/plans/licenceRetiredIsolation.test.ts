/**
 * Phase 124 stage C: the licence-key system is gone from the app.
 *
 * The endpoints /api/license/activate and /api/license/verify answer 410 since stage B,
 * and the plan now comes from the account (public.my_plan, through usePlan). This test
 * fails if any file under frontend/src calls the old endpoints again, brings back the old
 * licence hook, or sends CORS headers.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Vitest runs from the frontend folder (where vitest.config.ts is).
const FRONTEND = resolve(process.cwd());
const SKIP_DIRS = new Set(["node_modules", "dist", "__pycache__"]);
const EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const THIS_FILE = "src/__tests__/plans/licenceRetiredIsolation.test.ts";

const rel = (f: string) => relative(FRONTEND, f).replace(/\\/g, "/");

const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "the old licence endpoints", re: /\/api\/license\// },
  { name: "the old licence hook", re: /\buseLicense\b/ },
  { name: "a CORS header", re: /Access-Control/i },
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

const matches = (text: string) => PATTERNS.filter((p) => p.re.test(text)).map((p) => p.name);

describe("Phase 124: the licence-key system is gone from frontend/src", () => {
  const files = sourceFiles(join(FRONTEND, "src")).filter((f) => rel(f) !== THIS_FILE);

  it("scans the app source files", () => {
    expect(existsSync(join(FRONTEND, THIS_FILE))).toBe(true);
    expect(files.some((f) => f.endsWith("usePlan.ts"))).toBe(true);
    expect(files.some((f) => f.endsWith("Pricing.tsx"))).toBe(true);
    expect(files.length).toBeGreaterThan(50);
  });

  it("the patterns catch real references", () => {
    expect(matches('fetch("/api/license/verify?licenseKey=x")')).toEqual(["the old licence endpoints"]);
    expect(matches('import { useLicense } from "../hooks/useLicense";')).toEqual(["the old licence hook"]);
    expect(matches('res.setHeader("access-control-allow-origin", "*")')).toEqual(["a CORS header"]);
    expect(matches('const plan = usePlan();')).toEqual([]);
  });

  it("no file references the old endpoints, the old hook or a CORS header", () => {
    const found = files
      .map((f) => ({ file: rel(f), hits: matches(readFileSync(f, "utf8")) }))
      .filter((r) => r.hits.length > 0);
    expect(found).toEqual([]);
  });

  it("the old licence files are deleted", () => {
    for (const path of ["src/hooks/useLicense.ts", "src/pages/Activate.tsx", "src/components/LicenseGate.tsx"]) {
      expect(existsSync(join(FRONTEND, path)), path).toBe(false);
    }
  });
});
