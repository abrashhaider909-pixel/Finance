/**
 * The "Signed-in devices" card on /account/security, the saved-deals notice
 * after sign-out, and the sign-out messages on /login. useAuth, the MFA factor
 * list and the CSV download are mocked for this file.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { page } from "../helpers/page";

const fake = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  signOutCalls: [] as unknown[],
  signOutError: null as null | Error,
  exported: [] as unknown[][],
}));

function signedIn() {
  fake.auth = {
    user: { id: "user-1", email: "person@example.test" },
    session: null,
    loading: false,
    authError: null,
    configurationError: null,
    aalChecking: false,
    mfaRequired: false,
    refreshAal: async () => undefined,
    signIn: async () => undefined,
    signOut: async (scope?: unknown) => {
      fake.signOutCalls.push(scope);
      if (fake.signOutError) throw fake.signOutError;
    },
  };
}
signedIn();

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => fake.auth,
}));

vi.mock("../../lib/mfa", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/mfa")>()),
  listTotpFactors: async () => ({ verified: [], unverified: [] }),
}));

vi.mock("../../lib/excelGenerator", () => ({
  exportDealsToCSV: (deals: unknown[]) => {
    fake.exported.push(deals);
  },
  exportDealsToExcel: () => undefined,
}));

import AccountSecurity, {
  GLOBAL_SIGN_OUT_CONFIRM,
  OTHERS_SIGNED_OUT,
  SESSIONS_EXPLAINER,
} from "../../pages/AccountSecurity";
import DeviceDataNotice, { announceSignedOut, CLEAR_DEALS_CONFIRM, DEVICE_DEALS_NOTICE } from "../../components/DeviceDataNotice";
import Login, { SIGN_OUT_INCOMPLETE } from "../../pages/Login";
import { COMPARE_STORAGE_KEY, DEALS_STORAGE_KEY, VAULT_BACKUP_STORAGE_KEY } from "../../features/phase18/hooks/useVault";
import { idleSignedOutMessage } from "../../lib/idle";

const DEAL = {
  id: "deal-1",
  calculator_type: "murabaha",
  title: "Murabaha - test",
  inputs: { cost: 1000 },
  results: { total: 1100 },
  created_at: "2026-11-01T10:00:00.000Z",
};

function storeDeals() {
  const serialized = JSON.stringify([DEAL]);
  window.localStorage.setItem(DEALS_STORAGE_KEY, serialized);
  window.localStorage.setItem(VAULT_BACKUP_STORAGE_KEY, serialized);
  window.localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(["deal-1"]));
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderSecurity() {
  return render(
    <MemoryRouter initialEntries={["/account/security"]}>
      <DeviceDataNotice />
      <Routes>
        <Route path="/account/security" element={<AccountSecurity />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  signedIn();
  fake.signOutCalls = [];
  fake.signOutError = null;
  fake.exported = [];
  vi.restoreAllMocks();
});

describe("Signed-in devices card", () => {
  it("explains what can and cannot be done about devices", async () => {
    renderSecurity();
    expect(await page().findByText(SESSIONS_EXPLAINER)).toBeTruthy();
  });

  it("'Log out other devices' keeps this device signed in", async () => {
    renderSecurity();
    fireEvent.click(await page().findByRole("button", { name: "Log out other devices" }));
    expect(await page().findByText(OTHERS_SIGNED_OUT)).toBeTruthy();
    expect(fake.signOutCalls).toEqual(["others"]);
    expect(page().getByRole("heading", { name: "Signed-in devices" })).toBeTruthy();
  });

  it("shows the error when other devices could not be signed out", async () => {
    fake.signOutError = new Error("Network down");
    renderSecurity();
    fireEvent.click(await page().findByRole("button", { name: "Log out other devices" }));
    expect((await page().findByRole("alert")).textContent).toBe("Network down");
  });

  it("'Log out of all devices' asks first and does nothing if cancelled", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderSecurity();
    fireEvent.click(await page().findByRole("button", { name: "Log out of all devices" }));
    expect(confirm).toHaveBeenCalledWith(GLOBAL_SIGN_OUT_CONFIRM);
    expect(fake.signOutCalls).toEqual([]);
  });

  it("'Log out of all devices' signs out globally and goes to /login", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderSecurity();
    fireEvent.click(await page().findByRole("button", { name: "Log out of all devices" }));
    await waitFor(() => expect(page().getByTestId("where").textContent).toBe("/login"));
    expect(fake.signOutCalls).toEqual(["global"]);
  });

  it("if the global sign-out fails, /login says other devices may still be signed in", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fake.signOutError = new Error("Network down");
    renderSecurity();
    fireEvent.click(await page().findByRole("button", { name: "Log out of all devices" }));
    await waitFor(() => expect(page().getByTestId("where").textContent).toBe("/login?reason=signout-incomplete"));
  });

  it("after signing out everywhere, offers the saved-deals notice", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    storeDeals();
    renderSecurity();
    fireEvent.click(await page().findByRole("button", { name: "Log out of all devices" }));
    expect(await page().findByText(DEVICE_DEALS_NOTICE)).toBeTruthy();
  });
});

describe("Saved-deals notice after sign-out", () => {
  function renderNotice() {
    render(<DeviceDataNotice />);
    act(() => announceSignedOut());
  }

  it("stays hidden when the browser holds no saved deals", () => {
    renderNotice();
    expect(page().queryByRole("dialog")).toBeNull();
  });

  it("does not appear until a sign-out happens", () => {
    storeDeals();
    render(<DeviceDataNotice />);
    expect(page().queryByRole("dialog")).toBeNull();
  });

  it("tells the person their deals stay here, and clears nothing by itself", () => {
    storeDeals();
    renderNotice();
    expect(page().getByText(DEVICE_DEALS_NOTICE)).toBeTruthy();
    expect(page().getByText(/1 saved deal in this browser/)).toBeTruthy();
    expect(window.localStorage.getItem(DEALS_STORAGE_KEY)).not.toBeNull();
  });

  it("'Export my deals' uses the Vault CSV export", () => {
    storeDeals();
    renderNotice();
    fireEvent.click(page().getByRole("button", { name: "Export my deals" }));
    expect(fake.exported).toEqual([[DEAL]]);
    expect(window.localStorage.getItem(DEALS_STORAGE_KEY)).not.toBeNull();
  });

  it("'Clear saved deals on this device' keeps everything if not confirmed", () => {
    storeDeals();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderNotice();
    fireEvent.click(page().getByRole("button", { name: "Clear saved deals on this device" }));
    expect(confirm).toHaveBeenCalledWith(CLEAR_DEALS_CONFIRM);
    expect(window.localStorage.getItem(DEALS_STORAGE_KEY)).not.toBeNull();
    expect(page().getByRole("dialog")).toBeTruthy();
  });

  it("clears the deals, their backup and the compare list once confirmed", () => {
    storeDeals();
    window.localStorage.setItem("noorfinance-calculation-history", "[]");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderNotice();
    fireEvent.click(page().getByRole("button", { name: "Clear saved deals on this device" }));
    expect(window.localStorage.getItem(DEALS_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(VAULT_BACKUP_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(COMPARE_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem("noorfinance-calculation-history")).toBe("[]");
    expect(page().queryByRole("dialog")).toBeNull();
  });

  it("can be closed without doing anything", () => {
    storeDeals();
    renderNotice();
    fireEvent.click(page().getByRole("button", { name: "Close" }));
    expect(page().queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem(DEALS_STORAGE_KEY)).not.toBeNull();
  });
});

describe("Sign-out messages on /login", () => {
  function renderLogin(path: string) {
    fake.auth = { ...fake.auth, user: null };
    render(
      <MemoryRouter initialEntries={[path]}>
        <Login />
      </MemoryRouter>,
    );
  }

  it("explains an idle sign-out", () => {
    renderLogin("/login?reason=idle");
    expect(page().getByText(idleSignedOutMessage(30 * 60_000))).toBeTruthy();
  });

  it("warns when other devices may still be signed in", () => {
    renderLogin("/login?reason=signout-incomplete");
    expect(page().getByRole("alert").textContent).toBe(SIGN_OUT_INCOMPLETE);
  });

  it("shows neither message on a normal visit", () => {
    renderLogin("/login");
    expect(page().queryByText(/without activity/)).toBeNull();
    expect(page().queryByText(SIGN_OUT_INCOMPLETE)).toBeNull();
  });
});
