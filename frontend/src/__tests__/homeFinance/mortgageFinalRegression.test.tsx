/**
 * Phase 145D: the final regression checks for the whole mortgage group (143C, 144A-144C,
 * 145A-145C) on the Islamic Mortgage page.
 * - An old deal (none of the new keys) exports byte-identical PDF, CSV and Excel files, from the
 *   page and from the Vault; its PDF matches the hash taken before Phase 145C.
 * - Save to Dashboard, the Vault and the share link still work for an old deal and for a deal with
 *   every new key at once (floating rent, early payoff, extra payments, costs, income, comparison).
 * - The features still work together on the page.
 * Supabase is mocked here (only for the share page) and the signed-in user can be switched off,
 * so a deal saved on the page can be opened by a signed-out visitor through a share link.
 */
import { createHash } from "node:crypto";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { buildCsvFiles } from "../../lib/csvExport";
import { buildReport, type ReportData } from "../../lib/pdfReport";
import { buildWorkbook } from "../../lib/xlsxExport";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { captured } from "../helpers/capture";
import { clickExports, runCalculator, saveToVault, spec, type Inputs } from "../helpers/calculators";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

type Result = { data: unknown; error: unknown };

const state = vi.hoisted(() => ({
  signedIn: true,
  open: (() => ({ data: [], error: null })) as () => Result,
}));

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({
    user: state.signedIn ? { id: "test-user", email: "tester@example.test" } : null,
    session: null,
    loading: false,
    aalChecking: false,
    mfaRequired: false,
  }),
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
      rpc: async (fn: string) => (fn === "open_share_link" ? state.open() : { data: null, error: null }),
      from: () => query(),
    },
  };
});

import SharedLinkPage from "../../features/phase18/pages/SharedLinkPage";

afterEach(() => {
  state.signedIn = true;
  state.open = () => ({ data: [], error: null });
  vi.useRealTimers();
  document.head.querySelectorAll('meta[name="robots"]').forEach((meta) => meta.remove());
});

const GENERATED = new Date("2026-12-05T10:00:00Z");
const ADVICE = "For illustration only, not financial advice. Check all costs and terms with your bank.";
const NEW_INPUT_KEYS = [
  "rentOnRemaining", "paymentMethod", "rentBasis", "kiborByYear", "marginPercent", "capPercent", "floorPercent", "payoffMonth",
  "extraOnce", "extraOnceMonth", "extraYearly", "extraMode", "takafulPercent", "processingFee", "registrationFee", "otherUpfrontCosts", "monthlyIncome",
];
const NEW_RESULT_KEYS = [
  "payoffAmount", "payoffSaving", "extraSaving", "upfrontCosts", "takafulTotal", "totalCostOfOwnership", "totalCostWithPayoff",
  "paymentToIncomePercent", "comparison",
];

// ---------------- Byte-level helpers ----------------

async function pdfHash(data: ReportData): Promise<string> {
  const pdf = await buildReport({ ...data, generatedAt: GENERATED });
  pdf.setCreationDate(GENERATED);
  pdf.setFileId("00000000000000000000000000000000");
  return createHash("sha256").update(pdf.output(), "latin1").digest("hex");
}
const csvTexts = (data: ReportData) => buildCsvFiles({ ...data, generatedAt: GENERATED }, "Islamic Mortgage");
async function xlsxHash(data: ReportData): Promise<string> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(GENERATED);
  try {
    const workbook = await buildWorkbook({ ...data, generatedAt: GENERATED });
    workbook.created = GENERATED;
    workbook.modified = GENERATED;
    const buffer = await workbook.xlsx.writeBuffer();
    return createHash("sha256").update(new Uint8Array(buffer as ArrayBuffer)).digest("hex");
  } finally {
    vi.useRealTimers();
  }
}
async function sameFiles(a: ReportData, b: ReportData) {
  expect(await pdfHash(a)).toBe(await pdfHash(b));
  expect(csvTexts(a)).toEqual(csvTexts(b));
  expect(await xlsxHash(a)).toBe(await xlsxHash(b));
}

