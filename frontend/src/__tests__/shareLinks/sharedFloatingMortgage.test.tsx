/**
 * Phase 144A: a shared Islamic Mortgage deal saved with floating rent. The KIBOR list is an array
 * input; the shared page prints it through the report builder, as one "KIBOR by year" row.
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
const KIBOR = [3, 3.5, 4];
const FLOATING_ROW = {
  calculator_type: "Islamic Mortgage",
  title: "Floating rent example",
  inputs: {
    propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 4.5, tenureYears: 3, type: "Diminishing Musharakah",
    rentBasis: "floating", kiborByYear: KIBOR, marginPercent: 1.5, capPercent: 9,
  },
  results: {
    monthlyPayment: 7566.67, totalProfit: 17410, totalPaid: 317410,
    amortizationSchedule: [{ month: 1, payment: 7566.67, principal: 6666.67, profit: 900, balance: 233333.33 }],
    totalProfitOrRent: 17410, yield: 4.5,
  },
  shared_at: "2026-12-05T10:00:00Z",
  expires_at: "2026-12-12T10:00:00Z",
};

afterEach(() => {
  db.rpcCalls.length = 0;
  db.tables.length = 0;
  db.vaultCalls = 0;
  db.open = () => ({ data: [], error: null });
  document.head.querySelectorAll('meta[name="robots"]').forEach((meta) => meta.remove());
});

describe("the shared page, a floating-rent mortgage deal", () => {
  it("prints the floating rows from the report builder; the KIBOR array is one readable row", async () => {
    db.open = () => ({ data: [FLOATING_ROW], error: null });
    render(
      <MemoryRouter initialEntries={[{ pathname: "/shared", hash: `#t=${TOKEN}` }]}>
        <Routes>
          <Route path="/shared" element={<SharedLinkPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await page().findByRole("heading", { level: 1, name: "Floating rent example" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Rent basis");
    expect(text).toContain("Floating (KIBOR + margin)");
    expect(text).toContain("Margin over KIBOR");
    expect(text).toContain("1: 3.00%, 2: 3.50%, 3: 4.00%");
    expect(text).not.toContain("kiborByYear");
    expect(text).not.toContain("[object Object]");
    expect(text).not.toMatch(/NaN|Infinity|undefined/);
    expect(db.vaultCalls).toBe(0);
  });
});
