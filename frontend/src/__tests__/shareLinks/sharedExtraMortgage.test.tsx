/**
 * Phase 144C: a shared Islamic Mortgage deal saved with extra payments. The shared page prints
 * the extra payment rows through the report builder.
 * The mocks are the same as in sharedPage.test.tsx (Supabase, a signed-out visitor, useVault).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { page } from "../helpers/page";

type Result = { data: unknown; error: unknown };

const db = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  open: (() => ({ data: [], error: null })) as () => Result | Promise<Result>,
  tables: [] as string[],
  vaultCalls: 0,
}));

vi.mock("../../lib/supabaseClient", () => {
  function query(table: string) {
    db.tables.push(table);
    const builder: Record<string, unknown> = {};
    for (const step of ["select", "eq", "is", "gt", "order", "in", "range"]) builder[step] = () => builder;
    builder.maybeSingle = async () => ({ data: null, error: null });
    builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
    return builder;
  }
  return {
    getSupabaseConfigurationError: () => null,
    updateRememberSession: () => false,
    getRememberSession: () => false,
    supabase: {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        db.rpcCalls.push({ fn, args });
        return fn === "open_share_link" ? db.open() : { data: null, error: null };
      },
      from: (table: string) => query(table),
    },
  };
});

// A visitor who is not signed in.
vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({ user: null, session: null, loading: false, aalChecking: false, mfaRequired: false }),
}));

vi.mock("../../hooks/useAccount", () => ({
  useAccount: () => ({ userId: null, email: null, displayName: null, emailVerified: false, profile: null, loading: false, error: null, refresh: async () => undefined }),
}));

// Counts every useVault() call: the shared page must never make one.
vi.mock("../../features/phase18/hooks/useVault", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../features/phase18/hooks/useVault")>();
  return {
    ...actual,
    useVault: (...args: Parameters<typeof actual.useVault>) => {
      db.vaultCalls += 1;
      return actual.useVault(...args);
    },
  };
});

import SharedLinkPage from "../../features/phase18/pages/SharedLinkPage";

const TOKEN = "0123456789abcdef".repeat(4);
const ROW = {
  calculator_type: "Islamic Mortgage",
  title: "Mortgage with extra payments",
  inputs: {
    propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type: "Diminishing Musharakah",
    extraOnce: 10000, extraOnceMonth: 12, extraYearly: 5000, extraMode: "payment",
  },
  results: {
    monthlyPayment: 1800, totalProfit: 138740, totalPaid: 438740,
    amortizationSchedule: [{ month: 1, payment: 1800, principal: 800, profit: 1000, balance: 239200 }],
    totalProfitOrRent: 138740, yield: 5, extraSaving: 11760,
  },
  shared_at: "2026-12-05T10:00:00Z",
  expires_at: "2026-12-12T10:00:00Z",
};

function showShared() {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/shared", hash: `#t=${TOKEN}` }]}>
      <Routes>
        <Route path="/shared" element={<SharedLinkPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  db.rpcCalls.length = 0;
  db.tables.length = 0;
  db.vaultCalls = 0;
  db.open = () => ({ data: [], error: null });
  document.head.querySelectorAll('meta[name="robots"]').forEach((meta) => meta.remove());
});

describe("the shared page, a mortgage deal with extra payments", () => {
  it("the extra payment rows and the rent saved; never a raw key or a broken value", async () => {
    db.open = () => ({ data: [ROW], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Mortgage with extra payments" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of [
      "One-time extra payment", "10,000.00 in month 12", "Yearly extra payment", "5,000.00",
      "After an extra payment", "Reduce payment", "Rent saved by extra payments", "11,760.00",
    ]) {
      expect(text).toContain(part);
    }
    for (const raw of ["extraSaving", "extraOnce", "extraMode"]) expect(text).not.toContain(raw);
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
    expect(db.vaultCalls).toBe(0);
  });
});
