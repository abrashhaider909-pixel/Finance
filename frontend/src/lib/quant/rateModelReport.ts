/**
 * QUANT-1D: what a CIR run saves, and the CIR rows of the reports.
 *
 * Saving: a Vasicek run saves exactly what it saved before (sukukRiskSaved, floatingRiskSaved,
 * unchanged), with no rateModel key. A CIR run saves the same keys in the same order, except:
 * - inputs: volatilityPercent (the Vasicek sigma) is replaced, in the same place, by
 *   cirVolatilityPercent (the CIR sigma, %), and rateModel: "cir" is added last;
 * - results: rateModel: "CIR" comes first (so the Vault card and the Dashboard show the model
 *   name), and fellerHolds (true or false) comes just before the arrays.
 * Money stays in whole cents (the same rounding as before). The Vasicek versus CIR comparison is
 * screen only and is never saved.
 *
 * Reports: withRateModel wraps a deal type's builder. For any deal without rateModel "cir" (every
 * Vasicek deal and every older deal) it returns the builder's report untouched. For a CIR deal it
 * adds the rows "Rate model: CIR", the CIR volatility (in place of the Vasicek volatility row), the
 * Feller condition and a model note, so the PDF, CSV, Excel, Vault and share page all show them.
 */
import { RISK_LAB_FLOATING, RISK_LAB_MODELS as M, RISK_LAB_SCREEN, SUKUK_RISK_REPORT } from "../glossary";
import type { ReportData, ReportField } from "../pdfReport";
import type { CirExtra } from "./cirRisk";
import type { FloatingRiskInput, FloatingRiskResult } from "./floatingRentRisk";
import { floatingRiskSaved, type FloatingRiskSaved } from "./floatingRentReport";
import type { SukukRiskInput, SukukRiskResult } from "./sukukRisk";
import { sukukRiskSaved, type SukukRiskSaved } from "./sukukRiskReport";

type Values = Record<string, unknown>;
type Builder = (inputs: Values, results: Values) => ReportData;

/** The saved inputs with volatilityPercent swapped in place for cirVolatilityPercent, then rateModel. */
function cirInputs<T extends Record<string, number | string>>(inputs: T, cirVolatilityPercent: number): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const [key, value] of Object.entries(inputs)) {
    if (key === "volatilityPercent") out.cirVolatilityPercent = cirVolatilityPercent;
    else out[key] = value;
  }
  out.rateModel = "cir";
  return out;
}

/** rateModel first, then the scalar results, fellerHolds, then the arrays (in their saved order). */
function cirResults(results: Record<string, unknown>, feller: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = { rateModel: M.cir };
  const arrays: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(results)) {
    if (Array.isArray(value)) arrays.push([key, value]);
    else out[key] = value;
  }
  out.fellerHolds = feller;
  for (const [key, value] of arrays) out[key] = value;
  return out;
}

/** The saved form of a CIR run on the Sukuk tab. */
export function sukukRiskSavedCir(input: SukukRiskInput, cirVolatilityPercent: number, result: SukukRiskResult & CirExtra): SukukRiskSaved {
  const base = sukukRiskSaved(input, result);
  return {
    inputs: cirInputs(base.inputs, cirVolatilityPercent) as Record<string, number>,
    results: cirResults(base.results, result.fellerHolds),
  };
}

/** The saved form of a CIR run on the Floating rent tab. */
export function floatingRiskSavedCir(input: FloatingRiskInput, cirVolatilityPercent: number, result: FloatingRiskResult & CirExtra): FloatingRiskSaved {
  const base = floatingRiskSaved(input, result);
  return { inputs: cirInputs(base.inputs, cirVolatilityPercent), results: cirResults(base.results, result.fellerHolds) };
}

export function isCirDeal(inputs: unknown): boolean {
  return typeof inputs === "object" && inputs !== null && (inputs as Values).rateModel === "cir";
}

function fellerText(value: unknown): string | null {
  if (value === true) return M.fellerHolds;
  if (value === false) return M.fellerFails;
  return null;
}

/**
 * Wraps a Risk Lab report builder: Vasicek and older deals unchanged, CIR deals with the model rows.
 * kind "sukuk" also swaps the subtitle (which names the Vasicek model).
 */
export function withRateModel(builder: Builder, kind: "sukuk" | "floating"): Builder {
  const vasicekVolatility = kind === "sukuk" ? RISK_LAB_SCREEN.sukuk.fields.volatility : RISK_LAB_FLOATING.fields.volatility;
  return (inputs: Values, results: Values) => {
    const data = builder(inputs, results);
    if (!isCirDeal(inputs)) return data;
    const safeResults = results ?? {};
    const modelRow: ReportField = { label: M.report.model, value: M.cir, format: "text" };
    const cirVolatilityRow: ReportField = { label: M.cirVolatility, value: inputs.cirVolatilityPercent ?? null, format: "percent" };
    const inputRows = data.inputs.map((field) => (field.label === vasicekVolatility ? cirVolatilityRow : field));
    const fellerRow: ReportField = { label: M.report.feller, value: fellerText(safeResults.fellerHolds), format: "text" };
    const tailIndex = data.results.findIndex((field) => field.label === SUKUK_RISK_REPORT.tailCount);
    const resultRows = [...data.results];
    resultRows.splice(tailIndex >= 0 ? tailIndex + 1 : resultRows.length, 0, fellerRow);
    return {
      ...data,
      ...(kind === "sukuk" ? { subtitle: M.sukukSubtitle } : {}),
      inputs: [modelRow, ...inputRows],
      results: [modelRow, ...resultRows, { label: M.report.modelNote, value: M.cirLine, format: "text" }],
    };
  };
}
