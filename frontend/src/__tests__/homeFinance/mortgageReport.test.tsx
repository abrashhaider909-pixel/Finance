import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { calculatorReportFor, islamicMortgageReport, mortgageComparisonReport } from "../../lib/calculatorReports";
import {
  CHART_MAX_POINTS,
  compareAllFor,
  compareCosts,
  comparisonSummary,
  homeFinanceScheduleFor,
  yearlyFirstPayments,
  yearlySummary,
  type CostInputs,
  type HomeFinanceRow,
  type HomeFinanceType,
} from "../../lib/homeFinance";
import type { ReportData, ReportLineChart, ReportBarChart } from "../../lib/pdfReport";
import { captured } from "../helpers/capture";
import { clickExports, runCalculator, saveToVault, spec, type Inputs } from "../helpers/calculators";
import { page } from "../helpers/page";
import { BAD_TEXT, readCsvExport, readPdf, readXlsx, excelDisplay } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 145C: the PDF comparison report of Compare all (Download PDF report), Save comparison, the
 * yearly summary and the two charts. Every expected value was checked outside the app (a separate
 * script) and against the app's own functions before these tests were written.
 */

const ADVICE = "For illustration only, not financial advice. Check all costs and terms with your bank.";
const EXAMPLE: CostInputs = { takafulPercent: 0.5, processingFee: 2400, registrationFee: 9000, otherUpfrontCosts: 1500 };
const TYPES: HomeFinanceType[] = ["Murabaha", "Ijara", "Diminishing Musharakah"];
const summaryOf = (rows: HomeFinanceRow[]) => yearlySummary(rows.map(({ unit, rent, balance }) => ({ unit, rent, balance })));
const yearRow = (rows: ReturnType<typeof yearlySummary>, year: number) => {
  const row = rows[year - 1];
  return [row.paid, row.unit, row.rent, row.balance];
};
const noLongDecimals = (value: unknown) => expect(JSON.stringify(value)).not.toMatch(/\.\d{3,}|NaN|null,"lowest":(?!true|false)/);

// ---------------- The maths ----------------

describe("yearlySummary (the checked values)", () => {
  it("Diminishing Musharakah, Equal, 25 years: year 1 and year 25", () => {
    const rows = summaryOf(homeFinanceScheduleFor(240000, 5, 25, "Diminishing Musharakah", "equal"));
    expect(rows).toHaveLength(25);
    expect(yearRow(rows, 1)).toEqual([21380, 9600, 11780, 230400]);
    expect(yearRow(rows, 25)).toEqual([9860, 9600, 260, 0]);
    expect(rows.map((row) => row.year)).toEqual(Array.from({ length: 25 }, (_, index) => index + 1));
  });

  it("Level, 25 years: year 1 and year 25 (each year added up, then taken to the cent)", () => {
    const rows = summaryOf(homeFinanceScheduleFor(240000, 5, 25, "Diminishing Musharakah", "level"));
    expect(yearRow(rows, 1)).toEqual([16836.24, 4948.63, 11887.61, 235051.37]);
    expect(yearRow(rows, 25)).toEqual([16833.86, 16386.73, 447.13, 0]);
  });

  it("Murabaha: every year 21,600.00 = 9,600.00 + 12,000.00", () => {
    const rows = summaryOf(homeFinanceScheduleFor(240000, 5, 25, "Murabaha", "equal"));
    expect(rows.every((row) => row.paid === 21600 && row.unit === 9600 && row.rent === 12000)).toBe(true);
    expect(rows.at(-1)!.balance).toBe(0);
  });

  it("1 year: one row, 246,500.00, balance 0", () => {
    const rows = summaryOf(homeFinanceScheduleFor(240000, 5, 1, "Diminishing Musharakah", "equal"));
    expect(rows).toHaveLength(1);
    expect(yearRow(rows, 1)).toEqual([246500, 240000, 6500, 0]);
  });

  it("40 years: year 1 and year 40", () => {
    const rows = summaryOf(homeFinanceScheduleFor(240000, 5, 40, "Diminishing Musharakah", "equal"));
    expect(rows).toHaveLength(40);
    expect(yearRow(rows, 1)).toEqual([17862.5, 6000, 11862.5, 234000]);
    expect(yearRow(rows, 40)).toEqual([6162.5, 6000, 162.5, 0]);
  });

  it("0% rate: 9,600.00 a year, no rent", () => {
    const rows = summaryOf(homeFinanceScheduleFor(240000, 0, 25, "Ijara", "equal"));
    expect(rows.every((row) => row.paid === 9600 && row.rent === 0)).toBe(true);
  });

  it("100% down: every figure 0, never NaN", () => {
    const rows = summaryOf(homeFinanceScheduleFor(0, 5, 25, "Diminishing Musharakah", "equal"));
    for (const row of rows) expect([row.paid, row.unit, row.rent, row.balance]).toEqual([0, 0, 0, 0]);
    expect(yearlySummary([])).toEqual([]);
  });

  it("a last, shorter year is kept; values that are not numbers count as 0", () => {
    const rows = yearlySummary([
      ...Array.from({ length: 12 }, () => ({ unit: 100.005, rent: 1, balance: 50 })),
      { unit: Number.NaN, rent: 2, balance: 0 },
    ]);
    expect(rows).toEqual([
      { year: 1, paid: 1212.06, unit: 1200.06, rent: 12, balance: 50 },
      { year: 2, paid: 2, unit: 0, rent: 2, balance: 0 },
    ]);
  });
});

