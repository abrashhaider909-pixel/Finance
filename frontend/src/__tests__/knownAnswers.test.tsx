import { describe, expect, it } from "vitest";
import { formatValue, type ReportData } from "../lib/pdfReport";
import { chooseBondKind, clickExports, runCalculator, screenMetric, screenTableRows, spec, type Inputs } from "./helpers/calculators";

/**
 * Hand-checked answers (Phase 106 brief). Each case renders the real calculator,
 * enters the inputs (clicking Calculate where needed), reads the screen, then checks the
 * same numbers in the report data the export buttons hand to the PDF/CSV/Excel builders.
 * If one of these fails, the code and the hand-checked number disagree: report it,
 * do not edit either side to make it pass.
 */

type KnownCase = {
  calculator: string;
  inputs: Inputs;
  before?: () => void;
  /** Screen caption -> exact text shown. */
  screen: [string, string][];
  /** Report Key-results label -> exact text the PDF prints for it. */
  report: [string, string][];
  extra?: (data: ReportData) => void;
};

function reportText(data: ReportData, label: string): string {
  const field = data.results.find((f) => f.label === label);
  if (!field) throw new Error(`Report field "${label}" missing`);
  const text = formatValue(field.value, field.format, field.decimals);
  return text === "-" || !field.suffix ? text : `${text}${field.suffix}`;
}

const lastRow = (data: ReportData) => data.tables![0].rows.at(-1)!;

