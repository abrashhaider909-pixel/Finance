/**
 * QUANT-1C: what a Floating rent risk run saves, and its report (PDF, CSV, Excel, share page).
 *
 * Saved (deal type "Floating Rent Risk"):
 * - inputs: the run's inputs as typed (numbers; finance type and payment method as text). Cap,
 *   floor and monthly income are saved only when they were typed.
 * - results: summary only, never the simulated paths. Money in whole cents: baseTotalRent,
 *   meanTotalRent, valueAtRisk, expectedShortfall (extra rent compared with the base case),
 *   baseTotalPaid, baseHighestPayment, p5TotalRent, p50TotalRent, p95TotalRent, meanTotalPaid,
 *   highestPaymentP5, highestPaymentP50, highestPaymentP95; tailCount; with an income also
 *   basePaymentToIncome, incomeP5, incomeP50, incomeP95 and shareAbovePercent (% to 2 decimals);
 *   histogram (about 30 bars of { from, to, count } of total rent, edges in whole cents);
 *   kiborBands (one row per year of { year, p5, p50, p95 }, KIBOR in % a year to 4 decimals).
 * The first four results are plain numbers, so the Vault card and the Dashboard show them; the
 * arrays are skipped there.
 *
 * The report reads only saved values (it never re-simulates), so the live export, the Vault and
 * the share page of a deal show the same numbers. Old or incomplete deals print "-" for anything
 * missing or broken.
 */
import { RISK_LAB_FLOATING as F, RISK_LAB_SCREEN } from "../glossary";
import { formatValue, toFiniteNumber, type ReportChart, type ReportData, type ReportField, type ReportTable } from "../pdfReport";
import type { FloatingRiskInput, FloatingRiskResult } from "./floatingRentRisk";
import { cents } from "./sukukRiskReport";

type Values = Record<string, unknown>;

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export type FloatingRiskSaved = { inputs: Record<string, number | string>; results: Record<string, unknown> };

/** The saved form of one run. */
export function floatingRiskSaved(input: FloatingRiskInput, result: FloatingRiskResult): FloatingRiskSaved {
  const { histogram, fan, base } = result;
  const half = histogram.width / 2;
  const inputs: Record<string, number | string> = {
    propertyPrice: input.propertyPrice,
    downPaymentPercent: input.downPaymentPercent,
    tenureYears: input.tenureYears,
    financeType: input.financeType,
    paymentMethod: input.paymentMethod,
    startingKiborPercent: input.startingKiborPercent,
    longRunKiborPercent: input.longRunKiborPercent,
    marginPercent: input.marginPercent,
  };
  if (input.capPercent !== null) inputs.capPercent = input.capPercent;
  if (input.floorPercent !== null) inputs.floorPercent = input.floorPercent;
  inputs.meanReversion = input.meanReversion;
  inputs.volatilityPercent = input.volatilityPercent;
  inputs.paths = input.paths;
  inputs.seed = input.seed;
  inputs.confidence = input.confidence;
  if (input.monthlyIncome !== null) inputs.monthlyIncome = input.monthlyIncome;

  const results: Record<string, unknown> = {
    baseTotalRent: cents(base.totalRent),
    meanTotalRent: cents(result.meanTotalRent),
    valueAtRisk: cents(result.valueAtRisk),
    expectedShortfall: cents(result.expectedShortfall),
    baseTotalPaid: cents(base.totalPaid),
    baseHighestPayment: cents(base.highestPayment),
    p5TotalRent: cents(result.totalRent.p5),
    p50TotalRent: cents(result.totalRent.p50),
    p95TotalRent: cents(result.totalRent.p95),
    meanTotalPaid: cents(result.meanTotalPaid),
    highestPaymentP5: cents(result.highestPayment.p5),
    highestPaymentP50: cents(result.highestPayment.p50),
    highestPaymentP95: cents(result.highestPayment.p95),
    tailCount: result.tailCount,
  };
  if (result.income) {
    results.basePaymentToIncome = base.incomePercent === null ? null : round(base.incomePercent, 2);
    results.incomeP5 = round(result.income.p5, 2);
    results.incomeP50 = round(result.income.p50, 2);
    results.incomeP95 = round(result.income.p95, 2);
    results.shareAbovePercent = round(result.income.shareAbovePercent, 2);
  }
  results.histogram = histogram.centers.map((center, index) => ({
    from: cents(center - half),
    to: cents(center + half),
    count: histogram.counts[index],
  }));
  results.kiborBands = fan.years.map((year, index) => ({
    year,
    p5: round(fan.p5[index], 4),
    p50: round(fan.p50[index], 4),
    p95: round(fan.p95[index], 4),
  }));
  return { inputs, results };
}

