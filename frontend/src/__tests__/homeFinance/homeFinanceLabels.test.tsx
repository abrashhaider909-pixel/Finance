import { cleanup } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { calculatorReportFor } from "../../lib/calculatorReports";
import type { ReportData } from "../../lib/pdfReport";
import { clickExports, runCalculator, saveToVault, screenMetric, spec, type Inputs } from "../helpers/calculators";
import { renderAll, type Rendered } from "../helpers/check";
import { excelDisplay } from "../helpers/readers";
import { persisted } from "../helpers/vault";

/**
 * Phase 141B: wording and display only. New cards and lines on screen (never saved or exported),
 * column headings and a short note for each finance type, the neutral Ijara sentence, and the
 * Ijara chart scale. No number changes.
 */

const IJARA_DEFAULTS: Inputs = { price: "300000", down: "20", rate: "5", years: "25", residual: "0" };
const mortgage = (type: string): Inputs => ({ price: "300000", down: "20", rate: "5", years: "25", type });

const SCREEN_ONLY = [
  "Last monthly payment",
  "in monthly payments",
  "down payment +",
  "the unit purchase",
  "a fixed profit amount is agreed",
  "same idea as a partnership",
  "In this illustration the bank charges rent",
];

const IJARA_NOTE =
  "Ijara: each month you pay a little to own more of the home (the unit purchase), plus rent on the bank's remaining share, the part it still owns. The rent falls as you own more.";
const DM_NOTE =
  "Diminishing Musharakah: the same idea as a partnership. You and the bank own the home together; each month you buy a little more of the bank's share and pay rent on the bank's remaining share, which shrinks each month.";
const MURABAHA_NOTE =
  "Murabaha: a fixed profit amount is agreed at the start and split across equal monthly payments, so every payment is the same.";
const ILLUSTRATION =
  "In this illustration the bank charges rent on the share of the property it still owns, so the payment falls as you buy more of the home. This is an educational illustration, not a financing offer.";

const text = () => document.body.textContent ?? "";
const headers = () => [...document.querySelectorAll("table.cashflow-table thead th")].map((th) => th.textContent!.trim());
const split = () => document.querySelector(".home-finance-split")?.textContent?.trim();

async function exportsOf(): Promise<{ data: ReportData; out: Rendered }> {
  const exported = await clickExports();
  return { data: exported.pdf, out: await renderAll(exported.pdf, exported.csv.data, exported.csv.calculator, exported.xlsx.data) };
}

/** None of the screen-only words reach the PDF, CSV or Excel. */
function expectNotExported({ data, out }: { data: ReportData; out: Rendered }) {
  const excel: string[] = [];
  out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
  const everything = [
    JSON.stringify(data),
    out.pdf.pages.join(" ").replace(/\s+/g, " "),
    out.csv.map(({ raw }) => raw).join("\n"),
    excel.join("\n"),
  ];
  for (const words of SCREEN_ONLY) {
    for (const place of everything) expect(place).not.toContain(words);
  }
}