describe("yearlyFirstPayments (the payment chart)", () => {
  it("months 1, 13, 25 ... to the cent", () => {
    const payments = homeFinanceScheduleFor(240000, 5, 25, "Diminishing Musharakah", "equal").map((row) => row.payment);
    const points = yearlyFirstPayments(payments);
    expect(points).toHaveLength(25);
    expect(points).toEqual(Array.from({ length: 25 }, (_, index) => 1800 - 40 * index));
    expect(points.at(-1)).toBe(840);
  });

  it("at most 40 points", () => {
    expect(CHART_MAX_POINTS).toBe(40);
    expect(yearlyFirstPayments(Array.from({ length: 41 * 12 }, () => 1.234))).toEqual(Array(40).fill(1.23));
    expect(yearlyFirstPayments([])).toEqual([]);
  });
});

describe("comparisonSummary (the checked values)", () => {
  const summary = (price: number, down: number, rate: number, years: number, method: "equal" | "level", costs: CostInputs | null = null, income: number | null = null) => {
    const entries = compareAllFor(price, down, rate, years, method);
    return comparisonSummary(entries, costs || income ? compareCosts(entries, price, down, costs, income) : []);
  };
  const key = (rows: ReturnType<typeof summary>) =>
    rows.map((row) => [row.type, row.first, row.last, row.totalRent, row.totalPaid, row.annualMonthlyPercent, row.trueEffectivePercent, row.lowest, row.yearlyFirstPayments.length]);

  it("defaults, Equal", () => {
    const rows = summary(300000, 20, 5, 25, "equal");
    expect(key(rows)).toEqual([
      ["Murabaha", 1800, 1800, 300000, 600000, 7.67, 7.94, false, 25],
      ["Ijara", 1800, 803.33, 150500, 450500, 5, 5.12, true, 25],
      ["Diminishing Musharakah", 1800, 803.33, 150500, 450500, 5, 5.12, true, 25],
    ]);
    expect(rows[0].yearlyFirstPayments).toEqual(Array(25).fill(1800));
    expect(rows[2].yearlyFirstPayments.at(-1)).toBe(840);
    for (const row of rows) expect(Object.keys(row)).toEqual(["type", "first", "last", "totalRent", "totalPaid", "annualMonthlyPercent", "trueEffectivePercent", "lowest", "yearlyFirstPayments"]);
    noLongDecimals(rows);
  });

  it("defaults, Level: Ijara and Diminishing Musharakah 1,403.02 to 1,400.64, total 480,903.62", () => {
    const rows = summary(300000, 20, 5, 25, "level");
    expect(rows.slice(1).map((row) => [row.first, row.last, row.totalPaid, row.totalRent])).toEqual([
      [1403.02, 1400.64, 480903.62, 180903.62],
      [1403.02, 1400.64, 480903.62, 180903.62],
    ]);
    noLongDecimals(rows);
  });

  it("1 year, 40 years, 0% and 100% down", () => {
    const one = summary(300000, 20, 5, 1, "equal");
    expect(one.map((row) => [row.totalPaid, row.annualMonthlyPercent, row.trueEffectivePercent, row.yearlyFirstPayments.length])).toEqual([
      [312000, 9.1, 9.49, 1], [306500, 5, 5.12, 1], [306500, 5, 5.12, 1],
    ]);
    const forty = summary(300000, 20, 5, 40, "equal");
    expect(forty.map((row) => [row.totalPaid, row.yearlyFirstPayments.length])).toEqual([[780000, 40], [540500, 40], [540500, 40]]);
    expect(forty[0].annualMonthlyPercent).toBe(7.05);
    expect(forty[0].trueEffectivePercent).toBe(7.28);
    const zero = summary(300000, 20, 0, 25, "equal");
    expect(zero.map((row) => [row.totalPaid, row.annualMonthlyPercent, row.trueEffectivePercent])).toEqual([[300000, 0, 0], [300000, 0, 0], [300000, 0, 0]]);
    const allDown = summary(300000, 100, 5, 25, "equal");
    expect(allDown.map((row) => [row.totalPaid, row.annualMonthlyPercent, row.trueEffectivePercent])).toEqual([[300000, null, null], [300000, null, null], [300000, null, null]]);
    for (const rows of [one, forty, zero, allDown]) noLongDecimals(rows);
  });

  it("costs and income 6,000: the cost and income keys, after the others", () => {
    const rows = summary(300000, 20, 5, 25, "equal", EXAMPLE, 6000);
    expect(rows.map((row) => [row.upfrontCosts, row.takafulTotal, row.totalCostOfOwnership, row.paymentToIncomePercent])).toEqual([
      [12900, 37500, 650400, 30], [12900, 37500, 500900, 30], [12900, 37500, 500900, 30],
    ]);
    expect(Object.keys(rows[0]).slice(-4)).toEqual(["upfrontCosts", "takafulTotal", "totalCostOfOwnership", "paymentToIncomePercent"]);
    const incomeOnly = summary(300000, 20, 5, 25, "equal", null, 4000);
    expect(incomeOnly.map((row) => [row.totalCostOfOwnership, row.paymentToIncomePercent])).toEqual([[undefined, 45], [undefined, 45], [undefined, 45]]);
    expect("upfrontCosts" in incomeOnly[0]).toBe(false);
  });
});

