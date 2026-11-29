/**
 * The real AuthContext against a fake Supabase client: signing out of this device removes
 * the retired licence-key storage and forgets the loaded plan (Phase 124 stage C).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("../../context/AuthContext", async () => vi.importActual("../../context/AuthContext"));

vi.mock("../../lib/supabaseClient", () => {
  const user = { id: "user-1", email: "person@example.test", factors: [] };
  const session = { access_token: "header.e30.sig", user };
  return {
    getSupabaseConfigurationError: () => null,
    updateRememberSession: () => false,
    supabase: {
      rpc: async () => ({
        data: [{ plan_id: "pro", calculators_basic: true, calculators_pro: true, api_access: true }],
        error: null,
      }),
      auth: {
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
        getSession: async () => ({ data: { session }, error: null }),
        signOut: async () => ({ error: null }),
        mfa: {
          getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }),
        },
      },
    },
  };
});

import { AuthProvider, useAuth } from "../../context/AuthContext";
import { LEGACY_LICENCE_KEYS, clearLegacyLicenceStorage } from "../../lib/legacyLicence";
import { cachedPlan, clearPlanCache, loadPlan } from "../../lib/plan";

const FREE_COUNT_KEY = "noorfinance-free-calculation-count";
const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;

function plantOldKeys() {
  for (const key of LEGACY_LICENCE_KEYS) {
    window.localStorage.setItem(key, "old");
    window.sessionStorage.setItem(key, "old");
  }
}

const oldKeysLeft = () =>
  LEGACY_LICENCE_KEYS.filter(
    (key) => window.localStorage.getItem(key) !== null || window.sessionStorage.getItem(key) !== null,
  );

async function renderSignedIn() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.user?.id).toBe("user-1"));
  return hook.result;
}

afterEach(() => {
  clearPlanCache();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("signOut and the retired licence keys", () => {
  it("lists every old key the licence system used", () => {
    expect([...LEGACY_LICENCE_KEYS].sort()).toEqual(
      ["hasLicense", "isPro", "license_key", "noorfinance-license-key", "noorfinance_plan", "noorfinance_tier", "tier"],
    );
  });

  it("signing out of this device removes them (local and session storage) and forgets the plan", async () => {
    plantOldKeys();
    window.localStorage.setItem(FREE_COUNT_KEY, "1");
    await loadPlan("user-1");
    expect(cachedPlan("user-1")?.plan.planId).toBe("pro");

    const auth = await renderSignedIn();
    await act(() => auth.current.signOut());

    expect(oldKeysLeft()).toEqual([]);
    expect(cachedPlan("user-1")).toBeUndefined();
    // The free-run counter is usage, not a licence: it stays.
    expect(window.localStorage.getItem(FREE_COUNT_KEY)).toBe("1");
  });

  it("signing out every device removes them too", async () => {
    plantOldKeys();
    const auth = await renderSignedIn();
    await act(() => auth.current.signOut("global"));
    expect(oldKeysLeft()).toEqual([]);
  });

  it("the start-up cleanup removes them for everyone", () => {
    plantOldKeys();
    clearLegacyLicenceStorage();
    expect(oldKeysLeft()).toEqual([]);
  });

  it("the start-up cleanup never throws when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(() => clearLegacyLicenceStorage()).not.toThrow();
  });
});
