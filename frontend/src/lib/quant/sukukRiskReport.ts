/**
 * QUANT-1B: what a Sukuk rate risk run saves, and its report (PDF, CSV, Excel, share page).
 *
 * Saved (deal type "Sukuk Rate Risk"):
 * - inputs: the run's inputs as numbers, exactly as typed (rates and percentages unchanged).
 * - results: summary only, never the simulated paths. Money in whole cents: baseValue, meanValue,
 *   valueAtRisk, expectedShortfall, p5, p50, p95; tailCount; histogram (about 30 bars of
 *   { from, to, count }, edges in whole cents); fanBands (5 points of { month, p5, p50, p95 },
 *   rates in % a year to 4 decimals, months to 2 decimals).
 * The first four results are plain numbers, so the Vault card and the Dashboard show them; the
 * arrays are skipped there.
 *
 * The report reads only saved values (it never re-simulates), so the live export, the Vault and
 * the share page of a deal show the same numbers. Old or incomplete deals print "-" for anything
 * missing or broken.
 */
import { RISK_LAB_SCREEN, SUKUK_RISK_REPORT as R } from "../glossary";
import { formatValue, toFiniteNumber, type ReportChart, type ReportData, type ReportField, type ReportTable } from "../pdfReport";
import type { SukukRiskInput, SukukRiskResult } from "./sukukRisk";

const S = RISK_LAB_SCREEN.sukuk;

type Values = Record<string, unknown>;

/** Whole cents; never -0. */
export function cents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Number of fan chart points saved (today, then each quarter of the horizon). */
export const FAN_POINTS = 5;

/** The step indexes saved for the fan chart: 0, 1/4, 1/2, 3/4 and all of the steps. */
export function fanPointIndexes(steps: number): number[] {
  return [...new Set(Array.from({ length: FAN_POINTS }, (_, index) => Math.round((index * steps) / (FAN_POINTS - 1))))];
}

export type SukukRiskSaved = { inputs: Record<string, number>; results: Record<string, unknown> };

/** The saved form of one run. */
export function sukukRiskSaved(input: SukukRiskInput, result: SukukRiskResult): SukukRiskSaved {
  const { histogram, fan } = result;
  const half = histogram.width / 2;
  return {
    inputs: {
      face: input.face,
      rentalRatePercent: input.rentalRatePercent,
      currentYieldPercent: input.currentYieldPercent,
      years: input.years,
      frequency: input.frequency,
      meanReversion: input.meanReversion,
      longRunRatePercent: input.longRunRatePercent,
      volatilityPercent: input.volatilityPercent,
      horizonMonths: input.horizonMonths,
      paths: input.paths,
      seed: input.seed,
      confidence: input.confidence,
    },
    results: {
      baseValue: cents(result.baseValue),
      meanValue: cents(result.meanValue),
      valueAtRisk: cents(result.valueAtRisk),
      expectedShortfall: cents(result.expectedShortfall),
      p5: cents(result.p5),
      p50: cents(result.p50),
      p95: cents(result.p95),
      tailCount: result.tailCount,
      histogram: histogram.centers.map((center, index) => ({
        from: cents(center - half),
        to: cents(center + half),
        count: histogram.counts[index],
      })),
      fanBands: fanPointIndexes(result.steps).map((step) => ({
        month: round(fan.months[step], 2),
        p5: round(fan.p5[step], 4),
        p50: round(fan.p50[step], 4),
        p95: round(fan.p95[step], 4),
      })),
    },
  };
}

function rowsOf(value: unknown): Values[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Values => typeof row === "object" && row !== null && !Array.isArray(row));
}

/** 95 or 99, else null (old or broken deals). */
function confidenceOf(inputs: Values): number | null {
  const value = toFiniteNumber(inputs.confidence);
  return value === 95 || value === 99 ? value : null;
}

function choice(map: Readonly<Record<number, string>>, value: unknown): string | null {
  const number = toFiniteNumber(value);
  return number !== null && Object.prototype.hasOwnProperty.call(map, number) ? map[number] : null;
}

/** A loss as money, or "No loss at 95%" when it is 0 or less (as on the page), or "-" when missing. */
function lossField(label: string, value: unknown, confidence: number | null): ReportField {
  const number = toFiniteNumber(value);
  if (number === null) return { label, value: null, format: "money" };
  if (number > 0) return { label, value: number, format: "money" };
  return { label, value: confidence === null ? R.noLossUnknown : S.noLoss(confidence), format: "text" };
}

