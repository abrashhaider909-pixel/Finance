/**
 * The real AuthContext against a fake Supabase client: which signOut scope is
 * sent, and what happens to this device's state. Replaces the global mocks.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({
  calls: [] as Array<{ method: string; args: unknown[] }>,
  signOutError: null as null | { message: string },
  persistenceChanged: false,
}));

vi.mock("../../context/AuthContext", async () => vi.importActual("../../context/AuthContext"));

vi.mock("../../lib/supabaseClient", () => {
  const user = { id: "user-1", email: "person@example.test", factors: [] };
  const session = { access_token: "header.e30.sig", user };
  return {
    getSupabaseConfigurationError: () => null,
    updateRememberSession: () => state.persistenceChanged,
    supabase: {
      auth: {
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
        getSession: async () => ({ data: { session }, error: null }),
        signInWithPassword: async (...args: unknown[]) => {
          state.calls.push({ method: "signInWithPassword", args });
          return { data: { session, user }, error: null };
        },
        signOut: async (...args: unknown[]) => {
          state.calls.push({ method: "signOut", args });
          return { error: state.signOutError };
        },
        mfa: {
          getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }),
        },
      },
    },
  };
});

import { AuthProvider, useAuth } from "../../context/AuthContext";

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;

async function renderSignedIn() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.user?.id).toBe("user-1"));
  return hook.result;
}

const signOutArgs = () => state.calls.filter((call) => call.method === "signOut").map((call) => call.args[0]);

afterEach(() => {
  state.calls = [];
  state.signOutError = null;
  state.persistenceChanged = false;
});

describe("signOut scopes", () => {
  it("signs out this device only by default", async () => {
    const auth = await renderSignedIn();
    await act(() => auth.current.signOut());
    expect(signOutArgs()).toEqual([{ scope: "local" }]);
    expect(auth.current.user).toBeNull();
  });

  it("'others' keeps this device signed in", async () => {
    const auth = await renderSignedIn();
    await act(() => auth.current.signOut("others"));
    expect(signOutArgs()).toEqual([{ scope: "others" }]);
    expect(auth.current.user?.id).toBe("user-1");
  });

  it("'global' signs out every device including this one", async () => {
    const auth = await renderSignedIn();
    await act(() => auth.current.signOut("global"));
    expect(signOutArgs()).toEqual([{ scope: "global" }]);
    expect(auth.current.user).toBeNull();
  });

  it("clears this device even when the server call fails, then reports the error", async () => {
    state.signOutError = { message: "Network down" };
    const auth = await renderSignedIn();
    await act(async () => {
      await expect(auth.current.signOut("global")).rejects.toEqual({ message: "Network down" });
    });
    expect(auth.current.user).toBeNull();
  });

  it("a failed 'others' leaves this device signed in", async () => {
    state.signOutError = { message: "Network down" };
    const auth = await renderSignedIn();
    await act(async () => {
      await expect(auth.current.signOut("others")).rejects.toEqual({ message: "Network down" });
    });
    expect(auth.current.user?.id).toBe("user-1");
  });

  it("changing 'remember me' at sign-in re-signs this device only", async () => {
    state.persistenceChanged = true;
    const auth = await renderSignedIn();
    await act(() => auth.current.signIn("person@example.test", "12345678", false));
    expect(signOutArgs()).toEqual([{ scope: "local" }]);
    expect(state.calls.map((call) => call.method)).toEqual(["signOut", "signInWithPassword"]);
  });
});
