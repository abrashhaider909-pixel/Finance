import { cleanup } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { OLD_IJARA_METHOD_NOTE } from "../../lib/glossary";
import { homeFinanceSchedule, totalRent, type HomeFinanceType } from "../../lib/homeFinance";
import type { ReportData } from "../../lib/pdfReport";
import { clickExports, runCalculator, saveToVault, screenMetric, screenTableRows, spec, type Inputs } from "../helpers/calculators";
import { pdfValueAfterLabel, renderAll, type Rendered } from "../helpers/check";
import { BAD_TEXT, csvSummaryValue, excelDisplay, xlsxSummaryCell } from "../helpers/readers";
import { clickVaultExports, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 141A: one shared home finance schedule (lib/homeFinance.ts). Ijara now charges rent on
 * the bank's remaining share, like Diminishing Musharakah. Murabaha and Diminishing Musharakah
 * give exactly the numbers they gave before. Old Ijara deals export as saved, with a note.
 * Every expected number was checked by hand with exact fractions outside the app.
 */

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const m = (value: number) => money.format(value);

/** The mortgage page's maths before Phase 141A, for Murabaha and Diminishing Musharakah (unchanged). */
function before141A(principal: number, rate: number, years: number, type: "Murabaha" | "Diminishing Musharakah") {
  const months = years * 12;
  const principalPerMonth = principal / months;
  let balance = principal;
  return Array.from({ length: months }, (_, index) => {
    const profit = type === "Murabaha" ? principal * rate / 100 * years / months : balance * rate / 100 / 12;
    const paidPrincipal = Math.min(principalPerMonth, balance);
    balance = Math.max(0, balance - paidPrincipal);
    return { month: index + 1, payment: paidPrincipal + profit, unit: paidPrincipal, rent: profit, balance };
  });
}

/** Financed amount, schedule and totals (total paid includes the down payment). */
function deal(price: number, downPercent: number, rate: number, years: number, type: HomeFinanceType) {
  const financed = price * (1 - downPercent / 100);
  const rows = homeFinanceSchedule(financed, rate, years, type);
  const rent = totalRent(rows);
  return { financed, rows, rent, paid: price * downPercent / 100 + financed + rent };
}

describe("the shared schedule, default inputs (300,000, 20% down, 5%, 25 years)", () => {
  it("Diminishing Musharakah: 1,800.00, 1,796.67 ... 803.33; rent 150,500.00; paid 450,500.00; balance 0.00", () => {
    const { financed, rows, rent, paid } = deal(300000, 20, 5, 25, "Diminishing Musharakah");
    expect(financed).toBe(240000);
    expect(rows).toHaveLength(300);
    expect([m(rows[0].payment), m(rows[0].unit), m(rows[0].rent)]).toEqual(["1,800.00", "800.00", "1,000.00"]);
    expect([m(rows[1].payment), m(rows[1].rent)]).toEqual(["1,796.67", "996.67"]);
    expect([m(rows[299].payment), m(rows[299].rent)]).toEqual(["803.33", "3.33"]);
    expect(m(rent)).toBe("150,500.00");
    expect(m(paid)).toBe("450,500.00");
    expect(rows[299].balance).toBe(0);
  });

  it("Ijara equals Diminishing Musharakah row by row", () => {
    expect(deal(300000, 20, 5, 25, "Ijara").rows).toEqual(deal(300000, 20, 5, 25, "Diminishing Musharakah").rows);
  });

  it("Murabaha: profit 300,000.00, payment 1,800.00 every month, paid 600,000.00, balance 0.00", () => {
    const { rows, rent, paid } = deal(300000, 20, 5, 25, "Murabaha");
    expect(m(rent)).toBe("300,000.00");
    expect(new Set(rows.map((row) => m(row.payment)))).toEqual(new Set(["1,800.00"]));
    expect(m(paid)).toBe("600,000.00");
    expect(rows[299].balance).toBe(0);
  });

  it.each([
    [300000, 20, 5, 25], [50000, 10, 3, 1], [1250000, 15, 6.75, 40], [450000, 10, 5.5, 30], [100000, 0, 0, 1], [1e12, 0, 50, 1],
  ])("Murabaha and Diminishing Musharakah are exactly as before 141A (%d, %d%%, %d%%, %d y)", (price, down, rate, years) => {
    const financed = price * (1 - down / 100);
    for (const type of ["Murabaha", "Diminishing Musharakah"] as const) {
      expect(homeFinanceSchedule(financed, rate, years, type)).toEqual(before141A(financed, rate, years, type));
    }
  });
});

describe("Ijara with other inputs", () => {
  it.each([
    // price, down %, rate %, years, first payment, last payment, total rent, total paid
    [300000, 20, 5, 15, "2,333.33", "1,338.89", "90,500.00", "390,500.00"],
    [40000, 5, 2.5, 1, "3,245.83", "3,173.26", "514.58", "40,514.58"],
    [900000, 12.5, 4.85, 30, "5,370.31", "2,196.34", "574,497.66", "1,474,497.66"],
    [1e12, 0, 50, 1, "125,000,000,000.00", "86,805,555,555.56", "270,833,333,333.33", "1,270,833,333,333.33"],
  ])("%d, %d%% down, %d%%, %d years: first %s, last %s, rent %s, paid %s", (price, down, rate, years, first, last, rent, paid) => {
    const result = deal(price, down, rate, years, "Ijara");
    expect(m(result.rows[0].payment)).toBe(first);
    expect(m(result.rows.at(-1)!.payment)).toBe(last);
    expect(m(result.rent)).toBe(rent);
    expect(m(result.paid)).toBe(paid);
    expect(m(result.rows.at(-1)!.balance)).toBe("0.00");
  });

  it("0% rate: 8,333.33 every month, no rent, paid 100,000.00", () => {
    const { rows, rent, paid } = deal(100000, 0, 0, 1, "Ijara");
    expect(new Set(rows.map((row) => m(row.payment)))).toEqual(new Set(["8,333.33"]));
    expect(rent).toBe(0);
    expect(m(paid)).toBe("100,000.00");
  });

  it("100% down: nothing financed, every payment 0.00, paid 300,000.00", () => {
    const { rows, rent, paid } = deal(300000, 100, 5, 25, "Ijara");
    expect(rows.every((row) => row.payment === 0 && row.balance === 0)).toBe(true);
    expect(rent).toBe(0);
    expect(m(paid)).toBe("300,000.00");
  });
});

// ---------------- Pages: screen = PDF = CSV = Excel ----------------

async function exportsOf(): Promise<{ data: ReportData; out: Rendered }> {
  const exported = await clickExports();
  const data = exported.pdf;
  return { data, out: await renderAll(data, exported.csv.data, exported.csv.calculator, exported.xlsx.data) };
}

/** The same text for a result in the PDF and Excel, and the same plain number in the CSV. */
function expectEverywhere(out: Rendered, label: string, text: string) {
  expect(pdfValueAfterLabel(out.pdf, label)).toBe(text);
  expect(excelDisplay(xlsxSummaryCell(out.xlsx, "Key results", label)!)).toBe(text);
  expect(Number(csvSummaryValue(out.csv, "Key results", label))).toBeCloseTo(Number(text.replace(/,/g, "")), 2);
}

function expectNoNote(data: ReportData, out?: Rendered) {
  expect(data.subtitle ?? "").not.toContain("earlier Ijara method");
  expect(data.results.map(({ label }) => label)).not.toContain("Note");
  if (out) {
    expect(out.pdf.pages.join(" ")).not.toContain("earlier Ijara");
    expect(out.csv.map(({ raw }) => raw).join()).not.toContain("earlier Ijara");
  }
}

function expectNoExponent(out: Rendered) {
  expect(out.pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
  for (const file of out.csv) {
    expect(file.raw, file.name).not.toMatch(BAD_TEXT);
    expect(file.raw, file.name).not.toMatch(/\d[eE][+-]?\d/);
  }
}

const IJARA_DEFAULTS: Inputs = { price: "300000", down: "20", rate: "5", years: "25", residual: "0" };
const mortgage = (type: string, years = "25"): Inputs => ({ price: "300000", down: "20", rate: "5", years, type });

describe("the Ijara page", () => {
  it("defaults: first payment 1,800.00, rent 150,500.00, paid 450,500.00, last row 803.33 and 0.00; same in every export", async () => {
    await runCalculator(spec("Ijara"), IJARA_DEFAULTS);
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Total rent")).toBe("150,500.00");
    expect(screenMetric("Total paid")).toBe("450,500.00");
    expect(screenMetric("Financed amount")).toBe("240,000.00");
    const rows = screenTableRows();
    expect(rows).toHaveLength(300);
    expect([rows[0][2], rows[0][3], rows[0][4]]).toEqual(["1,800.00", "1,000.00", "800.00"]);
    expect(rows[1][2]).toBe("1,796.67");
    expect([rows[299][2], rows[299][3], rows[299][6]]).toEqual(["803.33", "3.33", "0.00"]);

    const { data, out } = await exportsOf();
    expectEverywhere(out, "First monthly payment (rent + equity)", "1,800.00");
    expectEverywhere(out, "Total rent", "150,500.00");
    expectEverywhere(out, "Total paid (incl. down payment)", "450,500.00");
    expect(data.tables![0].rows.at(-1)!.remainingFinanced).toBe(0);
    expectNoNote(data, out);
  });

  it("15 years: first 2,333.33, last 1,338.89, rent 90,500.00, paid 390,500.00", async () => {
    await runCalculator(spec("Ijara"), { ...IJARA_DEFAULTS, years: "15" });
    expect(screenMetric("First monthly payment")).toBe("2,333.33");
    expect(screenMetric("Total rent")).toBe("90,500.00");
    expect(screenMetric("Total paid")).toBe("390,500.00");
    expect(screenTableRows().at(-1)![2]).toBe("1,338.89");
    const { out } = await exportsOf();
    expectEverywhere(out, "Total rent", "90,500.00");
    expectEverywhere(out, "Total paid (incl. down payment)", "390,500.00");
  });

  it("0% rate: 8,333.33 every month, rent 0.00, paid 100,000.00, last balance 0.00", async () => {
    await runCalculator(spec("Ijara"), { price: "100000", down: "0", rate: "0", years: "1", residual: "0" });
    expect(screenMetric("Total rent")).toBe("0.00");
    expect(screenMetric("Total paid")).toBe("100,000.00");
    expect(new Set(screenTableRows().map((row) => row[2]))).toEqual(new Set(["8,333.33"]));
    expect(screenTableRows().at(-1)![6]).toBe("0.00");
    const { out } = await exportsOf();
    expectEverywhere(out, "Total paid (incl. down payment)", "100,000.00");
    expectNoExponent(out);
  });

  it("1,000,000,000,000 at 50% for 1 year: rent 270,833,333,333.33, no e-notation in any export", async () => {
    await runCalculator(spec("Ijara"), { price: "1000000000000", down: "0", rate: "50", years: "1", residual: "0" });
    expect(screenMetric("Total rent")).toBe("270,833,333,333.33");
    expect(screenMetric("Total paid")).toBe("1,270,833,333,333.33");
    const { out } = await exportsOf();
    expectEverywhere(out, "Total rent", "270,833,333,333.33");
    expectNoExponent(out);
  });
});

describe("the Islamic Mortgage page", () => {
  it("type Ijara gives the Diminishing Musharakah numbers: 1,800.00, 150,500.00, 450,500.00, last 803.33 and 0.00", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Total rent")).toBe("150,500.00");
    expect(screenMetric("Total paid")).toBe("450,500.00");
    const rows = screenTableRows();
    expect([rows[1][1], rows[299][1], rows[299][4]]).toEqual(["1,796.67", "803.33", "0.00"]);
    expect(document.body.textContent).toContain("rent on the bank's remaining share");
    expect(document.body.textContent).not.toContain("flat rent");
    const { data, out } = await exportsOf();
    expectEverywhere(out, "Total rent", "150,500.00");
    expectEverywhere(out, "Total paid (incl. down payment)", "450,500.00");
    expect(data.subtitle).toBe("Finance type: Ijara");
    expectNoNote(data, out);
  });

  it("type Murabaha (known answer): first 1,800.00, profit 300,000.00, paid 600,000.00, last 1,800.00 and 0.00", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Total profit")).toBe("300,000.00");
    expect(screenMetric("Total paid")).toBe("600,000.00");
    expect([screenTableRows()[299][1], screenTableRows()[299][4]]).toEqual(["1,800.00", "0.00"]);
    const { data, out } = await exportsOf();
    expectEverywhere(out, "Total profit", "300,000.00");
    expectEverywhere(out, "Total paid (incl. down payment)", "600,000.00");
    expectNoNote(data, out);
  });

  it("type Ijara at 1,000,000,000,000: no e-notation in any export", async () => {
    await runCalculator(spec("Islamic Mortgage"), { price: "1000000000000", down: "0", rate: "50", years: "1", type: "Ijara" });
    expect(screenMetric("Total rent")).toBe("270,833,333,333.33");
    const { out } = await exportsOf();
    expectNoExponent(out);
  });
});