// ---------------- The report data ----------------

const BASE = { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25 };
const scheduleOf = (type: HomeFinanceType, years = 25) =>
  homeFinanceScheduleFor(240000, 5, years, type, "equal").map(({ month, payment, unit, rent, balance }) => ({ month, payment, principal: unit, profit: rent, balance }));
const DM_RESULTS = { monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500, amortizationSchedule: scheduleOf("Diminishing Musharakah") };
const DM_INPUTS = { ...BASE, type: "Diminishing Musharakah" };
const COMPARISON = comparisonSummary(compareAllFor(300000, 20, 5, 25, "equal"), []);
const WITH_COSTS = (() => {
  const entries = compareAllFor(300000, 20, 5, 25, "equal");
  return comparisonSummary(entries, compareCosts(entries, 300000, 20, EXAMPLE, 4000));
})();

const tableText = (data: ReportData, title: RegExp) => {
  const table = [...(data.tables ?? []), ...(data.pdfOnlyTables ?? [])].find((item) => title.test(item.title));
  if (!table) throw new Error(`no table ${title}`);
  return table.rows.map((row) => table.columns.map((column) => String(row[column.key])));
};

describe("the comparison in the report data", () => {
  it("a deal without the comparison key: exactly as before; no charts key", () => {
    const report = islamicMortgageReport(DM_INPUTS, DM_RESULTS);
    expect("charts" in report).toBe(false);
    expect("pdfOnlyTables" in report).toBe(false);
  });

  it("damaged comparison values add nothing", () => {
    const report = islamicMortgageReport(DM_INPUTS, DM_RESULTS);
    const bad = [
      [], "text", 5, null, [null], [{ ...COMPARISON[0], type: "Bond" }], [{ ...COMPARISON[0], totalPaid: "600000" }],
      [{ ...COMPARISON[0], first: Number.NaN }], [{ ...COMPARISON[0], yearlyFirstPayments: "1800" }],
      [{ ...COMPARISON[0], yearlyFirstPayments: [1800, null] }], [{ ...COMPARISON[0], yearlyFirstPayments: Array(41).fill(1) }],
      [...COMPARISON, COMPARISON[0]],
    ];
    for (const comparison of bad) {
      expect(calculatorReportFor("Islamic Mortgage", DM_INPUTS, { ...DM_RESULTS, comparison })).toEqual(report);
    }
  });

  it("with the comparison key: the same inputs, results and tables; the comparison table, the yearly summary and the charts in the PDF only", () => {
    const report = islamicMortgageReport(DM_INPUTS, DM_RESULTS);
    const saved = islamicMortgageReport(DM_INPUTS, { ...DM_RESULTS, comparison: COMPARISON });
    expect(saved.inputs).toEqual(report.inputs);
    expect(saved.results).toEqual(report.results);
    expect(saved.tables).toEqual(report.tables);
    expect(saved.pdfOnlyTables!.map((table) => table.title)).toEqual(["All three finance types", "Yearly summary: Diminishing Musharakah"]);
    expect(saved.charts!.map((chart) => [chart.kind, chart.title, chart.afterTable])).toEqual([["line", "Monthly payment by year", 1], ["bar", "Total paid", 1]]);
  });

  it("the comparison table: every value", () => {
    const saved = islamicMortgageReport(DM_INPUTS, { ...DM_RESULTS, comparison: COMPARISON });
    const table = saved.pdfOnlyTables![0];
    expect(table.columns.map((column) => column.label)).toEqual(["Finance type", "Murabaha", "Ijara", "Diminishing Musharakah"]);
    expect(tableText(saved, /^All three/)).toEqual([
      ["First monthly payment", "1,800.00", "1,800.00", "1,800.00"],
      ["Last monthly payment", "1,800.00", "803.33", "803.33"],
      ["Total profit or rent", "300,000.00", "150,500.00", "150,500.00"],
      ["Total paid", "600,000.00", "450,500.00 (lowest total cost)", "450,500.00 (lowest total cost)"],
      ["Annual rate (monthly compounding)", "7.67%", "5.00%", "5.00%"],
      ["True effective annual rate", "7.94%", "5.12%", "5.12%"],
    ]);
    expect(table.note).toBe(ADVICE);
  });

  it("with costs and income 4,000: the cost rows and the income row", () => {
    const saved = islamicMortgageReport(DM_INPUTS, { ...DM_RESULTS, comparison: WITH_COSTS });
    expect(tableText(saved, /^All three/).slice(6)).toEqual([
      ["Upfront costs", "12,900.00", "12,900.00", "12,900.00"],
      ["Takaful over the term", "37,500.00", "37,500.00 (as entered)", "37,500.00 (as entered)"],
      ["Total cost of ownership", "650,400.00", "500,900.00", "500,900.00"],
      ["Payment as % of income", "45.00% (above 40%)", "45.00% (above 40%)", "45.00% (above 40%)"],
    ]);
    expect(saved.pdfOnlyTables![0].note).toContain(ADVICE);
  });

  it("the notes follow the saved inputs: Level, floating rent, early payoff", () => {
    const saved = islamicMortgageReport(
      { ...DM_INPUTS, paymentMethod: "level", payoffMonth: 120 },
      { ...DM_RESULTS, comparison: COMPARISON },
    );
    expect(saved.pdfOnlyTables![0].note).toBe(
      "Ijara and Diminishing Musharakah use the Level monthly payment here. Murabaha is unchanged. Early payoff and extra payments are not included here. " + ADVICE,
    );
  });

  it("the yearly summary of the deal's own schedule", () => {
    const saved = islamicMortgageReport(DM_INPUTS, { ...DM_RESULTS, comparison: COMPARISON });
    const yearly = saved.pdfOnlyTables![1];
    expect(yearly.columns.map((column) => column.key)).toEqual(["year", "paid", "unit", "rent", "balance"]);
    expect(yearly.rows).toHaveLength(25);
    expect(yearly.rows[0]).toEqual({ year: 1, paid: 21380, unit: 9600, rent: 11780, balance: 230400 });
    expect(yearly.rows[24]).toEqual({ year: 25, paid: 9860, unit: 9600, rent: 260, balance: 0 });
  });

  it("the two charts: the first payment of each year (Ijara dashed) and the total paid (lowest highlighted)", () => {
    const saved = islamicMortgageReport(DM_INPUTS, { ...DM_RESULTS, comparison: COMPARISON });
    const [line, bar] = saved.charts! as [ReportLineChart, ReportBarChart];
    expect(line.series.map((series) => [series.label, series.values.length, series.dashed ?? false])).toEqual([
      ["Murabaha", 25, false], ["Ijara", 25, true], ["Diminishing Musharakah", 25, false],
    ]);
    expect(line.series[2].values.at(-1)).toBe(840);
    expect([line.startLabel, line.endLabel]).toEqual(["Year 1", "Year 25"]);
    expect(bar.bars).toEqual([
      { label: "Murabaha", value: 600000, highlight: false },
      { label: "Ijara", value: 450500, highlight: true },
      { label: "Diminishing Musharakah", value: 450500, highlight: true },
    ]);
  });

  it("CSV and Excel get no comparison rows", () => {
    const report = islamicMortgageReport(DM_INPUTS, DM_RESULTS);
    const saved = islamicMortgageReport(DM_INPUTS, { ...DM_RESULTS, comparison: WITH_COSTS });
    expect(readCsvExport(saved, "Islamic Mortgage").map(({ raw }) => raw)).toEqual(readCsvExport(report, "Islamic Mortgage").map(({ raw }) => raw));
  });
});

