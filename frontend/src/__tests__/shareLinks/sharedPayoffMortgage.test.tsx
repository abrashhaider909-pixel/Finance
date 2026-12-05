/**
 * Phase 144B: a shared Islamic Mortgage deal saved with an early payoff. The shared page prints
 * the payoff rows through the report builder.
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
const row = (type: string, results: Record<string, unknown>) => ({
  calculator_type: "Islamic Mortgage",
  title: `${type} paid off early`,
  inputs: { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type, payoffMonth: 60 },
  results: {
    monthlyPayment: 1800, totalProfit: type === "Murabaha" ? 300000 : 150500, totalPaid: type === "Murabaha" ? 600000 : 450500,
    amortizationSchedule: [{ month: 1, payment: 1800, principal: 800, profit: 1000, balance: 239200 }],
    totalProfitOrRent: type === "Murabaha" ? 300000 : 150500, yield: 5, ...results,
  },
  shared_at: "2026-12-05T10:00:00Z",
  expires_at: "2026-12-12T10:00:00Z",
});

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

describe("the shared page, a mortgage deal with an early payoff", () => {
  it("Diminishing Musharakah: the payoff month, the payoff amount and the rent saved", async () => {
    db.open = () => ({ data: [row("Diminishing Musharakah", { payoffAmount: 192000, payoffSaving: 96400 })], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Diminishing Musharakah paid off early" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of ["Early payoff after month", "Payoff amount at month 60", "192,000.00", "Rent saved by paying off early", "96,400.00"]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("payoffAmount");
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
    expect(db.vaultCalls).toBe(0);
  });

  it("Murabaha: the remaining amount and the note; no rent saved", async () => {
    db.open = () => ({ data: [row("Murabaha", { payoffAmount: 432000 })], error: null });
    showShared();
    await page().findByRole("heading", { level: 1, name: "Murabaha paid off early" });
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Remaining amount at month 60");
    expect(text).toContain("432,000.00");
    expect(text).toContain("Any discount (ibra) for paying early is at the bank's choice");
    expect(text).not.toContain("Rent saved");
  });
});