/** Report data for a saved Sukuk Rate Risk deal. */
export function sukukRateRiskReport(inputs: Values, results: Values): ReportData {
  const safeInputs = inputs ?? {};
  const safeResults = results ?? {};
  const confidence = confidenceOf(safeInputs);
  const seed = toFiniteNumber(safeInputs.seed);
  const horizon = choice(S.horizons, safeInputs.horizonMonths);

  const fanRows = rowsOf(safeResults.fanBands).map((row) => ({
    month: toFiniteNumber(row.month),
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
  if (fanRows.length) {
    tables.push({
      title: R.fanTable.title,
      columns: [
        { key: "month", label: R.fanTable.month, format: "number", decimals: 2 },
        { key: "p5", label: R.fanTable.p5, format: "percent" },
        { key: "p50", label: R.fanTable.p50, format: "percent" },
        { key: "p95", label: R.fanTable.p95, format: "percent" },
      ],
      rows: fanRows,
    });
    const complete = fanRows.filter((row) => row.p5 !== null && row.p50 !== null && row.p95 !== null);
    if (complete.length >= 2) {
      const lastMonth = complete[complete.length - 1].month;
      charts.push({
        kind: "line",
        title: R.fanChart.title,
        note: R.fanChart.note,
        series: [
          { label: R.fanTable.p95, values: complete.map((row) => row.p95 as number), dashed: true },
          { label: R.fanTable.p50, values: complete.map((row) => row.p50 as number) },
          { label: R.fanTable.p5, values: complete.map((row) => row.p5 as number), dashed: true },
        ],
        startLabel: R.fanChart.start,
        endLabel: horizon ?? `${formatValue(lastMonth, "number", 2)} months`,
        afterTable: tables.length - 1,
      });
    }
  }
  if (histogramRows.length) {
    tables.push({
      title: R.histogramTable.title,
      columns: [
        { key: "from", label: R.histogramTable.from, format: "money" },
        { key: "to", label: R.histogramTable.to, format: "money" },
        { key: "count", label: R.histogramTable.count, format: "number", decimals: 0 },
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
        bars.push({
          label: `${formatValue(first.from, "money")} to ${formatValue(to, "money")}`,
          value: round((count / total) * 100, 2),
        });
      }
      charts.push({ kind: "bar", title: R.histogramChart.title, note: R.histogramChart.note, bars, afterTable: tables.length - 1 });
    }
  }

  return {
    title: R.title,
    subtitle: R.subtitle,
    inputs: [
      { label: S.fields.face, value: safeInputs.face, format: "money" },
      { label: S.fields.rentalRate, value: safeInputs.rentalRatePercent, format: "percent" },
      { label: S.fields.currentYield, value: safeInputs.currentYieldPercent, format: "percent" },
      { label: S.fields.years, value: safeInputs.years, format: "number", decimals: 2, suffix: " yrs" },
      { label: S.fields.frequency, value: choice(S.frequencies, safeInputs.frequency) },
      { label: S.fields.meanReversion, value: safeInputs.meanReversion, format: "number", decimals: 4 },
      { label: S.fields.longRunRate, value: safeInputs.longRunRatePercent, format: "percent" },
      { label: S.fields.volatility, value: safeInputs.volatilityPercent, format: "percent" },
      { label: S.fields.horizon, value: horizon },
      { label: S.fields.confidence, value: confidence, format: "percent", decimals: 0 },
      { label: S.fields.paths, value: safeInputs.paths, format: "number", decimals: 0 },
      { label: S.fields.seed, value: seed !== null && Number.isInteger(seed) ? String(seed) : null },
    ],
    results: [
      { label: S.cards.base, value: safeResults.baseValue, format: "money" },
      { label: S.cards.mean, value: safeResults.meanValue, format: "money" },
      lossField(confidence === null ? R.valueAtRisk : S.cards.valueAtRisk(confidence), safeResults.valueAtRisk, confidence),
      lossField(confidence === null ? R.expectedShortfall : S.cards.expectedShortfall(confidence), safeResults.expectedShortfall, confidence),
      { label: S.cards.p5, value: safeResults.p5, format: "money" },
      { label: S.cards.p50, value: safeResults.p50, format: "money" },
      { label: S.cards.p95, value: safeResults.p95, format: "money" },
      { label: R.tailCount, value: safeResults.tailCount, format: "number", decimals: 0 },
      { label: "Note", value: R.baseNote, format: "text" },
    ],
    ...(tables.length ? { tables } : {}),
    ...(charts.length ? { charts } : {}),
    disclaimer: S.advice,
    fileName: `noorfinance-sukuk-rate-risk-${new Date().toISOString().slice(0, 10)}`,
  };
}
