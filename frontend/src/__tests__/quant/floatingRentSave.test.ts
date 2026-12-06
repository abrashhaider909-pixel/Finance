/**
 * QUANT-1C: the saved form of a Floating rent risk run and its report builder (PDF, CSV, Excel),
 * including old or incomplete deals. The expected numbers were checked outside the repo with an
 * independent implementation.
 */
import { describe, expect, it } from "vitest";
import { calculatorReportFor, hasCalculatorReport } from "../../lib/calculatorReports";
import { formatValue, type ReportData } from "../../lib/pdfReport";
import { DEFAULT_FLOATING_RISK_TEXT, parseFloatingRiskText, simulateFloatingRisk, type FloatingRiskInput } from "../../lib/quant/floatingRentRisk";
import { floatingRentRiskReport, floatingRiskSaved } from "../../lib/quant/floatingRentReport";
import { BAD_TEXT, csvSummaryValue, excelDisplay, readCsvExport, readPdf, readXlsx, xlsxSummaryCell } from "../helpers/readers";

const BASE: FloatingRiskInput = parseFloatingRiskText(DEFAULT_FLOATING_RISK_TEXT).input!;
const savedFor = (changes: Partial<FloatingRiskInput> = {}) => {
  const input = { ...BASE, ...changes };
  return floatingRiskSaved(input, simulateFloatingRisk(input));
};
const DEFAULT_SAVED = savedFor();
const INCOME_SAVED = savedFor({ monthlyIncome: 6000 });
const shown = (data: ReportData, section: "inputs" | "results") =>
  data[section].map((field) => {
    const text = formatValue(field.value, field.format, field.decimals);
    return [field.label, text === "-" || !field.suffix ? text : `${text}${field.suffix}`];
  });

async function allText(data: ReportData): Promise<string> {
  const pdf = await readPdf(data);
  const csv = readCsvExport(data, "Floating Rent Risk").map((file) => file.raw).join("\n");
  const workbook = await readXlsx(data);
  const cells: string[] = [];
  workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => cells.push(excelDisplay(cell)))));
  return [pdf.pages.join("\n"), csv, cells.join("\n")].join("\n");
}

const DEFAULT_SCALARS = {
  baseTotalRent: 150500, meanTotalRent: 150230.06, valueAtRisk: 55445.82, expectedShortfall: 70446.34,
  baseTotalPaid: 450500, baseHighestPayment: 1800, p5TotalRent: 95629.84, p50TotalRent: 149919.62, p95TotalRent: 205945.82,
  meanTotalPaid: 450230.06, highestPaymentP5: 1800, highestPaymentP50: 1880.1, highestPaymentP95: 2226.53, tailCount: 50,
};

