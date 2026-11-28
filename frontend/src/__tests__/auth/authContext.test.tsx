/**
 * The real AuthContext against a fake Supabase client, to check the redirect
 * URLs sent to Supabase Auth. These mocks replace the global ones for this file.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({
  calls: [] as Array<{ method: string; args: unknown[] }>,
  error: null as null | { message: string },
}));

vi.mock("../../context/AuthContext", async () => vi.importActual("../../context/AuthContext"));

vi.mock("../../lib/supabaseClient", () => {
  const record = (method: string, data: unknown) => async (...args: unknown[]) => {
    state.calls.push({ method, args });
    return { data, error: state.error };
  };
  return {
    getSupabaseConfigurationError: () => null,
    updateRememberSession: () => false,
    supabase: {
      auth: {
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
        getSession: async () => ({ data: { session: null }, error: null }),
        signUp: record("signUp", { session: null, user: null }),
        signInWithPassword: record("signInWithPassword", { session: null, user: null }),
        resend: record("resend", {}),
        resetPasswordForEmail: record("resetPasswordForEmail", {}),
        updateUser: record("updateUser", { user: { id: "user-1", email: "person@example.test" } }),
      },
    },
  };
});

import { AuthProvider, useAuth } from "../../context/AuthContext";

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;
const origin = window.location.origin;

async function renderAuth() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook.result;
}

afterEach(() => {
  state.calls = [];
  state.error = null;
});

describe("AuthContext email flows", () => {
  it("signUp sends people back to /auth/confirmed on this origin", async () => {
    const auth = await renderAuth();
    await act(() => auth.current.signUp("person@example.test", "12345678"));
    expect(state.calls[0]).toEqual({
      method: "signUp",
      args: [{
        email: "person@example.test",
        password: "12345678",
        options: { emailRedirectTo: `${origin}/auth/confirmed` },
      }],
    });
  });

  it("resendConfirmation resends the sign-up email with the same redirect", async () => {
    const auth = await renderAuth();
    await act(() => auth.current.resendConfirmation("person@example.test"));
    expect(state.calls[0]).toEqual({
      method: "resend",
      args: [{ type: "signup", email: "person@example.test", options: { emailRedirectTo: `${origin}/auth/confirmed` } }],
    });
  });

  it("requestPasswordReset sends people to /reset-password on this origin", async () => {
    const auth = await renderAuth();
    await act(() => auth.current.requestPasswordReset("person@example.test"));
    expect(state.calls[0]).toEqual({
      method: "resetPasswordForEmail",
      args: ["person@example.test", { redirectTo: `${origin}/reset-password` }],
    });
  });

  it("updatePassword sends only the new password", async () => {
    const auth = await renderAuth();
    await act(() => auth.current.updatePassword("new-password-1"));
    expect(state.calls[0]).toEqual({ method: "updateUser", args: [{ password: "new-password-1" }] });
  });

  it("changeEmail sends the new email with the /auth/confirmed redirect", async () => {
    const auth = await renderAuth();
    await act(() => auth.current.changeEmail("new@example.test"));
    expect(state.calls[0]).toEqual({
      method: "updateUser",
      args: [{ email: "new@example.test" }, { emailRedirectTo: `${origin}/auth/confirmed` }],
    });
  });

  it("sends the Turnstile token to Supabase in options.captchaToken when one is given", async () => {
    const auth = await renderAuth();
    await act(() => auth.current.signUp("person@example.test", "12345678", "token-a"));
    await act(() => auth.current.signIn("person@example.test", "12345678", true, "token-b"));
    await act(() => auth.current.resendConfirmation("person@example.test", "token-c"));
    await act(() => auth.current.requestPasswordReset("person@example.test", "token-d"));
    expect(state.calls).toEqual([
      {
        method: "signUp",
        args: [{
          email: "person@example.test",
          password: "12345678",
          options: { emailRedirectTo: `${origin}/auth/confirmed`, captchaToken: "token-a" },
        }],
      },
      {
        method: "signInWithPassword",
        args: [{ email: "person@example.test", password: "12345678", options: { captchaToken: "token-b" } }],
      },
      {
        method: "resend",
        args: [{
          type: "signup",
          email: "person@example.test",
          options: { emailRedirectTo: `${origin}/auth/confirmed`, captchaToken: "token-c" },
        }],
      },
      {
        method: "resetPasswordForEmail",
        args: ["person@example.test", { redirectTo: `${origin}/reset-password`, captchaToken: "token-d" }],
      },
    ]);
  });

  it("sends no captchaToken key at all without a token", async () => {
    const auth = await renderAuth();
    await act(() => auth.current.signIn("person@example.test", "12345678"));
    await act(() => auth.current.requestPasswordReset("person@example.test"));
    expect(state.calls[0].args).toStrictEqual([{ email: "person@example.test", password: "12345678" }]);
    expect(state.calls[1].args).toStrictEqual(["person@example.test", { redirectTo: `${origin}/reset-password` }]);
  });

  it("throws the Supabase error so the page can show it", async () => {
    const auth = await renderAuth();
    state.error = { message: "Email rate limit exceeded" };
    await expect(auth.current.requestPasswordReset("person@example.test")).rejects.toEqual({
      message: "Email rate limit exceeded",
    });
    await expect(auth.current.changeEmail("new@example.test")).rejects.toEqual({ message: "Email rate limit exceeded" });
  });
});
