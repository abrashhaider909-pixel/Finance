/**
 * Phase 127c: the hidden Polar sandbox test page (/billing-test).
 * Exists only when VITE_BILLING_POLAR_ENABLED is "true"; otherwise /billing-test is an
 * unknown URL. fetch, the login token and the redirect are fakes: nothing reaches Polar.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "../../App";
import BillingTest, {
  BILLING_TEST_PATH,
  REASON_TEXT,
  REDIRECTING,
  SIGN_IN_FIRST,
  TEST_MESSAGES,
  TEST_ONLY_BANNER,
} from "../../pages/BillingTest";
import { startPolarCheckout, type CheckoutDeps, type PaidPlan } from "../../lib/polarCheckout";

const auth = vi.hoisted(() => ({
  user: { id: "test-user", email: "tester@example.test" } as { id: string; email: string } | null,
  loading: false,
}));

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({
    user: auth.user,
    session: null,
    loading: auth.loading,
    authError: null,
    configurationError: null,
    signIn: async () => undefined,
    signUp: async () => false,
    signOut: async () => undefined,
  }),
}));

const CHECKOUT_URL = "https://sandbox.polar.sh/checkout/polar_c_test123";
const RAW_DETAIL = "RAW_SERVER_DETAIL_never_show_me";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  auth.user = { id: "test-user", email: "tester@example.test" };
  auth.loading = false;
  window.history.pushState({}, "", "/");
});

/** Renders the whole app at a path, the way a visitor would open it. Returns the main area. */
async function openApp(path: string) {
  window.history.pushState({}, "", path);
  const view = render(<App />);
  await waitFor(() => expect(document.querySelector(".site-main")?.textContent ?? "").not.toBe("Loading..."));
  return view;
}

describe("flag off (the live site)", () => {
  it("/billing-test shows exactly what an unknown URL shows (the Home page)", async () => {
    const unknown = await openApp("/this-page-does-not-exist");
    const unknownMain = document.querySelector(".site-main")!.innerHTML;
    unknown.unmount();

    await openApp(BILLING_TEST_PATH);
    expect(document.querySelector(".site-main")!.innerHTML).toBe(unknownMain);
    expect(document.body.textContent).not.toContain(TEST_ONLY_BANNER);
    expect(screen.queryByRole("button", { name: /Test (Basic|Pro) checkout/ })).toBeNull();
  });

  it.each(["", "false", "1", "yes"])("flag %j is off too", async (flag) => {
    vi.stubEnv("VITE_BILLING_POLAR_ENABLED", flag);
    await openApp(BILLING_TEST_PATH);
    expect(document.body.textContent).not.toContain(TEST_ONLY_BANNER);
  });
});

