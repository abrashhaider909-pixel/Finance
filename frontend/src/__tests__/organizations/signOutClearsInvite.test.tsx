/**
 * The real AuthContext against a fake Supabase client: signing out of this
 * device forgets a saved invite link; signing out other devices does not.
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
import { readPendingInvite, savePendingInvite } from "../../lib/organizations";

const TOKEN = "ef".repeat(32);
const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;

async function renderSignedIn() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.user?.id).toBe("user-1"));
  return hook.result;
}

afterEach(() => {
  window.localStorage.clear();
});

describe("signOut and a saved invite link", () => {
  it("forgets it when this device signs out", async () => {
    savePendingInvite(TOKEN);
    const auth = await renderSignedIn();
    await act(() => auth.current.signOut());
    expect(readPendingInvite()).toBeNull();
  });

  it("forgets it when every device signs out", async () => {
    savePendingInvite(TOKEN);
    const auth = await renderSignedIn();
    await act(() => auth.current.signOut("global"));
    expect(readPendingInvite()).toBeNull();
  });

  it("keeps it when only other devices are signed out", async () => {
    savePendingInvite(TOKEN);
    const auth = await renderSignedIn();
    await act(() => auth.current.signOut("others"));
    expect(readPendingInvite()).toBe(TOKEN);
  });
});
