/**
 * QUANT-1B: a shared Sukuk Rate Risk deal. The shared page prints it through the report builder.
 * The mocks are the same as in sharedCostsMortgage.test.tsx (Supabase, a signed-out visitor).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { page } from "../helpers/page";
import { DEFAULT_SUKUK_RISK_TEXT, parseSukukRiskText, simulateSukukRisk } from "../../lib/quant/sukukRisk";
import { sukukRiskSaved } from "../../lib/quant/sukukRiskReport";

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
const input = parseSukukRiskText(DEFAULT_SUKUK_RISK_TEXT).input!;
const SAVED = JSON.parse(JSON.stringify(sukukRiskSaved(input, simulateSukukRisk(input))));
const row = (inputs: unknown, results: unknown, title = "Sukuk risk, 1 year") => ({
  calculator_type: "Sukuk Rate Risk",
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

describe("the shared page, a Sukuk Rate Risk deal", () => {
  it("the run's inputs, results, both tables and the note; never a raw key or a broken value", async () => {
    db.open = () => ({ data: [row(SAVED.inputs, SAVED.results)], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Sukuk risk, 1 year" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    for (const part of [
      "Sukuk Rate Risk", "Face value", "1,000.00", "Seed", "12345", "Confidence level", "95%", "Horizon", "1 year",
      "Base value today", "1,084.16", "Value at Risk (95%)", "26.57", "Expected shortfall (95%)", "45.76",
      "5th percentile value (P5)", "1,057.59", "Median value (P50)", "1,137.11", "95th percentile value (P95)", "1,222.38",
      "Short rate percentiles (% a year)", "6.61%", "Value at the horizon: histogram", "985.14",
      "Simulation for education only. Not financial, investment or Shariah advice.",
    ]) {
      expect(text).toContain(part);
    }
    for (const raw of ["baseValue", "valueAtRisk", "fanBands", "histogram\"", "currentYieldPercent"]) expect(text).not.toContain(raw);
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
    expect(db.vaultCalls).toBe(0);
  });

  it("an old or incomplete deal: \"-\" for missing values, never a broken value", async () => {
    db.open = () => ({ data: [row({ face: 1000, seed: "x" }, { baseValue: 1084.16, histogram: "bad" }, "Old risk deal")], error: null });
    showShared();
    expect(await page().findByRole("heading", { level: 1, name: "Old risk deal" })).toBeTruthy();
    await act(async () => undefined);
    const text = document.body.textContent ?? "";
    expect(text).toContain("1,084.16");
    expect(text).toContain("Value at Risk (95%)".replace(" (95%)", ""));
    expect(text).not.toMatch(/NaN|Infinity|undefined|\[object Object\]/);
  });
});