// ---------------- Page helpers ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const setField = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });
const click = (name: string) => act(() => {
  fireEvent.click(page().getByRole("button", { name }));
});
function chooseFloating() {
  act(() => {
    fireEvent.click(within(page().getByRole("group", { name: "Rent basis" })).getByRole("button", { name: "Floating (KIBOR + margin)" }));
  });
  act(() => {
    setField(/^Starting KIBOR/, "3");
    setField(/^Margin over KIBOR/, "2");
    setField(/^KIBOR year 6 \(/, "5");
  });
}
function everyFeature() {
  chooseFloating();
  click("Early payoff");
  act(() => {
    setField(/^Early payoff month/, "120");
  });
  click("Extra payments");
  act(() => {
    setField(/^One-time extra payment/, "10000");
    setField(/^Month of one-time extra payment/, "12");
  });
  click("Costs");
  act(() => {
    setField(/^Takaful( \(as entered\))? per year/, "0.5");
    setField(/^Processing fee$/, "2400");
    setField(/^Registration and stamp duty$/, "9000");
    setField(/^Other upfront costs$/, "1500");
  });
  act(() => {
    setField(/^Monthly income \(optional\)$/, "6000");
  });
}
async function save(name: "Save comparison" | "Save to Dashboard"): Promise<VaultDeal> {
  const before = captured.savedDeals.length;
  await act(async () => {
    fireEvent.click(page().getByRole("button", { name }));
  });
  if (captured.savedDeals.length !== before + 1) throw new Error(`${name} did not save a deal`);
  return persisted(captured.savedDeals.at(-1)!);
}
const text = () => document.body.textContent ?? "";

async function openShared(deal: VaultDeal) {
  cleanup();
  state.signedIn = false;
  state.open = () => ({
    data: [{
      calculator_type: deal.calculator_type, title: deal.title, inputs: deal.inputs, results: deal.results,
      shared_at: "2026-12-05T10:00:00Z", expires_at: "2026-12-12T10:00:00Z",
    }],
    error: null,
  });
  render(
    <MemoryRouter initialEntries={[{ pathname: "/shared", hash: `#t=${"0123456789abcdef".repeat(4)}` }]}>
      <Routes>
        <Route path="/shared" element={<SharedLinkPage />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await page().findByRole("heading", { level: 1, name: deal.title })).toBeTruthy();
  await act(async () => undefined);
  return text();
}

// ---------------- An old deal ----------------

describe("an old deal (none of the new keys)", () => {
  const OLD_INPUTS = { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type: "Diminishing Musharakah" };
  const OLD_RESULTS = {
    monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500,
    amortizationSchedule: Array.from({ length: 14 }, (_, index) => ({ month: index + 1, payment: 1800, principal: 800, profit: 1000, balance: 240000 - 800 * (index + 1) })),
  };

  it("its PDF is byte-identical to the one taken before Phase 145C", async () => {
    const data = calculatorReportFor("Islamic Mortgage", OLD_INPUTS, OLD_RESULTS)!;
    expect(data.charts).toBeUndefined();
    expect(data.pdfOnlyTables).toBeUndefined();
    expect(await pdfHash(data)).toBe("9f3fabf1cd9afde70f3b2d5f9a6136ba37960c3666601f45db39675672541223");
  });

  it.each(["Murabaha", "Ijara", "Diminishing Musharakah"])("%s, saved with Save to Dashboard: only the old keys; the Vault files are byte-identical to the page's", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    const live = await clickExports();
    const deal = await save("Save to Dashboard");
    expect(Object.keys(deal.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", ...(type === "Ijara" ? ["rentOnRemaining"] : [])]);
    expect(Object.keys(deal.results)).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule"]);
    renderVault([deal]);
    expect(text()).not.toMatch(BAD_TEXT);
    const vault = await clickVaultExports(deal.title);
    await sameFiles(vault.pdf, live.pdf);
    await sameFiles(vault.csv.data, live.csv.data);
    await sameFiles(vault.xlsx.data, live.xlsx.data);
  });

  it("damaged new keys add nothing: the files stay byte-identical", async () => {
    const plain = calculatorReportFor("Islamic Mortgage", OLD_INPUTS, OLD_RESULTS)!;
    const damaged = calculatorReportFor(
      "Islamic Mortgage",
      { ...OLD_INPUTS, monthlyIncome: "6000", payoffMonth: "120", rentBasis: "fixed" },
      { ...OLD_RESULTS, comparison: [{ type: "Bond" }], paymentToIncomePercent: Number.NaN },
    )!;
    await sameFiles({ ...damaged, fileName: plain.fileName }, plain);
  });

  it("the share link shows an old deal; never a broken value", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const deal = await save("Save to Dashboard");
    const shared = await openShared({ ...deal, title: "Old mortgage deal" });
    for (const part of ["Diminishing Musharakah", "1,800.00", "450,500.00"]) expect(shared).toContain(part);
    expect(shared).not.toMatch(BAD_TEXT);
  });
});

// ---------------- A deal with every new key ----------------

describe("a deal with every new key at once (floating, payoff, extras, costs, income, comparison)", () => {
  async function everything() {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    everyFeature();
    click("Compare all");
  }

  it("Save comparison and Save to Dashboard: every new key in its place, the comparison only from Save comparison; whole cents", async () => {
    await everything();
    const dashboard = await save("Save to Dashboard");
    const deal = await save("Save comparison");
    expect(Object.keys(deal.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type",
      "rentBasis", "kiborByYear", "marginPercent", "payoffMonth", "extraOnce", "extraOnceMonth", "extraMode",
      "takafulPercent", "processingFee", "registrationFee", "otherUpfrontCosts", "monthlyIncome",
    ]);
    expect(Object.keys(deal.results)).toEqual([
      "monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule",
      "payoffAmount", "payoffSaving", "extraSaving", "upfrontCosts", "takafulTotal", "totalCostOfOwnership", "totalCostWithPayoff",
      "paymentToIncomePercent", "comparison",
    ]);
    const { comparison, ...rest } = deal.results;
    expect(JSON.stringify(rest)).toBe(JSON.stringify(dashboard.results));
    expect(JSON.stringify(deal.inputs)).toBe(JSON.stringify(dashboard.inputs));
    expect((comparison as Array<{ type: string }>).map((entry) => entry.type)).toEqual(["Murabaha", "Ijara", "Diminishing Musharakah"]);
    expect(JSON.stringify(deal.results)).not.toMatch(/\.\d{3,}|NaN|Infinity/);
    expect(deal.inputs.monthlyIncome).toBe(6000);
    expect(deal.inputs.payoffMonth).toBe(120);
    const vaultSave = persisted(await saveToVault());
    expect("comparison" in vaultSave.results).toBe(false);
  });

  it("the Vault: the card works; the PDF adds the floating table, the comparison, the charts and the yearly summary; CSV and Excel equal the page's", async () => {
    await everything();
    const live = await clickExports();
    const deal = await save("Save comparison");
    renderVault([deal]);
    expect(dealCard(deal.title).getByText("totalPaid")).toBeTruthy();
    expect(text()).not.toMatch(BAD_TEXT);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf.inputs).toEqual(live.pdf.inputs);
    expect(vault.pdf.results).toEqual(live.pdf.results);
    expect(vault.pdf.tables).toEqual(live.pdf.tables);
    expect(vault.pdf.pdfOnlyTables).toHaveLength(3);
    expect(vault.pdf.pdfOnlyTables![0]).toEqual(live.pdf.pdfOnlyTables![0]);
    expect(vault.pdf.pdfOnlyTables!.slice(1).map((table) => table.title)).toEqual(["All three finance types", "Yearly summary: Diminishing Musharakah"]);
    expect(vault.pdf.charts!.map((chart) => chart.afterTable)).toEqual([2, 2]);
    expect(vault.pdf.pdfOnlyTables![1].note).toContain(ADVICE);
    expect(live.pdf.charts).toBeUndefined();
    expect(csvTexts(vault.csv.data)).toEqual(csvTexts(live.csv.data));
    expect(await xlsxHash(vault.xlsx.data)).toBe(await xlsxHash(live.xlsx.data));
  });

  it("the share link: the deal shows with its rows; never a raw key or a broken value", async () => {
    await everything();
    const deal = await save("Save comparison");
    const shared = await openShared({ ...deal, title: "Mortgage with every feature" });
    for (const part of ["Total cost of ownership", "Payment as % of income", "Monthly income", "6,000.00", "Processing fee", "2,400.00"]) {
      expect(shared).toContain(part);
    }
    for (const raw of [...NEW_INPUT_KEYS, ...NEW_RESULT_KEYS, "yearlyFirstPayments"]) expect(shared).not.toContain(raw);
    expect(shared).not.toMatch(BAD_TEXT);
  });
});

// ---------------- The features together on the page ----------------

describe("143A to 145C together on the page", () => {
  it("every feature on: both views show their parts; the Download PDF report works; no broken value", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    everyFeature();
    for (const part of [".mortgage-floating-range", ".mortgage-income-card", ".mortgage-costs-section"]) {
      expect(document.querySelector(part)).not.toBeNull();
    }
    for (const words of ["Total cost of ownership", "Payment as % of income", ADVICE]) expect(text()).toContain(words);
    expect(text()).not.toMatch(BAD_TEXT);
    click("Compare all");
    const labels = [...document.querySelectorAll(".mortgage-compare-table tbody th")].map((th) => th.textContent);
    expect(labels.slice(-4)).toEqual(["Upfront costs", "Takaful over the term", "Total cost of ownership", "Payment as % of income"]);
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toContain("Early payoff and extra payments are not included here.");
    const before = captured.pdf.length;
    await act(async () => {
      fireEvent.click(page().getByRole("button", { name: "Download PDF report" }));
    });
    await vi.waitFor(() => expect(captured.pdf.length).toBe(before + 1));
    const report = captured.pdf.at(-1)!;
    expect(report.tables!.map((table) => table.rows.length).slice(0, 2)).toEqual([10, 12]);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("turning every feature off again saves exactly the old deal", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const fresh = await save("Save to Dashboard");
    everyFeature();
    act(() => {
      fireEvent.click(within(page().getByRole("group", { name: "Rent basis" })).getByRole("button", { name: /^Fixed/ }));
    });
    click("Early payoff");
    click("Extra payments");
    click("Costs");
    act(() => {
      setField(/^Monthly income \(optional\)$/, "");
    });
    click("Compare all");
    click("Single type");
    const again = await save("Save to Dashboard");
    expect(JSON.stringify(again.inputs)).toBe(JSON.stringify(fresh.inputs));
    expect(JSON.stringify(again.results)).toBe(JSON.stringify(fresh.results));
  });
});
