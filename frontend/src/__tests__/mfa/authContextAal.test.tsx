/**
 * The real AuthContext against a fake Supabase client, to check how the
 * Authenticator Assurance Level becomes `mfaRequired`. MFA is optional, so a
 * person without a verified factor must never be asked for a code.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

type Aal = { currentLevel: string | null; nextLevel: string | null };

const state = vi.hoisted(() => ({
  session: null as null | { access_token: string; user: { id: string; email: string; factors?: Array<{ status: string }> } },
  aal: { currentLevel: "aal1", nextLevel: "aal1" } as Aal,
  aalFails: false,
}));

vi.mock("../../context/AuthContext", async () => vi.importActual("../../context/AuthContext"));

vi.mock("../../lib/supabaseClient", () => ({
  getSupabaseConfigurationError: () => null,
  updateRememberSession: () => false,
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      getSession: async () => ({ data: { session: state.session }, error: null }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => {
          if (state.aalFails) throw new Error("network down");
          return { data: { ...state.aal, currentAuthenticationMethods: [] }, error: null };
        },
      },
    },
  },
}));

import { AuthProvider, useAuth } from "../../context/AuthContext";

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;

function signedIn(factors: Array<{ status: string }> = []) {
  state.session = { access_token: "token-1", user: { id: "user-1", email: "person@example.test", factors } };
}

async function renderAuth() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  await waitFor(() => expect(hook.result.current.aalChecking).toBe(false));
  return hook.result;
}

afterEach(() => {
  state.session = null;
  state.aal = { currentLevel: "aal1", nextLevel: "aal1" };
  state.aalFails = false;
});

describe("AuthContext assurance level", () => {
  it("does not ask a signed-out person for anything", async () => {
    const auth = await renderAuth();
    expect(auth.current.user).toBeNull();
    expect(auth.current.mfaRequired).toBe(false);
  });

  it("does not ask a person without MFA for a code", async () => {
    signedIn();
    const auth = await renderAuth();
    expect(auth.current.user?.id).toBe("user-1");
    expect(auth.current.mfaRequired).toBe(false);
  });

  it("asks for a code when the session is aal1 and the person has a verified factor", async () => {
    signedIn([{ status: "verified" }]);
    state.aal = { currentLevel: "aal1", nextLevel: "aal2" };
    const auth = await renderAuth();
    expect(auth.current.mfaRequired).toBe(true);
  });

  it("stops asking once the session is aal2", async () => {
    signedIn([{ status: "verified" }]);
    state.aal = { currentLevel: "aal2", nextLevel: "aal2" };
    const auth = await renderAuth();
    expect(auth.current.mfaRequired).toBe(false);
  });

  it("if the level cannot be read, still lets a person without MFA through", async () => {
    signedIn([{ status: "unverified" }]);
    state.aalFails = true;
    const auth = await renderAuth();
    expect(auth.current.mfaRequired).toBe(false);
  });

  it("if the level cannot be read, still asks a person with a verified factor", async () => {
    signedIn([{ status: "verified" }]);
    state.aalFails = true;
    const auth = await renderAuth();
    expect(auth.current.mfaRequired).toBe(true);
  });
});