describe("the Download PDF report data (mortgageComparisonReport)", () => {
  const report = mortgageComparisonReport(DM_INPUTS, { ...DM_RESULTS, comparison: COMPARISON });

  it("the inputs, the comparison table, the first 12 months and the yearly summary, then the charts after the comparison table", () => {
    expect(report.title).toBe("Islamic Mortgage Comparison Report");
    expect(report.subtitle).toContain("Selected finance type: Diminishing Musharakah.");
    expect(report.inputs).toEqual(islamicMortgageReport(DM_INPUTS, DM_RESULTS).inputs);
    expect(report.tables!.map((table) => [table.title, table.rows.length])).toEqual([
      ["All three finance types", 6],
      ["Diminishing Musharakah payment schedule: first 12 months", 12],
      ["Yearly summary: Diminishing Musharakah", 25],
    ]);
    expect(report.tables![1].rows.map((row) => row.month)).toEqual(Array.from({ length: 12 }, (_, index) => index + 1));
    expect(report.pdfOnlyTables).toBeUndefined();
    expect(report.charts!.map((chart) => [chart.title, chart.afterTable])).toEqual([["Monthly payment by year", 0], ["Total paid", 0]]);
    expect(report.fileName).toMatch(/-islamic-mortgage-comparison/);
  });

  it("the PDF prints every part, the advice line and no broken value", async () => {
    const pdf = (await readPdf(report)).pages.join(" ").replace(/\s+/g, " ");
    for (const part of [
      "Islamic Mortgage Comparison Report", "All three finance types", "450,500.00 (lowest total cost)", "7.94%",
      "Monthly payment by year", "The first monthly payment of each year.", "Year 1", "Year 25", "Total paid", "600,000.00",
      "first 12 months", "Yearly summary: Diminishing Musharakah", "Balance at year end", "21,380.00", "230,400.00", ADVICE,
    ]) expect(pdf).toContain(part);
    expect(pdf).not.toMatch(BAD_TEXT);
  });

  it("40 years, 1 year and 100% down print without a broken value", async () => {
    const cases: Array<[number, number]> = [[40, 20], [1, 20], [25, 100]];
    for (const [years, down] of cases) {
      const financed = 300000 * (1 - down / 100);
      const comparison = comparisonSummary(compareAllFor(300000, down, 5, years, "equal"), []);
      const schedule = homeFinanceScheduleFor(financed, 5, years, "Ijara", "equal")
        .map(({ month, payment, unit, rent, balance }) => ({ month, payment, principal: unit, profit: rent, balance }));
      const data = mortgageComparisonReport({ ...BASE, downPaymentPercent: down, tenureYears: years, type: "Ijara" }, { monthlyPayment: 0, totalProfit: 0, totalPaid: 0, amortizationSchedule: schedule, comparison });
      expect(data.tables![2].rows).toHaveLength(financed > 0 ? years : Math.ceil(schedule.length / 12));
      const pdf = (await readPdf(data)).pages.join(" ");
      expect(pdf).not.toMatch(BAD_TEXT);
      expect(pdf).toContain(ADVICE.slice(0, 30));
    }
  });
});

