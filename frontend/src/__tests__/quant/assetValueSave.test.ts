/**
 * QUANT-1E: what an Asset value simulation run saves (deal type "Asset Value Simulation") and its
 * report builder (live PDF / CSV / Excel, the Vault and the share page). Old or partial deals open
 * safely. The other deal types' builders are unchanged.
 */
import { describe, expect, it } from "vitest";
import { calculatorReportFor, hasCalculatorReport } from "../../lib/calculatorReports";
import { formatValue, type ReportData } from "../../lib/pdfReport";
import { DEFAULT_ASSET_VALUE_TEXT, parseAssetValueText, simulateAssetValue, type AssetValueInput } from "../../lib/quant/assetValue";
import { assetValueReport, assetValueSaved } from "../../lib/quant/assetValueReport";
import { DEFAULT_FLOATING_RISK_TEXT, parseFloatingRiskText, simulateFloatingRisk } from "../../lib/quant/floatingRentRisk";
import { floatingRentRiskReport, floatingRiskSaved } from "../../lib/quant/floatingRentReport";
import { DEFAULT_SUKUK_RISK_TEXT, parseSukukRiskText, simulateSukukRisk } from "../../lib/quant/sukukRisk";
import { sukukRateRiskReport, sukukRiskSaved } from "../../lib/quant/sukukRiskReport";
import { BAD_TEXT, csvSummaryValue, excelDisplay, readCsvExport, readPdf, readXlsx, xlsxSummaryCell } from "../helpers/readers";

const BASE: AssetValueInput = parseAssetValueText(DEFAULT_ASSET_VALUE_TEXT).input!;
const savedFor = (changes: Partial<AssetValueInput> = {}) => {
  const input = { ...BASE, ...changes };
  return assetValueSaved(input, simulateAssetValue(input));
};
const DEFAULT_SAVED = savedFor();
const shown = (data: ReportData, section: "inputs" | "results") =>
  data[section].map((field) => {
    const text = formatValue(field.value, field.format, field.decimals);
    return [field.label, text === "-" || !field.suffix ? text : `${text}${field.suffix}`];
  });
const stable = (data: ReportData) => ({ ...data, fileName: undefined, generatedAt: undefined });

async function allText(data: ReportData): Promise<string> {
  const pdf = await readPdf(data);
  const csv = readCsvExport(data, "Asset Value Simulation").map((file) => file.raw).join("\n");
  const workbook = await readXlsx(data);
  const cells: string[] = [];
  workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => cells.push(excelDisplay(cell)))));
  return [pdf.pages.join("\n"), csv, cells.join("\n")].join("\n");
}

const ASSET_DEFAULT_INPUTS = {
  propertyValue: 300000, ownershipPercent: 20, driftPercent: 5, volatilityPercent: 10, horizonYears: 5, confidence: 95, paths: 5000, seed: 12345,
};
const ASSET_DEFAULT_SCALARS = {
  shareValueToday: 60000, meanShareValue: 77069.97, valueAtRisk: 8018.13, expectedShortfall: 12476.9,
  propertyValueToday: 300000, meanPropertyValue: 385349.83, p5PropertyValue: 259905.83, p50PropertyValue: 373714.85, p95PropertyValue: 543963.55,
  p5ShareValue: 51981.17, p50ShareValue: 74742.97, p95ShareValue: 108792.71, tailCount: 250,
};

