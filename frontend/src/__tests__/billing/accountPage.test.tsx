/** Phase 134: the /account page, opened through the real App. Supabase and fetch are fakes. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../../App";
import { DELETE_ERRORS } from "../../lib/deleteAccount";

const EMAIL = "person@example.test";
const state = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  signOut: null as unknown as ReturnType<typeof vi.fn>,
}));

vi.mock("../../context/AuthContext", async () => {
  const { useSyncExternalStore } = await import("react");
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    AuthProvider: ({ children }: { children: unknown }) => children,
    useAuth: () => ({
      user: useSyncExternalStore(subscribe, () => state.user),
      session: null,
      loading: false,
      // Like the real one: the whole app sees at once that nobody is signed in.
      signOut: async () => {
        state.user = null;
        listeners.forEach((listener) => listener());
        await state.signOut();
      },
    }),
  };
});

vi.mock("../../lib/supabaseClient", () => ({
  getSupabaseConfigurationError: () => null,
  getRememberSession: () => true,
  updateRememberSession: () => false,
  supabase: {
    from: () => {
      const query: Record<string, unknown> = {
        then: (done: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done),
      };
      for (const method of ["select", "order", "is", "gt", "in", "limit", "eq"]) query[method] = () => query;
      return query;
    },
    rpc: async () => ({ data: [], error: null }),
    auth: { getSession: async () => ({ data: { session: { access_token: "user-access-token" } } }) },
  },
}));

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  state.user = { id: "user-1", email: EMAIL };
  state.signOut = vi.fn(async () => undefined);
  fetchMock.mockReset().mockImplementation(async () => answer(200, { ok: true }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

const button = () => screen.getByRole<HTMLButtonElement>("button", { name: /Delete my account|Deleting/ });
const type = (value: string) => fireEvent.change(screen.getByLabelText(/Type your email address/), { target: { value } });

async function openAccount() {
  window.history.replaceState(null, "", "/account");
  render(<App />);
  await screen.findByRole("heading", { name: "Delete your account" });
}

describe("/account", () => {
  it("is only for signed-in people", async () => {
    state.user = null;
    window.history.replaceState(null, "", "/account");
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(screen.queryByText("Delete your account")).toBeNull();
  });

  it("the Dashboard links to it", async () => {
    window.history.replaceState(null, "", "/dashboard");
    render(<App />);
    const link = await screen.findByRole("link", { name: "Account deletion" });
    expect(link.getAttribute("href")).toBe("/account");
  });

  it("says what is deleted and what blocks it; the Billing link needs the billing flag", async () => {
    vi.stubEnv("VITE_BILLING_POLAR_ENABLED", "true");
    await openAccount();
    const text = document.querySelector(".site-main")!.textContent;
    for (const phrase of ["This is permanent", "your personal Vault deals", "you have a plan", "only owner of an organization"]) {
      expect(text).toContain(phrase);
    }
    expect(document.querySelector('a[href="/billing"]')).toBeTruthy();
    expect(document.querySelector('.site-main a[href="/organizations"]')).toBeTruthy();
  });

  it("no link to the hidden Billing page while the flag is off", async () => {
    vi.stubEnv("VITE_BILLING_POLAR_ENABLED", "false");
    await openAccount();
    expect(document.querySelector('a[href="/billing"]')).toBeNull();
  });

  it("the button works only with the exact email", async () => {
    await openAccount();
    expect(button().disabled).toBe(true);
    for (const wrong of ["person@example", EMAIL.toUpperCase(), `${EMAIL} `]) {
      type(wrong);
      expect(button().disabled).toBe(true);
      fireEvent.submit(button().closest("form")!);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    type(EMAIL);
    expect(button().disabled).toBe(false);
  });

  it("success: asks once, signs out, clears this browser and says goodbye on Home", async () => {
    window.localStorage.setItem("noorfinance_deals", "[]");
    window.sessionStorage.setItem("something", "1");
    await openAccount();
    type(EMAIL);
    const form = button().closest("form")!;
    // Two submits before React renders again.
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(await screen.findByText(/Your account has been deleted/)).toBeTruthy();
    await waitFor(() => expect(window.localStorage.length + window.sessionStorage.length).toBe(0));
    expect(window.location.pathname).toBe("/");
    expect(state.signOut).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe("/api/account/delete");
    expect(init).toMatchObject({ method: "POST", headers: { Authorization: "Bearer user-access-token" } });
    expect(JSON.parse(init!.body as string)).toEqual({ email: EMAIL });
  });

  it("still clears this browser when signing out fails", async () => {
    state.signOut.mockRejectedValue(new Error("no such user"));
    window.localStorage.setItem("noorfinance_deals", "[]");
    await openAccount();
    type(EMAIL);
    fireEvent.click(button());
    expect(await screen.findByText(/Your account has been deleted/)).toBeTruthy();
    await waitFor(() => expect(window.localStorage.length).toBe(0));
  });

  it.each([
    [401, "not_signed_in", "not_signed_in"],
    [403, "two_step_required", "two_step_required"],
    [400, "email_mismatch", "email_mismatch"],
    [409, "active_subscription", "active_subscription"],
    [409, "sole_owner", "sole_owner"],
    [503, "not_configured", "not_configured"],
    [503, "unavailable", "unavailable"],
    [502, "delete_failed", "failed"],
    [500, "toString", "failed"],
  ] as const)("%i %s: a friendly message, still signed in, can try again", async (status, error, shown) => {
    window.localStorage.setItem("noorfinance_deals", "[]");
    fetchMock.mockImplementation(async () => answer(status, { error, message: "RAW" }));
    await openAccount();
    type(EMAIL);
    fireEvent.click(button());
    expect((await screen.findByRole("alert")).textContent).toBe(DELETE_ERRORS[shown]);
    expect(button().disabled).toBe(false);
    expect(state.signOut).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("noorfinance_deals")).toBe("[]");
  });

  it("no answer, or a page instead of JSON: not treated as deleted", async () => {
    await openAccount();
    type(EMAIL);
    for (const reply of [async () => { throw new TypeError("offline"); }, async () => new Response("<html>", { status: 200 })]) {
      fetchMock.mockImplementation(reply);
      fireEvent.click(button());
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(DELETE_ERRORS.failed));
    }
    expect(state.signOut).not.toHaveBeenCalled();
  });
});
