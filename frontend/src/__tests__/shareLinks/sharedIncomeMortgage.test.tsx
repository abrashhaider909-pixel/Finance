/**
 * Phase 145B: a shared Islamic Mortgage deal saved with costs and an income. The shared page prints
 * the cost and income rows through the report builder.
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
  title: "Mortgage with income",
  inputs: {
    propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type: "Diminishing Musharakah",
    payoffMonth: 120, takafulPercent: 0.5, processingFee: 2400, registrationFee: 9000, otherUpfrontCosts: 1500, monthlyIncome: 4000,
  },
  results: {
    monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500,
    amortizationSchedule: [{ month: 1, payment: 1800, principal: 800, profit: 1000, balance: 239200 }],
    totalProfitOrRent: 150500, yield: 5, payoffAmount: 144000, payoffSaving: 54300,
    upfrontCosts: 12900, takafulTotal: 37500, totalCostOfOwnership: 500900, totalCostWithPayoff: 424100, paymentToIncomePercent: 45,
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

describe("the shared page, a mortgage deal with costs and an income", () => {
  it("the cost and income rows and the warning; never a raw key or a broken value", async () => {
    db.open = () => ({ data: [ROW], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Mortgage with income" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of [
      "Takaful (as entered) per year (% of property price)", "0.50%", "Processing fee", "2,400.00", "Registration and stamp duty", "9,000.00",
      "Other upfront costs", "1,500.00", "Upfront costs", "12,900.00", "Takaful (as entered) over the term", "37,500.00",
      "Total cost of ownership", "500,900.00", "Total cost of ownership with payoff at month 120", "424,100.00",
      "Monthly income", "4,000.00", "Payment as % of income", "45.00%",
      "Your monthly payment is above 40% of your income. Check affordability with your bank.",
    ]) {
      expect(text).toContain(part);
    }
    for (const raw of ["takafulPercent", "processingFee", "totalCostOfOwnership", "totalCostWithPayoff", "upfrontCosts", "monthlyIncome", "paymentToIncomePercent"]) expect(text).not.toContain(raw);
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
    expect(db.vaultCalls).toBe(0);
  });
});
