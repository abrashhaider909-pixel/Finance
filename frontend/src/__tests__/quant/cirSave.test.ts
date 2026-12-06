/**
 * QUANT-1D: what a CIR run saves, and the CIR rows of the reports (PDF, CSV, Excel, Vault, share
 * page). A Vasicek run saves and reports exactly as in 1B and 1C: no rateModel key, the same keys
 * in the same order, and the same report through BUILDERS as from the 1B / 1C builders directly.
 */
import { describe, expect, it } from "vitest";
import { calculatorReportFor, hasCalculatorReport } from "../../lib/calculatorReports";
import { formatValue, type ReportData } from "../../lib/pdfReport";
import { simulateFloatingRiskCir, simulateSukukRiskCir } from "../../lib/quant/cirRisk";
import { DEFAULT_FLOATING_RISK_TEXT, parseFloatingRiskText, simulateFloatingRisk } from "../../lib/quant/floatingRentRisk";
import { floatingRentRiskReport, floatingRiskSaved } from "../../lib/quant/floatingRentReport";
import { floatingRiskSavedCir, isCirDeal, sukukRiskSavedCir, withRateModel } from "../../lib/quant/rateModelReport";
import { DEFAULT_SUKUK_RISK_TEXT, parseSukukRiskText, simulateSukukRisk } from "../../lib/quant/sukukRisk";
import { sukukRateRiskReport, sukukRiskSaved } from "../../lib/quant/sukukRiskReport";
import { BAD_TEXT, csvSummaryValue, excelDisplay, readCsvExport, readPdf, readXlsx, xlsxSummaryCell } from "../helpers/readers";

const SU = parseSukukRiskText(DEFAULT_SUKUK_RISK_TEXT).input!;
const FL = parseFloatingRiskText(DEFAULT_FLOATING_RISK_TEXT).input!;
const SUKUK_CIR = sukukRiskSavedCir(SU, 5, simulateSukukRiskCir(SU, 5));
const FLOATING_CIR = floatingRiskSavedCir(FL, 5, simulateFloatingRiskCir(FL, 5));
const shown = (data: ReportData, section: "inputs" | "results") =>
  data[section].map((field) => {
    const text = formatValue(field.value, field.format, field.decimals);
    return [field.label, text === "-" || !field.suffix ? text : `${text}${field.suffix}`];
  });
const stable = (data: ReportData) => ({ ...data, generatedAt: undefined, fileName: undefined });

async function allText(data: ReportData, type: string): Promise<string> {
  const pdf = await readPdf(data);
  const csv = readCsvExport(data, type).map((file) => file.raw).join("\n");
  const workbook = await readXlsx(data);
  const cells: string[] = [];
  workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => cells.push(excelDisplay(cell)))));
  return [pdf.pages.join("\n"), csv, cells.join("\n")].join("\n");
}

