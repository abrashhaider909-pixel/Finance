/**
 * Phase 133: Polar adds customer_session_token to the /billing/thanks address. Starts the real
 * main.tsx, the way a browser does, and checks that the token goes nowhere.
 */
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import ReactDOM from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const SECRET = "polar_cst_SECRET";
const seen = vi.hoisted(() => ({ supabaseSaw: null as string | null }));

// The real Supabase client reads the address when it is created, so record it at that moment.
// This runs once, at the first import: nothing above may import app code.
vi.mock("../../lib/supabaseClient", () => {
  seen.supabaseSaw = window.location.href;
  return {
    supabase: null,
    getSupabaseConfigurationError: () => null,
    updateRememberSession: () => false,
    getRememberSession: () => false,
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function loadCleaner(address: string) {
  window.history.replaceState(null, "", address);
  vi.resetModules();
  await import("../../lib/billingThanksUrl");
  return window.location.pathname + window.location.search + window.location.hash;
}

describe("cleaning the address", () => {
  it.each([
    [`/billing/thanks?customer_session_token=${SECRET}`, "/billing/thanks"],
    [`/billing/thanks/?a=1&customer_session_token=${SECRET}&b=2#x`, "/billing/thanks/"],
    ["/billing/thanks", "/billing/thanks"],
    // Other pages need their values.
    ["/login?next=%2Fbilling%2Fthanks", "/login?next=%2Fbilling%2Fthanks"],
    ["/auth/confirmed?code=abc#x", "/auth/confirmed?code=abc#x"],
    ["/shared#t=abc", "/shared#t=abc"],
  ])("%s -> %s", async (address, expected) => {
    expect(await loadCleaner(address)).toBe(expected);
  });

  it("replaces the history entry, so Back does not bring the token back", async () => {
    const before = window.history.length;
    await loadCleaner(`/billing/thanks?customer_session_token=${SECRET}`);
    expect(window.history.length).toBe(before);
  });
});

describe("opening the real site at the address Polar uses", () => {
  it("no part of the app sees, sends, stores, logs or shows the token", async () => {
    vi.stubEnv("VITE_BILLING_POLAR_ENABLED", "true");
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined));
    document.body.innerHTML = '<div id="root"></div>';
    window.history.replaceState(null, "", `/billing/thanks?customer_session_token=${SECRET}`);

    vi.resetModules();
    const createRoot = vi.spyOn(ReactDOM, "createRoot");
    await import("../../main");
    // Close the app afterwards: left running, it can add its referrer tag during the next test.
    const root = createRoot.mock.results[0].value as ReactDOM.Root;
    onTestFinished(() => act(() => root.unmount()));
    await waitFor(() => expect(document.getElementById("billing-thanks-title")).toBeTruthy());

    expect(seen.supabaseSaw).toMatch(/\/billing\/thanks$/);
    expect(window.location.href).toMatch(/\/billing\/thanks$/);
    const everything = JSON.stringify([
      fetchMock.mock.calls,
      logs.map((log) => log.mock.calls.map((call) => call.map(String))),
      { ...window.localStorage },
      { ...window.sessionStorage },
      window.history.state,
      document.documentElement.outerHTML,
    ]);
    expect(everything).not.toContain(SECRET);
    expect(everything).not.toContain("customer_session_token");
  });
});

describe("referrer policy", () => {
  it("no-referrer on this page only: leaving it puts the normal policy back", async () => {
    const { default: BillingThanks } = await import("../../pages/BillingThanks");
    const metas = () => Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="referrer"]'));
    const before = metas().length;
    const view = render(<MemoryRouter><BillingThanks /></MemoryRouter>);
    const meta = metas().at(-1)!;
    expect(meta.content).toBe("no-referrer");
    view.unmount();
    expect(metas()).toHaveLength(before);
    expect(meta.content).toBe("strict-origin-when-cross-origin");
  });
});
