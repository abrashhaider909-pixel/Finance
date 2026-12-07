/**
 * FD-1B: what Fitrana and the Sadaqah planner save, and their reports (PDF, CSV, Excel, Vault,
 * share page). Both read saved values only; old or incomplete deals print "-".
 *
 * "Fitrana": inputs people, currency, payBy, and for each food {food}Kg, {food}Price (null when no
 * price was typed); results payByPerPerson, payByTotal, then {food}PerPerson, {food}Total (whole
 * cents, null without a price).
 * "Sadaqah Plan": a month summary only, never the gifts or their notes. inputs month, currency,
 * monthlyTarget (null when none); results given, giftCount, remaining, percentOfTarget.
 */
import { FOODS, GIVING_TEXT as T, type Food } from "./giving";
import type { ReportData, ReportField } from "./pdfReport";

type Values = Record<string, unknown>;

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
const date = () => new Date().toISOString().slice(0, 10);

function foodName(value: unknown): string | null {
  return typeof value === "string" && (FOODS as readonly string[]).includes(value) ? T.fitrana.foods[value as Food] : null;
}

export function fitranaReport(inputs: Values, results: Values): ReportData {
  const F = T.fitrana;
  const foodInputs: ReportField[] = FOODS.flatMap((food) => [
    { label: F.fields.kg(F.foods[food]), value: num(inputs[`${food}Kg`]), format: "number" as const, decimals: 2 },
    { label: F.fields.price(F.foods[food]), value: num(inputs[`${food}Price`]), format: "money" as const },
  ]);
  const foodResults: ReportField[] = FOODS.flatMap((food) => [
    { label: `${F.foods[food]}: ${F.perPerson.toLowerCase()}`, value: num(results[`${food}PerPerson`]), format: "money" as const },
    { label: `${F.foods[food]}: total`, value: num(results[`${food}Total`]), format: "money" as const },
  ]);
  return {
    title: "Fitrana Report",
    subtitle: "Fitrana for the household, by food, from the prices typed.",
    inputs: [
      { label: F.fields.people, value: num(inputs.people), format: "number", decimals: 0 },
      { label: F.fields.currency, value: text(inputs.currency), format: "text" },
      { label: F.fields.payBy, value: foodName(inputs.payBy), format: "text" },
      ...foodInputs,
    ],
    results: [
      { label: `${F.payByTotal}: ${F.perPerson.toLowerCase()}`, value: num(results.payByPerPerson), format: "money" },
      { label: `${F.payByTotal}: total`, value: num(results.payByTotal), format: "money" },
      ...foodResults,
    ],

    disclaimer: `${F.kgNote} ${T.advice}`,
    fileName: `noorfinance-fitrana-${date()}`,
  };
}

export function sadaqahPlanReport(inputs: Values, results: Values): ReportData {
  const S = T.sadaqah;
  return {
    title: "Sadaqah Month Summary",
    subtitle: "A month's total from the Sadaqah planner. The gifts themselves stay in the browser and are not included.",
    inputs: [
      { label: S.fields.month, value: text(inputs.month), format: "text" },
      { label: S.fields.currency, value: text(inputs.currency), format: "text" },
      { label: "Monthly target", value: num(inputs.monthlyTarget), format: "money" },
    ],
    results: [
      { label: S.given, value: num(results.given), format: "money" },
      { label: S.count, value: num(results.giftCount), format: "number", decimals: 0 },
      { label: S.left, value: num(results.remaining), format: "money" },
      { label: S.percent, value: num(results.percentOfTarget), format: "percent" },
    ],

    disclaimer: T.advice,
    fileName: `noorfinance-sadaqah-${date()}`,
  };
}
