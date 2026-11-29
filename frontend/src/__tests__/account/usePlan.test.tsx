/**
 * usePlan (Phase 124 stage C) with a fake Supabase rpc and a controlled auth state.
 * These mocks replace the global ones from setup.ts for this file only (setup.ts mocks
 * usePlan itself, so the real hook is put back here).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

type RpcResult = { data: unknown; error: { message: string } | null };

const state = vi.hoisted(() => ({
  auth: { user: null as null | { id: string; email: string }, loading: false },
  admin: false,
  result: { data: null, error: null } as RpcResult | Error,
  calls: [] as string[],
  // When set, the rpc waits for this promise before answering (to test de-duplication).
  gate: null as null | Promise<void>,
}));

vi.mock("../../hooks/usePlan", async () => vi.importActual("../../hooks/usePlan"));

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => state.auth,
}));

vi.mock("../../hooks/useAdmin", () => ({
  useAdmin: () => ({ isAdmin: state.admin, adminEmail: "", isOwner: state.admin }),
}));

vi.mock("../../lib/supabaseClient", () => ({
  getSupabaseConfigurationError: () => null,
  supabase: {
    rpc: async (name: string) => {
      state.calls.push(name);
      if (state.gate) await state.gate;
      if (state.result instanceof Error) throw state.result;
      return state.result;
    },
  },
}));

import { usePlan } from "../../hooks/usePlan";
import { clearPlanCache } from "../../lib/plan";

const USER_A = { id: "user-a", email: "a@example.test" };
const USER_B = { id: "user-b", email: "b@example.test" };
const row = (plan_id: string, basic: unknown, pro: unknown, api: unknown) => ({
  data: [{ plan_id, calculators_basic: basic, calculators_pro: pro, api_access: api }],
  error: null,
});
const FREE = { planId: "free", calculatorsBasic: false, calculatorsPro: false, apiAccess: false };

afterEach(() => {
  clearPlanCache();
  state.auth = { user: null, loading: false };
  state.admin = false;
  state.result = { data: null, error: null };
  state.calls = [];
  state.gate = null;
});

describe("usePlan", () => {
  it("signed out: Free, all switches false, no rpc call", async () => {
    const { result } = renderHook(() => usePlan());
    expect(result.current).toEqual({ ...FREE, loading: false, error: null });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(state.calls).toEqual([]);
  });

  it("while the session is restored: loading, every switch false, no rpc call", () => {
    state.auth = { user: null, loading: true };
    const { result } = renderHook(() => usePlan());
    expect(result.current).toEqual({ ...FREE, loading: true, error: null });
    expect(state.calls).toEqual([]);
  });

  it("signed in with a Pro row: loading first (all false), then the Pro switches", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = row("pro", true, true, true);
    const { result } = renderHook(() => usePlan());
    expect(result.current).toEqual({ ...FREE, loading: true, error: null });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toEqual({
      planId: "pro", calculatorsBasic: true, calculatorsPro: true, apiAccess: true, loading: false, error: null,
    });
    expect(state.calls).toEqual(["my_plan"]);
  });

  it("a Basic row gives calculators_basic only", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = row("basic", true, false, false);
    const { result } = renderHook(() => usePlan());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ planId: "basic", calculatorsBasic: true, calculatorsPro: false, apiAccess: false });
  });

  it("an rpc error gives Free with error set", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = { data: null, error: { message: "permission denied" } };
    const { result } = renderHook(() => usePlan());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject(FREE);
    expect(result.current.error).toBeTruthy();
  });

  it("a thrown error gives Free with error set", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = new Error("network down");
    const { result } = renderHook(() => usePlan());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject(FREE);
    expect(result.current.error).toBeTruthy();
  });

  it("an unknown plan_id gives Free (even with switches on)", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = row("platinum", true, true, true);
    const { result } = renderHook(() => usePlan());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject(FREE);
    expect(result.current.error).toBeTruthy();
  });

  it("a row with a value that is not a boolean gives Free", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = row("pro", true, "true", true);
    const { result } = renderHook(() => usePlan());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject(FREE);
    expect(result.current.error).toBeTruthy();
  });

  it("no row, or more than one row, gives Free", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = { data: [], error: null };
    const first = renderHook(() => usePlan());
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    expect(first.result.current).toMatchObject(FREE);

    state.result = { data: [row("pro", true, true, true).data[0], row("pro", true, true, true).data[0]], error: null };
    const second = renderHook(() => usePlan());
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    expect(second.result.current).toMatchObject(FREE);
  });

  it("cache: two components at once make ONE rpc call, a third one later makes none", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = row("enterprise", true, true, true);
    let release: () => void = () => undefined;
    state.gate = new Promise<void>((resolve) => { release = resolve; });
    const one = renderHook(() => usePlan());
    const two = renderHook(() => usePlan());
    release();
    await waitFor(() => expect(one.result.current.loading).toBe(false));
    await waitFor(() => expect(two.result.current.loading).toBe(false));
    expect(one.result.current.planId).toBe("enterprise");
    expect(two.result.current.planId).toBe("enterprise");
    const three = renderHook(() => usePlan());
    expect(three.result.current).toMatchObject({ planId: "enterprise", loading: false });
    expect(state.calls).toEqual(["my_plan"]);
  });

  it("sign-out clears the cache: Free at once, and signing in again calls the rpc again", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = row("pro", true, true, true);
    const { result, rerender } = renderHook(() => usePlan());
    await waitFor(() => expect(result.current.planId).toBe("pro"));

    state.auth = { user: null, loading: false };
    rerender();
    expect(result.current).toEqual({ ...FREE, loading: false, error: null });

    state.auth = { user: USER_A, loading: false };
    state.result = row("basic", true, false, false);
    rerender();
    await waitFor(() => expect(result.current.planId).toBe("basic"));
    expect(state.calls).toEqual(["my_plan", "my_plan"]);
  });

  it("switching account refetches: never shows the previous person's plan", async () => {
    state.auth = { user: USER_A, loading: false };
    state.result = row("pro", true, true, true);
    const { result, rerender } = renderHook(() => usePlan());
    await waitFor(() => expect(result.current.planId).toBe("pro"));

    state.auth = { user: USER_B, loading: false };
    state.result = row("free", false, false, false);
    rerender();
    expect(result.current.calculatorsPro).toBe(false);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject(FREE);
    expect(state.calls).toEqual(["my_plan", "my_plan"]);
  });

  it("admins keep full access without an rpc call", async () => {
    state.auth = { user: USER_A, loading: false };
    state.admin = true;
    const { result } = renderHook(() => usePlan());
    expect(result.current).toMatchObject({
      planId: "enterprise", calculatorsBasic: true, calculatorsPro: true, apiAccess: true, loading: false,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(state.calls).toEqual([]);
  });

  it("never stores the plan in localStorage or sessionStorage", async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    state.auth = { user: USER_A, loading: false };
    state.result = row("pro", true, true, true);
    const { result } = renderHook(() => usePlan());
    await waitFor(() => expect(result.current.planId).toBe("pro"));
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