// ---------------- Saved deals ----------------

const NOTE = OLD_IJARA_METHOD_NOTE;
const saved = (calculator_type: string, inputs: Record<string, unknown>, results: Record<string, unknown>): VaultDeal => ({
  id: `old-${calculator_type}-${String(inputs.type ?? "")}`, calculator_type, title: [calculator_type, inputs.type, "- saved"].filter(Boolean).join(" "),
  inputs, results, created_at: "2026-06-01T09:00:00.000Z",
});
// Two rows of the old flat schedule are enough for the export.
const OLD_IJARA_ROWS = [
  { month: 1, year: 1, monthlyPayment: 1800, rent: 1000, equity: 800, cumulativeEquity: 800, remainingFinanced: 239200, cumulativeRent: 1000 },
  { month: 2, year: 1, monthlyPayment: 1800, rent: 1000, equity: 800, cumulativeEquity: 1600, remainingFinanced: 238400, cumulativeRent: 2000 },
];
const OLD_IJARA = saved(
  "Ijara",
  { propertyPrice: 300000, downPaymentPercent: 20, ijaraRate: 5, leaseTermYears: 25, residualValuePercent: 0 },
  {
    monthlyPayment: 1800, totalPaid: 600000, totalRent: 300000, totalProfit: 300000, downAmount: 60000, financed: 240000,
    residualValue: 0, amortizationSchedule: OLD_IJARA_ROWS,
  },
);
const mortgageDeal = (type: string, totalProfit: number, totalPaid: number) => saved(
  "Islamic Mortgage",
  { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type },
  {
    monthlyPayment: 1800, totalProfit, totalPaid,
    amortizationSchedule: [{ month: 1, payment: 1800, principal: 800, profit: 1000, balance: 239200 }],
  },
);

