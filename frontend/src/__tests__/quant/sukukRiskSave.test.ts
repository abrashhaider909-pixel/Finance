/**
 * QUANT-1B: the saved form of a Sukuk rate risk run and its report builder (PDF, CSV, Excel),
 * including old or incomplete deals. The expected numbers are the 1A reference values (checked
 * outside the repo with an independent implementation).
 */
import { describe, expect, it } from "vitest";
import { calculatorReportFor, hasCalculatorReport } from "../../lib/calculatorReports";
import { formatValue, type ReportData } from "../../lib/pdfReport";
import { DEFAULT_SUKUK_RISK_TEXT, parseSukukRiskText, simulateSukukRisk, type SukukRiskInput } from "../../lib/quant/sukukRisk";
import { FAN_POINTS, cents, fanPointIndexes, sukukRateRiskReport, sukukRiskSaved } from "../../lib/quant/sukukRiskReport";
import { BAD_TEXT, csvSummaryValue, excelDisplay, readCsvExport, readPdf, readXlsx, xlsxSummaryCell } from "../helpers/readers";

const BASE: SukukRiskInput = parseSukukRiskText(DEFAULT_SUKUK_RISK_TEXT).input!;
const savedFor = (changes: Partial<SukukRiskInput> = {}) => {
  const input = { ...BASE, ...changes };
  return sukukRiskSaved(input, simulateSukukRisk(input));
};
const DEFAULT_SAVED = savedFor();
const shown = (data: ReportData, section: "inputs" | "results") =>
  data[section].map((field) => {
    const text = formatValue(field.value, field.format, field.decimals);
    return [field.label, text === "-" || !field.suffix ? text : `${text}${field.suffix}`];
  });

async function allText(data: ReportData): Promise<string> {
  const pdf = await readPdf(data);
  const csv = readCsvExport(data, "Sukuk Rate Risk").map((file) => file.raw).join("\n");
  const workbook = await readXlsx(data);
  const cells: string[] = [];
  workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => cells.push(excelDisplay(cell)))));
  return [pdf.pages.join("\n"), csv, cells.join("\n")].join("\n");
}