function rowsOf(value: unknown): Values[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Values => typeof row === "object" && row !== null && !Array.isArray(row));
}

function confidenceOf(inputs: Values): number | null {
  const value = toFiniteNumber(inputs.confidence);
  return value === 95 || value === 99 ? value : null;
}

/** Extra rent as money, or "No extra rent at 95%" when it is 0 or less, or "-" when missing. */
function lossField(label: string, value: unknown, confidence: number | null): ReportField {
  const number = toFiniteNumber(value);
  if (number === null) return { label, value: null, format: "money" };
  if (number > 0) return { label, value: number, format: "money" };
  return { label, value: confidence === null ? F.noLossUnknown : F.noLoss(confidence), format: "text" };
}

function textOf(value: unknown, allowed: readonly string[]): string | null {
  return typeof value === "string" && allowed.includes(value) ? value : null;
}

/** Report data for a saved Floating Rent Risk deal. */
export function floatingRentRiskReport(inputs: Values, results: Values): ReportData {
  const safeInputs = inputs ?? {};
  const safeResults = results ?? {};
  const confidence = confidenceOf(safeInputs);
  const seed = toFiniteNumber(safeInputs.seed);
  const method = textOf(safeInputs.paymentMethod, ["equal", "level"]);
  const has = (key: string) => Object.prototype.hasOwnProperty.call(safeResults, key);
  const withIncome = safeInputs.monthlyIncome !== undefined || has("incomeP50");

  const bandRows = rowsOf(safeResults.kiborBands).map((row) => ({
    year: toFiniteNumber(row.year),
    p5: toFiniteNumber(row.p5),
    p50: toFiniteNumber(row.p50),
    p95: toFiniteNumber(row.p95),
  }));
  const histogramRows = rowsOf(safeResults.histogram).map((row) => ({
    from: toFiniteNumber(row.from),
    to: toFiniteNumber(row.to),
    count: toFiniteNumber(row.count),
  }));

  const tables: ReportTable[] = [];
  const charts: ReportChart[] = [];
  const T = F.report;
  if (bandRows.length) {
    tables.push({
      title: T.kiborTable.title,
      columns: [
        { key: "year", label: T.kiborTable.year, format: "number", decimals: 0 },
        { key: "p5", label: T.kiborTable.p5, format: "percent" },
        { key: "p50", label: T.kiborTable.p50, format: "percent" },
        { key: "p95", label: T.kiborTable.p95, format: "percent" },
      ],
      rows: bandRows,
    });
    const complete = bandRows.filter((row) => row.p5 !== null && row.p50 !== null && row.p95 !== null);
    if (complete.length >= 2) {
      const lastYear = complete[complete.length - 1].year;
      charts.push({
        kind: "line",
        title: F.fanChart.title,
        note: T.fanNote,
        series: [
          { label: T.kiborTable.p95, values: complete.map((row) => row.p95 as number), dashed: true },
          { label: T.kiborTable.p50, values: complete.map((row) => row.p50 as number) },
          { label: T.kiborTable.p5, values: complete.map((row) => row.p5 as number), dashed: true },
        ],
        startLabel: T.start,
        endLabel: T.end(lastYear === null ? "-" : formatValue(lastYear, "number", 0)),
        afterTable: tables.length - 1,
      });
    }
  }
  if (histogramRows.length) {
    tables.push({
      title: T.histogramTable.title,
      columns: [
        { key: "from", label: T.histogramTable.from, format: "money" },
        { key: "to", label: T.histogramTable.to, format: "money" },
        { key: "count", label: T.histogramTable.count, format: "number", decimals: 0 },
      ],
      rows: histogramRows,
    });
    const counted = histogramRows.filter((row) => row.count !== null && row.count >= 0);
    const total = counted.reduce((sum, row) => sum + (row.count as number), 0);
    if (total > 0) {
      // Pairs of bars, so the chart fits on one page (one row per bar in the PDF).
      const bars: Array<{ label: string; value: number }> = [];
      for (let index = 0; index < counted.length; index += 2) {
        const first = counted[index];
        const second = counted[index + 1];
        const count = (first.count as number) + (second ? (second.count as number) : 0);
        const to = second ? second.to : first.to;
        bars.push({ label: `${formatValue(first.from, "money")} to ${formatValue(to, "money")}`, value: round((count / total) * 100, 2) });
      }
      charts.push({ kind: "bar", title: F.histogramChart.title, note: T.histogramNote, bars, afterTable: tables.length - 1 });
    }
  }

  const optionalPercent = (label: string, key: string): ReportField =>
    safeInputs[key] === undefined ? { label, value: "None", format: "text" } : { label, value: safeInputs[key], format: "percent" };

  const C = F.cards;
  const resultFields: ReportField[] = [
    { label: C.baseTotalRent, value: safeResults.baseTotalRent, format: "money" },
    { label: C.baseTotalPaid, value: safeResults.baseTotalPaid, format: "money" },
    { label: C.baseHighestPayment, value: safeResults.baseHighestPayment, format: "money" },
    ...(withIncome ? [{ label: C.basePaymentToIncome, value: safeResults.basePaymentToIncome, format: "percent" } as ReportField] : []),
    { label: C.meanTotalRent, value: safeResults.meanTotalRent, format: "money" },
    { label: C.p5TotalRent, value: safeResults.p5TotalRent, format: "money" },
    { label: C.p50TotalRent, value: safeResults.p50TotalRent, format: "money" },
    { label: C.p95TotalRent, value: safeResults.p95TotalRent, format: "money" },
    lossField(confidence === null ? F.valueAtRisk : C.valueAtRisk(confidence), safeResults.valueAtRisk, confidence),
    lossField(confidence === null ? F.expectedShortfall : C.expectedShortfall(confidence), safeResults.expectedShortfall, confidence),
    { label: C.meanTotalPaid, value: safeResults.meanTotalPaid, format: "money" },
    { label: C.highestP5, value: safeResults.highestPaymentP5, format: "money" },
    { label: C.highestP50, value: safeResults.highestPaymentP50, format: "money" },
    { label: C.highestP95, value: safeResults.highestPaymentP95, format: "money" },
    ...(withIncome
      ? ([
          { label: C.incomeP5, value: safeResults.incomeP5, format: "percent" },
          { label: C.incomeP50, value: safeResults.incomeP50, format: "percent" },
          { label: C.incomeP95, value: safeResults.incomeP95, format: "percent" },
          { label: C.shareAbove, value: safeResults.shareAbovePercent, format: "percent" },
        ] as ReportField[])
      : []),
    { label: F.tailCount, value: safeResults.tailCount, format: "number", decimals: 0 },
    { label: "Note", value: `${F.baseCase} ${F.assumption}`, format: "text" },
  ];

  return {
    title: F.report.title,
    subtitle: F.intro,
    inputs: [
      { label: F.fields.propertyPrice, value: safeInputs.propertyPrice, format: "money" },
      { label: F.fields.downPaymentPercent, value: safeInputs.downPaymentPercent, format: "percent" },
      { label: F.fields.tenureYears, value: safeInputs.tenureYears, format: "number", decimals: 0, suffix: " yrs" },
      { label: F.fields.financeType, value: textOf(safeInputs.financeType, ["Ijara", "Diminishing Musharakah"]) },
      { label: F.fields.paymentMethod, value: method === null ? null : F.methods[method] },
      { label: F.fields.startingKibor, value: safeInputs.startingKiborPercent, format: "percent" },
      { label: F.fields.longRunKibor, value: safeInputs.longRunKiborPercent, format: "percent" },
      { label: F.fields.margin, value: safeInputs.marginPercent, format: "percent" },
      optionalPercent(F.fields.cap, "capPercent"),
      optionalPercent(F.fields.floor, "floorPercent"),
      { label: F.fields.meanReversion, value: safeInputs.meanReversion, format: "number", decimals: 4 },
      { label: F.fields.volatility, value: safeInputs.volatilityPercent, format: "percent" },
      { label: F.fields.confidence, value: confidence, format: "percent", decimals: 0 },
      ...(withIncome ? [{ label: F.fields.income, value: safeInputs.monthlyIncome, format: "money" } as ReportField] : []),
      { label: F.fields.paths, value: safeInputs.paths, format: "number", decimals: 0 },
      { label: F.fields.seed, value: seed !== null && Number.isInteger(seed) ? String(seed) : null },
    ],
    results: resultFields,
    ...(tables.length ? { tables } : {}),
    ...(charts.length ? { charts } : {}),
    disclaimer: RISK_LAB_SCREEN.sukuk.advice,
    fileName: `noorfinance-floating-rent-risk-${new Date().toISOString().slice(0, 10)}`,
  };
}
