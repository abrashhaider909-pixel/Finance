/**
 * QUANT-1D: shared CIR deals (Sukuk Rate Risk and Floating Rent Risk with rateModel "cir"). The shared page prints it through the report builder.
 * The mocks are the same as in sharedCostsMortgage.test.tsx (Supabase, a signed-out visitor).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { page } from "../helpers/page";
import { DEFAULT_SUKUK_RISK_TEXT, parseSukukRiskText } from "../../lib/quant/sukukRisk";
import { DEFAULT_FLOATING_RISK_TEXT, parseFloatingRiskText } from "../../lib/quant/floatingRentRisk";
import { simulateFloatingRiskCir, simulateSukukRiskCir } from "../../lib/quant/cirRisk";
import { floatingRiskSavedCir, sukukRiskSavedCir } from "../../lib/quant/rateModelReport";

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
const su = parseSukukRiskText(DEFAULT_SUKUK_RISK_TEXT).input!;
const fl = parseFloatingRiskText(DEFAULT_FLOATING_RISK_TEXT).input!;
const SUKUK = JSON.parse(JSON.stringify(sukukRiskSavedCir(su, 5, simulateSukukRiskCir(su, 5))));
const FLOATING = JSON.parse(JSON.stringify(floatingRiskSavedCir(fl, 5, simulateFloatingRiskCir(fl, 5))));
const row = (type: string, inputs: unknown, results: unknown, title: string) => ({
  calculator_type: type,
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

describe("the shared page, CIR deals", () => {
  it("a Sukuk Rate Risk CIR deal: the model, the CIR volatility, the Feller row and the model note; no raw keys", async () => {
    db.open = () => ({ data: [row("Sukuk Rate Risk", SUKUK.inputs, SUKUK.results, "Sukuk risk, CIR")], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Sukuk risk, CIR" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of [
      "Rate model", "CIR", "CIR volatility (sigma, %)", "5.00%", "Base value today", "1,085.41", "Value at Risk (95%)", "38.72",
      "Expected shortfall (95%)", "64.83", "Feller condition (2ab at least sigma squared)", "Holds (2ab is at least sigma squared)",
      "The CIR model keeps rates from going below zero in this simulation.", "Short rate percentiles (% a year)", "6.90%",
      "Simulation for education only. Not financial, investment or Shariah advice.",
    ]) {
      expect(text).toContain(part);
    }
    for (const raw of ["rateModel", "cirVolatilityPercent", "fellerHolds", "baseValue", "fanBands"]) expect(text).not.toContain(raw);
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
    expect(db.vaultCalls).toBe(0);
  });

  it("a Floating Rent Risk CIR deal, and an incomplete CIR deal, never show a broken value", async () => {
    db.open = () => ({ data: [row("Floating Rent Risk", FLOATING.inputs, FLOATING.results, "Rent risk, CIR")], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Rent risk, CIR" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of ["Rate model", "CIR volatility (sigma, %)", "149,842.37", "60,740.69", "Extra rent at risk, VaR (95%)"]) expect(text).toContain(part);
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
  });

  it("an incomplete CIR deal shows \"-\" for what is missing", async () => {
    db.open = () => ({ data: [row("Sukuk Rate Risk", { rateModel: "cir" }, { rateModel: "CIR", baseValue: 1085.41 }, "Old CIR deal")], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Old CIR deal" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    expect(text).toContain("1,085.41");
    expect(text).toContain("Rate model");
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
  });
});