// ---------------- On the page ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const setField = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });
const showCompare = () => act(() => {
  fireEvent.click(page().getByRole("button", { name: "Compare all" }));
});
const showSingle = () => act(() => {
  fireEvent.click(page().getByRole("button", { name: "Single type" }));
});
function useCosts() {
  act(() => {
    fireEvent.click(page().getByRole("button", { name: "Costs" }));
  });
  act(() => {
    setField(/^Takaful( \(as entered\))? per year/, "0.5");
    setField(/^Processing fee$/, "2400");
    setField(/^Registration and stamp duty$/, "9000");
    setField(/^Other upfront costs$/, "1500");
  });
}
const downloadButton = () => page().queryByRole("button", { name: "Download PDF report" }) as HTMLButtonElement | null;
const saveComparisonButton = () => page().queryByRole("button", { name: "Save comparison" }) as HTMLButtonElement | null;

async function download(): Promise<ReportData> {
  const before = captured.pdf.length;
  await act(async () => {
    fireEvent.click(downloadButton()!);
  });
  await waitFor(() => {
    if (captured.pdf.length <= before) throw new Error("report not captured");
  });
  return captured.pdf.at(-1)!;
}
async function saveWith(name: "Save comparison" | "Save to Dashboard") {
  const before = captured.savedDeals.length;
  await act(async () => {
    fireEvent.click(page().getByRole("button", { name }));
  });
  if (captured.savedDeals.length !== before + 1) throw new Error(`${name} did not save a deal`);
  return persisted(captured.savedDeals.at(-1)!);
}

