/**
 * useAccount with a mocked Supabase client and a mocked auth state.
 * These mocks replace the global ones from setup.ts for this file only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

type QueryResult = { data: unknown; error: { message: string } | null };

const state = vi.hoisted(() => ({
  auth: { user: null as null | Record<string, unknown>, loading: false },
  result: { data: null, error: null } as QueryResult | Error,
  calls: [] as Array<{ table: string; columns: string; column: string; value: unknown }>,
}));

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => state.auth,
}));

vi.mock("../../lib/supabaseClient", () => ({
  getSupabaseConfigurationError: () => null,
  supabase: {
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (column: string, value: unknown) => ({
          maybeSingle: async () => {
            state.calls.push({ table, columns, column, value });
            if (state.result instanceof Error) throw state.result;
            return state.result;
          },
        }),
      }),
    }),
  },
}));

import { useAccount } from "../../hooks/useAccount";

const USER = {
  id: "user-1",
  email: "person@example.test",
  email_confirmed_at: "2026-11-01T10:00:00.000Z",
};

const ROW = {
  id: "user-1",
  full_name: "  Amina Khan  ",
  status: "active",
  created_at: "2026-11-01T10:00:00.000Z",
  updated_at: "2026-11-20T10:00:00.000Z",
};

afterEach(() => {
  state.auth = { user: null, loading: false };
  state.result = { data: null, error: null };
  state.calls = [];
});

describe("useAccount", () => {
  it("is loading while the session is being restored and does not query", () => {
    state.auth = { user: null, loading: true };
    const { result } = renderHook(() => useAccount());
    expect(result.current.loading).toBe(true);
    expect(result.current.userId).toBeNull();
    expect(state.calls).toHaveLength(0);
  });

  it("returns an empty account when signed out", async () => {
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({
      userId: null,
      email: null,
      emailVerified: false,
      profile: null,
      displayName: null,
      error: null,
    });
    expect(state.calls).toHaveLength(0);
  });

  it("returns identity and profile when signed in", async () => {
    state.auth = { user: USER, loading: false };
    state.result = { data: ROW, error: null };
    const { result } = renderHook(() => useAccount());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current).toMatchObject({
      userId: "user-1",
      email: "person@example.test",
      emailVerified: true,
      displayName: "Amina Khan",
      error: null,
      profile: {
        fullName: "Amina Khan",
        status: "active",
        createdAt: ROW.created_at,
        updatedAt: ROW.updated_at,
      },
    });
  });

  it("reads only the caller's own row and never plan or billing columns", async () => {
    state.auth = { user: USER, loading: false };
    state.result = { data: ROW, error: null };
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(state.calls).toHaveLength(1);
    const call = state.calls[0];
    expect(call.table).toBe("profiles");
    expect(call.column).toBe("id");
    expect(call.value).toBe("user-1");
    const columns = call.columns.split(",");
    for (const forbidden of ["plan", "subscription_tier", "is_subscribed", "subscription_status",
      "lemon_customer_id", "license_key", "email"]) {
      expect(columns).not.toContain(forbidden);
    }
  });

  it("reports an unverified email", async () => {
    state.auth = { user: { ...USER, email_confirmed_at: null }, loading: false };
    state.result = { data: ROW, error: null };
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.emailVerified).toBe(false);
  });

  it("works without a profile row and falls back to the email", async () => {
    state.auth = { user: USER, loading: false };
    state.result = { data: null, error: null };
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.profile).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.userId).toBe("user-1");
    expect(result.current.displayName).toBe("person@example.test");
  });

  it("falls back to the email when full_name is blank", async () => {
    state.auth = { user: USER, loading: false };
    state.result = { data: { ...ROW, full_name: "   " }, error: null };
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.profile?.fullName).toBeNull();
    expect(result.current.displayName).toBe("person@example.test");
  });

  it("treats an unknown status as suspended, never active", async () => {
    state.auth = { user: USER, loading: false };
    state.result = { data: { ...ROW, status: "weird" }, error: null };
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.profile?.status).toBe("suspended");
  });

  it("returns the Supabase error message", async () => {
    state.auth = { user: USER, loading: false };
    state.result = { data: null, error: { message: "permission denied for table profiles" } };
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe("permission denied for table profiles");
    expect(result.current.profile).toBeNull();
    expect(result.current.displayName).toBe("person@example.test");
  });

  it("returns an error when the request throws", async () => {
    state.auth = { user: USER, loading: false };
    state.result = new Error("network down");
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe("network down");
    expect(result.current.profile).toBeNull();
  });

  it("drops the previous user's profile when the user changes", async () => {
    state.auth = { user: USER, loading: false };
    state.result = { data: ROW, error: null };
    const { result, rerender } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.displayName).toBe("Amina Khan"));

    state.auth = { user: { id: "user-2", email: "other@example.test" }, loading: false };
    state.result = { data: null, error: null };
    rerender();
    expect(result.current.profile).toBeNull();
    expect(result.current.displayName).toBe("other@example.test");
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.profile).toBeNull();
    expect(state.calls.at(-1)?.value).toBe("user-2");
  });
});