describe("saved form of a run", () => {
  it("inputs: every model input, as typed (rates and percentages unchanged)", () => {
    expect(DEFAULT_SAVED.inputs).toEqual({
      face: 1000, rentalRatePercent: 6, currentYieldPercent: 5, years: 10, frequency: 2, meanReversion: 0.1,
      longRunRatePercent: 5, volatilityPercent: 1, horizonMonths: 12, paths: 5000, seed: 12345, confidence: 95,
    });
  });

  it("results: the keys in order, money in whole cents, equal to the 1A reference values", () => {
    expect(Object.keys(DEFAULT_SAVED.results)).toEqual([
      "baseValue", "meanValue", "valueAtRisk", "expectedShortfall", "p5", "p50", "p95", "tailCount", "histogram", "fanBands",
    ]);
    expect(DEFAULT_SAVED.results).toMatchObject({
      baseValue: 1084.16, meanValue: 1138.19, valueAtRisk: 26.57, expectedShortfall: 45.76,
      p5: 1057.59, p50: 1137.11, p95: 1222.38, tailCount: 250,
    });
    const ninetyNine = savedFor({ confidence: 99 });
    expect(ninetyNine.results).toMatchObject({ valueAtRisk: 62.16, expectedShortfall: 73.73, tailCount: 50 });
    for (const key of ["baseValue", "meanValue", "valueAtRisk", "expectedShortfall", "p5", "p50", "p95"]) {
      const value = DEFAULT_SAVED.results[key] as number;
      expect(Math.round(value * 100) / 100).toBe(value);
    }
  });

  it("about 30 histogram bars in whole cents, counting every path; 5 fan points; never the paths", () => {
    const bars = DEFAULT_SAVED.results.histogram as Array<{ from: number; to: number; count: number }>;
    expect(bars).toHaveLength(30);
    expect(bars.reduce((total, bar) => total + bar.count, 0)).toBe(5000);
    expect(bars[0]).toEqual({ from: 985.14, to: 998.02, count: 3 });
    expect(bars[29]).toEqual({ from: 1358.79, to: 1371.68, count: 1 });
    for (const bar of bars) {
      expect(Object.keys(bar)).toEqual(["from", "to", "count"]);
      expect(Math.round(bar.from * 100) / 100).toBe(bar.from);
      expect(Math.round(bar.to * 100) / 100).toBe(bar.to);
    }
    expect(DEFAULT_SAVED.results.fanBands).toEqual([
      { month: 0, p5: 5, p50: 5, p95: 5 },
      { month: 3, p5: 4.1849, p50: 5.0058, p95: 5.8566 },
      { month: 6, p5: 3.8304, p50: 5.0063, p95: 6.202 },
      { month: 9, p5: 3.623, p50: 5.0066, p95: 6.4131 },
      { month: 12, p5: 3.4118, p50: 4.9914, p95: 6.6091 },
    ]);
    expect(FAN_POINTS).toBe(5);
    expect(fanPointIndexes(52)).toEqual([0, 13, 26, 39, 52]);
    expect(fanPointIndexes(13)).toEqual([0, 3, 7, 10, 13]);
    expect(fanPointIndexes(4)).toEqual([0, 1, 2, 3, 4]);
    const size = JSON.stringify(DEFAULT_SAVED).length;
    expect(size).toBeLessThan(4000);
    expect(JSON.stringify(savedFor({ paths: 10000 })).length).toBeLessThan(4000);
  });

  it("reopens exactly: a JSON round trip changes nothing; the same seed saves the same deal", () => {
    expect(JSON.parse(JSON.stringify(DEFAULT_SAVED))).toEqual(DEFAULT_SAVED);
    expect(savedFor()).toEqual(DEFAULT_SAVED);
  });

  it("cents: rounds to whole cents and never saves -0", () => {
    expect(cents(26.567962)).toBe(26.57);
    expect(cents(-53.8210067)).toBe(-53.82);
    expect(Object.is(cents(-0.001), 0)).toBe(true);
    expect(cents(1.005e12)).toBe(1.005e12);
  });

  it("sigma 0: a gain is saved as a negative number; one histogram bar; a flat fan", () => {
    const saved = savedFor({ volatilityPercent: 0 });
    expect(saved.results).toMatchObject({ baseValue: 1077.95, valueAtRisk: -53.82, expectedShortfall: -53.82, p5: 1131.77 });
    expect(saved.results.histogram).toEqual([{ from: 1131.77, to: 1131.77, count: 5000 }]);
    expect((saved.results.fanBands as Array<{ p50: number }>).every((row) => row.p50 === 5)).toBe(true);
  });

  it("1-month and 3-month horizons save their own months", () => {
    expect((savedFor({ horizonMonths: 1 }).results.fanBands as Array<{ month: number }>).map((row) => row.month)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect((savedFor({ horizonMonths: 3 }).results.fanBands as Array<{ month: number }>).map((row) => row.month)).toEqual([0, 0.69, 1.62, 2.31, 3]);
  });
});

describe("report builder", () => {
  const data = calculatorReportFor("Sukuk Rate Risk", DEFAULT_SAVED.inputs, DEFAULT_SAVED.results)!;

  it("is registered under the new deal type only; Bond and Ijara Sukuk still have no builder", () => {
    expect(hasCalculatorReport("Sukuk Rate Risk")).toBe(true);
    expect(hasCalculatorReport("Bond")).toBe(false);
    expect(hasCalculatorReport("Ijara Sukuk")).toBe(false);
    expect(hasCalculatorReport("Sukuk rate risk")).toBe(false);
    for (const type of ["Zakat", "Takaful", "Musharaka", "Mudaraba", "Murabaha", "Ijara", "Islamic Mortgage"]) {
      expect(hasCalculatorReport(type)).toBe(true);
    }
  });

  it("the inputs and results show exactly the numbers of the run", () => {
    expect(data.title).toBe("Sukuk Rate Risk Report");
    expect(shown(data, "inputs")).toEqual([
      ["Face value", "1,000.00"], ["Rental rate (% a year)", "6.00%"], ["Current yield (% a year)", "5.00%"],
      ["Years to maturity", "10.00 yrs"], ["Payment frequency", "Semiannual"], ["Mean reversion speed (a)", "0.1000"],
      ["Long-run rate (b, % a year)", "5.00%"], ["Rate volatility (sigma, % a year)", "1.00%"], ["Horizon", "1 year"],
      ["Confidence level", "95%"], ["Paths", "5,000"], ["Seed", "12345"],
    ]);
    expect(shown(data, "results")).toEqual([
      ["Base value today", "1,084.16"], ["Mean value at the horizon", "1,138.19"], ["Value at Risk (95%)", "26.57"],
      ["Expected shortfall (95%)", "45.76"], ["5th percentile value (P5)", "1,057.59"], ["Median value (P50)", "1,137.11"],
      ["95th percentile value (P95)", "1,222.38"], ["Results beyond the VaR level", "250"],
      ["Note", "Base value uses the model's rate curve, so it can differ slightly from the Bond & Sukuk page unless volatility is 0."],
    ]);
    expect(data.disclaimer).toBe(
      "Simulation for education only. Not financial, investment or Shariah advice. Results depend entirely on the assumptions you enter, and real rates and prices can move outside every simulated range.",
    );
  });

  it("two tables and two PDF charts (fan as three lines, histogram as 15 bars summing to 100%)", () => {
    expect(data.tables?.map((table) => [table.title, table.rows.length])).toEqual([
      ["Short rate percentiles (% a year)", 5], ["Value at the horizon: histogram", 30],
    ]);
    const [fan, bars] = data.charts!;
    expect(fan.kind).toBe("line");
    if (fan.kind === "line") {
      expect(fan.series.map((series) => [series.label, series.values.length, Boolean(series.dashed)])).toEqual([
        ["95th percentile", 5, true], ["Median", 5, false], ["5th percentile", 5, true],
      ]);
      expect([fan.startLabel, fan.endLabel, fan.afterTable]).toEqual(["Today", "1 year", 0]);
    }
    expect(bars.kind).toBe("bar");
    if (bars.kind === "bar") {
      expect(bars.bars).toHaveLength(15);
      expect(bars.bars[0].label).toBe("985.14 to 1,010.91");
      expect(bars.bars.reduce((total, bar) => total + bar.value, 0)).toBeCloseTo(100, 1);
      expect(bars.afterTable).toBe(1);
    }
  });

  it("sigma 0: VaR and ES read \"No loss at 95%\", as on the page", () => {
    const saved = savedFor({ volatilityPercent: 0 });
    const zero = calculatorReportFor("Sukuk Rate Risk", saved.inputs, saved.results)!;
    expect(shown(zero, "results").slice(2, 4)).toEqual([["Value at Risk (95%)", "No loss at 95%"], ["Expected shortfall (95%)", "No loss at 95%"]]);
  });

  it("the real PDF, CSV and Excel carry the numbers, the charts' titles and the note; nothing broken", async () => {
    const pdf = await readPdf(data);
    const text = pdf.pages.join("\n");
    for (const part of ["Sukuk Rate Risk Report", "26.57", "45.76", "1,084.16", "Short rate paths: 5th, 50th and 95th percentiles", "Value at the horizon", "Simulation for education only."]) {
      expect(text).toContain(part);
    }
    const csv = readCsvExport(data, "Sukuk Rate Risk");
    expect(csvSummaryValue(csv, "Key results", "Value at Risk (95%)")).toBe("26.57");
    expect(csvSummaryValue(csv, "Inputs", "Seed")).toBe("12345");
    const workbook = await readXlsx(data);
    expect(excelDisplay(xlsxSummaryCell(workbook, "Key results", "Base value today")!)).toBe("1,084.16");
    expect(await allText(data)).not.toMatch(BAD_TEXT);
  });
});

describe("old or incomplete deals open safely", () => {
  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ["empty", {}, {}],
    ["null inputs and results", null as unknown as Record<string, unknown>, null as unknown as Record<string, unknown>],
    ["inputs only", { ...DEFAULT_SAVED.inputs }, {}],
    ["numbers saved as text", { face: "1000", confidence: "99", seed: "7" }, { baseValue: "1084.16", valueAtRisk: "12.5" }],
    ["broken values", { face: { a: 1 }, confidence: 90, seed: 1.5, frequency: 3, horizonMonths: 6, years: [1] },
      { baseValue: { x: 1 }, valueAtRisk: "abc", expectedShortfall: null, p5: Number.NaN, histogram: "x", fanBands: { a: 1 } }],
    ["broken rows", DEFAULT_SAVED.inputs,
      { histogram: [null, 3, { from: "a", to: {}, count: -1 }, { from: 1, to: 2, count: 4 }], fanBands: [[1], { month: 0, p5: "x" }, null] }],
  ])("%s: \"-\" for anything missing, never NaN or [object Object]", async (_name, inputs, results) => {
    const data = sukukRateRiskReport(inputs, results);
    const values = [...shown(data, "inputs"), ...shown(data, "results")].map(([, value]) => value);
    for (const value of values) expect(value).not.toMatch(BAD_TEXT);
    expect(await allText(data)).not.toMatch(BAD_TEXT);
  });

  it("an empty deal: every value \"-\", no tables, no charts, the advice note kept", () => {
    const data = sukukRateRiskReport({}, {});
    expect(shown(data, "inputs").every(([, value]) => value === "-")).toBe(true);
    expect(shown(data, "results").slice(0, 8).every(([, value]) => value === "-")).toBe(true);
    expect(data.tables).toBeUndefined();
    expect(data.charts).toBeUndefined();
    expect(data.disclaimer).toContain("Not financial, investment or Shariah advice.");
  });

  it("unknown confidence: plain VaR and ES labels; numbers saved as text still show", () => {
    const data = sukukRateRiskReport({ confidence: 90 }, { valueAtRisk: "12.5", expectedShortfall: -1 });
    expect(shown(data, "results").slice(2, 4)).toEqual([["Value at Risk", "12.50"], ["Expected shortfall", "No loss at this level"]]);
  });
});