const CASES: KnownCase[] = [
  {
    calculator: "Bond & Sukuk",
    inputs: { face: "1000", coupon: "6", yield: "5", years: "10", freq: "2" },
    before: () => chooseBondKind("Bond"),
    screen: [
      ["price", "1,077.95"],
      ["Macaulay duration", "7.7618 y"],
      ["Modified duration", "7.5725"],
      ["Convexity", "70.6495"],
      ["DV01", "0.8163"],
      ["PV of coupons", "467.67"],
      ["PV of face", "610.27"],
    ],
    report: [
      ["Price", "1,077.95"],
      ["Macaulay duration", "7.7618 yrs"],
      ["Modified duration", "7.5725"],
      ["Convexity", "70.6495"],
      ["DV01", "0.8163"],
      ["PV of coupons", "467.67"],
      ["PV of face", "610.27"],
    ],
  },
  {
    calculator: "Murabaha",
    inputs: { assetCost: "10000", profitRate: "8", tenureMonths: "24", downPayment: "1000" },
    screen: [
      ["Total payable", "11,600.00"],
      ["Monthly installment", "441.67"],
      ["Profit amount", "1,600.00"],
      ["Profit as % of asset cost", "16.00%"],
    ],
    report: [
      ["Total payable (cost + profit, incl. down payment)", "11,600.00"],
      ["Monthly installment", "441.67"],
      ["Profit amount", "1,600.00"],
      ["Profit as % of asset cost", "16.00%"],
    ],
  },
  {
    calculator: "Islamic Mortgage",
    inputs: { price: "300000", down: "20", rate: "5", years: "25", type: "Diminishing Musharakah" },
    screen: [
      ["First monthly payment", "1,800.00"],
      ["Total rent", "150,500.00"],
      ["Total paid", "450,500.00"],
    ],
    report: [
      ["First monthly payment", "1,800.00"],
      ["Total rent", "150,500.00"],
      ["Total paid (incl. down payment)", "450,500.00"],
    ],
    extra: (data) => {
      expect(document.body.textContent).toContain("300 monthly payments");
      expect(screenTableRows().at(-1)![4]).toBe("0.00");
      expect(data.tables![0].rows).toHaveLength(300);
      expect(lastRow(data).balance).toBe(0);
    },
  },
  {
    calculator: "Ijara",
    inputs: { price: "300000", down: "20", rate: "5", years: "25", residual: "0" },
    screen: [
      ["Monthly Ijara payment", "1,800.00"],
      ["Total rent", "300,000.00"],
      ["Total paid", "600,000.00"],
      ["Financed amount", "240,000.00"],
    ],
    report: [
      ["Monthly Ijara payment (rent + equity)", "1,800.00"],
      ["Total rent", "300,000.00"],
      ["Total paid (incl. down payment)", "600,000.00"],
      ["Financed amount", "240,000.00"],
    ],
    extra: (data) => {
      expect(document.body.textContent).toContain("25 years · 300 months");
      expect(screenTableRows().at(-1)![6]).toBe("0.00");
      expect(data.tables![0].rows).toHaveLength(300);
      expect(lastRow(data).remainingFinanced).toBe(0);
    },
  },
  {
    calculator: "Mudaraba",
    inputs: { capital: "100000", profit: "20000", share: "60" },
    screen: [
      ["Investor profit", "12,000.00"],
      ["Entrepreneur profit", "8,000.00"],
    ],
    report: [
      ["Investor profit", "12,000.00"],
      ["Entrepreneur profit", "8,000.00"],
    ],
  },
  {
    calculator: "Musharaka",
    inputs: { cost: "4000000", bank: "80", customer: "20", profit: "10", bankShare: "60", customerShare: "40", years: "20" },
    screen: [
      ["Bank investment", "3,200,000.00"],
      ["Customer investment", "800,000.00"],
      ["Expected annual profit (total)", "400,000.00"],
      ["Bank's annual profit", "240,000.00"],
      ["Customer's annual profit", "160,000.00"],
      ["Monthly equity buyout", "13,333.33"],
      ["Bank ROE p.a.", "7.50%"],
      ["Customer ROE p.a.", "20.00%"],
    ],
    report: [
      ["Bank investment", "3,200,000.00"],
      ["Customer investment", "800,000.00"],
      ["Expected annual profit (total)", "400,000.00"],
      ["Bank's annual profit", "240,000.00"],
      ["Customer's annual profit", "160,000.00"],
      ["Monthly equity buyout", "13,333.33"],
      ["Bank ROE p.a.", "7.50%"],
      ["Customer ROE p.a.", "20.00%"],
    ],
    extra: (data) => {
      const year20 = screenTableRows().at(-1)!;
      expect(year20[0]).toBe("20");
      expect(year20[3]).toBe("0.00%");
      expect(year20[4]).toBe("100.00%");
      const row = lastRow(data);
      expect(row.year).toBe(20);
      expect(formatValue(row.bankOwnership, "percent")).toBe("0.00%");
      expect(formatValue(row.customerOwnership, "percent")).toBe("100.00%");
    },
  },
  {
    calculator: "Takaful",
    inputs: { age: "35", coverage: "100000", term: "20", model: "Wakalah", tabarru: "70" },
    screen: [
      ["Monthly contribution", "37.50"],
      ["Total contributions", "9,000.00"],
      ["Tabarru pool", "6,300.00"],
      ["Illustrative surplus to participants", "630.00"],
    ],
    report: [
      ["Monthly contribution", "37.50"],
      ["Total contributions", "9,000.00"],
      ["Tabarru pool", "6,300.00"],
      ["Illustrative surplus to participants", "630.00"],
      // Not shown on screen; report only.
      ["Assumed annual contribution rate (% of coverage)", "0.45%"],
    ],
  },
  {
    calculator: "Zakat",
    inputs: { goldPrice: "100", gold: "1242", silver: "1312", cash: "1332", inventory: "312132", receivables: "0", debts: "0" },
    screen: [
      ["Nisab threshold", "8,500.00"],
      ["Total zakatable wealth", "316,018.00"],
      ["Wealth meets nisab?", "Yes"],
      ["Zakat payable", "7,900.45"],
    ],
    report: [
      ["Nisab threshold (85 g gold)", "8,500.00"],
      ["Total zakatable wealth (assets less debts you owe)", "316,018.00"],
      ["Wealth meets nisab?", "Yes"],
      ["Zakat payable (2.5% when eligible)", "7,900.45"],
    ],
  },
];

describe("Known answers (hand-checked)", () => {
  it.each(CASES)("$calculator", async (known) => {
    // Clicks Calculate / Price where results need it (Bond, Mudaraba); elsewhere results are live.
    await runCalculator(spec(known.calculator), known.inputs, { before: known.before });
    for (const [label, expected] of known.screen) {
      expect(screenMetric(label), `${known.calculator} screen: ${label}`).toBe(expected);
    }
    const { pdf: data } = await clickExports();
    for (const [label, expected] of known.report) {
      expect(reportText(data, label), `${known.calculator} report: ${label}`).toBe(expected);
    }
    known.extra?.(data);
  });
});