describe("a Vasicek run saves exactly what it saved before", () => {
  it("Sukuk: the 1B inputs and results, byte for byte, with no rateModel key", () => {
    const saved = sukukRiskSaved(SU, simulateSukukRisk(SU));
    expect(saved.inputs).toEqual({
      face: 1000, rentalRatePercent: 6, currentYieldPercent: 5, years: 10, frequency: 2, meanReversion: 0.1,
      longRunRatePercent: 5, volatilityPercent: 1, horizonMonths: 12, paths: 5000, seed: 12345, confidence: 95,
    });
    expect(Object.keys(saved.results)).toEqual(["baseValue", "meanValue", "valueAtRisk", "expectedShortfall", "p5", "p50", "p95", "tailCount", "histogram", "fanBands"]);
    expect(JSON.stringify(saved)).not.toContain("rateModel");
    expect(JSON.stringify(saved)).not.toContain("feller");
    expect(saved.results).toMatchObject({ baseValue: 1084.16, valueAtRisk: 26.57, expectedShortfall: 45.76 });
  });

  it("Floating rent: the 1C inputs and results, with no rateModel key", () => {
    const saved = floatingRiskSaved(FL, simulateFloatingRisk(FL));
    expect(Object.keys(saved.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "tenureYears", "financeType", "paymentMethod", "startingKiborPercent",
      "longRunKiborPercent", "marginPercent", "meanReversion", "volatilityPercent", "paths", "seed", "confidence",
    ]);
    expect(JSON.stringify(saved)).not.toContain("rateModel");
    expect(saved.results).toMatchObject({ meanTotalRent: 150230.06, valueAtRisk: 55445.82 });
  });

  it("their reports through BUILDERS are identical to the 1B and 1C builders' reports", () => {
    const sukuk = sukukRiskSaved(SU, simulateSukukRisk(SU));
    expect(stable(calculatorReportFor("Sukuk Rate Risk", sukuk.inputs, sukuk.results)!)).toEqual(stable(sukukRateRiskReport(sukuk.inputs, sukuk.results)));
    const floating = floatingRiskSaved(FL, simulateFloatingRisk(FL));
    expect(stable(calculatorReportFor("Floating Rent Risk", floating.inputs, floating.results)!)).toEqual(stable(floatingRentRiskReport(floating.inputs, floating.results)));
    // Any other or missing rateModel value is treated as a plain (Vasicek) deal.
    for (const rateModel of [undefined, "vasicek", "CIR", 1]) {
      const inputs = { ...sukuk.inputs, ...(rateModel === undefined ? {} : { rateModel }) };
      expect(isCirDeal(inputs)).toBe(false);
      expect(stable(withRateModel(sukukRateRiskReport, "sukuk")(inputs, sukuk.results))).toEqual(stable(sukukRateRiskReport(inputs, sukuk.results)));
    }
    for (const type of ["Zakat", "Takaful", "Musharaka", "Mudaraba", "Murabaha", "Ijara", "Islamic Mortgage", "Sukuk Rate Risk", "Floating Rent Risk"]) {
      expect(hasCalculatorReport(type)).toBe(true);
    }
    for (const type of ["Bond", "Ijara Sukuk"]) expect(hasCalculatorReport(type)).toBe(false);
  });
});

