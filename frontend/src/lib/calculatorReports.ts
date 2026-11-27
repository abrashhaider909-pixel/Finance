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

export function ijaraReport(inputs: Values, results: Values): ReportData {
  return {
    title: "Ijara Lease-to-Own Report",
    subtitle: "The bank owns the property and leases it to you; each payment is rent plus an equity purchase.",
    inputs: [
      { label: "Property price", value: inputs.propertyPrice, format: "money" },
      { label: "Down payment", value: inputs.downPaymentPercent, format: "percent" },
      { label: "Ijara rate p.a.", value: inputs.ijaraRate, format: "percent" },
      { label: "Lease term", value: inputs.leaseTermYears, format: "number", decimals: 0, suffix: " yrs" },
      { label: "Residual value", value: inputs.residualValuePercent, format: "percent" },
    ],
    results: [
      { label: "Monthly Ijara payment (rent + equity)", value: results.monthlyPayment, format: "money" },
      { label: "Total paid (incl. down payment)", value: results.totalPaid, format: "money" },
      { label: "Total rent", value: results.totalRent, format: "money" },
      { label: "Down payment amount", value: results.downAmount, format: "money" },
      { label: "Financed amount", value: results.financed, format: "money" },
      { label: "Residual value (informational, not in total paid)", value: results.residualValue, format: "money" },
    ],
    tables: [
      {
        title: "Monthly rent and equity schedule",
        columns: [
          { key: "year", label: "Year", format: "number", decimals: 0 },
          { key: "month", label: "Month", format: "number", decimals: 0 },
          { key: "monthlyPayment", label: "Monthly payment", format: "money" },
          { key: "rent", label: "Rent portion", format: "money" },
          { key: "equity", label: "Equity built", format: "money" },
          { key: "cumulativeEquity", label: "Cumulative equity", format: "money" },
          { key: "remainingFinanced", label: "Remaining financed", format: "money" },
        ],
        rows: scheduleRows(results.amortizationSchedule),
        minRowsOnPage: 10,
      },
    ],
    fileName: fileName("ijara"),
  };
}

export function islamicMortgageReport(inputs: Values, results: Values): ReportData {
  const type = typeof inputs.type === "string" ? inputs.type : null;
  // Murabaha earns profit; Ijara and Diminishing Musharakah charge rent.
  const totalLabel = type === "Murabaha" ? "Total profit" : type ? "Total rent" : "Total profit / rent";
  return {
    title: "Islamic Mortgage Report",
    subtitle: type ? `Finance type: ${type}` : undefined,
    inputs: [
      { label: "Property price", value: inputs.propertyPrice, format: "money" },
      { label: "Down payment", value: inputs.downPaymentPercent, format: "percent" },
      { label: "Profit rate p.a.", value: inputs.profitRatePercent, format: "percent" },
      { label: "Tenure", value: inputs.tenureYears, format: "number", decimals: 0, suffix: " yrs" },
      { label: "Finance type", value: type },
    ],
    results: [
      { label: "First monthly payment", value: results.monthlyPayment, format: "money" },
      { label: totalLabel, value: results.totalProfit, format: "money" },
      { label: "Total paid (incl. down payment)", value: results.totalPaid, format: "money" },
    ],
    tables: [
      {
        title: type ? `${type} payment schedule` : "Payment schedule",
        columns: [
          { key: "month", label: "Month", format: "number", decimals: 0 },
          { key: "payment", label: "Payment", format: "money" },
          { key: "principal", label: "Principal / Equity", format: "money" },
          { key: "profit", label: "Profit / Rent", format: "money" },
          { key: "balance", label: "Balance", format: "money" },
        ],
        rows: scheduleRows(results.amortizationSchedule),
        minRowsOnPage: 10,
      },
    ],
    fileName: fileName("islamic-mortgage"),
  };
}

export function mudarabaReport(inputs: Values, results: Values): ReportData {
  return {
    title: "Mudaraba Profit Allocation Report",
    subtitle: "Profit split by the agreed ratio. Capital loss, fees and contract terms are not modelled.",
    inputs: [
      { label: "Invested capital", value: inputs.capital, format: "money" },
      { label: "Net profit", value: inputs.netProfit, format: "money" },
      { label: "Investor's agreed profit share", value: inputs.investorSharePercent, format: "percent" },
    ],
    results: [
      { label: "Investor profit", value: results.investorProfit, format: "money" },
      { label: "Entrepreneur profit", value: results.entrepreneurProfit, format: "money" },
      { label: "Total net profit", value: results.totalProfit, format: "money" },
    ],
    fileName: fileName("mudaraba"),
  };
}

const BUILDERS: Record<string, ReportBuilder> = {
  Mudaraba: mudarabaReport,
  Murabaha: murabahaReport,
  Ijara: ijaraReport,
  "Islamic Mortgage": islamicMortgageReport,
};

/** Report data for a saved Vault deal, or null when its calculator has no builder yet. */
export function calculatorReportFor(calculatorType: string, inputs: Values, results: Values): ReportData | null {
  const builder = BUILDERS[calculatorType];
  return builder ? builder(inputs ?? {}, results ?? {}) : null;
}