describe("the buttons", () => {
  it("only in the Compare all view; type=button, never class go", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    expect(downloadButton()).toBeNull();
    expect(saveComparisonButton()).toBeNull();
    showCompare();
    for (const button of [downloadButton()!, saveComparisonButton()!]) {
      expect(button.getAttribute("type")).toBe("button");
      expect(button.classList.contains("go")).toBe(false);
      expect(button.disabled).toBe(false);
    }
    expect(document.querySelector(".mortgage-report-note")!.textContent).toContain("Save comparison saves this deal together with the comparison.");
    showSingle();
    expect(downloadButton()).toBeNull();
    expect(page().getAllByRole("button", { name: "Save to Dashboard" })).toHaveLength(1);
  });

  it("Download PDF report hands the comparison report to the PDF builder", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    showCompare();
    const data = await download();
    expect(data.title).toBe("Islamic Mortgage Comparison Report");
    expect(tableText(data, /^All three/)[3]).toEqual(["Total paid", "600,000.00", "450,500.00 (lowest total cost)", "450,500.00 (lowest total cost)"]);
    expect(data.tables![1].rows).toHaveLength(12);
    expect(data.tables![2].rows[0]).toEqual({ year: 1, paid: 21380, unit: 9600, rent: 11780, balance: 230400 });
    expect(data.charts).toHaveLength(2);
    expect(captured.csv.length + captured.xlsx.length).toBe(0);
  });

  it("Level with costs and income: the report has the cost and income rows and the Level line", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    act(() => {
      fireEvent.click(within(page().getByRole("group", { name: "Payment method" })).getByRole("button", { name: "Level monthly payment" }));
    });
    useCosts();
    act(() => {
      setField(/^Monthly income \(optional\)$/, "6000");
    });
    showCompare();
    const data = await download();
    const rows = tableText(data, /^All three/);
    expect(rows[1]).toEqual(["Last monthly payment", "1,800.00", "1,400.64", "1,400.64"]);
    expect(rows.slice(-2)).toEqual([
      ["Total cost of ownership", "650,400.00", "531,303.62", "531,303.62"],
      ["Payment as % of income", "30.00%", "23.38%", "23.38%"],
    ]);
    expect(data.tables![0].note).toContain("use the Level monthly payment here");
    expect(data.tables![2].rows[0]).toEqual({ year: 1, paid: 16836.24, unit: 4948.63, rent: 11887.61, balance: 235051.37 });
  });
});