describe("saved form of a run", () => {
  it("inputs: as typed, with the seed; no cap, floor or income keys when they were left blank", () => {
    expect(DEFAULT_SAVED.inputs).toEqual({
      propertyPrice: 300000, downPaymentPercent: 20, tenureYears: 25, financeType: "Ijara", paymentMethod: "equal",
      startingKiborPercent: 3, longRunKiborPercent: 3, marginPercent: 2, meanReversion: 0.1, volatilityPercent: 1,
      paths: 1000, seed: 12345, confidence: 95,
    });
    const typed = savedFor({ capPercent: 6, floorPercent: 4, monthlyIncome: 6000 });
    expect(typed.inputs).toMatchObject({ capPercent: 6, floorPercent: 4, monthlyIncome: 6000 });
    expect(Object.keys(typed.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "tenureYears", "financeType", "paymentMethod", "startingKiborPercent",
      "longRunKiborPercent", "marginPercent", "capPercent", "floorPercent", "meanReversion", "volatilityPercent",
      "paths", "seed", "confidence", "monthlyIncome",
    ]);
  });

  it("results: keys in order (the first four plain numbers for the Vault card), money in whole cents, the reference values", () => {
    expect(Object.keys(DEFAULT_SAVED.results)).toEqual([...Object.keys(DEFAULT_SCALARS), "histogram", "kiborBands"]);
    expect(DEFAULT_SAVED.results).toMatchObject(DEFAULT_SCALARS);
    for (const key of Object.keys(DEFAULT_SCALARS)) {
      const value = DEFAULT_SAVED.results[key] as number;
      expect(Math.round(value * 100) / 100).toBe(value);
    }
    expect(savedFor({ paymentMethod: "level" }).results).toMatchObject({
      baseTotalRent: 180903.62, baseTotalPaid: 480903.62, baseHighestPayment: 1403.02, meanTotalRent: 182185.06,
      valueAtRisk: 84564.51, expectedShortfall: 107152.62, p5TotalRent: 107138.7, p50TotalRent: 180260.9, p95TotalRent: 265468.13,
    });
    expect(savedFor({ confidence: 99 }).results).toMatchObject({ valueAtRisk: 77569.82, expectedShortfall: 88749.34, tailCount: 10 });
  });

  it("with an income: payment-to-income spread and the share above 40%, to 2 decimals", () => {
    expect(Object.keys(INCOME_SAVED.results).slice(14, 19)).toEqual(["basePaymentToIncome", "incomeP5", "incomeP50", "incomeP95", "shareAbovePercent"]);
    expect(INCOME_SAVED.results).toMatchObject({ basePaymentToIncome: 30, incomeP5: 30, incomeP50: 31.34, incomeP95: 37.11, shareAbovePercent: 0.6 });
  });

  it("about 30 histogram bars in whole cents counting every path, one KIBOR row per year, never the paths, small", () => {
    const bars = DEFAULT_SAVED.results.histogram as Array<{ from: number; to: number; count: number }>;
    expect(bars).toHaveLength(30);
    expect(bars.reduce((total, bar) => total + bar.count, 0)).toBe(1000);
    expect(bars[0]).toEqual({ from: 40494.27, to: 47865.98, count: 2 });
    expect(bars[29]).toEqual({ from: 254273.86, to: 261645.57, count: 1 });
    for (const bar of bars) {
      expect(Math.round(bar.from * 100) / 100).toBe(bar.from);
      expect(Math.round(bar.to * 100) / 100).toBe(bar.to);
    }
    const bands = DEFAULT_SAVED.results.kiborBands as Array<Record<string, number>>;
    expect(bands).toHaveLength(25);
    expect(bands[0]).toEqual({ year: 1, p5: 3, p50: 3, p95: 3 });
    expect(bands[4]).toEqual({ year: 5, p5: 0.3885, p50: 2.9128, p95: 5.7093 });
    expect(bands[24]).toEqual({ year: 25, p5: -0.4712, p50: 2.9913, p95: 6.6319 });
    expect(JSON.stringify(DEFAULT_SAVED)).not.toMatch(/"paths":\[|kiborAll|rents/);
    expect(JSON.stringify(DEFAULT_SAVED).length).toBeLessThan(4000);
    expect(JSON.stringify(savedFor({ paths: 2000, tenureYears: 40, monthlyIncome: 1000 })).length).toBeLessThan(5000);
  });

  it("reopens exactly: a JSON round trip changes nothing; the same seed saves the same deal", () => {
    expect(JSON.parse(JSON.stringify(DEFAULT_SAVED))).toEqual(DEFAULT_SAVED);
    expect(savedFor()).toEqual(DEFAULT_SAVED);
  });

  it("sigma 0: VaR and ES saved as 0, one histogram bar of 1,000 paths, a flat KIBOR band", () => {
    const saved = savedFor({ volatilityPercent: 0 });
    expect(saved.results).toMatchObject({ baseTotalRent: 150500, meanTotalRent: 150500, valueAtRisk: 0, expectedShortfall: 0 });
    expect(Object.is(saved.results.valueAtRisk, 0)).toBe(true);
    expect(saved.results.histogram).toEqual([{ from: 150500, to: 150500, count: 1000 }]);
  });
});

describe("report builder", () => {
  const data = calculatorReportFor("Floating Rent Risk", DEFAULT_SAVED.inputs, DEFAULT_SAVED.results)!;

  it("is registered under the new deal type only; every other builder is still there", () => {
    expect(hasCalculatorReport("Floating Rent Risk")).toBe(true);
    expect(hasCalculatorReport("Floating rent risk")).toBe(false);
    for (const type of ["Zakat", "Takaful", "Musharaka", "Mudaraba", "Murabaha", "Ijara", "Islamic Mortgage", "Sukuk Rate Risk"]) {
      expect(hasCalculatorReport(type)).toBe(true);
    }
    for (const type of ["Bond", "Ijara Sukuk"]) expect(hasCalculatorReport(type)).toBe(false);
    expect(calculatorReportFor("Sukuk Rate Risk", {}, {})!.title).toBe("Sukuk Rate Risk Report");
  });

  it("the inputs and results show exactly the numbers of the run", () => {
    expect(data.title).toBe("Floating Rent Risk Report");
    expect(shown(data, "inputs")).toEqual([
      ["Property price", "300,000.00"], ["Down payment (%)", "20.00%"], ["Tenure (years)", "25 yrs"], ["Finance type", "Ijara"],
      ["Payment method", "Equal unit purchase"], ["Starting KIBOR (% a year)", "3.00%"], ["Long-run KIBOR (b, % a year)", "3.00%"],
      ["Margin over KIBOR (% a year)", "2.00%"], ["Cap (% a year, optional)", "None"], ["Floor (% a year, optional)", "None"],
      ["Mean reversion speed (a)", "0.1000"], ["KIBOR volatility (sigma, % a year)", "1.00%"], ["Confidence level", "95%"],
      ["Paths", "1,000"], ["Seed", "12345"],
    ]);
    expect(shown(data, "results")).toEqual([
      ["Total rent (base case)", "150,500.00"], ["Total paid (base case)", "450,500.00"], ["Highest monthly payment (base case)", "1,800.00"],
      ["Mean total rent", "150,230.06"], ["Total rent, 5th percentile (P5)", "95,629.84"], ["Total rent, median (P50)", "149,919.62"],
      ["Total rent, 95th percentile (P95)", "205,945.82"], ["Extra rent at risk, VaR (95%)", "55,445.82"],
      ["Expected shortfall of extra rent (95%)", "70,446.34"], ["Mean total paid", "450,230.06"],
      ["Highest monthly payment, P5", "1,800.00"], ["Highest monthly payment, P50", "1,880.10"], ["Highest monthly payment, P95", "2,226.53"],
      ["Results beyond the VaR level", "50"],
      ["Note", "Base case: KIBOR is the starting KIBOR in year 1 and the long-run rate in every later year. Simulated KIBOR is an assumption, not a forecast."],
    ]);
    expect(data.disclaimer).toBe(
      "Simulation for education only. Not financial, investment or Shariah advice. Results depend entirely on the assumptions you enter, and real rates and prices can move outside every simulated range.",
    );
  });

  it("with an income: the income field and the four income results; Diminishing Musharakah and Level by name", () => {
    const saved = savedFor({ monthlyIncome: 6000, financeType: "Diminishing Musharakah", capPercent: 6, floorPercent: 4 });
    const report = calculatorReportFor("Floating Rent Risk", saved.inputs, saved.results)!;
    const inputs = Object.fromEntries(shown(report, "inputs"));
    expect(inputs).toMatchObject({ "Finance type": "Diminishing Musharakah", "Monthly income (optional)": "6,000.00", "Cap (% a year, optional)": "6.00%", "Floor (% a year, optional)": "4.00%" });
    const results = Object.fromEntries(shown(calculatorReportFor("Floating Rent Risk", INCOME_SAVED.inputs, INCOME_SAVED.results)!, "results"));
    expect(results).toMatchObject({
      "Payment as % of income (base case)": "30.00%", "Payment as % of income, P5": "30.00%", "Payment as % of income, P50": "31.34%",
      "Payment as % of income, P95": "37.11%", "Paths with payment above 40% of income": "0.60%",
    });
    const level = savedFor({ paymentMethod: "level" });
    expect(Object.fromEntries(shown(calculatorReportFor("Floating Rent Risk", level.inputs, level.results)!, "inputs"))["Payment method"]).toBe("Level monthly payment");
  });

  it("two tables and two PDF charts (KIBOR as three lines by year, total rent as 15 bars summing to 100%)", () => {
    expect(data.tables?.map((table) => [table.title, table.rows.length])).toEqual([
      ["KIBOR percentiles by year (% a year)", 25], ["Total rent: histogram", 30],
    ]);
    const [fan, bars] = data.charts!;
    expect(fan.kind).toBe("line");
    if (fan.kind === "line") {
      expect(fan.series.map((series) => [series.label, series.values.length, Boolean(series.dashed)])).toEqual([
        ["95th percentile", 25, true], ["Median", 25, false], ["5th percentile", 25, true],
      ]);
      expect([fan.startLabel, fan.endLabel, fan.afterTable]).toEqual(["Year 1", "Year 25", 0]);
    }
    expect(bars.kind).toBe("bar");
    if (bars.kind === "bar") {
      expect(bars.bars).toHaveLength(15);
      expect(bars.bars[0]).toEqual({ label: "40,494.27 to 55,237.69", value: 0.3 });
      expect(bars.bars.reduce((total, bar) => total + bar.value, 0)).toBeCloseTo(100, 1);
      expect(bars.afterTable).toBe(1);
    }
  });

  it("sigma 0: VaR and ES read \"No extra rent at 95%\", as on the page", () => {
    const saved = savedFor({ volatilityPercent: 0 });
    const zero = Object.fromEntries(shown(calculatorReportFor("Floating Rent Risk", saved.inputs, saved.results)!, "results"));
    expect(zero["Extra rent at risk, VaR (95%)"]).toBe("No extra rent at 95%");
    expect(zero["Expected shortfall of extra rent (95%)"]).toBe("No extra rent at 95%");
  });

  it("the real PDF, CSV and Excel carry the numbers, the chart titles and the note; nothing broken", async () => {
    const pdf = await readPdf(data);
    const text = pdf.pages.join("\n");
    for (const part of [
      "Floating Rent Risk Report", "55,445.82", "70,446.34", "150,500.00", "KIBOR by year: 5th, 50th and 95th percentiles",
      "Total rent over the term", "Simulated KIBOR is an assumption", "Simulation for education only.",
    ]) {
      expect(text).toContain(part);
    }
    // The PDF wraps the long note; the CSV keeps it whole.
    expect(csvSummaryValue(readCsvExport(data, "Floating Rent Risk"), "Key results", "Note")).toContain("Simulated KIBOR is an assumption, not a forecast.");
    const csv = readCsvExport(data, "Floating Rent Risk");
    expect(csvSummaryValue(csv, "Key results", "Extra rent at risk, VaR (95%)")).toBe("55445.82");
    expect(csvSummaryValue(csv, "Inputs", "Seed")).toBe("12345");
    const workbook = await readXlsx(data);
    expect(excelDisplay(xlsxSummaryCell(workbook, "Key results", "Total rent (base case)")!)).toBe("150,500.00");
    expect(await allText(data)).not.toMatch(BAD_TEXT);
  });
});

describe("old or incomplete deals open safely", () => {
  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ["empty", {}, {}],
    ["null inputs and results", null as unknown as Record<string, unknown>, null as unknown as Record<string, unknown>],
    ["inputs only", { ...DEFAULT_SAVED.inputs }, {}],
    ["numbers saved as text", { propertyPrice: "300000", confidence: "99", seed: "7" }, { baseTotalRent: "150500", valueAtRisk: "12.5" }],
    ["broken values", { propertyPrice: { a: 1 }, confidence: 90, seed: 1.5, financeType: "Loan", paymentMethod: 3, tenureYears: [1], monthlyIncome: "x" },
      { baseTotalRent: { x: 1 }, valueAtRisk: "abc", expectedShortfall: null, p5TotalRent: Number.NaN, histogram: "x", kiborBands: { a: 1 }, incomeP50: {} }],
    ["broken rows", DEFAULT_SAVED.inputs,
      { histogram: [null, 3, { from: "a", to: {}, count: -1 }, { from: 1, to: 2, count: 4 }], kiborBands: [[1], { year: 1, p5: "x" }, null] }],
  ])("%s: \"-\" for anything missing, never NaN or [object Object]", async (_name, inputs, results) => {
    const report = floatingRentRiskReport(inputs, results);
    const values = [...shown(report, "inputs"), ...shown(report, "results")].map(([, value]) => value);
    for (const value of values) expect(value).not.toMatch(BAD_TEXT);
    expect(await allText(report)).not.toMatch(BAD_TEXT);
  });

  it("an empty deal: \"-\" for every value (cap and floor say None), no tables, no charts, the advice note kept", () => {
    const report = floatingRentRiskReport({}, {});
    const inputs = shown(report, "inputs").filter(([label]) => !String(label).startsWith("Cap") && !String(label).startsWith("Floor"));
    expect(inputs.every(([, value]) => value === "-")).toBe(true);
    expect(shown(report, "results").slice(0, -1).every(([, value]) => value === "-")).toBe(true);
    expect(report.tables).toBeUndefined();
    expect(report.charts).toBeUndefined();
    expect(report.disclaimer).toContain("Not financial, investment or Shariah advice.");
  });

  it("unknown confidence: plain VaR and ES labels", () => {
    const report = Object.fromEntries(shown(floatingRentRiskReport({ confidence: 90 }, { valueAtRisk: "12.5", expectedShortfall: -1 }), "results"));
    expect(report["Extra rent at risk, VaR"]).toBe("12.50");
    expect(report["Expected shortfall of extra rent"]).toBe("No extra rent at this level");
  });
});
