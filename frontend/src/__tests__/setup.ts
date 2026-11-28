/**
 * Test-only setup. Every mock lives here (or in a test file); no production
 * file is changed for testing.
 *
 * Mocked: license (pro tier), auth (signed-in test user), Supabase, the Vault
 * (useVault, in its browser-only mode), the backend API (always offline), Plotly (cannot draw in jsdom),
 * and the three browser-download helpers (they record their ReportData instead).
 * Everything that computes or formats numbers is the real code.
 */
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { resetCaptured } from "./helpers/capture";

vi.mock("../hooks/useLicense", () => ({
  useLicense: () => ({
    hasLicense: true,
    hasAccess: () => true,
    isPro: true,
    tier: "pro",
    plan: "pro",
    freeCalculationsUsed: 0,
    canUseFreeCalculation: true,
    consumeFreeCalculation: () => true,
    isLoading: false,
    error: null,
    refreshLicense: async () => undefined,
    isAdmin: false,
    userEmail: "tester@example.test",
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
      canEdit: () => true,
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
      setShareToken: () => undefined,
      deleteDeal: async () => undefined,
      updateDeal: async () => undefined,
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