describe("saved form of a run", () => {
  it("inputs: as typed, with the seed; the antithetic key only when antithetic draws were chosen", () => {
    expect(DEFAULT_SAVED.inputs).toEqual(ASSET_DEFAULT_INPUTS);
    expect(Object.keys(DEFAULT_SAVED.inputs)).toEqual(Object.keys(ASSET_DEFAULT_INPUTS));
    const anti = savedFor({ antithetic: true });
    expect(anti.inputs).toEqual({ ...ASSET_DEFAULT_INPUTS, antithetic: true });
    expect(Object.keys(anti.inputs).at(-1)).toBe("antithetic");
  });

  it("results: keys in order (the first four plain numbers for the Vault card), money in whole cents, the reference values", () => {
    const { histogram, valueBands, ...scalars } = DEFAULT_SAVED.results;
    expect(scalars).toEqual(ASSET_DEFAULT_SCALARS);
    expect(Object.keys(DEFAULT_SAVED.results)).toEqual([...Object.keys(ASSET_DEFAULT_SCALARS), "histogram", "valueBands"]);
    for (const value of Object.values(scalars)) expect(Math.round((value as number) * 100) / 100).toBe(value);
    expect(Array.isArray(histogram) && Array.isArray(valueBands)).toBe(true);
  });

  it("30 histogram bars in whole cents counting every path, 61 value bands, never the paths, small", () => {
    const bars = DEFAULT_SAVED.results.histogram as Array<{ from: number; to: number; count: number }>;
    expect(bars).toHaveLength(30);
    expect(bars[0]).toEqual({ from: 156447.87, to: 179539.89, count: 1 });
    expect(bars[29]).toEqual({ from: 826116.46, to: 849208.48, count: 3 });
    expect(bars.reduce((sum, bar) => sum + bar.count, 0)).toBe(5000);
    for (const bar of bars) expect([Math.round(bar.from * 100) / 100, Math.round(bar.to * 100) / 100]).toEqual([bar.from, bar.to]);
    const bands = DEFAULT_SAVED.results.valueBands as Array<Record<string, number>>;
    expect(bands).toHaveLength(61);
    expect(bands[0]).toEqual({ years: 0, p5: 300000, p50: 300000, p95: 300000 });
    expect(bands[1]).toEqual({ years: 0.0833, p5: 287257.73, p50: 300957.49, p95: 315829.06 });
    expect(bands[12]).toEqual({ years: 1, p5: 266082.67, p50: 314498.09, p95: 368266.95 });
    expect(bands[60]).toEqual({ years: 5, p5: 259905.83, p50: 373714.85, p95: 543963.55 });
    expect(JSON.stringify(DEFAULT_SAVED).length).toBeLessThan(10000);
    expect(JSON.stringify(DEFAULT_SAVED)).not.toMatch(/"paths":\[|NaN|null/);
  });

  it("reopens exactly (a JSON round trip changes nothing); the same seed saves the same deal; other runs save their own numbers", () => {
    expect(JSON.parse(JSON.stringify(DEFAULT_SAVED))).toEqual(DEFAULT_SAVED);
    expect(savedFor()).toEqual(DEFAULT_SAVED);
    expect(savedFor({ confidence: 99 }).results).toMatchObject({ valueAtRisk: 15583.46, expectedShortfall: 18686.57, tailCount: 50 });
    expect(savedFor({ antithetic: true }).results).toMatchObject({ meanShareValue: 77064.35, valueAtRisk: 7810.26, expectedShortfall: 12636.21 });
    expect(savedFor({ paths: 10000 }).results).toMatchObject({ meanPropertyValue: 384667.56, expectedShortfall: 12551.05, tailCount: 500 });
  });

  it("sigma 0: one bar of 5,000 paths, and the certain gain saved as a negative loss in whole cents", () => {
    const flat = savedFor({ volatilityPercent: 0 });
    expect(flat.results).toMatchObject({ meanPropertyValue: 385207.63, p5PropertyValue: 385207.63, valueAtRisk: -17041.53, expectedShortfall: -17041.53 });
    expect(flat.results.histogram).toEqual([{ from: 385207.63, to: 385207.63, count: 5000 }]);
  });
});

describe("report builder", () => {
  const data = calculatorReportFor("Asset Value Simulation", DEFAULT_SAVED.inputs, DEFAULT_SAVED.results)!;

  it("is registered under the new deal type only; every other builder is still there and gives the same report as before", () => {
    expect(hasCalculatorReport("Asset Value Simulation")).toBe(true);
    for (const type of ["Asset value simulation", "Asset Value", "Black-Scholes", "Black-Scholes Reference"]) expect(hasCalculatorReport(type)).toBe(false);
    for (const type of ["Zakat", "Takaful", "Musharaka", "Mudaraba", "Murabaha", "Ijara", "Islamic Mortgage", "Sukuk Rate Risk", "Floating Rent Risk"]) {
      expect(hasCalculatorReport(type)).toBe(true);
    }
    for (const type of ["Bond", "Ijara Sukuk"]) expect(hasCalculatorReport(type)).toBe(false);
    const sukukInput = parseSukukRiskText(DEFAULT_SUKUK_RISK_TEXT).input!;
    const sukuk = sukukRiskSaved(sukukInput, simulateSukukRisk(sukukInput));
    expect(stable(calculatorReportFor("Sukuk Rate Risk", sukuk.inputs, sukuk.results)!)).toEqual(stable(sukukRateRiskReport(sukuk.inputs, sukuk.results)));
    const floatingInput = parseFloatingRiskText(DEFAULT_FLOATING_RISK_TEXT).input!;
    const floating = floatingRiskSaved(floatingInput, simulateFloatingRisk(floatingInput));
    expect(stable(calculatorReportFor("Floating Rent Risk", floating.inputs, floating.results)!)).toEqual(stable(floatingRentRiskReport(floating.inputs, floating.results)));
  });

  it("the inputs and results show exactly the numbers of the run", () => {
    expect(data.title).toBe("Asset Value Simulation Report");
    expect(data.subtitle).toContain("Geometric Brownian motion");
    expect(shown(data, "inputs")).toEqual([
      ["Property market value today", "300,000.00"], ["Your ownership share (%)", "20.00%"], ["Expected growth (drift, mu, % a year)", "5.00%"],
      ["Volatility (sigma, % a year)", "10.00%"], ["Horizon (years)", "5.00 yrs"], ["Confidence level", "95%"], ["Paths", "5,000"], ["Seed", "12345"],
      ["Antithetic draws", "No"],
    ]);
    expect(shown(data, "results")).toEqual([
      ["Property market value today", "300,000.00"], ["Your share's value today", "60,000.00"], ["Mean property value", "385,349.83"],
      ["Property value, 5th percentile (P5)", "259,905.83"], ["Property value, median (P50)", "373,714.85"], ["Property value, 95th percentile (P95)", "543,963.55"],
      ["Mean value of your share", "77,069.97"], ["Your share, 5th percentile (P5)", "51,981.17"], ["Your share, median (P50)", "74,742.97"],
      ["Your share, 95th percentile (P95)", "108,792.71"], ["Value at Risk of your share (95%)", "8,018.13"], ["Expected shortfall of your share (95%)", "12,476.90"],
      ["Results beyond the VaR level", "250"],
      ["Note", "Simulated property values are an assumption, not a forecast. Your share's value is your ownership share times the simulated market value. It does not change the buyout price agreed in your contract."],
    ]);
    const anti = calculatorReportFor("Asset Value Simulation", savedFor({ antithetic: true }).inputs, savedFor({ antithetic: true }).results)!;
    expect(Object.fromEntries(shown(anti, "inputs"))["Antithetic draws"]).toBe("Yes");
  });

  it("two tables and two PDF charts (property value as three lines, the histogram as 15 bars summing to 100%)", () => {
    expect(data.tables!.map((table) => [table.title, table.rows.length])).toEqual([["Property value percentiles", 61], ["Property value at the horizon: histogram", 30]]);
    const [line, bar] = data.charts!;
    expect(line.kind).toBe("line");
    expect(line.title).toBe("Property value: 5th, 50th and 95th percentiles");
    if (line.kind !== "line") throw new Error("line chart");
    expect(line.series.map((series) => [series.label, series.values.length])).toEqual([["95th percentile", 61], ["Median", 61], ["5th percentile", 61]]);
    expect([line.startLabel, line.endLabel, line.afterTable]).toEqual(["Today", "Year 5.00", 0]);
    if (bar.kind !== "bar") throw new Error("bar chart");
    expect(bar.title).toBe("Property value at the horizon");
    expect(bar.bars).toHaveLength(15);
    expect(bar.bars.reduce((sum, item) => sum + item.value, 0)).toBeCloseTo(100, 1);
    expect(bar.afterTable).toBe(1);
  });

  it("sigma 0: VaR and ES read \"No loss at 95%\", as on the page", () => {
    const flat = savedFor({ volatilityPercent: 0 });
    const results = Object.fromEntries(shown(calculatorReportFor("Asset Value Simulation", flat.inputs, flat.results)!, "results"));
    expect(results["Value at Risk of your share (95%)"]).toBe("No loss at 95%");
    expect(results["Expected shortfall of your share (95%)"]).toBe("No loss at 95%");
  });

  it("the real PDF, CSV and Excel carry the numbers, the chart titles and the notes; nothing broken", async () => {
    const pdf = await readPdf(data);
    const text = pdf.pages.join("\n");
    for (const part of [
      "Asset Value Simulation Report", "8,018.13", "12,476.90", "385,349.83", "Property value: 5th, 50th and 95th percentiles",
      "Property value at the horizon", "Simulated property values", "Simulation for education only.",
    ]) {
      expect(text).toContain(part);
    }
    const csv = readCsvExport(data, "Asset Value Simulation");
    expect(csvSummaryValue(csv, "Key results", "Note")).toContain("It does not change the buyout price agreed in your contract.");
    expect(csvSummaryValue(csv, "Key results", "Value at Risk of your share (95%)")).toBe("8018.13");
    expect(csvSummaryValue(csv, "Inputs", "Seed")).toBe("12345");
    expect(csvSummaryValue(csv, "Inputs", "Antithetic draws")).toBe("No");
    const workbook = await readXlsx(data);
    expect(excelDisplay(xlsxSummaryCell(workbook, "Key results", "Mean value of your share")!)).toBe("77,069.97");
    expect(await allText(data)).not.toMatch(BAD_TEXT);
    expect(await allText(data)).not.toMatch(/Black-Scholes/);
  });
});

describe("old or incomplete deals open safely", () => {
  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ["empty", {}, {}],
    ["null inputs and results", null as unknown as Record<string, unknown>, null as unknown as Record<string, unknown>],
    ["inputs only", { ...DEFAULT_SAVED.inputs }, {}],
    ["numbers saved as text", { propertyValue: "300000", confidence: "99", seed: "7", antithetic: "true" }, { shareValueToday: "60000", valueAtRisk: "12.5" }],
    ["broken values", { propertyValue: { a: 1 }, confidence: 90, seed: 1.5, horizonYears: [1], antithetic: 1 },
      { shareValueToday: { x: 1 }, valueAtRisk: "abc", expectedShortfall: null, p5PropertyValue: Number.NaN, histogram: "x", valueBands: { a: 1 } }],
    ["broken rows", DEFAULT_SAVED.inputs,
      { histogram: [null, 3, { from: "a", to: {}, count: -1 }, { from: 1, to: 2, count: 4 }], valueBands: [[1], { years: 1, p5: "x" }, null] }],
  ])("%s: \"-\" for anything missing, never NaN or [object Object]", async (_name, inputs, results) => {
    const report = assetValueReport(inputs, results);
    const values = [...shown(report, "inputs"), ...shown(report, "results")].map(([, value]) => value);
    for (const value of values) expect(value).not.toMatch(BAD_TEXT);
    expect(await allText(report)).not.toMatch(BAD_TEXT);
  });

  it("an empty deal: \"-\" for every value (antithetic says No), no tables, no charts, the advice note kept", () => {
    const report = assetValueReport({}, {});
    const inputs = shown(report, "inputs");
    expect(inputs.slice(0, -1).every(([, value]) => value === "-")).toBe(true);
    expect(inputs.at(-1)).toEqual(["Antithetic draws", "No"]);
    expect(shown(report, "results").slice(0, -1).every(([, value]) => value === "-")).toBe(true);
    expect(report.tables).toBeUndefined();
    expect(report.charts).toBeUndefined();
    expect(report.disclaimer).toContain("Not financial, investment or Shariah advice.");
  });

  it("unknown confidence: plain VaR and ES labels", () => {
    const report = Object.fromEntries(shown(assetValueReport({ confidence: 90 }, { valueAtRisk: "12.5", expectedShortfall: -1 }), "results"));
    expect(report["Value at Risk of your share"]).toBe("12.50");
    expect(report["Expected shortfall of your share"]).toBe("No loss at this level");
  });
});
