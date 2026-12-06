/**
 * QUANT-1E: what an Asset value simulation run saves, and its report (PDF, CSV, Excel, share page).
 *
 * Saved (deal type "Asset Value Simulation"):
 * - inputs: propertyValue, ownershipPercent, driftPercent, volatilityPercent, horizonYears,
 *   confidence, paths, seed; and antithetic: true only when antithetic draws were chosen.
 * - results: summary only, never the simulated paths. Money in whole cents: shareValueToday,
 *   meanShareValue, valueAtRisk, expectedShortfall (of the share's value, from today),
 *   propertyValueToday, meanPropertyValue, p5PropertyValue, p50PropertyValue, p95PropertyValue,
 *   p5ShareValue, p50ShareValue, p95ShareValue; tailCount; histogram (about 30 bars of
 *   { from, to, count } of the property value at the horizon, edges in whole cents); valueBands
 *   (one row per step of { years, p5, p50, p95 }: years to 4 decimals, values in whole cents).
 * The first four results are plain numbers, so the Vault card and the Dashboard show them; the
 * arrays are skipped there.
 *
 * The report reads only saved values (it never re-simulates), so the live export, the Vault and
 * the share page of a deal show the same numbers. Old or incomplete deals print "-" for anything
 * missing or broken. The Black-Scholes reference section is never saved or exported.
 */
import { RISK_LAB_ASSET as A, RISK_LAB_SCREEN } from "../glossary";
import { formatValue, toFiniteNumber, type ReportChart, type ReportData, type ReportField, type ReportTable } from "../pdfReport";
import type { AssetValueInput, AssetValueResult } from "./assetValue";
import { cents } from "./sukukRiskReport";

type Values = Record<string, unknown>;

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export type AssetValueSaved = { inputs: Record<string, number | boolean>; results: Record<string, unknown> };

