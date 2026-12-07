/**
 * GROUP-3 Stage 1: what a home finance comparison saves, and its report (PDF, CSV, Excel, Vault,
 * share page). Deal type "Home Finance Comparison".
 *
 * Saved: inputs propertyPrice, downPaymentPercent, tenureYears, islamicType, paymentMethod ("equal"
 * for Murabaha), islamicRatePercent, conventionalRatePercent; results (whole cents) financed,
 * islamicFirstPayment, islamicHighestPayment, islamicLastPayment, islamicTotalCost, islamicTotalPaid,
 * the same six for conventional, and differenceInTotalPaid (conventional minus Islamic). Never a
 * schedule. The report reads only saved values; old or incomplete deals print "-".
 */
import { HOME_COMPARE_TEXT as T } from "./homeCompare";
import type { ReportData, ReportField } from "./pdfReport";

type Values = Record<string, unknown>;

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
const ROW_KEYS = ["financed", "firstPayment", "highestPayment", "lastPayment", "totalCost", "totalPaid"] as const;

export function homeCompareReport(inputs: Values, results: Values): ReportData {
  const type = text(inputs.islamicType);
  const method = inputs.paymentMethod === "level" || inputs.paymentMethod === "equal" ? T.methods[inputs.paymentMethod] : null;
  const fields: ReportField[] = [
    { label: T.fields.propertyPrice, value: num(inputs.propertyPrice), format: "money" },
    { label: T.fields.downPaymentPercent, value: num(inputs.downPaymentPercent), format: "percent" },
    { label: T.fields.tenureYears, value: num(inputs.tenureYears), format: "number", decimals: 0, suffix: " yrs" },
    { label: T.fields.islamicType, value: type, format: "text" },
    { label: T.fields.paymentMethod, value: type === "Murabaha" ? null : method, format: "text" },
    { label: T.fields.islamicRatePercent, value: num(inputs.islamicRatePercent), format: "percent" },
    { label: T.fields.conventionalRatePercent, value: num(inputs.conventionalRatePercent), format: "percent" },
  ];
  const difference = num(results.differenceInTotalPaid);
  return {
    title: "Islamic and Conventional Home Finance, Side by Side",
    subtitle: T.mainNote,
    inputs: fields,
    results: [{ label: "Difference in total paid", value: difference === null ? null : Math.abs(difference), format: "money" }],
    tables: [
      {
        title: "Side by side",
        note: type === "Murabaha" ? `${T.sameRateNote} ${T.murabahaNote}` : T.sameRateNote,
        columns: [
          { key: "row", label: "Item", format: "text" },
          { key: "islamic", label: T.columns.islamic(type ?? "-"), format: "money" },
          { key: "conventional", label: T.columns.conventional, format: "money" },
        ],
        rows: ROW_KEYS.map((key) => {
          // The amount financed is the same on both sides and saved once.
          const name = `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
          return {
            row: T.rows[key],
            islamic: num(key === "financed" ? results.financed : results[`islamic${name}`]),
            conventional: num(key === "financed" ? results.financed : results[`conventional${name}`]),
          };
        }),
      },
    ],
    disclaimer: T.advice,
    fileName: `noorfinance-home-finance-comparison-${new Date().toISOString().slice(0, 10)}`,
  };
}