describe("Save comparison", () => {
  it.each(["Murabaha", "Ijara", "Diminishing Musharakah"])("%s: the same deal as Save to Dashboard plus comparison, last", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    showCompare();
    const normal = await saveWith("Save to Dashboard");
    const deal = await saveWith("Save comparison");
    expect(deal.calculator_type).toBe("Islamic Mortgage");
    expect(JSON.stringify(deal.inputs)).toBe(JSON.stringify(normal.inputs));
    expect(Object.keys(deal.results)).toEqual([...Object.keys(normal.results), "comparison"]);
    const { comparison, ...rest } = deal.results;
    expect(JSON.stringify(rest)).toBe(JSON.stringify(normal.results));
    expect((comparison as Array<{ type: string }>).map((entry) => entry.type)).toEqual(TYPES);
    expect(comparison).toEqual(COMPARISON);
    expect(document.querySelector(".mortgage-report-message")!.textContent).toBe("Comparison saved.");
    expect(document.querySelector(".mortgage-report-error")).toBeNull();
  });

  it("with costs and income: comparison after the 145A and 145B keys, whole cents", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    useCosts();
    act(() => {
      setField(/^Monthly income \(optional\)$/, "4000");
    });
    showCompare();
    const deal = await saveWith("Save comparison");
    expect(Object.keys(deal.results)).toEqual([
      "monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "upfrontCosts", "takafulTotal", "totalCostOfOwnership", "paymentToIncomePercent", "comparison",
    ]);
    expect(deal.results.comparison).toEqual(WITH_COSTS);
    noLongDecimals(deal.results.comparison);
  });

  it("the comparison key is saved only by Save comparison: Save to Dashboard and Save to Vault never have it", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const single = persisted(await saveToVault());
    showCompare();
    const vault = persisted(await saveToVault());
    const dashboard = await saveWith("Save to Dashboard");
    expect(JSON.stringify(vault)).toBe(JSON.stringify({ ...single, id: vault.id }));
    for (const deal of [vault, dashboard]) {
      expect("comparison" in deal.results).toBe(false);
      expect(JSON.stringify(deal)).not.toMatch(/compar|yearlyFirst/i);
    }
  });

  it("the exports in Compare all are unchanged by the new buttons", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    const single = await clickExports();
    showCompare();
    await download();
    const compare = await clickExports();
    expect(compare.pdf).toEqual(single.pdf);
    expect(compare.csv.data).toEqual(single.csv.data);
    expect(compare.xlsx.data).toEqual(single.xlsx.data);
    expect(compare.pdf.charts).toBeUndefined();
  });
});

// ---------------- The Vault ----------------

describe("the Vault", () => {
  it("a comparison deal: the card shows the plain figures only (never the comparison); the PDF adds the comparison, the charts and the yearly summary; CSV and Excel unchanged", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    showCompare();
    const live = await clickExports();
    const deal = await saveWith("Save comparison");
    renderVault([deal]);
    const shown = [...dealCard(deal.title).getByText("totalPaid").closest("dl")!.querySelectorAll("dt")].map((dt) => dt.textContent);
    expect(shown).toEqual(["monthlyPayment", "totalProfit", "totalPaid"]);
    expect(document.body.textContent).not.toMatch(BAD_TEXT);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf.inputs).toEqual(live.pdf.inputs);
    expect(vault.pdf.results).toEqual(live.pdf.results);
    expect(vault.pdf.tables).toEqual(live.pdf.tables);
    expect(vault.pdf.pdfOnlyTables!.map((table) => table.title)).toEqual(["All three finance types", "Yearly summary: Diminishing Musharakah"]);
    expect(vault.pdf.charts).toHaveLength(2);
    expect(vault.csv.data.tables).toEqual(live.csv.data.tables);
    expect(readCsvExport(vault.csv.data, vault.csv.calculator).map(({ raw }) => raw)).toEqual(readCsvExport(live.csv.data, live.csv.calculator).map(({ raw }) => raw));
    const cells = async (data: ReportData) => {
      const out: string[] = [];
      (await readXlsx(data)).eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => out.push(excelDisplay(cell)))));
      return out.filter((cell) => !/^\d{4}-\d{2}-\d{2}|Generated/.test(cell));
    };
    expect(await cells(vault.xlsx.data)).toEqual(await cells(live.xlsx.data));
    const pdf = (await readPdf(vault.pdf)).pages.join(" ").replace(/\s+/g, " ");
    for (const part of ["All three finance types", "Monthly payment by year", "Total paid", "Yearly summary: Diminishing Musharakah", ADVICE]) expect(pdf).toContain(part);
    expect(pdf).not.toMatch(BAD_TEXT);
  });

  it("a deal saved without the comparison: the Vault PDF, CSV and Excel equal the live exports", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    showCompare();
    const live = await clickExports();
    const deal = await saveWith("Save to Dashboard");
    renderVault([deal]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
  });
});
