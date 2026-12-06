/**
 * QUANT-1C: a shared Floating Rent Risk deal. The shared page prints it through the report builder.
 * The mocks are the same as in sharedCostsMortgage.test.tsx (Supabase, a signed-out visitor).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { page } from "../helpers/page";
import { DEFAULT_FLOATING_RISK_TEXT, parseFloatingRiskText, simulateFloatingRisk } from "../../lib/quant/floatingRentRisk";
import { floatingRiskSaved } from "../../lib/quant/floatingRentReport";

type Result = { data: unknown; error: unknown };

const db = vi.hoisted(() => ({
  open: (() => ({ data: [], error: null })) as () => Result | Promise<Result>,
  vaultCalls: 0,
}));

vi.mock("../../lib/supabaseClient", () => {
  function query() {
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
      rpc: async (fn: string) => (fn === "open_share_link" ? db.open() : { data: null, error: null }),
      from: () => query(),
    },
  };
});

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({ user: null, session: null, loading: false, aalChecking: false, mfaRequired: false }),
}));

vi.mock("../../hooks/useAccount", () => ({
  useAccount: () => ({ userId: null, email: null, displayName: null, emailVerified: false, profile: null, loading: false, error: null, refresh: async () => undefined }),
}));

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
const input = { ...parseFloatingRiskText(DEFAULT_FLOATING_RISK_TEXT).input!, monthlyIncome: 6000 };
const SAVED = JSON.parse(JSON.stringify(floatingRiskSaved(input, simulateFloatingRisk(input))));
const row = (inputs: unknown, results: unknown, title = "Rent risk, 25 years") => ({
  calculator_type: "Floating Rent Risk",
  title,
  inputs,
  results,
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
  db.vaultCalls = 0;
  db.open = () => ({ data: [], error: null });
  document.head.querySelectorAll('meta[name="robots"]').forEach((meta) => meta.remove());
});

describe("the shared page, a Floating Rent Risk deal", () => {
  it("the run's inputs, results, both tables and the note; never a raw key or a broken value", async () => {
    db.open = () => ({ data: [row(SAVED.inputs, SAVED.results)], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Rent risk, 25 years" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of [
      "Floating Rent Risk", "Property price", "300,000.00", "Finance type", "Ijara", "Equal unit purchase", "Seed", "12345",
      "Monthly income (optional)", "6,000.00", "Total rent (base case)", "150,500.00", "Extra rent at risk, VaR (95%)", "55,445.82",
      "Expected shortfall of extra rent (95%)", "70,446.34", "Total rent, 95th percentile (P95)", "205,945.82",
      "Highest monthly payment, P95", "2,226.53", "Payment as % of income, P50", "31.34%", "Paths with payment above 40% of income", "0.60%",
      "KIBOR percentiles by year (% a year)", "5.71%", "Total rent: histogram", "40,494.27",
      "Simulated KIBOR is an assumption, not a forecast.",
      "Simulation for education only. Not financial, investment or Shariah advice.",
    ]) {
      expect(text).toContain(part);
    }
    for (const raw of ["baseTotalRent", "valueAtRisk", "kiborBands", "histogram\"", "startingKiborPercent"]) expect(text).not.toContain(raw);
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
    expect(db.vaultCalls).toBe(0);
  });

  it("an old or incomplete deal: \"-\" for missing values, never a broken value", async () => {
    db.open = () => ({ data: [row({ propertyPrice: 300000, seed: "x" }, { baseTotalRent: 150500, histogram: "bad" }, "Old rent risk deal")], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Old rent risk deal" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    expect(text).toContain("150,500.00");
    expect(text).toContain("Extra rent at risk, VaR");
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
  });
});
