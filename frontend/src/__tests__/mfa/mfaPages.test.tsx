/**
 * Optional authenticator-app MFA: the RequireAal2 guard, the login redirect,
 * the code page, enrolment and device management. useAuth and the Supabase
 * client are mocked for this file; lib/mfa is the real code.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { page } from "../helpers/page";

const SECRET = "JBSWY3DPEHPK3PXPSECRET";
const QR = "data:image/svg+xml;utf-8,<svg xmlns='http://www.w3.org/2000/svg'></svg>";

type FakeFactor = { id: string; friendly_name: string; factor_type: string; status: string; created_at: string; updated_at: string };

const fake = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  calls: [] as Array<{ method: string; args: unknown[] }>,
  factors: [] as FakeFactor[],
  verifyError: null as null | Error,
}));

function factor(id: string, status: string, name = "My phone"): FakeFactor {
  return { id, friendly_name: name, factor_type: "totp", status, created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:00:00Z" };
}

function fresh(overrides: Record<string, unknown> = {}) {
  fake.auth = {
    user: { id: "user-1", email: "person@example.test" },
    session: null,
    loading: false,
    authError: null,
    configurationError: null,
    aalChecking: false,
    mfaRequired: false,
    refreshAal: async () => {
      fake.calls.push({ method: "refreshAal", args: [] });
    },
    signIn: async () => undefined,
    signOut: async () => {
      fake.calls.push({ method: "signOut", args: [] });
    },
    ...overrides,
  };
}
fresh();

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => fake.auth,
}));

vi.mock("../../lib/supabaseClient", () => {
  const record = (method: string, result: (...args: unknown[]) => unknown) => async (...args: unknown[]) => {
    fake.calls.push({ method, args });
    return result(...args);
  };
  return {
    getSupabaseConfigurationError: () => null,
    updateRememberSession: () => false,
    getRememberSession: () => true,
    supabase: {
      auth: {
        refreshSession: record("refreshSession", () => ({ data: {}, error: null })),
        mfa: {
          listFactors: async () => ({
            data: { all: fake.factors, totp: fake.factors.filter((item) => item.status === "verified") },
            error: null,
          }),
          enroll: record("enroll", () => {
            fake.factors.push(factor("new-factor", "unverified", "Authenticator app"));
            return { data: { id: "new-factor", type: "totp", totp: { qr_code: QR, secret: SECRET, uri: `otpauth://totp/x?secret=${SECRET}` } }, error: null };
          }),
          challengeAndVerify: record("challengeAndVerify", () => ({ data: fake.verifyError ? null : {}, error: fake.verifyError })),
          unenroll: record("unenroll", (params) => {
            const { factorId } = params as { factorId: string };
            fake.factors = fake.factors.filter((item) => item.id !== factorId);
            return { data: { id: factorId }, error: null };
          }),
        },
      },
    },
  };
});

import RequireAal2 from "../../components/RequireAal2";
import Login from "../../pages/Login";
import MfaVerify, { MFA_CODE_INVALID } from "../../pages/MfaVerify";
import MfaEnroll, { MFA_ENROLLED } from "../../pages/MfaEnroll";
import AccountSecurity, { MFA_OFF_NOTICE } from "../../pages/AccountSecurity";

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

/** Renders `element` at `path`; any redirect lands on <Where />. */
function showAt(path: string, element: ReactNode, routePath = path.split("?")[0]) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={routePath} element={element} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

function where() {
  return page().getByTestId("where").textContent;
}

function type(label: string, value: string) {
  fireEvent.change(page().getByLabelText(label), { target: { value } });
}

async function click(name: string) {
  await act(async () => {
    fireEvent.click(page().getByRole("button", { name }));
  });
}

function methods() {
  return fake.calls.map((call) => call.method);
}

afterEach(() => {
  fresh();
  fake.calls = [];
  fake.factors = [];
  fake.verifyError = null;
  vi.restoreAllMocks();
});