async function vaultExports(deal: VaultDeal) {
  renderVault([deal]);
  const vault = await clickVaultExports(deal.title);
  return { vault, out: await renderAll(vault.pdf, vault.csv.data, vault.csv.calculator, vault.xlsx.data) };
}

function excelText(out: Rendered): string {
  const texts: string[] = [];
  out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => texts.push(excelDisplay(cell)))));
  return texts.join("\n");
}

describe("old saved Ijara deals: exactly as saved, with a note", () => {
  it.each([
    ["Ijara page", OLD_IJARA, "Total paid (incl. down payment)", "The bank owns the property and leases it to you; each payment is rent plus an equity purchase."],
    ["mortgage type Ijara", mortgageDeal("Ijara", 300000, 600000), "Total paid (incl. down payment)", "Finance type: Ijara."],
  ])("%s: 300,000.00 and 600,000.00 as saved; note in the PDF and Excel subtitle and one CSV Note row", async (_, deal, paidLabel, subtitleStart) => {
    const { vault, out } = await vaultExports(deal);
    expect(vault.pdf.subtitle).toBe(`${subtitleStart} ${NOTE}`);
    expectEverywhere(out, "Total rent", "300,000.00");
    expectEverywhere(out, paidLabel, "600,000.00");
    expect(vault.pdf.results.at(-1)).toEqual({ label: "Note", value: NOTE, format: "text" });
    expect(vault.pdf.results.filter(({ label }) => label === "Note")).toHaveLength(1);
    expect(csvSummaryValue(out.csv, "Key results", "Note")).toBe(NOTE);
    expect(excelText(out)).toContain(NOTE);
    expect(out.pdf.pages.join(" ").replace(/\s+/g, " ")).toContain("Saved with the earlier Ijara method");
    // Nothing else changed: the saved results are printed as they are.
    expect(vault.pdf.results.slice(0, -1).map(({ value }) => value)).toEqual(
      calculatorReportFor(deal.calculator_type, { ...deal.inputs, rentOnRemaining: true }, deal.results)!.results.map(({ value }) => value),
    );
  });

  it("an old Ijara deal saved with its rate as text still gets the note; a 0% or missing rate does not", () => {
    const report = (inputs: Record<string, unknown>) => calculatorReportFor("Ijara", inputs, OLD_IJARA.results)!;
    expect(report({ ...OLD_IJARA.inputs, ijaraRate: "5" }).subtitle).toContain(NOTE);
    for (const ijaraRate of [0, "0", undefined, null, "", Number.NaN, Number.POSITIVE_INFINITY]) {
      expectNoNote(report({ ...OLD_IJARA.inputs, ijaraRate }));
    }
    expectNoNote(calculatorReportFor("Islamic Mortgage", { ...mortgageDeal("Ijara", 0, 300000).inputs, profitRatePercent: 0 }, {})!);
  });
});