describe('flag "true" (Preview)', () => {
  it("the page renders with the test-only box and both buttons", async () => {
    vi.stubEnv("VITE_BILLING_POLAR_ENABLED", "true");
    await openApp(BILLING_TEST_PATH);
    expect(await screen.findByRole("heading", { level: 1, name: "Polar sandbox checkout" })).toBeTruthy();
    expect(screen.getByRole("note", { name: "Test only" }).textContent).toBe(TEST_ONLY_BANNER);
    expect(screen.getByRole("button", { name: "Test Basic checkout" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Test Pro checkout" })).toBeTruthy();
  });

  it("is not linked from the navigation, the footer or the home page", async () => {
    vi.stubEnv("VITE_BILLING_POLAR_ENABLED", "true");
    await openApp("/");
    const links = Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href") ?? "");
    expect(links.some((href) => href.includes("billing-test"))).toBe(false);
  });
});

describe("no other file links to it", () => {
  it("only App.tsx and the page itself name /billing-test", () => {
    const SRC = resolve(process.cwd(), "src");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== "__tests__") walk(path);
        } else if (/\.(ts|tsx)$/.test(name) && readFileSync(path, "utf8").includes("billing-test")) {
          hits.push(path.replace(/\\/g, "/").replace(/^.*\/src\//, "src/"));
        }
      }
    };
    walk(SRC);
    expect(hits.sort()).toEqual(["src/App.tsx", "src/pages/BillingTest.tsx"]);
  });
});

describe("login", () => {
  it("signed out: a plain message with a link to the normal login page, no buttons", () => {
    auth.user = null;
    const checkout = vi.fn();
    render(<MemoryRouter><BillingTest checkout={checkout} /></MemoryRouter>);
    expect(screen.getByText(SIGN_IN_FIRST)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Fbilling-test");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("note", { name: "Test only" })).toBeTruthy();
    expect(checkout).not.toHaveBeenCalled();
  });

  it("while the session is being checked: no buttons yet", () => {
    auth.loading = true;
    render(<MemoryRouter><BillingTest checkout={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("status").textContent).toContain("Checking your session");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the buttons", () => {
  it.each([
    ["Test Basic checkout", "basic"],
    ["Test Pro checkout", "pro"],
  ])("%s calls the helper with plan %s", async (label, plan) => {
    const checkout = vi.fn(async () => ({ ok: true as const }));
    render(<MemoryRouter><BillingTest checkout={checkout} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: label }));
    await screen.findByText(REDIRECTING);
    expect(checkout).toHaveBeenCalledTimes(1);
    expect((checkout.mock.calls[0] as unknown as [PaidPlan])[0]).toBe(plan);
    for (const button of screen.getAllByRole("button")) expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("by default uses the real Phase 127 helper", () => {
    // Checked through the source so no real checkout can start from a test.
    const page = readFileSync(resolve(process.cwd(), "src/pages/BillingTest.tsx"), "utf8");
    expect(page).toMatch(/checkout = startPolarCheckout/);
  });
});

/**
 * The real helper (flag on, a fake token and redirect) behind the page, with the global fetch
 * faked: proves the page's message for each server answer, end to end.
 */
function renderWithServer(answer: (() => Response) | "network") {
  const fetchMock = vi.fn(async () => {
    if (answer === "network") throw new TypeError("Failed to fetch");
    return answer();
  });
  vi.stubGlobal("fetch", fetchMock);
  const redirect = vi.fn();
  const checkout = (plan: PaidPlan, deps: CheckoutDeps) =>
    startPolarCheckout(plan, { ...deps, enabled: true, getAccessToken: async () => "user-access-token", redirect });
  render(<MemoryRouter><BillingTest checkout={checkout} /></MemoryRouter>);
  return { fetchMock, redirect };
}

const reply = (status: number, body: unknown = { error: "x", message: RAW_DETAIL }) => () =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("messages for each answer", () => {
  it.each([
    ["401", reply(401), TEST_MESSAGES.not_signed_in],
    ["409", reply(409), TEST_MESSAGES.already_subscribed],
    ["503", reply(503), TEST_MESSAGES.unavailable],
    ["502", reply(502), TEST_MESSAGES.polar_failed],
    ["500", reply(500), TEST_MESSAGES.other],
    ["400", reply(400), TEST_MESSAGES.other],
    ["200 with a non-Polar link", reply(200, { url: `https://evil.test/${RAW_DETAIL}` }), TEST_MESSAGES.other],
    ["a network error", "network" as const, TEST_MESSAGES.network],
  ])("%s -> its plain message, no redirect, nothing raw shown", async (_name, answer, message) => {
    const { fetchMock, redirect } = renderWithServer(answer);
    fireEvent.click(screen.getByRole("button", { name: "Test Pro checkout" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
    const text = document.body.textContent ?? "";
    expect(text).not.toContain(RAW_DETAIL);
    expect(text).not.toContain("user-access-token");
    // The buttons work again after an error.
    expect((screen.getByRole("button", { name: "Test Basic checkout" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("200 with a Polar link -> sends the browser there, with only the plan and the token", async () => {
    const { fetchMock, redirect } = renderWithServer(reply(200, { url: CHECKOUT_URL }));
    fireEvent.click(screen.getByRole("button", { name: "Test Basic checkout" }));
    await screen.findByText(REDIRECTING);
    expect(redirect).toHaveBeenCalledWith(CHECKOUT_URL);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/billing/polar-checkout");
    expect(JSON.parse(init.body as string)).toEqual({ plan: "basic" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent).not.toContain(CHECKOUT_URL);
  });

  it("if the helper itself throws -> the general message", async () => {
    const checkout = vi.fn(async () => { throw new Error(RAW_DETAIL); });
    render(<MemoryRouter><BillingTest checkout={checkout} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Test Basic checkout" }));
    expect((await screen.findByRole("alert")).textContent).toBe(TEST_MESSAGES.other);
    expect(document.body.textContent).not.toContain(RAW_DETAIL);
  });
});

describe("Phase 127d: the reason code under a 401 / 503 message", () => {
  const withReason = (status: number, reason: string | null) => () =>
    new Response(JSON.stringify({ error: "x", message: RAW_DETAIL }), {
      status,
      headers: { "Content-Type": "application/json", ...(reason === null ? {} : { "X-Billing-Reason": reason }) },
    });

  async function reasonShown() {
    await screen.findByRole("alert");
    return screen.queryByTestId("billing-reason")?.textContent ?? null;
  }

  it.each([
    [401, "no_token"],
    [401, "bad_token_shape"],
    [401, "supabase_rejected"],
    [401, "supabase_no_user"],
    [503, "server_not_configured"],
    [503, "polar_not_configured"],
    [503, "supabase_unreachable"],
    [503, "supabase_error"],
    [503, "plan_unreadable"],
    [503, "subscription_unreadable"],
  ] as const)("%i with reason %s -> the same message plus that code in plain words", async (status, reason) => {
    renderWithServer(withReason(status, reason));
    fireEvent.click(screen.getByRole("button", { name: "Test Basic checkout" }));
    expect((await screen.findByRole("alert")).textContent).toBe(status === 401 ? TEST_MESSAGES.not_signed_in : TEST_MESSAGES.unavailable);
    expect(await reasonShown()).toBe(`Reason code: ${reason} (${REASON_TEXT[reason]}).`);
    expect(document.body.textContent).not.toContain(RAW_DETAIL);
  });

  it("a 401 WITHOUT our header -> not_from_billing_server (e.g. Vercel Preview protection)", async () => {
    renderWithServer(withReason(401, null));
    fireEvent.click(screen.getByRole("button", { name: "Test Basic checkout" }));
    expect(await reasonShown()).toContain("not_from_billing_server");
  });

  it("an unknown or hostile reason header is never shown", async () => {
    renderWithServer(withReason(401, RAW_DETAIL));
    fireEvent.click(screen.getByRole("button", { name: "Test Basic checkout" }));
    expect(await reasonShown()).toContain("not_from_billing_server");
    expect(document.body.textContent).not.toContain(RAW_DETAIL);
  });

  it("no login token in the browser -> browser_no_session, and nothing is sent", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const checkout = (plan: PaidPlan, deps: CheckoutDeps) =>
      startPolarCheckout(plan, { ...deps, enabled: true, getAccessToken: async () => null, redirect: vi.fn() });
    render(<MemoryRouter><BillingTest checkout={checkout} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Test Basic checkout" }));
    expect((await screen.findByRole("alert")).textContent).toBe(TEST_MESSAGES.not_signed_in);
    expect(await reasonShown()).toContain("browser_no_session");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([409, 502, 500, 400])("%i -> no reason line (only 401 / 503 get one)", async (status) => {
    renderWithServer(withReason(status, "supabase_rejected"));
    fireEvent.click(screen.getByRole("button", { name: "Test Basic checkout" }));
    expect(await reasonShown()).toBeNull();
  });

  it("a network error -> no reason line", async () => {
    renderWithServer("network");
    fireEvent.click(screen.getByRole("button", { name: "Test Basic checkout" }));
    expect(await reasonShown()).toBeNull();
  });
});