describe("the Ijara page", () => {
  it("defaults: First monthly payment 1,800.00, Last monthly payment 803.33, and 390,500.00 + 60,000.00 under Total paid", async () => {
    await runCalculator(spec("Ijara"), IJARA_DEFAULTS);
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Last monthly payment")).toBe("803.33");
    expect(screenMetric("Total rent")).toBe("150,500.00");
    expect(screenMetric("Total paid")).toBe("450,500.00");
    expect(split()).toBe("390,500.00 in monthly payments + 60,000.00 down payment");
    expect(text()).not.toContain("Monthly Ijara payment");
  });

  it("15 years: last 1,338.89, and 330,500.00 + 60,000.00 = 390,500.00", async () => {
    await runCalculator(spec("Ijara"), { ...IJARA_DEFAULTS, years: "15" });
    expect(screenMetric("Last monthly payment")).toBe("1,338.89");
    expect(screenMetric("Total paid")).toBe("390,500.00");
    expect(split()).toBe("330,500.00 in monthly payments + 60,000.00 down payment");
  });

  it("columns Unit purchase and Rent, the Ijara note and the neutral sentence; the old sentence is gone", async () => {
    await runCalculator(spec("Ijara"), IJARA_DEFAULTS);
    expect(headers()).toEqual([
      "Year", "Month", "Monthly payment", "Rent", "Unit purchase", "Cumulative equity", "Remaining financed",
    ]);
    expect(text()).toContain(IJARA_NOTE);
    expect(text()).toContain(ILLUSTRATION);
    expect(text()).not.toMatch(/AAOIFI/i);
    expect(text()).not.toContain("no interest");
    expect(text()).not.toContain("Equity built");
  });

  it("the chart starts at 0 at the bottom left and its top is the last month's total", async () => {
    await runCalculator(spec("Ijara"), IJARA_DEFAULTS);
    const [equity, rent] = [...document.querySelectorAll(".ijara-area-chart path")].map((path) => path.getAttribute("d")!);
    expect(equity.startsWith("M 0,190 L 0,190 ")).toBe(true);
    // The stacked total reaches the top line (y = 22) at the right edge (x = 720).
    expect(rent.startsWith("M 0,190 L ")).toBe(true);
    expect(rent).toContain(" L 720,22 L ");
    expect(text()).toContain("Start");
  });

  it("the exports keep the same results and do not contain the screen-only items", async () => {
    await runCalculator(spec("Ijara"), IJARA_DEFAULTS);
    const exported = await exportsOf();
    expect(exported.data.results.map(({ label }) => label)).toEqual([
      "First monthly payment (rent + equity)",
      "Total paid (incl. down payment)",
      "Total rent",
      "Down payment amount",
      "Financed amount",
      "Residual value (informational, not in total paid)",
    ]);
    expect(exported.data.tables![0].columns.map(({ label }) => label)).toEqual(headers());
    expectNotExported(exported);
  });

  it("a saved deal keeps the same inputs and result keys", async () => {
    await runCalculator(spec("Ijara"), IJARA_DEFAULTS, { submit: true });
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "ijaraRate", "leaseTermYears", "residualValuePercent", "rentOnRemaining",
    ]);
    expect(Object.keys(deal.results)).toEqual([
      "monthlyPayment", "totalPaid", "totalRent", "totalProfit", "yield", "downAmount", "financed", "residualValue", "amortizationSchedule",
    ]);
    expect(Object.keys((deal.results.amortizationSchedule as Record<string, unknown>[])[0])).toEqual([
      "month", "year", "monthlyPayment", "rent", "equity", "cumulativeEquity", "remainingFinanced", "cumulativeRent",
    ]);
  });
});

describe("the Islamic Mortgage page, one case per type", () => {
  it.each([
    ["Ijara", "803.33", "Total rent", "150,500.00", "390,500.00", ["Unit purchase", "Rent"], IJARA_NOTE],
    ["Diminishing Musharakah", "803.33", "Total rent", "150,500.00", "390,500.00", ["Unit purchase", "Rent on bank's share"], DM_NOTE],
    ["Murabaha", "1,800.00", "Total profit", "300,000.00", "540,000.00", ["Cost portion", "Profit portion"], MURABAHA_NOTE],
  ])("%s: last %s, %s %s, %s + 60,000.00; its headings and note; nothing new in the exports", async (type, last, totalLabel, total, monthly, columns, note) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Last monthly payment")).toBe(last);
    expect(screenMetric(totalLabel)).toBe(total);
    expect(split()).toBe(`${monthly} in monthly payments + 60,000.00 down payment`);
    expect(headers()).toEqual(["Month", "Payment", ...columns, "Balance"]);
    expect(text()).toContain(note);
    for (const other of [IJARA_NOTE, DM_NOTE, MURABAHA_NOTE].filter((n) => n !== note)) expect(text()).not.toContain(other);
    expect(text()).toContain("Illustrative estimate, not a bank quote.");

    const exported = await exportsOf();
    expect(exported.data.results.map(({ label }) => label)).toEqual(["First monthly payment", totalLabel, "Total paid (incl. down payment)"]);
    expect(exported.data.tables![0].columns.map(({ label }) => label)).toEqual(["Month", "Payment", ...columns, "Balance"]);
    expectNotExported(exported);
  });

  it("the saved inputs and results are as before (no new keys)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"), { submit: true });
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type"]);
    expect(Object.keys(deal.results)).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"]);
    cleanup();
  });

  it("an old deal without a type keeps the general headings", () => {
    const data = calculatorReportFor("Islamic Mortgage", { propertyPrice: 300000 }, {})!;
    expect(data.tables![0].columns.map(({ label }) => label)).toEqual(["Month", "Payment", "Principal / Equity", "Profit / Rent", "Balance"]);
  });
});
