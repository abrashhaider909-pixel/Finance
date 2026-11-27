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

export function musharakaReport(inputs: Values, results: Values): ReportData {
  return {
    title: "Diminishing Musharaka Report",
    subtitle:
      "Joint ownership: profit shared by agreement, bank share bought out in equal instalments. ROE = annual profit / own investment.",
    inputs: [
      { label: "Total project cost", value: inputs.totalProjectCost, format: "money" },
      { label: "Bank contribution", value: inputs.bankContributionPercent, format: "percent" },
      { label: "Customer contribution", value: inputs.customerContributionPercent, format: "percent" },
      { label: "Expected annual profit", value: inputs.expectedAnnualProfitPercent, format: "percent" },
      { label: "Profit sharing ratio, bank", value: inputs.bankProfitSharePercent, format: "percent" },
      { label: "Profit sharing ratio, customer", value: inputs.customerProfitSharePercent, format: "percent" },
      { label: "Tenure", value: inputs.tenureYears, format: "number", decimals: 0, suffix: " yrs" },
    ],
    results: [
      { label: "Bank investment", value: results.bankInvestment, format: "money" },
      { label: "Customer investment", value: results.customerInvestment, format: "money" },
      { label: "Expected annual profit (total)", value: results.annualProfit, format: "money" },
      { label: "Bank's annual profit", value: results.bankProfit, format: "money" },
      { label: "Customer's annual profit", value: results.customerProfit, format: "money" },
      { label: "Monthly equity buyout", value: results.monthlyBuyout, format: "money" },
      { label: "Bank ROE p.a.", value: results.bankRoe, format: "percent" },
      { label: "Customer ROE p.a.", value: results.customerRoe, format: "percent" },
    ],
    tables: [
      {
        title: "Year-by-year ownership schedule",
        columns: [
          { key: "year", label: "Year", format: "number", decimals: 0 },
          { key: "buyoutThisYear", label: "Buyout this year", format: "money" },
          { key: "cumulativeBuyout", label: "Cumulative buyout", format: "money" },
          { key: "bankOwnership", label: "Bank ownership", format: "percent" },
          { key: "customerOwnership", label: "Customer ownership", format: "percent" },
        ],
        rows: scheduleRows(results.ownershipSchedule),
        minRowsOnPage: 10,
      },
    ],
    fileName: fileName("musharaka"),
  };
}

export function takafulReport(inputs: Values, results: Values): ReportData {
  return {
    title: "Takaful Contribution Report",
    subtitle:
      "Illustration only. Annual contribution rate assumed as 0.1% + 0.01% per year of age. Surplus assumes no claims and a 10% pool surplus; Wakalah allocates 100% to participants and Mudarabah 70%.",
    inputs: [
      { label: "Age", value: inputs.age, format: "number", decimals: 0 },
      { label: "Coverage amount", value: inputs.coverageAmount, format: "money" },
      { label: "Term", value: inputs.termYears, format: "number", decimals: 0, suffix: " yrs" },
      { label: "Model", value: inputs.model },
      { label: "Tabarru allocation", value: inputs.tabarruPercent, format: "percent" },
    ],
    results: [
      { label: "Monthly contribution", value: results.monthlyContribution, format: "money" },
      { label: "Total contributions", value: results.total, format: "money" },
      { label: "Illustrative surplus to participants", value: results.surplus, format: "money" },
      { label: "Tabarru pool", value: results.tabarruPool, format: "money" },
      { label: "Assumed annual contribution rate (% of coverage)", value: results.annualRiskRatePercent, format: "percent" },
    ],
    fileName: fileName("takaful"),
  };
}

export function zakatReport(inputs: Values, results: Values): ReportData {
  return {
    title: "Zakat Calculation Report",
    subtitle: "Nisab based on 85 g gold (Hanafi standard). Consult a scholar.",
    inputs: [
      { label: "Gold price per gram", value: inputs.goldPricePerGram, format: "money" },
      { label: "Gold value", value: inputs.goldValue, format: "money" },
      { label: "Silver value", value: inputs.silverValue, format: "money" },
      { label: "Cash savings", value: inputs.cashSavings, format: "money" },
      { label: "Business inventory", value: inputs.inventory, format: "money" },
      { label: "Debts owed to you", value: inputs.receivables, format: "money" },
      { label: "Debts you owe", value: inputs.debtsOwed, format: "money" },
    ],
    results: [
      { label: "Nisab threshold (85 g gold)", value: results.nisab, format: "money" },
      { label: "Total zakatable wealth (assets less debts you owe)", value: results.zakatableWealth, format: "money" },
      { label: "Wealth meets nisab?", value: typeof results.eligible === "boolean" ? results.eligible : null },
      { label: "Zakat payable (2.5% when eligible)", value: results.zakatPayable, format: "money" },
    ],
    fileName: fileName("zakat"),
  };
}

const BUILDERS: Record<string, ReportBuilder> = {
  Zakat: zakatReport,
  Takaful: takafulReport,
  Musharaka: musharakaReport,
  Mudaraba: mudarabaReport,
  Murabaha: murabahaReport,
  Ijara: ijaraReport,
  "Islamic Mortgage": islamicMortgageReport,
};

/** True when a saved Vault deal of this calculator type has a shared report builder. */
export function hasCalculatorReport(calculatorType: string): boolean {
  return Object.prototype.hasOwnProperty.call(BUILDERS, calculatorType);
}

/** Report data for a saved Vault deal, or null when its calculator has no builder yet. */
export function calculatorReportFor(calculatorType: string, inputs: Values, results: Values): ReportData | null {
  const builder = BUILDERS[calculatorType];
  return builder ? builder(inputs ?? {}, results ?? {}) : null;
}
