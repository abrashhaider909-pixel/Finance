/**
 * Phase 127: the browser helper (src/lib/polarCheckout.ts). Behind VITE_BILLING_POLAR_ENABLED,
 * OFF by default. fetch, the login token and the redirect are fakes.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  POLAR_CHECKOUT_PATH,
  isPolarCheckoutEnabled,
  isPolarCheckoutUrl,
  startPolarCheckout,
  type PaidPlan,
} from "../../lib/polarCheckout";

const CHECKOUT_URL = "https://buy.polar.sh/polar_c_test123";
const token = async () => "user-access-token";

function deps(status = 200, body: unknown = { url: CHECKOUT_URL }) {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const redirect = vi.fn();
  return { enabled: true, getAccessToken: token, fetchImpl: fetchImpl as unknown as typeof fetch, redirect, fetchMock: fetchImpl };
}

describe("the flag", () => {
  it("is off unless it is exactly true", () => {
    for (const off of [undefined, "", "false", "0", "1", "yes", "on", "truee"]) expect(isPolarCheckoutEnabled(off)).toBe(false);
    for (const on of ["true", "TRUE", " true "]) expect(isPolarCheckoutEnabled(on)).toBe(true);
  });

  it("is off in this test build (no VITE_BILLING_POLAR_ENABLED set)", () => {
    expect(isPolarCheckoutEnabled()).toBe(false);
  });

  it("while off: no network call and no redirect", async () => {
    const d = deps();
    const result = await startPolarCheckout("basic", { ...d, enabled: false });
    expect(result).toEqual({ ok: false, error: "disabled" });
    expect(d.fetchMock).not.toHaveBeenCalled();
    expect(d.redirect).not.toHaveBeenCalled();
  });

  it("by default (flag unset) does nothing either", async () => {
    const d = deps();
    const result = await startPolarCheckout("pro", { getAccessToken: d.getAccessToken, fetchImpl: d.fetchImpl, redirect: d.redirect });
    expect(result).toEqual({ ok: false, error: "disabled" });
    expect(d.fetchMock).not.toHaveBeenCalled();
  });
});

describe("startPolarCheckout (flag on)", () => {
  it.each(["basic", "pro"] as const)("%s: sends only the plan, with the login token, then redirects", async (plan) => {
    const d = deps();
    expect(await startPolarCheckout(plan, d)).toEqual({ ok: true });
    expect(d.fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = d.fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(POLAR_CHECKOUT_PATH);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ plan });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer user-access-token");
    expect(d.redirect).toHaveBeenCalledWith(CHECKOUT_URL);
  });

  it("refuses other plans without asking the server", async () => {
    const d = deps();
    for (const plan of ["enterprise", "free", "team", ""]) {
      expect(await startPolarCheckout(plan as PaidPlan, d)).toEqual({ ok: false, error: "invalid_plan" });
    }
    expect(d.fetchMock).not.toHaveBeenCalled();
  });

  it("not signed in: no call", async () => {
    const d = deps();
    expect(await startPolarCheckout("basic", { ...d, getAccessToken: async () => null })).toEqual({ ok: false, error: "not_signed_in" });
    expect(await startPolarCheckout("basic", { ...d, getAccessToken: async () => { throw new Error("x"); } })).toEqual({ ok: false, error: "not_signed_in" });
    expect(d.fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, "not_signed_in"],
    [409, "already_subscribed"],
    [503, "unavailable"],
    [400, "failed"],
    [502, "failed"],
    [500, "failed"],
  ])("server answers %i -> %s, no redirect", async (status, error) => {
    const d = deps(status, { error: "x" });
    expect(await startPolarCheckout("basic", d)).toEqual({ ok: false, error });
    expect(d.redirect).not.toHaveBeenCalled();
  });

  it("never follows a link that is not https on polar.sh", async () => {
    for (const url of ["https://evil.test/pay", "http://buy.polar.sh/x", "javascript:alert(1)", "https://polar.sh.evil.test/x", undefined]) {
      const d = deps(200, { url });
      expect(await startPolarCheckout("pro", d)).toEqual({ ok: false, error: "failed" });
      expect(d.redirect).not.toHaveBeenCalled();
    }
  });

  it("network error -> failed, no redirect", async () => {
    const d = deps();
    const fetchImpl = vi.fn(async () => { throw new TypeError("offline"); }) as unknown as typeof fetch;
    expect(await startPolarCheckout("pro", { ...d, fetchImpl })).toEqual({ ok: false, error: "failed" });
    expect(d.redirect).not.toHaveBeenCalled();
  });

  it("isPolarCheckoutUrl matches the server's rule", () => {
    expect(isPolarCheckoutUrl("https://sandbox.polar.sh/checkout/x")).toBe(true);
    expect(isPolarCheckoutUrl("https://notpolar.sh/x")).toBe(false);
  });
});

describe("only known files use it, and no secret reaches the browser", () => {
  const SRC = resolve(process.cwd(), "src");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== "__tests__") walk(path);
      } else if (/\.(ts|tsx)$/.test(name)) files.push(path);
    }
  };
  walk(SRC);

  // Phase 127c widened this from the helper alone to exactly these three files: the hidden
  // flag-gated test page and App.tsx, which only reads the flag to add that page's route.
  // Phase 130 added lib/billing.ts, which uses the flag, the link check and the login token.
  // Phase 132 added the Buy button. Pricing.tsx itself is still not allowed here.
  it("only the helper, the Buy button, the hidden test page, App.tsx and lib/billing.ts mention it", () => {
    const users = files.filter((f) => /polarCheckout|startPolarCheckout/.test(readFileSync(f, "utf8")));
    expect(users.map((f) => f.replace(/\\/g, "/").replace(/^.*\/src\//, "src/")).sort()).toEqual([
      "src/App.tsx",
      "src/components/BuyPlanButton.tsx",
      "src/lib/billing.ts",
      "src/lib/polarCheckout.ts",
      "src/pages/BillingTest.tsx",
    ]);
  });

  it("lib/billing.ts never starts a checkout", () => {
    expect(readFileSync(join(SRC, "lib/billing.ts"), "utf8")).not.toMatch(/startPolarCheckout/);
  });

  it("App.tsx uses only the flag, never starts a checkout itself", () => {
    const app = readFileSync(join(SRC, "App.tsx"), "utf8");
    expect(app).toMatch(/import \{ isPolarCheckoutEnabled \} from "\.\/lib\/polarCheckout";/);
    expect(app).not.toMatch(/startPolarCheckout/);
  });

  it("no app file names a Polar secret or server setting", () => {
    for (const f of files) {
      expect(readFileSync(f, "utf8")).not.toMatch(/POLAR_ACCESS_TOKEN|POLAR_WEBHOOK_SECRET|POLAR_SERVER|POLAR_CHECKOUT_SUCCESS_URL|polar_oat_/);
    }
  });
});