describe("RequireAal2", () => {
  const secret = <p>Sensitive content</p>;

  it("shows the page to a signed-out person, as before", () => {
    fresh({ user: null });
    showAt("/vault", <RequireAal2>{secret}</RequireAal2>);
    expect(page().getByText("Sensitive content")).toBeTruthy();
  });

  it("shows the page to a signed-in person without MFA, as before", () => {
    showAt("/vault", <RequireAal2>{secret}</RequireAal2>);
    expect(page().getByText("Sensitive content")).toBeTruthy();
  });

  it("sends a person with MFA who has not entered a code to the code page", () => {
    fresh({ mfaRequired: true });
    showAt("/api-keys", <RequireAal2>{secret}</RequireAal2>);
    expect(page().queryByText("Sensitive content")).toBeNull();
    expect(where()).toBe("/mfa/verify?next=%2Fapi-keys");
  });

  it("waits while the level is being checked, showing nothing sensitive", () => {
    fresh({ aalChecking: true });
    showAt("/vault", <RequireAal2>{secret}</RequireAal2>);
    expect(page().queryByText("Sensitive content")).toBeNull();
    expect(page().getByRole("status").textContent).toBe("Checking your session…");
  });

  it("inline, replaces just the card with a link to verify", () => {
    fresh({ mfaRequired: true });
    showAt("/dashboard", <RequireAal2 inline title="Email address">{secret}</RequireAal2>);
    expect(page().queryByText("Sensitive content")).toBeNull();
    expect(page().getByRole("link", { name: "Verify it’s you" }).getAttribute("href")).toBe("/mfa/verify?next=%2Fdashboard");
  });
});

describe("Login with MFA", () => {
  it("sends a person with MFA to the code page, keeping where they were going", () => {
    fresh({ mfaRequired: true });
    showAt("/login?next=/vault", <Login />);
    expect(where()).toBe("/mfa/verify?next=%2Fvault");
  });

  it("sends a person without MFA straight on, as before", () => {
    showAt("/login?next=/vault", <Login />);
    expect(where()).toBe("/vault");
  });

  it("waits for the level before deciding", () => {
    fresh({ aalChecking: true });
    showAt("/login", <Login />);
    expect(page().getByRole("status").textContent).toBe("Checking your session…");
  });
});

describe("MfaVerify", () => {
  it("checks the code format before calling Supabase", async () => {
    fresh({ mfaRequired: true });
    fake.factors = [factor("factor-1", "verified")];
    showAt("/mfa/verify?next=/vault", <MfaVerify />);
    await waitFor(() => expect(page().getByLabelText("Authentication code")).toBeTruthy());
    type("Authentication code", "12ab");
    await click("Verify");
    expect(page().getByRole("alert").textContent).toBe(MFA_CODE_INVALID);
    expect(methods()).not.toContain("challengeAndVerify");
  });

  it("verifies the code and refreshes the level", async () => {
    fresh({ mfaRequired: true });
    fake.factors = [factor("factor-1", "verified")];
    showAt("/mfa/verify?next=/vault", <MfaVerify />);
    await waitFor(() => expect(page().getByLabelText("Authentication code")).toBeTruthy());
    type("Authentication code", "123 456");
    await click("Verify");
    expect(fake.calls).toEqual([
      { method: "challengeAndVerify", args: [{ factorId: "factor-1", code: "123456" }] },
      { method: "refreshAal", args: [] },
    ]);
  });

  it("shows Supabase's error for a wrong code", async () => {
    fresh({ mfaRequired: true });
    fake.factors = [factor("factor-1", "verified")];
    fake.verifyError = new Error("Invalid TOTP code entered");
    showAt("/mfa/verify", <MfaVerify />);
    await waitFor(() => expect(page().getByLabelText("Authentication code")).toBeTruthy());
    type("Authentication code", "000000");
    await click("Verify");
    expect(page().getByRole("alert").textContent).toBe("Invalid TOTP code entered");
    expect(methods()).not.toContain("refreshAal");
  });

  it("moves on once no code is needed", () => {
    showAt("/mfa/verify?next=/vault", <MfaVerify />);
    expect(where()).toBe("/vault");
  });

  it("never follows a next link to another site", () => {
    showAt("/mfa/verify?next=//evil.example", <MfaVerify />);
    expect(where()).toBe("/dashboard");
  });

  it("offers sign out and help for a lost device", async () => {
    fresh({ mfaRequired: true });
    fake.factors = [factor("factor-1", "verified")];
    showAt("/mfa/verify", <MfaVerify />);
    expect(page().getByText(/Lost your device\?/)).toBeTruthy();
    await click("Sign out");
    expect(methods()).toContain("signOut");
    expect(where()).toBe("/login");
  });
});

