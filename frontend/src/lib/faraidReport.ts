/**
 * FD-1A: what a Faraid calculation saves, and its report (PDF, CSV, Excel, Vault, share page).
 *
 * Saved (deal type "Faraid"), only for a supported family:
 * - inputs: deceased, estate, funeralCosts, debts, bequest, bequestNotToHeir, husband, wives, sons,
 *   daughters, father, mother, fullBrothers, fullSisters, school ("hanafi"), rulesVersion (1).
 * - results: netEstate, bequestUsed, shared (whole cents), bequestCapped, awl, radd, and shares: one
 *   row per group of heirs { heir, count, fractionEach, fractionGroup, percentEach, percentGroup,
 *   amountEachMin, amountEachMax, amountGroup, note }.
 * The report reads only saved values (it never recalculates), so a later rules change never alters
 * an old deal. Old or incomplete deals print "-" for anything missing.
 */
import { FARAID_TEXT as T, type HeirKey } from "./faraid";
import { formatValue, type ReportData, type ReportField } from "./pdfReport";

type Values = Record<string, unknown>;

const yesNo = (value: unknown) => (value === true ? "Yes" : value === false ? "No" : null);
const count = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null);
const money = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

function heirName(value: unknown): string | null {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(T.heirNames, value) ? T.heirNames[value as HeirKey] : null;
}

function shareRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row): row is Values => typeof row === "object" && row !== null)
    .map((row) => {
      const min = money(row.amountEachMin);
      const max = money(row.amountEachMax);
      const each = min === null ? null : max === null || max === min ? formatValue(min, "money") : `${formatValue(min, "money")} to ${formatValue(max, "money")}`;
      return {
        heir: heirName(row.heir),
        count: count(row.count),
        fractionEach: typeof row.fractionEach === "string" ? row.fractionEach : null,
        percentEach: money(row.percentEach),
        amountEach: each,
        amountGroup: money(row.amountGroup),
        note: typeof row.note === "string" ? row.note : null,
      };
    });
}

export function faraidReport(inputs: Values, results: Values): ReportData {
  const deceased = inputs.deceased === "man" ? T.deceased.man : inputs.deceased === "woman" ? T.deceased.woman : null;
  const fields: ReportField[] = [
    { label: T.fields.deceased, value: deceased, format: "text" },
    { label: T.fields.estate, value: money(inputs.estate), format: "money" },
    { label: T.fields.funeralCosts, value: money(inputs.funeralCosts), format: "money" },
    { label: T.fields.debts, value: money(inputs.debts), format: "money" },
    { label: "Bequest (wasiyyah) asked for", value: money(inputs.bequest), format: "money" },
    { label: T.fields.bequestNotToHeir, value: yesNo(inputs.bequestNotToHeir), format: "text" },
    { label: "Husband", value: count(inputs.husband), format: "number", decimals: 0 },
    { label: "Wives", value: count(inputs.wives), format: "number", decimals: 0 },
    { label: T.fields.sons, value: count(inputs.sons), format: "number", decimals: 0 },
    { label: T.fields.daughters, value: count(inputs.daughters), format: "number", decimals: 0 },
    { label: "Father", value: count(inputs.father), format: "number", decimals: 0 },
    { label: "Mother", value: count(inputs.mother), format: "number", decimals: 0 },
    { label: T.fields.fullBrothers, value: count(inputs.fullBrothers), format: "number", decimals: 0 },
    { label: T.fields.fullSisters, value: count(inputs.fullSisters), format: "number", decimals: 0 },
    { label: "School", value: inputs.school === "hanafi" ? "Hanafi" : null, format: "text" },
  ];
  return {
    title: "Faraid (Islamic Inheritance) Report",
    subtitle: "Hanafi school. Shares of the estate after funeral costs, debts and any bequest.",
    inputs: fields,
    results: [
      { label: T.results.netEstate, value: money(results.netEstate), format: "money" },
      { label: T.results.bequestUsed, value: money(results.bequestUsed), format: "money" },
      { label: T.results.shared, value: money(results.shared), format: "money" },
      { label: "Bequest capped at one third", value: yesNo(results.bequestCapped), format: "text" },
      { label: "Shares reduced in proportion (awl)", value: yesNo(results.awl), format: "text" },
      { label: "Rest returned to the heirs (radd)", value: yesNo(results.radd), format: "text" },
    ],
    tables: [
      {
        title: "Shares",
        note: T.rounding,
        columns: [
          { key: "heir", label: T.columns.heir, format: "text" },
          { key: "count", label: T.columns.count, format: "number", decimals: 0 },
          { key: "fractionEach", label: T.columns.fractionEach, format: "text" },
          { key: "percentEach", label: T.columns.percentEach, format: "percent" },
          { key: "amountEach", label: T.columns.amountEach, format: "text" },
          { key: "amountGroup", label: T.columns.amountGroup, format: "money" },
          { key: "note", label: T.columns.note, format: "text" },
        ],
        rows: shareRows(results.shares),
      },
    ],
    disclaimer: T.advice,
    fileName: `noorfinance-faraid-${new Date().toISOString().slice(0, 10)}`,
  };
}