describe("old Diminishing Musharakah and Murabaha deals: identical to before, no note", () => {
  it.each([
    ["Diminishing Musharakah", "Total rent", 150500, 450500],
    ["Murabaha", "Total profit", 300000, 600000],
  ] as const)("%s", async (type, profitLabel, totalProfit, totalPaid) => {
    const deal = mortgageDeal(type, totalProfit, totalPaid);
    const { vault, out } = await vaultExports(deal);
    expect(vault.pdf.subtitle).toBe(`Finance type: ${type}`);
    expect(vault.pdf.results.map(({ label, value }) => [label, value])).toEqual([
      ["First monthly payment", 1800],
      [profitLabel, totalProfit],
      ["Total paid (incl. down payment)", totalPaid],
    ]);
    expectNoNote(vault.pdf, out);
  });
});

describe("new deals carry the marker and get no note", () => {
  it("Ijara page: rentOnRemaining is saved; the Vault export equals the live export", async () => {
    await runCalculator(spec("Ijara"), IJARA_DEFAULTS, { submit: true });
    const live = await clickExports();
    const deal = persisted(await saveToVault());
    expect(deal.inputs.rentOnRemaining).toBe(true);
    expect(deal.results.totalRent).toBeCloseTo(150500, 6);
    expect(deal.results.totalPaid).toBeCloseTo(450500, 6);
    cleanup();
    const { vault, out } = await vaultExports(deal);
    expect(vault.pdf).toEqual(live.pdf);
    expectNoNote(vault.pdf, out);
  });

  it("mortgage type Ijara saves the marker; Diminishing Musharakah and Murabaha save exactly the same inputs as before", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    const ijara = persisted(await saveToVault());
    expect(ijara.inputs).toEqual({
      propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type: "Ijara", rentOnRemaining: true,
    });
    cleanup();
    const { vault, out } = await vaultExports(ijara);
    expectNoNote(vault.pdf, out);

    for (const type of ["Diminishing Musharakah", "Murabaha"]) {
      cleanup();
      await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
      const other = persisted(await saveToVault());
      expect(other.inputs).toEqual({ propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type });
      expect(Object.keys(other.results)).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"]);
    }
  });
});