describe("MfaEnroll", () => {
  async function startSetup() {
    showAt("/account/security/enroll", <MfaEnroll />);
    await waitFor(() => expect((page().getByRole("button", { name: "Start Setup" }) as HTMLButtonElement).disabled).toBe(false));
    await click("Start Setup");
  }

  it("removes half-finished factors left from an earlier visit", async () => {
    fake.factors = [factor("old-unverified", "unverified"), factor("kept", "verified")];
    showAt("/account/security/enroll", <MfaEnroll />);
    await waitFor(() => expect(fake.calls).toContainEqual({ method: "unenroll", args: [{ factorId: "old-unverified" }] }));
    expect(fake.factors.map((item) => item.id)).toEqual(["kept"]);
    await waitFor(() => expect((page().getByLabelText(/^Device name/) as HTMLInputElement).value).toBe("Authenticator app 2"));
  });

  it("shows the QR code only as an <img> from the data URL", async () => {
    await startSetup();
    expect(fake.calls).toContainEqual({ method: "enroll", args: [{ factorType: "totp", friendlyName: "Authenticator app" }] });
    const image = page().getByRole("img", { name: "QR code for your authenticator app" });
    expect(image.getAttribute("src")).toBe(QR);
    expect(document.querySelectorAll("svg").length).toBe(0);
    expect(document.body.innerHTML).not.toContain("otpauth://");
  });

  it("drops the secret and QR code once the first code is confirmed, and stores neither", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name));
    await startSetup();
    type("Authentication code", "123456");
    await click("Turn On");
    expect(fake.calls).toContainEqual({ method: "challengeAndVerify", args: [{ factorId: "new-factor", code: "123456" }] });
    expect(methods()).toContain("refreshAal");
    expect(page().getByRole("status").textContent).toBe(MFA_ENROLLED);
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(page().queryByRole("img")).toBeNull();
    const stored = JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage });
    expect(stored).not.toContain(SECRET);
    for (const spy of logs) {
      for (const args of spy.mock.calls) expect(JSON.stringify(args)).not.toContain(SECRET);
    }
  });

  it("keeps the factor after it is confirmed, even when the page is left", async () => {
    await startSetup();
    type("Authentication code", "123456");
    await click("Turn On");
    fake.calls = [];
    act(() => {
      page().getByRole("link", { name: "Back to account security" }).click();
    });
    expect(methods()).not.toContain("unenroll");
  });

  it("removes the unverified factor when setup is cancelled", async () => {
    await startSetup();
    await click("Cancel");
    expect(fake.calls).toContainEqual({ method: "unenroll", args: [{ factorId: "new-factor" }] });
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(where()).toBe("/account/security");
  });

  it("removes the unverified factor when the tab is closed", async () => {
    await startSetup();
    fake.calls = [];
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(fake.calls).toEqual([{ method: "unenroll", args: [{ factorId: "new-factor" }] }]);
  });

  it("removes the unverified factor when the page is left (unmounted)", async () => {
    const view = showAt("/account/security/enroll", <MfaEnroll />);
    await waitFor(() => expect((page().getByRole("button", { name: "Start Setup" }) as HTMLButtonElement).disabled).toBe(false));
    await click("Start Setup");
    fake.calls = [];
    await act(async () => {
      view.unmount();
    });
    expect(fake.calls).toEqual([{ method: "unenroll", args: [{ factorId: "new-factor" }] }]);
  });
});

describe("AccountSecurity", () => {
  it("says MFA is off and offers setup when there is no device", async () => {
    showAt("/account/security", <AccountSecurity />);
    await waitFor(() => expect(page().getByText(MFA_OFF_NOTICE)).toBeTruthy());
    expect(page().getByRole("link", { name: "Set Up Authenticator App" }).getAttribute("href")).toBe("/account/security/enroll");
  });

  it("lists only verified devices and offers a backup", async () => {
    fake.factors = [factor("factor-1", "verified", "My phone"), factor("half", "unverified", "Half done")];
    showAt("/account/security", <AccountSecurity />);
    await waitFor(() => expect(page().getByText("My phone")).toBeTruthy());
    expect(page().queryByText("Half done")).toBeNull();
    expect(page().getByRole("link", { name: "Add Another Authenticator App" })).toBeTruthy();
  });

  it("removes a device after confirmation and refreshes the session and level", async () => {
    fake.factors = [factor("factor-1", "verified", "My phone")];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    showAt("/account/security", <AccountSecurity />);
    await waitFor(() => expect(page().getByText("My phone")).toBeTruthy());
    await click("Remove My phone");
    expect(confirm.mock.calls[0][0]).toContain("turns off two-step sign-in");
    expect(methods()).toEqual(["unenroll", "refreshSession", "refreshAal"]);
    await waitFor(() => expect(page().getByText(MFA_OFF_NOTICE)).toBeTruthy());
  });

  it("does nothing when removal is not confirmed", async () => {
    fake.factors = [factor("factor-1", "verified", "My phone")];
    vi.spyOn(window, "confirm").mockReturnValue(false);
    showAt("/account/security", <AccountSecurity />);
    await waitFor(() => expect(page().getByText("My phone")).toBeTruthy());
    await click("Remove My phone");
    expect(fake.calls).toEqual([]);
  });
});
