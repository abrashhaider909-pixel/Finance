/**
 * QUANT-1E: a shared Asset Value Simulation deal. The shared page prints it through the report
 * builder. The mocks are the same as in sharedFloatingRentRisk.test.tsx (Supabase, a signed-out visitor).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { page } from "../helpers/page";
import { DEFAULT_ASSET_VALUE_TEXT, parseAssetValueText, simulateAssetValue } from "../../lib/quant/assetValue";
import { assetValueSaved } from "../../lib/quant/assetValueReport";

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
const input = { ...parseAssetValueText(DEFAULT_ASSET_VALUE_TEXT).input!, antithetic: true };
const SAVED = JSON.parse(JSON.stringify(assetValueSaved(input, simulateAssetValue(input))));
const row = (inputs: unknown, results: unknown, title = "Home value, 5 years") => ({
  calculator_type: "Asset Value Simulation",
  title,
  inputs,
  results,
  shared_at: "2026-12-06T10:00:00Z",
  expires_at: "2026-12-13T10:00:00Z",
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

describe("the shared page, an Asset Value Simulation deal", () => {
  it("the run's inputs, results, both tables and the notes; never a raw key or a broken value", async () => {
    db.open = () => ({ data: [row(SAVED.inputs, SAVED.results)], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Home value, 5 years" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of [
      "Asset Value Simulation", "Property market value today", "300,000.00", "Your ownership share (%)", "20.00%", "Seed", "12345",
      "Antithetic draws", "Yes", "Your share's value today", "60,000.00", "Mean value of your share", "77,064.35",
      "Value at Risk of your share (95%)", "7,810.26", "Expected shortfall of your share (95%)", "12,636.21",
      "Property value, 95th percentile (P95)", "540,903.62", "Property value percentiles", "Property value at the horizon: histogram",
      "Simulated property values are an assumption, not a forecast.",
      "Simulation for education only. Not financial, investment or Shariah advice.",
    ]) {
      expect(text).toContain(part);
    }
    for (const raw of ["shareValueToday", "valueAtRisk", "valueBands", "histogram\"", "ownershipPercent", "antithetic\""]) expect(text).not.toContain(raw);
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
    expect(db.vaultCalls).toBe(0);
  });

  it("an old or incomplete deal: \"-\" for missing values, never a broken value", async () => {
    db.open = () => ({ data: [row({ propertyValue: 300000, seed: "x" }, { shareValueToday: 60000, histogram: "bad" }, "Old asset deal")], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Old asset deal" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    expect(text).toContain("60,000.00");
    expect(text).toContain("Value at Risk of your share");
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
  });
});