describe("a CIR run's saved form", () => {
  it("Sukuk inputs: the CIR sigma in place of the Vasicek sigma, rateModel \"cir\" last", () => {
    expect(SUKUK_CIR.inputs).toEqual({
      face: 1000, rentalRatePercent: 6, currentYieldPercent: 5, years: 10, frequency: 2, meanReversion: 0.1,
      longRunRatePercent: 5, cirVolatilityPercent: 5, horizonMonths: 12, paths: 5000, seed: 12345, confidence: 95, rateModel: "cir",
    });
    expect(Object.keys(SUKUK_CIR.inputs).at(-1)).toBe("rateModel");
  });

  it("Sukuk results: rateModel \"CIR\" first (for the Vault card), whole cents, fellerHolds before the arrays", () => {
    expect(Object.keys(SUKUK_CIR.results)).toEqual([
      "rateModel", "baseValue", "meanValue", "valueAtRisk", "expectedShortfall", "p5", "p50", "p95", "tailCount", "fellerHolds", "histogram", "fanBands",
    ]);
    expect(SUKUK_CIR.results).toMatchObject({
      rateModel: "CIR", baseValue: 1085.41, meanValue: 1139.86, valueAtRisk: 38.72, expectedShortfall: 64.83,
      p5: 1046.63, p50: 1141, p95: 1226.83, tailCount: 250, fellerHolds: true,
    });
    for (const key of ["baseValue", "meanValue", "valueAtRisk", "expectedShortfall", "p5", "p50", "p95"]) {
      const value = SUKUK_CIR.results[key] as number;
      expect(Math.round(value * 100) / 100).toBe(value);
    }
    const bars = SUKUK_CIR.results.histogram as Array<{ from: number; to: number; count: number }>;
    expect(bars).toHaveLength(30);
    expect(bars[0]).toEqual({ from: 921.63, to: 935.67, count: 2 });
    expect(bars.reduce((sum, bar) => sum + bar.count, 0)).toBe(5000);
    expect(SUKUK_CIR.results.fanBands).toEqual([
      { month: 0, p5: 5, p50: 5, p95: 5 },
      { month: 3, p5: 4.0944, p50: 4.9952, p95: 5.9634 },
      { month: 6, p5: 3.7407, p50: 4.953, p95: 6.3408 },
      { month: 9, p5: 3.4993, p50: 4.9547, p95: 6.63 },
      { month: 12, p5: 3.3222, p50: 4.9358, p95: 6.8975 },
    ]);
    expect(JSON.stringify(SUKUK_CIR).length).toBeLessThan(4000);
  });

  it("Floating rent: the same rules; no comparison or Vasicek numbers are saved", () => {
    expect(FLOATING_CIR.inputs).toEqual({
      propertyPrice: 300000, downPaymentPercent: 20, tenureYears: 25, financeType: "Ijara", paymentMethod: "equal",
      startingKiborPercent: 3, longRunKiborPercent: 3, marginPercent: 2, meanReversion: 0.1, cirVolatilityPercent: 5,
      paths: 1000, seed: 12345, confidence: 95, rateModel: "cir",
    });
    expect(Object.keys(FLOATING_CIR.results)[0]).toBe("rateModel");
    expect(FLOATING_CIR.results).toMatchObject({
      rateModel: "CIR", baseTotalRent: 150500, meanTotalRent: 149842.37, valueAtRisk: 60740.69, expectedShortfall: 81030.12,
      p5TotalRent: 108236.66, p50TotalRent: 144804.81, p95TotalRent: 211240.69, meanTotalPaid: 449842.37,
      highestPaymentP5: 1800, highestPaymentP50: 1848.11, highestPaymentP95: 2267.86, tailCount: 50, fellerHolds: true,
    });
    expect(Object.keys(FLOATING_CIR.results).slice(-3)).toEqual(["fellerHolds", "histogram", "kiborBands"]);
    expect((FLOATING_CIR.results.kiborBands as unknown[])[5]).toEqual({ year: 6, p5: 0.912, p50: 2.7335, p95: 5.6701 });
    const text = JSON.stringify([SUKUK_CIR, FLOATING_CIR]);
    expect(text).not.toMatch(/vasicek|comparison|"paths":\[/i);
    expect(JSON.parse(JSON.stringify(FLOATING_CIR))).toEqual(FLOATING_CIR);
  });

  it("a failing Feller condition saves fellerHolds false", () => {
    const input = { ...SU, currentYieldPercent: 1, longRunRatePercent: 1 };
    const saved = sukukRiskSavedCir(input, 10, simulateSukukRiskCir(input, 10));
    expect(saved.results).toMatchObject({ fellerHolds: false, baseValue: 1482.8, valueAtRisk: 110.04 });
  });
});

describe("a CIR deal's report", () => {
  const sukuk = calculatorReportFor("Sukuk Rate Risk", SUKUK_CIR.inputs, SUKUK_CIR.results)!;
  const floating = calculatorReportFor("Floating Rent Risk", FLOATING_CIR.inputs, FLOATING_CIR.results)!;

  it("Sukuk: the model, the CIR volatility in place of the Vasicek one, the Feller row, the model note and a CIR subtitle", () => {
    expect(shown(sukuk, "inputs")).toEqual([
      ["Rate model", "CIR"], ["Face value", "1,000.00"], ["Rental rate (% a year)", "6.00%"], ["Current yield (% a year)", "5.00%"],
      ["Years to maturity", "10.00 yrs"], ["Payment frequency", "Semiannual"], ["Mean reversion speed (a)", "0.1000"],
      ["Long-run rate (b, % a year)", "5.00%"], ["CIR volatility (sigma, %)", "5.00%"], ["Horizon", "1 year"],
      ["Confidence level", "95%"], ["Paths", "5,000"], ["Seed", "12345"],
    ]);
    expect(shown(sukuk, "results")).toEqual([
      ["Rate model", "CIR"], ["Base value today", "1,085.41"], ["Mean value at the horizon", "1,139.86"], ["Value at Risk (95%)", "38.72"],
      ["Expected shortfall (95%)", "64.83"], ["5th percentile value (P5)", "1,046.63"], ["Median value (P50)", "1,141.00"],
      ["95th percentile value (P95)", "1,226.83"], ["Results beyond the VaR level", "250"],
      ["Feller condition (2ab at least sigma squared)", "Holds (2ab is at least sigma squared)"],
      ["Note", "Base value uses the model's rate curve, so it can differ slightly from the Bond & Sukuk page unless volatility is 0."],
      ["Model note", "The CIR model keeps rates from going below zero in this simulation."],
    ]);
    expect(sukuk.subtitle).toMatch(/^CIR short-rate model, simulated with a fixed seed and monthly steps\./);
    expect(sukuk.subtitle).not.toContain("Vasicek");
    expect(sukuk.tables?.map((table) => table.rows.length)).toEqual([5, 30]);
    expect(sukuk.charts?.map((chart) => chart.kind)).toEqual(["line", "bar"]);
    expect(sukuk.disclaimer).toContain("Not financial, investment or Shariah advice.");
  });

  it("Floating rent: the model and CIR rows, the 1C rows unchanged in between", () => {
    const inputs = Object.fromEntries(shown(floating, "inputs"));
    expect(shown(floating, "inputs")[0]).toEqual(["Rate model", "CIR"]);
    expect(inputs["CIR volatility (sigma, %)"]).toBe("5.00%");
    expect(inputs).not.toHaveProperty("KIBOR volatility (sigma, % a year)");
    const results = shown(floating, "results");
    expect(results[0]).toEqual(["Rate model", "CIR"]);
    expect(Object.fromEntries(results)).toMatchObject({
      "Total rent (base case)": "150,500.00", "Mean total rent": "149,842.37", "Extra rent at risk, VaR (95%)": "60,740.69",
      "Expected shortfall of extra rent (95%)": "81,030.12", "Feller condition (2ab at least sigma squared)": "Holds (2ab is at least sigma squared)",
      "Model note": "The CIR model keeps rates from going below zero in this simulation.",
    });
    expect(floating.subtitle).toBe(floatingRentRiskReport(FLOATING_CIR.inputs, FLOATING_CIR.results).subtitle);
  });

  it("the real PDF, CSV and Excel carry the model name and the CIR parameters; nothing broken", async () => {
    const text = await allText(sukuk, "Sukuk Rate Risk");
    for (const part of ["Rate model", "CIR", "CIR volatility (sigma, %)", "Feller condition", "1,085.41", "38.72"]) expect(text).toContain(part);
    expect(text).not.toMatch(BAD_TEXT);
    const csv = readCsvExport(sukuk, "Sukuk Rate Risk");
    expect(csvSummaryValue(csv, "Inputs", "Rate model")).toBe("CIR");
    // The CSV writes percents as plain numbers (the existing CSV rule).
    expect(csvSummaryValue(csv, "Inputs", "CIR volatility (sigma, %)")).toBe("5.00");
    expect(csvSummaryValue(csv, "Key results", "Value at Risk (95%)")).toBe("38.72");
    const workbook = await readXlsx(floating);
    expect(excelDisplay(xlsxSummaryCell(workbook, "Key results", "Rate model")!)).toBe("CIR");
    expect(excelDisplay(xlsxSummaryCell(workbook, "Inputs", "CIR volatility (sigma, %)")!)).toBe("5.00%");
    expect(await allText(floating, "Floating Rent Risk")).not.toMatch(BAD_TEXT);
  });
});

describe("old or partial CIR deals open safely", () => {
  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ["only the model", { rateModel: "cir" }, {}],
    ["model with null results", { rateModel: "cir" }, null as unknown as Record<string, unknown>],
    ["broken CIR values", { rateModel: "cir", cirVolatilityPercent: { x: 1 }, confidence: "abc" }, { rateModel: 5, fellerHolds: "maybe", baseValue: Number.NaN, histogram: "x" }],
  ])("%s: \"-\" for anything missing, never NaN or [object Object]", async (_name, inputs, results) => {
    for (const type of ["Sukuk Rate Risk", "Floating Rent Risk"]) {
      const data = calculatorReportFor(type, inputs, results)!;
      expect(shown(data, "inputs")[0]).toEqual(["Rate model", "CIR"]);
      const values = [...shown(data, "inputs"), ...shown(data, "results")].map(([, value]) => value);
      for (const value of values) expect(value).not.toMatch(BAD_TEXT);
      expect(Object.fromEntries(shown(data, "results"))["Feller condition (2ab at least sigma squared)"]).toBe("-");
      expect(await allText(data, type)).not.toMatch(BAD_TEXT);
    }
  });
});
