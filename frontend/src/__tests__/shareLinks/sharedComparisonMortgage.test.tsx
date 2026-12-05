/**
 * Phase 145C: a shared Islamic Mortgage deal saved with "Save comparison". The shared page shows the
 * report's inputs, results and main tables only (it has no PDF button), so the comparison, which
 * is PDF only, is never shown raw; the report data for the deal has the comparison sections.
 * The mocks are the same as in sharedPage.test.tsx (Supabase, a signed-out visitor, useVault).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { page } from "../helpers/page";
import { calculatorReportFor } from "../../lib/calculatorReports";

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
const COMPARISON = [
  { type: "Murabaha", first: 1800, last: 1800, totalRent: 300000, totalPaid: 600000, annualMonthlyPercent: 7.67, trueEffectivePercent: 7.94, lowest: false, yearlyFirstPayments: [1800, 1800] },
  { type: "Ijara", first: 1800, last: 803.33, totalRent: 150500, totalPaid: 450500, annualMonthlyPercent: 5, trueEffectivePercent: 5.12, lowest: true, yearlyFirstPayments: [1800, 1760] },
  { type: "Diminishing Musharakah", first: 1800, last: 803.33, totalRent: 150500, totalPaid: 450500, annualMonthlyPercent: 5, trueEffectivePercent: 5.12, lowest: true, yearlyFirstPayments: [1800, 1760] },
];
const ROW = {
  calculator_type: "Islamic Mortgage",
  title: "Mortgage, all three types",
  inputs: { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type: "Diminishing Musharakah" },
  results: {
    monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500,
    amortizationSchedule: [{ month: 1, payment: 1800, principal: 800, profit: 1000, balance: 239200 }],
    comparison: COMPARISON,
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

describe("the shared page, a mortgage deal saved with the comparison", () => {
  it("the deal shows as before; never a raw key or a broken value; the report data has the comparison", async () => {
    db.open = () => ({ data: [ROW], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Mortgage, all three types" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of ["Diminishing Musharakah", "1,800.00", "450,500.00"]) expect(text).toContain(part);
    for (const raw of ["comparison", "yearlyFirstPayments", "annualMonthlyPercent", "lowest"]) expect(text).not.toContain(raw);
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
    expect(db.vaultCalls).toBe(0);
    const report = calculatorReportFor("Islamic Mortgage", ROW.inputs, ROW.results)!;
    expect(report.pdfOnlyTables!.map((table) => table.title)).toEqual(["All three finance types", "Yearly summary: Diminishing Musharakah"]);
    expect(report.charts).toHaveLength(2);
  });
});