/** The saved form of one run. */
export function assetValueSaved(input: AssetValueInput, result: AssetValueResult): AssetValueSaved {
  const { histogram, fan } = result;
  const half = histogram.width / 2;
  const inputs: Record<string, number | boolean> = {
    propertyValue: input.propertyValue,
    ownershipPercent: input.ownershipPercent,
    driftPercent: input.driftPercent,
    volatilityPercent: input.volatilityPercent,
    horizonYears: input.horizonYears,
    confidence: input.confidence,
    paths: input.paths,
    seed: input.seed,
  };
  if (input.antithetic) inputs.antithetic = true;
  const results: Record<string, unknown> = {
    shareValueToday: cents(result.shareToday),
    meanShareValue: cents(result.meanShare),
    valueAtRisk: cents(result.valueAtRisk),
    expectedShortfall: cents(result.expectedShortfall),
    propertyValueToday: cents(result.propertyToday),
    meanPropertyValue: cents(result.meanValue),
    p5PropertyValue: cents(result.value.p5),
    p50PropertyValue: cents(result.value.p50),
    p95PropertyValue: cents(result.value.p95),
    p5ShareValue: cents(result.share.p5),
    p50ShareValue: cents(result.share.p50),
    p95ShareValue: cents(result.share.p95),
    tailCount: result.tailCount,
    histogram: histogram.centers.map((center, index) => ({
      from: cents(center - half),
      to: cents(center + half),
      count: histogram.counts[index],
    })),
    valueBands: fan.years.map((years, index) => ({
      years: round(years, 4),
      p5: cents(fan.p5[index]),
      p50: cents(fan.p50[index]),
      p95: cents(fan.p95[index]),
    })),
  };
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

/** A loss as money, or "No loss at 95%" when it is 0 or less, or "-" when missing. */
function lossField(label: string, value: unknown, confidence: number | null): ReportField {
  const number = toFiniteNumber(value);
  if (number === null) return { label, value: null, format: "money" };
  if (number > 0) return { label, value: number, format: "money" };
  return { label, value: confidence === null ? A.noLossUnknown : A.noLoss(confidence), format: "text" };
}

/** Report data for a saved Asset Value Simulation deal. */
export function assetValueReport(inputs: Values, results: Values): ReportData {
  const safeInputs = inputs ?? {};
  const safeResults = results ?? {};
  const confidence = confidenceOf(safeInputs);
  const seed = toFiniteNumber(safeInputs.seed);
  const T = A.report;

  const bandRows = rowsOf(safeResults.valueBands).map((row) => ({
    years: toFiniteNumber(row.years),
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
  if (bandRows.length) {
    tables.push({
      title: T.bandsTable.title,
      columns: [
        { key: "years", label: T.bandsTable.years, format: "number", decimals: 2 },
        { key: "p5", label: T.bandsTable.p5, format: "money" },
        { key: "p50", label: T.bandsTable.p50, format: "money" },
        { key: "p95", label: T.bandsTable.p95, format: "money" },
      ],
      rows: bandRows,
    });
    const complete = bandRows.filter((row) => row.p5 !== null && row.p50 !== null && row.p95 !== null);
    if (complete.length >= 2) {
      const lastYears = complete[complete.length - 1].years;
      charts.push({
        kind: "line",
        title: A.fanChart.title,
        note: T.fanNote,
        series: [
          { label: T.bandsTable.p95, values: complete.map((row) => row.p95 as number), dashed: true },
          { label: T.bandsTable.p50, values: complete.map((row) => row.p50 as number) },
          { label: T.bandsTable.p5, values: complete.map((row) => row.p5 as number), dashed: true },
        ],
        startLabel: T.start,
        endLabel: T.end(lastYears === null ? "-" : formatValue(lastYears, "number", 2)),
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
      charts.push({ kind: "bar", title: A.histogramChart.title, note: T.histogramNote, bars, afterTable: tables.length - 1 });
    }
  }

  const antithetic = safeInputs.antithetic === true ? T.yes : T.no;
  const C = A.cards;
  const resultFields: ReportField[] = [
    { label: C.propertyToday, value: safeResults.propertyValueToday, format: "money" },
    { label: C.shareToday, value: safeResults.shareValueToday, format: "money" },
    { label: C.meanValue, value: safeResults.meanPropertyValue, format: "money" },
    { label: C.p5Value, value: safeResults.p5PropertyValue, format: "money" },
    { label: C.p50Value, value: safeResults.p50PropertyValue, format: "money" },
    { label: C.p95Value, value: safeResults.p95PropertyValue, format: "money" },
    { label: C.meanShare, value: safeResults.meanShareValue, format: "money" },
    { label: C.p5Share, value: safeResults.p5ShareValue, format: "money" },
    { label: C.p50Share, value: safeResults.p50ShareValue, format: "money" },
    { label: C.p95Share, value: safeResults.p95ShareValue, format: "money" },
    lossField(confidence === null ? A.valueAtRisk : C.valueAtRisk(confidence), safeResults.valueAtRisk, confidence),
    lossField(confidence === null ? A.expectedShortfall : C.expectedShortfall(confidence), safeResults.expectedShortfall, confidence),
    { label: A.tailCount, value: safeResults.tailCount, format: "number", decimals: 0 },
    { label: "Note", value: `${A.assumption} ${A.shareNote}`, format: "text" },
  ];

  return {
    title: T.title,
    subtitle: T.subtitle,
    inputs: [
      { label: A.fields.propertyValue, value: safeInputs.propertyValue, format: "money" },
      { label: A.fields.ownershipPercent, value: safeInputs.ownershipPercent, format: "percent" },
      { label: A.fields.drift, value: safeInputs.driftPercent, format: "percent" },
      { label: A.fields.volatility, value: safeInputs.volatilityPercent, format: "percent" },
      { label: A.fields.horizonYears, value: safeInputs.horizonYears, format: "number", decimals: 2, suffix: " yrs" },
      { label: A.fields.confidence, value: confidence, format: "percent", decimals: 0 },
      { label: A.fields.paths, value: safeInputs.paths, format: "number", decimals: 0 },
      { label: A.fields.seed, value: seed !== null && Number.isInteger(seed) ? String(seed) : null },
      { label: A.fields.antithetic, value: antithetic },
    ],
    results: resultFields,
    ...(tables.length ? { tables } : {}),
    ...(charts.length ? { charts } : {}),
    disclaimer: RISK_LAB_SCREEN.sukuk.advice,
    fileName: `noorfinance-asset-value-simulation-${new Date().toISOString().slice(0, 10)}`,
  };
}
