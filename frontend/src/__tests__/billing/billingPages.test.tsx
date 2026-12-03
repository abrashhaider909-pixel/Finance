/**
 * Phase 130: /billing, /billing/thanks and the Dashboard link, opened through the real App.
 * Supabase and fetch are fakes: nothing reaches the network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "../../App";
import Billing, { PORTAL_MESSAGES } from "../../pages/Billing";
import BillingThanks from "../../pages/BillingThanks";
import { openBillingPortal } from "../../lib/billing";
import { clearPlanCache } from "../../lib/plan";

type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  planId: "free",
  planError: false,
  rows: [] as Record<string, unknown>[],
  rowsError: false,
  filters: [] as unknown[][],
  planCalls: 0,
}));

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({ user: state.user, session: null, loading: false, signOut: async () => undefined }),
}));

vi.mock("../../lib/supabaseClient", () => {
  const table = (name: string) => {
    const result = () =>
      name === "subscriptions"
        ? { data: state.rowsError ? null : state.rows, error: state.rowsError ? { message: "RAW" } : null }
        : { data: [], error: null };
    const query: Record<string, unknown> = {
      then: (done: (value: unknown) => unknown) => Promise.resolve(result()).then(done),
      maybeSingle: async () => ({ data: null, error: null }),
    };
    for (const method of ["select", "order", "is", "gt", "in", "limit"]) query[method] = () => query;
    query.eq = (...args: unknown[]) => {
      if (name === "subscriptions") state.filters.push(args);
      return query;
    };
    return query;
  };
  return {
    getSupabaseConfigurationError: () => null,
    getRememberSession: () => true,
    updateRememberSession: () => false,
    supabase: {
      from: table,
      auth: { getSession: async () => ({ data: { session: { access_token: "user-access-token" } } }) },
      rpc: async () => {
        state.planCalls += 1;
        if (state.planError) return { data: null, error: { message: "RAW" } };
        const paid = state.planId !== "free";
        return {
          data: [{ plan_id: state.planId, calculators_basic: paid, calculators_pro: paid, api_access: paid }],
          error: null,
        };
      },
    },
  };
});

const row = (extra: Row = {}): Row => ({
  plan_id: "pro",
  status: "active",
  current_period_end: "2027-01-15T12:00:00Z",
  cancel_at_period_end: false,
  provider: "polar",
  ...extra,
});

beforeEach(() => {
  Object.assign(state, {
    user: { id: "user-1", email: "tester@example.test" },
    planId: "free",
    planError: false,
    rows: [],
    rowsError: false,
    filters: [],
    planCalls: 0,
  });
  vi.stubEnv("VITE_BILLING_POLAR_ENABLED", "true");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  clearPlanCache();
  window.history.pushState({}, "", "/");
});

const main = () => document.querySelector(".site-main") as HTMLElement;

async function openApp(path: string) {
  window.history.pushState({}, "", path);
  const view = render(<App />);
  await waitFor(() => expect(main().textContent).not.toBe("Loading..."));
  return view;
}

async function showBilling(planId: string, rows: Row[]) {
  state.planId = planId;
  state.rows = rows;
  render(<MemoryRouter><Billing /></MemoryRouter>);
  await screen.findByText("CURRENT PLAN");
  return document.body.textContent ?? "";
}
const manageButton = () => screen.queryByRole("button", { name: "Manage subscription" });

describe("the flag", () => {
  it.each(["", "false"])("flag %j: both routes are unknown URLs and the Dashboard has no link", async (flag) => {
    vi.stubEnv("VITE_BILLING_POLAR_ENABLED", flag);
    const unknown = await openApp("/no-such-page");
    const unknownHtml = main().innerHTML;
    unknown.unmount();
    for (const path of ["/billing", "/billing/thanks"]) {
      const view = await openApp(path);
      expect(main().innerHTML).toBe(unknownHtml);
      view.unmount();
    }
    await openApp("/dashboard");
    expect(screen.getByRole("heading", { name: "Your Dashboard" })).toBeTruthy();
    expect(document.querySelector('a[href^="/billing"]')).toBeNull();
  });

  it('flag "true": the Dashboard links to the billing page', async () => {
    await openApp("/dashboard");
    expect(screen.getByRole("link", { name: "Billing" }).getAttribute("href")).toBe("/billing");
  });

  it('flag "true": /billing opens, and sends signed-out visitors to the login page', async () => {
    const view = await openApp("/billing");
    expect(await screen.findByRole("heading", { level: 1, name: "Billing" })).toBeTruthy();
    view.unmount();

    state.user = null;
    await openApp("/billing");
    expect(window.location.pathname).toBe("/login");
    expect(window.history.state.usr.from.pathname).toBe("/billing"); // where Login returns to
  });
});

describe("/billing: each plan state", () => {
  it("Free: a link to Pricing and no button", async () => {
    expect(await showBilling("free", [])).toContain("You are on the Free plan");
    expect(screen.getByRole("link", { name: "See pricing" }).getAttribute("href")).toBe("/pricing");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([["basic", "Basic"], ["pro", "Pro"], ["team", "Team"], ["enterprise", "Enterprise"]])(
    "%s, active: name, status, renewal date and the button",
    async (planId, name) => {
      const text = await showBilling(planId, [row({ plan_id: planId })]);
      expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy();
      expect(text).toContain("Active");
      expect(text).toContain("Renews on 15 January 2027");
      expect(manageButton()).toBeTruthy();
      expect(state.filters).toEqual([["user_id", "user-1"]]);
    },
  );

  it("canceling: the end date instead of a renewal", async () => {
    const text = await showBilling("pro", [row({ cancel_at_period_end: true })]);
    expect(text).toContain("Cancels on 15 January 2027");
    expect(text).not.toContain("Renews on");
  });

  it("past_due inside the grace time (the database still gives the plan)", async () => {
    const text = await showBilling("pro", [row({ status: "past_due" })]);
    expect(text).toContain("Payment problem");
    expect(text).toContain("You still have Pro for now");
    expect(text).not.toContain("Renews on");
    expect(manageButton()).toBeTruthy();
  });

  it("past_due and canceling: no date (the stored date is when the payment failed)", async () => {
    const text = await showBilling("pro", [row({ status: "past_due", cancel_at_period_end: true })]);
    expect(text).toContain("Payment problem");
    expect(text).not.toContain("Cancels on");
  });

  it("past_due after the grace time (the database says Free)", async () => {
    const text = await showBilling("free", [row({ status: "past_due" })]);
    expect(text).toContain("your Pro plan has stopped");
    expect(text).toContain("You are on the Free plan");
    expect(manageButton()).toBeTruthy();
  });

  it.each([["canceled", "has ended"], ["expired", "has ended"], ["active", "has ended"], ["paused", "is paused"]])(
    "Polar %s while the database says Free",
    async (status, words) => {
      const text = await showBilling("free", [row({ status })]);
      expect(text).toContain(`Your Pro plan ${words}.`);
      expect(text).toContain("You are on the Free plan");
    },
  );

  it("manual: managed directly with us, and no button", async () => {
    const text = await showBilling("enterprise", [row({ plan_id: "enterprise", provider: "manual" })]);
    expect(text).toContain("Your plan is managed directly with us");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("the live subscription wins over a newer ended one", async () => {
    await showBilling("pro", [row({ provider: "manual", status: "canceled" }), row()]);
    expect(manageButton()).toBeTruthy();
  });

  it.each(["planError", "rowsError"] as const)("%s: says so instead of claiming Free", async (problem) => {
    state[problem] = true;
    render(<MemoryRouter><Billing /></MemoryRouter>);
    expect((await screen.findByRole("alert")).textContent).toContain("could not load your billing details");
    expect(document.body.textContent).not.toMatch(/Free plan|RAW/);
  });
});

describe("the Manage subscription button", () => {
  it("calls the endpoint with the login token and no body, then goes to the link", async () => {
    const url = "https://polar.sh/noorfinance/portal?customer_session_token=x";
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ url })));
    vi.stubGlobal("fetch", fetchMock);
    const redirect = vi.fn();
    expect(await openBillingPortal(redirect)).toBeNull();
    expect(redirect).toHaveBeenCalledWith(url);
    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe("/api/billing/polar-portal");
    expect(init).toMatchObject({ method: "POST", headers: { Authorization: "Bearer user-access-token" } });
    expect(init.body).toBeUndefined();
  });

  it.each([
    [401, "not_signed_in"],
    [404, "no_subscription"],
    [409, "manual_plan"],
    [503, "unavailable"],
    [502, "failed"],
    [200, "failed"], // a link that is not on polar.sh
  ] as const)("answer %i -> a friendly message, and the button works again", async (status, error) => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ url: "https://evil.test/", message: "RAW" }), { status }));
    vi.stubGlobal("fetch", fetchMock);
    await showBilling("pro", [row()]);
    fireEvent.click(manageButton()!);
    expect((await screen.findByRole("alert")).textContent).toBe(PORTAL_MESSAGES[error]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((manageButton() as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("/billing/thanks", () => {
  const show = () => render(<MemoryRouter><BillingThanks /></MemoryRouter>);
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it("signed out: asks to sign in and never checks a plan", async () => {
    state.user = null;
    await openApp("/billing/thanks");
    const link = await screen.findByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe("/login?next=%2Fbilling%2Fthanks");
    expect(state.planCalls).toBe(0);
  });

  it("checks every 3 seconds until the plan is active, then stops", async () => {
    vi.useFakeTimers();
    show();
    await pass(0);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Thank you, we are activating your plan");
    expect(state.planCalls).toBe(1);
    await pass(6_000);
    expect(state.planCalls).toBe(3);

    state.planId = "pro";
    await pass(3_000);
    expect(screen.getByRole("status").textContent).toBe("Your plan is active: Pro");
    expect(screen.getByRole("link", { name: "Go to Dashboard" }).getAttribute("href")).toBe("/dashboard");
    await pass(120_000);
    expect(state.planCalls).toBe(4);
    expect(document.body.textContent).not.toContain("Still processing");
  });

  it("after 60 seconds: still processing, and no more checks", async () => {
    vi.useFakeTimers();
    show();
    await pass(59_000);
    expect(document.body.textContent).not.toContain("Still processing");
    await pass(1_000);
    expect(document.body.textContent).toContain("Still processing: refresh in a minute, or contact support");
    const calls = state.planCalls;
    await pass(60_000);
    expect(state.planCalls).toBe(calls);
  });
});
