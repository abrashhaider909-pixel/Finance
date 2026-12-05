/**
 * Test-only setup. Every mock lives here (or in a test file); no production
 * file is changed for testing.
 *
 * Mocked: the plan (pro), auth (signed-in test user), Supabase, the Vault
 * (useVault, in its browser-only mode), the backend API (always offline), Plotly (cannot draw in jsdom),
 * and the three browser-download helpers (they record their ReportData instead).
 * Everything that computes or formats numbers is the real code.
 */
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { resetCaptured } from "./helpers/capture";

vi.mock("../hooks/usePlan", () => ({
  usePlan: () => ({
    planId: "pro",
    calculatorsBasic: true,
    calculatorsPro: true,
    apiAccess: true,
    loading: false,
    error: null,
  }),
}));

vi.mock("../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({
    user: { id: "test-user", email: "tester@example.test" },
    session: null,
    loading: false,
    signIn: async () => undefined,
    signUp: async () => undefined,
    signOut: async () => undefined,
  }),
}));

vi.mock("../lib/supabaseClient", () => ({
  supabase: null,
  getSupabaseConfigurationError: () => "Supabase is not available in tests.",
  updateRememberSession: () => false,
  getRememberSession: () => false,
}));

vi.mock("../api/config", () => ({
  API_URL: "http://offline.test",
  apiFetch: async () => ({ offline: true }),
  isOfflineResponse: (result: unknown) =>
    typeof result === "object" && result !== null && (result as { offline?: unknown }).offline === true,
}));

vi.mock("react-plotly.js", () => ({ default: () => null }));

vi.mock("../features/phase18/hooks/useVault", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../features/phase18/hooks/useVault")>();
  const { captured: store } = await import("./helpers/capture");
  return {
    ...actual,
    // Same shape as the real useVault() in its browser-only ("local") mode.
    useVault: () => ({
      mode: "local",
      deals: store.vaultDeals,
      loading: false,
      error: null,
      listDeals: () => store.vaultDeals,
      scope: actual.PERSONAL_SCOPE,
      setScope: () => undefined,
      scopes: [],
      scopeLabel: () => "This browser",
      canEdit: (deal: { id: string }) => !store.readOnlyDeals.includes(deal.id),
      canCreateIn: () => true,
      refresh: async () => undefined,
      compareKey: actual.COMPARE_STORAGE_KEY,
      saveDeal: async (calculatorType: string, inputs: Record<string, unknown>, results: Record<string, unknown>) => {
        const deal = {
          id: `deal-${store.savedDeals.length + 1}`,
          calculator_type: calculatorType,
          title: `${calculatorType} - test`,
          inputs,
          results,
          created_at: "2026-01-15T10:00:00.000Z",
        };
        store.savedDeals.push(deal);
        return deal;
      },
      deleteDeal: async () => undefined,
      // Phase 140C: records each update and applies it the way the real browser-only
      // Vault does (spread the changes over the latest copy, in the list and in localStorage).
      updateDeal: async (id: string, changes: Record<string, unknown>) => {
        store.updatedDeals.push({ id, changes });
        const index = store.vaultDeals.findIndex((deal) => deal.id === id);
        if (index >= 0) store.vaultDeals[index] = { ...store.vaultDeals[index], ...changes };
        const raw = window.localStorage.getItem(actual.DEALS_STORAGE_KEY);
        if (raw !== null) {
          const stored = JSON.parse(raw) as Array<{ id: string }>;
          window.localStorage.setItem(
            actual.DEALS_STORAGE_KEY,
            JSON.stringify(stored.map((deal) => (deal.id === id ? { ...deal, ...changes } : deal))),
          );
        }
      },
      duplicateDeal: async () => null,
    }),
  };
});

vi.mock("../lib/pdfReport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/pdfReport")>();
  const { captured: store } = await import("./helpers/capture");
  return {
    ...actual,
    downloadReport: async (data: import("../lib/pdfReport").ReportData) => {
      store.pdf.push(data);
    },
  };
});

vi.mock("../lib/csvExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/csvExport")>();
  const { captured: store } = await import("./helpers/capture");
  return {
    ...actual,
    downloadCsv: (data: import("../lib/pdfReport").ReportData, calculator: string) => {
      store.csv.push({ data, calculator });
    },
  };
});

vi.mock("../lib/xlsxExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/xlsxExport")>();
  const { captured: store } = await import("./helpers/capture");
  return {
    ...actual,
    downloadXlsx: async (data: import("../lib/pdfReport").ReportData, filename: string) => {
      store.xlsx.push({ data, filename });
    },
  };
});

vi.mock("../features/phase18/utils/pdfGenerator", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../features/phase18/utils/pdfGenerator")>();
  const { captured: store } = await import("./helpers/capture");
  return {
    ...actual,
    generateDealPDF: async () => {
      store.genericPdf += 1;
    },
  };
});

afterEach(() => {
  cleanup();
  resetCaptured();
  window.localStorage.clear();
});
