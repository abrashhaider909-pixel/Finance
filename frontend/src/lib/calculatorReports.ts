import type { ReportData } from "./pdfReport";

/**
 * PDF report data for the Islamic-finance calculators.
 *
 * Each builder takes the same `inputs` / `results` objects the calculator
 * saves to the Vault, so a live export and a Vault export of the same deal
 * produce the same report. Missing fields (older saved deals) print as "-".
 * Builders only read values; they never recompute the calculator math.
 */

type Values = Record<string, unknown>;
type ReportBuilder = (inputs: Values, results: Values) => ReportData;

function scheduleRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is Record<string, unknown> => typeof row === "object" && row !== null && !Array.isArray(row),
  );
}

function fileName(slug: string): string {
  return `noorfinance-${slug}-${new Date().toISOString().slice(0, 10)}`;
}

export function murabahaReport(inputs: Values, results: Values): ReportData {
  return {
    title: "Murabaha Financing Report",
    subtitle: "Cost-plus sale with deferred monthly installments.",
    inputs: [
      { label: "Asset cost", value: inputs.assetCost, format: "money" },
      { label: "Profit rate p.a.", value: inputs.profitRate, format: "percent" },
      { label: "Tenure", value: inputs.tenureMonths, format: "number", decimals: 0, suffix: " months" },
      { label: "Down payment", value: inputs.downPayment, format: "money" },
    ],
    results: [
      { label: "Total payable (cost + profit, incl. down payment)", value: results.totalPayable, format: "money" },
      { label: "Monthly installment", value: results.monthlyInstallment, format: "money" },
      { label: "Profit amount", value: results.profitAmount, format: "money" },
      { label: "Profit as % of asset cost", value: results.profitRatio, format: "percent" },
    ],
    tables: [
      {
        title: "Installment schedule",
        columns: [
          { key: "month", label: "Month", format: "number", decimals: 0 },
          { key: "payment", label: "Installment", format: "money" },
          { key: "profit", label: "Profit portion", format: "money" },
          { key: "principal", label: "Cost portion", format: "money" },
          { key: "balance", label: "Balance", format: "money" },
        ],
        rows: scheduleRows(results.amortizationSchedule),
        minRowsOnPage: 10,
      },
    ],
    fileName: fileName("murabaha"),
  };
}

const BUILDERS: Record<string, ReportBuilder> = {
  Murabaha: murabahaReport,
};

/** Report data for a saved Vault deal, or null when its calculator has no builder yet. */
export function calculatorReportFor(calculatorType: string, inputs: Values, results: Values): ReportData | null {
  const builder = BUILDERS[calculatorType];
  return builder ? builder(inputs ?? {}, results ?? {}) : null;
}
