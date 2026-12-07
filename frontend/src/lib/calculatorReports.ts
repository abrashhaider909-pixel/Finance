import { formatValue, type ReportChart, type ReportData, type ReportField, type ReportTable } from "./pdfReport";
import { CHART_MAX_POINTS, INCOME_WARNING_PERCENT, rentRateRows, yearlySummary, type ComparisonSummaryEntry } from "./homeFinance";
import { LOCAL_HIJRI_DATES, bothDatesText, gregorianText, type LocalHijriDate } from "./hijri";
import { RECIPIENT_CATEGORIES, paymentTotals, savedPayments } from "./zakatPayments";
import { OTHER_ASSETS, SCHOOLS, hasNisabChoice, nisabBasis, zakatRate, type School } from "./zakat";
import {
  IJARA,
  ISLAMIC_MORTGAGE,
  MUDARABA,
  MORTGAGE_COMPARE_SCREEN,
  MORTGAGE_COSTS_SCREEN,
  MORTGAGE_FLOATING_SCREEN,
  MORTGAGE_INCOME_SCREEN,
  MORTGAGE_LEVEL_SCREEN,
  MORTGAGE_EXTRA_SCREEN,
  MORTGAGE_PAYOFF_SCREEN,
  MORTGAGE_REPORT_SCREEN,
  MURABAHA,
  MUSHARAKA,
  OLD_IJARA_METHOD_NOTE,
  TAKAFUL,
  ZAKAT,
  exportLabel,
  mortgageScheduleColumns,
  mortgageScheduleTitle,
  mortgageTotalProfit,
} from "./glossary";
// QUANT-1B: the Sukuk rate risk report (Risk Lab).
import { sukukRateRiskReport } from "./quant/sukukRiskReport";
import { floatingRentRiskReport } from "./quant/floatingRentReport";
import { withRateModel } from "./quant/rateModelReport";
// QUANT-1E: the Asset value simulation report (Risk Lab, Asset value tab).
import { assetValueReport } from "./quant/assetValueReport";
// FD-1: Faraid, Fitrana and the Sadaqah month summary.
import { faraidReport } from "./faraidReport";
import { fitranaReport, sadaqahPlanReport } from "./givingReport";
// GROUP-3 Stage 1: the home finance comparison.
import { homeCompareReport } from "./homeCompareReport";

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

/** A finite number above 0 (numbers, or numeric text as some old deals saved). */
function positive(value: unknown): boolean {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(number) && number > 0;
}

/**
 * Phase 141A: an Ijara deal saved before rent was charged on the remaining share. New deals
 * save rentOnRemaining: true. At a rate of 0 the old and new numbers are the same, so no note.
 */
function savedWithOldIjaraMethod(inputs: Values, rateKey: string): boolean {
  return inputs.rentOnRemaining !== true && positive(inputs[rateKey]);
}

/** The note as one extra row, so the CSV (which prints no subtitle) carries it too. */
const OLD_IJARA_NOTE_ROW: ReportField = { label: "Note", value: OLD_IJARA_METHOD_NOTE, format: "text" };

export function murabahaReport(inputs: Values, results: Values): ReportData {
  return {
    title: "Murabaha Financing Report",
    subtitle: "Cost-plus sale with deferred monthly installments.",
    inputs: [
      { label: exportLabel(MURABAHA.fields.assetCost), value: inputs.assetCost, format: "money" },
      { label: exportLabel(MURABAHA.fields.profitRate), value: inputs.profitRate, format: "percent" },
      { label: exportLabel(MURABAHA.fields.tenureMonths), value: inputs.tenureMonths, format: "number", decimals: 0, suffix: " months" },
      { label: exportLabel(MURABAHA.fields.downPayment), value: inputs.downPayment, format: "money" },
    ],
    results: [
      { label: exportLabel(MURABAHA.fields.totalPayable), value: results.totalPayable, format: "money" },
      { label: exportLabel(MURABAHA.fields.monthlyInstallment), value: results.monthlyInstallment, format: "money" },
      { label: exportLabel(MURABAHA.fields.profitAmount), value: results.profitAmount, format: "money" },
      { label: exportLabel(MURABAHA.fields.profitRatio), value: results.profitRatio, format: "percent" },
    ],
    tables: [
      {
        title: MURABAHA.tables.schedule.title,
        columns: [
          { key: "month", label: MURABAHA.tables.schedule.columns.month, format: "number", decimals: 0 },
          { key: "payment", label: MURABAHA.tables.schedule.columns.payment, format: "money" },
          { key: "profit", label: MURABAHA.tables.schedule.columns.profit, format: "money" },
          { key: "principal", label: MURABAHA.tables.schedule.columns.principal, format: "money" },
          { key: "balance", label: MURABAHA.tables.schedule.columns.balance, format: "money" },
        ],
        rows: scheduleRows(results.amortizationSchedule),
        minRowsOnPage: 10,
      },
    ],
    fileName: fileName("murabaha"),
  };
}

export function ijaraReport(inputs: Values, results: Values): ReportData {
  const oldMethod = savedWithOldIjaraMethod(inputs, "ijaraRate");
  const subtitle = "The bank owns the property and leases it to you; each payment is rent plus an equity purchase.";
  return {
    title: "Ijara Lease-to-Own Report",
    subtitle: oldMethod ? `${subtitle} ${OLD_IJARA_METHOD_NOTE}` : subtitle,
    inputs: [
      { label: exportLabel(IJARA.fields.propertyPrice), value: inputs.propertyPrice, format: "money" },
      { label: exportLabel(IJARA.fields.downPaymentPercent), value: inputs.downPaymentPercent, format: "percent" },
      { label: exportLabel(IJARA.fields.ijaraRate), value: inputs.ijaraRate, format: "percent" },
      { label: exportLabel(IJARA.fields.leaseTermYears), value: inputs.leaseTermYears, format: "number", decimals: 0, suffix: " yrs" },
      { label: exportLabel(IJARA.fields.residualValuePercent), value: inputs.residualValuePercent, format: "percent" },
    ],
    results: [
      { label: exportLabel(IJARA.fields.monthlyPayment), value: results.monthlyPayment, format: "money" },
      { label: exportLabel(IJARA.fields.totalPaid), value: results.totalPaid, format: "money" },
      { label: exportLabel(IJARA.fields.totalRent), value: results.totalRent, format: "money" },
      { label: exportLabel(IJARA.fields.downAmount), value: results.downAmount, format: "money" },
      { label: exportLabel(IJARA.fields.financed), value: results.financed, format: "money" },
      { label: exportLabel(IJARA.fields.residualValue), value: results.residualValue, format: "money" },
      ...(oldMethod ? [OLD_IJARA_NOTE_ROW] : []),
    ],
    tables: [
      {
        title: IJARA.tables.schedule.title,
        columns: [
          { key: "year", label: IJARA.tables.schedule.columns.year, format: "number", decimals: 0 },
          { key: "month", label: IJARA.tables.schedule.columns.month, format: "number", decimals: 0 },
          { key: "monthlyPayment", label: IJARA.tables.schedule.columns.monthlyPayment, format: "money" },
          { key: "rent", label: IJARA.tables.schedule.columns.rent, format: "money" },
          { key: "equity", label: IJARA.tables.schedule.columns.equity, format: "money" },
          { key: "cumulativeEquity", label: IJARA.tables.schedule.columns.cumulativeEquity, format: "money" },
          { key: "remainingFinanced", label: IJARA.tables.schedule.columns.remainingFinanced, format: "money" },
        ],
        rows: scheduleRows(results.amortizationSchedule),
        minRowsOnPage: 10,
      },
    ],
    fileName: fileName("ijara"),
  };
}

/** Phase 144A: the saved KIBOR for each year of a floating-rent deal, or null when it is not one. */
function savedFloatingKibor(inputs: Values): number[] | null {
  const kibor = inputs.kiborByYear;
  if (inputs.rentBasis !== "floating" || !Array.isArray(kibor) || !kibor.length) return null;
  return kibor.every((value) => typeof value === "number" && Number.isFinite(value)) ? (kibor as number[]) : null;
}

/** Phase 144A: the input rows of a floating-rent deal (cap and floor only when saved). */
function floatingInputRows(inputs: Values, kibor: number[]): ReportField[] {
  const words = MORTGAGE_FLOATING_SCREEN.exportRows;
  return [
    { ...words.basis },
    { label: words.margin, value: inputs.marginPercent, format: "percent" },
    ...(typeof inputs.capPercent === "number" ? [{ label: words.cap, value: inputs.capPercent, format: "percent" } as const] : []),
    ...(typeof inputs.floorPercent === "number" ? [{ label: words.floor, value: inputs.floorPercent, format: "percent" } as const] : []),
    { label: words.kibor, value: kibor.map((value, index) => `${index + 1}: ${formatValue(value, "percent")}`).join(", "), format: "text" },
  ];
}

/** Phase 144A: the PDF-only Rent rate by year table, read from the saved inputs and schedule. */
function floatingRateTable(inputs: Values, kibor: number[], results: Values): ReportTable {
  const words = MORTGAGE_FLOATING_SCREEN.table;
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const payments = scheduleRows(results.amortizationSchedule).map((row) => (typeof row.payment === "number" ? row.payment : Number.NaN));
  const rows = rentRateRows(kibor, number(inputs.marginPercent) ?? 0, number(inputs.capPercent), number(inputs.floorPercent), payments);
  return {
    title: words.title,
    columns: [
      { key: "year", label: words.columns.year, format: "number", decimals: 0 },
      { key: "kibor", label: words.columns.kibor, format: "percent" },
      { key: "margin", label: words.columns.margin, format: "percent" },
      { key: "rate", label: words.columns.rate, format: "percent" },
      { key: "limit", label: words.columns.limit },
      { key: "firstPayment", label: words.columns.payment, format: "money" },
    ],
    rows: rows.map((row) => ({ ...row, limit: row.limit ? words[row.limit] : null })),
    minRowsOnPage: 10,
  };
}

/** Phase 144B: the payoff month of a deal saved with an early payoff, or null. */
function savedPayoffMonth(inputs: Values, results: Values): number | null {
  const month = inputs.payoffMonth;
  return typeof month === "number" && Number.isInteger(month) && month >= 1 && typeof results.payoffAmount === "number" ? month : null;
}

/** Phase 144B: the result rows of a deal saved with an early payoff. */
function payoffResultRows(type: string | null, month: number, results: Values): ReportField[] {
  const words = MORTGAGE_PAYOFF_SCREEN.exportRows;
  if (type === "Murabaha") {
    return [
      { label: words.remaining(month), value: results.payoffAmount, format: "money" },
      { label: words.note, value: MORTGAGE_PAYOFF_SCREEN.murabahaNote, format: "text" },
    ];
  }
  return [
    { label: words.payoffAmount(month), value: results.payoffAmount, format: "money" },
    { label: words.rentSaved, value: results.payoffSaving, format: "money" },
  ];
}

/** Phase 144C: true for a deal saved with extra payments. */
function savedWithExtras(inputs: Values): boolean {
  return inputs.extraMode === "term" || inputs.extraMode === "payment";
}

/** Phase 144C: the input rows of a deal saved with extra payments (each amount only when saved). */
function extraInputRows(inputs: Values): ReportField[] {
  const words = MORTGAGE_EXTRA_SCREEN.exportRows;
  const once = inputs.extraOnce;
  const month = inputs.extraOnceMonth;
  return [
    ...(typeof once === "number" && typeof month === "number"
      ? [{ label: words.once, value: words.onceValue(formatValue(once, "money"), month), format: "text" } as const]
      : []),
    ...(typeof inputs.extraYearly === "number" ? [{ label: words.yearly, value: inputs.extraYearly, format: "money" } as const] : []),
    { label: words.mode, value: MORTGAGE_EXTRA_SCREEN.mode[inputs.extraMode === "payment" ? "payment" : "term"], format: "text" },
  ];
}

/** Phase 145A: true for a deal saved with costs (it saved a total cost of ownership). */
function savedWithCosts(results: Values): boolean {
  return typeof results.totalCostOfOwnership === "number" && Number.isFinite(results.totalCostOfOwnership);
}

/** Phase 145A: the cost input rows of a deal saved with costs (each only when saved). */
function costInputRows(type: string | null, inputs: Values): ReportField[] {
  const words = MORTGAGE_COSTS_SCREEN.exportRows;
  const rows: Array<[string, string, ReportField["format"]]> = [
    ["takafulPercent", words.takaful(type), "percent"],
    ["processingFee", words.processingFee, "money"],
    ["registrationFee", words.registrationFee, "money"],
    ["otherUpfrontCosts", words.otherUpfrontCosts, "money"],
  ];
  return rows
    .filter(([key]) => typeof inputs[key] === "number" && Number.isFinite(inputs[key]))
    .map(([key, label, format]) => ({ label, value: inputs[key], format }));
}

/** Phase 145A: the cost result rows (the total with payoff only for a deal saved with an early payoff). */
function costResultRows(type: string | null, payoffMonth: number | null, results: Values): ReportField[] {
  const words = MORTGAGE_COSTS_SCREEN.exportRows;
  return [
    { label: words.upfront, value: results.upfrontCosts, format: "money" },
    { label: words.takafulTotal(type), value: results.takafulTotal, format: "money" },
    { label: words.totalCost, value: results.totalCostOfOwnership, format: "money" },
    ...(payoffMonth !== null && typeof results.totalCostWithPayoff === "number"
      ? [{ label: words.totalCostWithPayoff(payoffMonth), value: results.totalCostWithPayoff, format: "money" } as const]
      : []),
  ];
}

/** Phase 145B: true for a deal saved with an income (both the income and the percent were saved). */
function savedWithIncome(inputs: Values, results: Values): boolean {
  const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value);
  return finite(inputs.monthlyIncome) && finite(results.paymentToIncomePercent);
}

/** Phase 145B: the result rows of a deal saved with an income; the warning only above 40.00%. */
function incomeResultRows(results: Values): ReportField[] {
  const words = MORTGAGE_INCOME_SCREEN.exportRows;
  const percent = results.paymentToIncomePercent as number;
  return [
    { label: words.percent, value: percent, format: "percent" },
    ...(percent > INCOME_WARNING_PERCENT ? [{ label: words.note, value: MORTGAGE_INCOME_SCREEN.warning, format: "text" } as const] : []),
  ];
}

const FINANCE_TYPES = ["Murabaha", "Ijara", "Diminishing Musharakah"];
const finiteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/**
 * Phase 145C: the saved comparison (one entry per finance type), or null when the deal has none
 * or it is damaged (then nothing of it is printed).
 */
function savedComparison(results: Values): ComparisonSummaryEntry[] | null {
  const value = results.comparison;
  if (!Array.isArray(value) || !value.length || value.length > 3) return null;
  const usable = value.every((entry) => {
    if (typeof entry !== "object" || entry === null) return false;
    const item = entry as Record<string, unknown>;
    return FINANCE_TYPES.includes(item.type as string) &&
      ["first", "last", "totalRent", "totalPaid"].every((key) => finiteNumber(item[key])) &&
      Array.isArray(item.yearlyFirstPayments) && item.yearlyFirstPayments.length <= CHART_MAX_POINTS &&
      item.yearlyFirstPayments.every(finiteNumber);
  });
  return usable ? (value as ComparisonSummaryEntry[]) : null;
}

/** Phase 145C: the lines under the comparison table, read from the saved inputs, then the advice line. */
function comparisonNote(inputs: Values, comparison: ComparisonSummaryEntry[]): string {
  return [
    inputs.paymentMethod === "level" ? MORTGAGE_LEVEL_SCREEN.compareNote : "",
    inputs.rentBasis === "floating" ? MORTGAGE_FLOATING_SCREEN.compareNote(formatValue(inputs.profitRatePercent, "percent")) : "",
    finiteNumber(inputs.payoffMonth) || savedWithExtras(inputs) ? MORTGAGE_PAYOFF_SCREEN.compareNote : "",
    comparison.some((entry) => finiteNumber(entry.totalCostOfOwnership) || finiteNumber(entry.paymentToIncomePercent))
      ? MORTGAGE_INCOME_SCREEN.compare.note
      : "",
    MORTGAGE_REPORT_SCREEN.advice,
  ].filter(Boolean).join(" ");
}

/** Phase 145C: the comparison table: a row per figure, a column per finance type (all text, as printed). */
function comparisonTable(inputs: Values, comparison: ComparisonSummaryEntry[]): ReportTable {
  const rows = MORTGAGE_COMPARE_SCREEN.rows;
  const words = MORTGAGE_REPORT_SCREEN.table;
  const income = MORTGAGE_INCOME_SCREEN.compare;
  const money = (value: unknown) => formatValue(value, "money");
  const percent = (value: unknown) => formatValue(value, "percent");
  const line = (label: string, cell: (entry: ComparisonSummaryEntry) => string) =>
    Object.fromEntries([["label", label], ...comparison.map((entry, index) => [`type${index}`, cell(entry)])]);
  const withCosts = comparison.some((entry) => finiteNumber(entry.totalCostOfOwnership));
  const withIncome = comparison.some((entry) => finiteNumber(entry.paymentToIncomePercent));
  const asEntered = (type: string) => (type === "Ijara" || type === "Diminishing Musharakah" ? ` ${income.asEntered}` : "");
  return {
    title: words.title,
    note: comparisonNote(inputs, comparison),
    columns: [
      { key: "label", label: words.corner },
      ...comparison.map((entry, index) => ({ key: `type${index}`, label: entry.type })),
    ],
    rows: [
      line(rows.first, (entry) => money(entry.first)),
      line(rows.last, (entry) => money(entry.last)),
      line(rows.totalRent, (entry) => money(entry.totalRent)),
      line(rows.totalPaid, (entry) => `${money(entry.totalPaid)}${entry.lowest ? ` (${words.lowest})` : ""}`),
      line(rows.annualMonthly, (entry) => percent(entry.annualMonthlyPercent)),
      line(rows.trueEffective, (entry) => percent(entry.trueEffectivePercent)),
      ...(withCosts
        ? [
          line(income.upfront, (entry) => money(entry.upfrontCosts)),
          line(income.takaful, (entry) => `${money(entry.takafulTotal)}${asEntered(entry.type)}`),
          line(income.totalCost, (entry) => money(entry.totalCostOfOwnership)),
        ]
        : []),
      ...(withIncome
        ? [line(income.income, (entry) => `${percent(entry.paymentToIncomePercent)}${(entry.paymentToIncomePercent ?? 0) > INCOME_WARNING_PERCENT ? ` (${words.above})` : ""}`)]
        : []),
    ],
    minRowsOnPage: 6,
  };
}

/** Phase 145C: the yearly summary of the deal's own (selected type's) schedule. */
function yearlySummaryTable(type: string | null, results: Values): ReportTable {
  const columns = mortgageScheduleColumns(type);
  const words = MORTGAGE_REPORT_SCREEN.yearly;
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const rows = yearlySummary(scheduleRows(results.amortizationSchedule).map((row) => ({
    unit: number(row.principal), rent: number(row.profit), balance: number(row.balance),
  })));
  return {
    title: words.title(type ?? "selected type"),
    columns: [
      { key: "year", label: words.year, format: "number", decimals: 0 },
      { key: "paid", label: words.paid, format: "money" },
      { key: "unit", label: columns.principal, format: "money" },
      { key: "rent", label: columns.profit, format: "money" },
      { key: "balance", label: words.balance, format: "money" },
    ],
    rows,
    minRowsOnPage: 10,
  };
}

/** Phase 145C: the payment chart (first payment of each year) and the total paid chart. */
function comparisonCharts(comparison: ComparisonSummaryEntry[], afterTable: number): ReportChart[] {
  const words = MORTGAGE_REPORT_SCREEN;
  const years = Math.max(0, ...comparison.map((entry) => entry.yearlyFirstPayments.length));
  return [
    {
      kind: "line",
      title: words.paymentChart.title,
      note: words.paymentChart.note,
      series: comparison.map((entry) => ({ label: entry.type, values: entry.yearlyFirstPayments, ...(entry.type === "Ijara" ? { dashed: true } : {}) })),
      startLabel: words.paymentChart.start,
      endLabel: words.paymentChart.end(years),
      afterTable,
    },
    {
      kind: "bar",
      title: words.costChart.title,
      note: words.costChart.note,
      bars: comparison.map((entry) => ({ label: entry.type, value: entry.totalPaid, highlight: entry.lowest })),
      afterTable,
    },
  ];
}

export function islamicMortgageReport(inputs: Values, results: Values): ReportData {
  const type = typeof inputs.type === "string" ? inputs.type : null;
  const oldMethod = type === "Ijara" && savedWithOldIjaraMethod(inputs, "profitRatePercent");
  // Phase 144A: floating-rent deals only.
  const floatingKibor = savedFloatingKibor(inputs);
  // Phase 144B: deals saved with an early payoff only.
  const payoffMonth = savedPayoffMonth(inputs, results);
  // Phase 144C: deals saved with extra payments only.
  const withExtras = savedWithExtras(inputs);
  // Phase 145A: deals saved with costs only.
  const withCosts = savedWithCosts(results);
  // Phase 145B: deals saved with an income only.
  const withIncome = savedWithIncome(inputs, results);
  // Phase 145C: deals saved with "Save comparison" only.
  const comparison = savedComparison(results);
  // Phase 141B: headings for the deal's type, the same as on the page.
  const columns = mortgageScheduleColumns(type);
  return {
    title: "Islamic Mortgage Report",
    subtitle: type ? `Finance type: ${type}${oldMethod ? `. ${OLD_IJARA_METHOD_NOTE}` : ""}` : undefined,
    inputs: [
      { label: exportLabel(ISLAMIC_MORTGAGE.fields.propertyPrice), value: inputs.propertyPrice, format: "money" },
      { label: exportLabel(ISLAMIC_MORTGAGE.fields.downPaymentPercent), value: inputs.downPaymentPercent, format: "percent" },
      { label: exportLabel(ISLAMIC_MORTGAGE.fields.profitRatePercent), value: inputs.profitRatePercent, format: "percent" },
      { label: exportLabel(ISLAMIC_MORTGAGE.fields.tenureYears), value: inputs.tenureYears, format: "number", decimals: 0, suffix: " yrs" },
      { label: exportLabel(ISLAMIC_MORTGAGE.fields.type), value: type },
      // Phase 143B: only deals saved with the Level monthly payment carry this row.
      ...(inputs.paymentMethod === "level" ? [{ ...MORTGAGE_LEVEL_SCREEN.exportRow }] : []),
      // Phase 144A: only deals saved with floating rent carry these rows.
      ...(floatingKibor ? floatingInputRows(inputs, floatingKibor) : []),
      // Phase 144B: only deals saved with an early payoff carry this row.
      ...(payoffMonth !== null
        ? [{ label: MORTGAGE_PAYOFF_SCREEN.exportRows.month, value: payoffMonth, format: "number", decimals: 0 } as const]
        : []),
      // Phase 144C: only deals saved with extra payments carry these rows.
      ...(withExtras ? extraInputRows(inputs) : []),
      // Phase 145A: only deals saved with costs carry these rows.
      ...(withCosts ? costInputRows(type, inputs) : []),
      // Phase 145B: only deals saved with an income carry this row.
      ...(withIncome ? [{ label: MORTGAGE_INCOME_SCREEN.exportRows.income, value: inputs.monthlyIncome, format: "money" } as const] : []),
    ],
    results: [
      { label: exportLabel(ISLAMIC_MORTGAGE.fields.monthlyPayment), value: results.monthlyPayment, format: "money" },
      { label: exportLabel(mortgageTotalProfit(type)), value: results.totalProfit, format: "money" },
      { label: exportLabel(ISLAMIC_MORTGAGE.fields.totalPaid), value: results.totalPaid, format: "money" },
      ...(oldMethod ? [OLD_IJARA_NOTE_ROW] : []),
      ...(payoffMonth !== null ? payoffResultRows(type, payoffMonth, results) : []),
      ...(withExtras && typeof results.extraSaving === "number"
        ? [{ label: MORTGAGE_EXTRA_SCREEN.exportRows.rentSaved, value: results.extraSaving, format: "money" } as const]
        : []),
      ...(withCosts ? costResultRows(type, payoffMonth, results) : []),
      ...(withIncome ? incomeResultRows(results) : []),
    ],
    tables: [
      {
        title: mortgageScheduleTitle(type),
        columns: [
          { key: "month", label: columns.month, format: "number", decimals: 0 },
          { key: "payment", label: columns.payment, format: "money" },
          { key: "principal", label: columns.principal, format: "money" },
          { key: "profit", label: columns.profit, format: "money" },
          { key: "balance", label: columns.balance, format: "money" },
        ],
        rows: scheduleRows(results.amortizationSchedule),
        minRowsOnPage: 10,
      },
    ],
    // Phase 144A: printed in the PDF only, so the CSV and Excel keep one data table.
    // Phase 145C: a deal saved with "Save comparison" also gets the comparison table, the two
    // charts and the yearly summary, in the PDF only (CSV and Excel are unchanged).
    ...(comparison
      ? {
        pdfOnlyTables: [
          ...(floatingKibor ? [floatingRateTable(inputs, floatingKibor, results)] : []),
          comparisonTable(inputs, comparison),
          yearlySummaryTable(type, results),
        ],
        charts: comparisonCharts(comparison, floatingKibor ? 2 : 1),
      }
      : floatingKibor ? { pdfOnlyTables: [floatingRateTable(inputs, floatingKibor, results)] } : {}),
    fileName: fileName("islamic-mortgage"),
  };
}

/**
 * Phase 145C: the PDF comparison report of the Compare all view (Download PDF report): the inputs
 * and key results of the selected type, the comparison table, the two charts, the first 12 months
 * and the yearly summary of the selected type. PDF only.
 */
export function mortgageComparisonReport(inputs: Values, results: Values): ReportData {
  const base = islamicMortgageReport(inputs, results);
  const type = typeof inputs.type === "string" ? inputs.type : null;
  const comparison = savedComparison(results) ?? [];
  const columns = mortgageScheduleColumns(type);
  const words = MORTGAGE_REPORT_SCREEN;
  return {
    title: words.title,
    subtitle: type ? words.subtitle(type) : undefined,
    inputs: base.inputs,
    results: base.results,
    tables: [
      comparisonTable(inputs, comparison),
      {
        title: words.firstMonths(mortgageScheduleTitle(type)),
        columns: [
          { key: "month", label: columns.month, format: "number", decimals: 0 },
          { key: "payment", label: columns.payment, format: "money" },
          { key: "principal", label: columns.principal, format: "money" },
          { key: "profit", label: columns.profit, format: "money" },
          { key: "balance", label: columns.balance, format: "money" },
        ],
        rows: scheduleRows(results.amortizationSchedule).slice(0, 12),
        minRowsOnPage: 12,
      },
      yearlySummaryTable(type, results),
    ],
    charts: comparisonCharts(comparison, 0),
    fileName: fileName("islamic-mortgage-comparison"),
  };
}

export function mudarabaReport(inputs: Values, results: Values): ReportData {
  return {
    title: "Mudaraba Profit Allocation Report",
    subtitle: "Profit split by the agreed ratio. Capital loss, fees and contract terms are not modelled.",
    inputs: [
      { label: exportLabel(MUDARABA.fields.capital), value: inputs.capital, format: "money" },
      { label: exportLabel(MUDARABA.fields.netProfit), value: inputs.netProfit, format: "money" },
      { label: exportLabel(MUDARABA.fields.investorSharePercent), value: inputs.investorSharePercent, format: "percent" },
    ],
    results: [
      { label: exportLabel(MUDARABA.fields.investorProfit), value: results.investorProfit, format: "money" },
      { label: exportLabel(MUDARABA.fields.entrepreneurProfit), value: results.entrepreneurProfit, format: "money" },
      { label: exportLabel(MUDARABA.fields.totalProfit), value: results.totalProfit, format: "money" },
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
      { label: exportLabel(MUSHARAKA.fields.totalProjectCost), value: inputs.totalProjectCost, format: "money" },
      { label: exportLabel(MUSHARAKA.fields.bankContributionPercent), value: inputs.bankContributionPercent, format: "percent" },
      { label: exportLabel(MUSHARAKA.fields.customerContributionPercent), value: inputs.customerContributionPercent, format: "percent" },
      { label: exportLabel(MUSHARAKA.fields.expectedAnnualProfitPercent), value: inputs.expectedAnnualProfitPercent, format: "percent" },
      { label: exportLabel(MUSHARAKA.fields.bankProfitSharePercent), value: inputs.bankProfitSharePercent, format: "percent" },
      { label: exportLabel(MUSHARAKA.fields.customerProfitSharePercent), value: inputs.customerProfitSharePercent, format: "percent" },
      { label: exportLabel(MUSHARAKA.fields.tenureYears), value: inputs.tenureYears, format: "number", decimals: 0, suffix: " yrs" },
    ],
    results: [
      { label: exportLabel(MUSHARAKA.fields.bankInvestment), value: results.bankInvestment, format: "money" },
      { label: exportLabel(MUSHARAKA.fields.customerInvestment), value: results.customerInvestment, format: "money" },
      { label: exportLabel(MUSHARAKA.fields.annualProfit), value: results.annualProfit, format: "money" },
      { label: exportLabel(MUSHARAKA.fields.bankProfit), value: results.bankProfit, format: "money" },
      { label: exportLabel(MUSHARAKA.fields.customerProfit), value: results.customerProfit, format: "money" },
      { label: exportLabel(MUSHARAKA.fields.monthlyBuyout), value: results.monthlyBuyout, format: "money" },
      { label: exportLabel(MUSHARAKA.fields.bankRoe), value: results.bankRoe, format: "percent" },
      { label: exportLabel(MUSHARAKA.fields.customerRoe), value: results.customerRoe, format: "percent" },
    ],
    tables: [
      {
        title: MUSHARAKA.tables.ownership.title,
        columns: [
          { key: "year", label: MUSHARAKA.tables.ownership.columns.year, format: "number", decimals: 0 },
          { key: "buyoutThisYear", label: MUSHARAKA.tables.ownership.columns.buyoutThisYear, format: "money" },
          { key: "cumulativeBuyout", label: MUSHARAKA.tables.ownership.columns.cumulativeBuyout, format: "money" },
          { key: "bankOwnership", label: MUSHARAKA.tables.ownership.columns.bankOwnership, format: "percent" },
          { key: "customerOwnership", label: MUSHARAKA.tables.ownership.columns.customerOwnership, format: "percent" },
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
      { label: exportLabel(TAKAFUL.fields.age), value: inputs.age, format: "number", decimals: 0 },
      { label: exportLabel(TAKAFUL.fields.coverageAmount), value: inputs.coverageAmount, format: "money" },
      { label: exportLabel(TAKAFUL.fields.termYears), value: inputs.termYears, format: "number", decimals: 0, suffix: " yrs" },
      { label: exportLabel(TAKAFUL.fields.model), value: inputs.model },
      { label: exportLabel(TAKAFUL.fields.tabarruPercent), value: inputs.tabarruPercent, format: "percent" },
    ],
    results: [
      { label: exportLabel(TAKAFUL.fields.monthlyContribution), value: results.monthlyContribution, format: "money" },
      { label: exportLabel(TAKAFUL.fields.total), value: results.total, format: "money" },
      { label: exportLabel(TAKAFUL.fields.surplus), value: results.surplus, format: "money" },
      { label: exportLabel(TAKAFUL.fields.tabarruPool), value: results.tabarruPool, format: "money" },
      { label: exportLabel(TAKAFUL.fields.annualRiskRatePercent), value: results.annualRiskRatePercent, format: "percent" },
    ],
    fileName: fileName("takaful"),
  };
}

/** Deals saved before Phase 137 keep the rows and labels they were saved with. */
export function zakatReport(inputs: Values, results: Values): ReportData {
  const basis = nisabBasis(inputs);
  const choices: ReportField[] = [];
  const otherAssets: ReportField[] = [];
  const current = hasNisabChoice(inputs);
  if (current) {
    const metal = basis.metal === "gold" ? "Gold" : "Silver";
    const units = basis.units === "pakistan" ? "Pakistan / tola" : "International";
    choices.push({ label: exportLabel(ZAKAT.fields.currency), value: inputs.currency });
    choices.push({ label: exportLabel(ZAKAT.fields.nisabStandard), value: `${metal}, ${units}` });
    if (inputs.zakatMode !== undefined) {
      choices.push({ label: exportLabel(ZAKAT.fields.zakatMode), value: "Business" });
    }
    if (inputs.metalRateSource !== undefined) {
      choices.push({
        label: exportLabel(ZAKAT.fields.metalRateSource), value: `${inputs.metalRateSource}, ${inputs.metalRateDate}`,
      });
    }
    if (inputs.silverPricePerGram !== undefined) {
      choices.push({ label: exportLabel(ZAKAT.fields.silverPricePerGram), value: inputs.silverPricePerGram, format: "money", decimals: 4 });
    }
    const suffix = inputs.weightUnit === "tola" ? " tola" : " g";
    if (inputs.goldWeight !== undefined) {
      choices.push({ label: exportLabel(ZAKAT.fields.goldWeight), value: inputs.goldWeight, format: "number", decimals: 3, suffix });
      choices.push({ label: exportLabel(ZAKAT.fields.goldKarat), value: inputs.goldKarat, format: "number", decimals: 0 });
    }
    if (inputs.silverWeight !== undefined) {
      choices.push({ label: exportLabel(ZAKAT.fields.silverWeight), value: inputs.silverWeight, format: "number", decimals: 3, suffix });
    }
    if (inputs.school !== undefined) {
      choices.push({ label: exportLabel(ZAKAT.fields.school), value: SCHOOLS[inputs.school as School] });
    }
    if (inputs.yearType !== undefined) {
      const year = inputs.yearType === "solar" ? "Solar" : "Lunar";
      choices.push({ label: exportLabel(ZAKAT.fields.yearType), value: `${year} (${zakatRate(inputs).percent}%)` });
    }
    if (inputs.hawlStartDate !== undefined) {
      const local = inputs.localHijriDate;
      choices.push({ label: exportLabel(ZAKAT.fields.hawlStartDate), value: bothDatesText(inputs.hawlStartDate, local) });
      choices.push({ label: exportLabel(ZAKAT.fields.hawlDueDate), value: bothDatesText(inputs.hawlDueDate, local) });
      choices.push({ label: exportLabel(ZAKAT.fields.localHijriDate), value: LOCAL_HIJRI_DATES[local as LocalHijriDate] });
    }
  }
  for (const asset of current ? OTHER_ASSETS : []) {
    if (inputs[asset] !== undefined) {
      otherAssets.push({ label: exportLabel(ZAKAT.fields[asset]), value: inputs[asset], format: "money" });
    }
  }
  const breakdown = current && Array.isArray(inputs.assetBreakdown) ? inputs.assetBreakdown : null;
  const deducted = current && inputs.bankDeduction !== undefined;
  const jewelleryLeftOut = current && inputs.jewellery !== undefined;
  if (jewelleryLeftOut) {
    otherAssets.push({
      label: exportLabel({ ...ZAKAT.fields.jewellery, note: "not counted" }), value: inputs.jewellery, format: "money",
    });
  }
  const wealth = jewelleryLeftOut ? ZAKAT.fields.wealthWithoutJewellery : ZAKAT.fields.zakatableWealth;
  const debts = current ? ZAKAT.fields.debtsDueSoon : ZAKAT.fields.debtsOwed;
  // Phase 140C: only deals with recorded payments get these rows and the PDF table.
  const payments = savedPayments(inputs);
  const totals = payments.length ? paymentTotals(inputs, results) : null;
  const pdfOnlyTables: ReportTable[] = [];
  if (breakdown) {
    pdfOnlyTables.push({
      title: ZAKAT.fields.assetBreakdown.label,
      note: `Share of all assets entered, before jewellery and debts are taken off.`,
      columns: [
        { key: "asset", label: "Asset" },
        { key: "amount", label: "Amount", format: "money" },
        { key: "percent", label: "Share", format: "percent", decimals: 1 },
      ],
      rows: breakdown.map((row) => (typeof row === "object" && row !== null ? row : {})),
    });
  }
  if (payments.length) {
    pdfOnlyTables.push({
      title: ZAKAT.fields.zakatPayments.label,
      note: "Your own record of payments for this saved calculation. NoorFinance did not send or pay any money.",
      columns: [
        { key: "date", label: "Date" },
        { key: "amount", label: "Amount", format: "money" },
        { key: "category", label: "Category" },
      ],
      rows: payments.map((payment) => ({
        date: gregorianText(payment.date),
        amount: payment.amount,
        category: RECIPIENT_CATEGORIES[payment.category],
      })),
    });
  }
  return {
    title: "Zakat Calculation Report",
    subtitle: `Nisab based on ${basis.note}. Consult a scholar.`,
    inputs: [
      ...choices,
      { label: exportLabel(ZAKAT.fields.goldPricePerGram), value: inputs.goldPricePerGram, format: "money" },
      { label: exportLabel(ZAKAT.fields.goldValue), value: inputs.goldValue, format: "money" },
      { label: exportLabel(ZAKAT.fields.silverValue), value: inputs.silverValue, format: "money" },
      { label: exportLabel(ZAKAT.fields.cashSavings), value: inputs.cashSavings, format: "money" },
      { label: exportLabel(ZAKAT.fields.inventory), value: inputs.inventory, format: "money" },
      { label: exportLabel(ZAKAT.fields.receivables), value: inputs.receivables, format: "money" },
      ...otherAssets,
      { label: exportLabel(debts), value: inputs.debtsOwed, format: "money" },
      ...(deducted
        ? [{ label: exportLabel(ZAKAT.fields.bankDeduction), value: inputs.bankDeduction, format: "money" } as const]
        : []),
    ],
    results: [
      { label: exportLabel({ ...ZAKAT.fields.nisab, note: basis.note }), value: results.nisab, format: "money" },
      { label: exportLabel(wealth), value: results.zakatableWealth, format: "money" },
      { label: exportLabel(ZAKAT.fields.eligible), value: typeof results.eligible === "boolean" ? results.eligible : null },
      { label: exportLabel({ ...ZAKAT.fields.zakatPayable, note: zakatRate(inputs).note }), value: results.zakatPayable, format: "money" },
      ...(deducted
        ? [{ label: exportLabel(ZAKAT.fields.remainingZakatToPay), value: results.remainingZakatToPay, format: "money" } as const]
        : []),
      ...(totals
        ? [
          { label: exportLabel(ZAKAT.fields.zakatPaid), value: totals.paid, format: "money" } as const,
          { label: exportLabel(ZAKAT.fields.remainingAfterPayments), value: totals.remaining, format: "money" } as const,
        ]
        : []),
    ],
    ...(pdfOnlyTables.length ? { pdfOnlyTables } : {}),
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
  // QUANT-1B
  // QUANT-1D: the same builder; a CIR deal also gets its model rows (Vasicek deals unchanged).
  "Sukuk Rate Risk": withRateModel(sukukRateRiskReport, "sukuk"),
  // QUANT-1C
  "Floating Rent Risk": withRateModel(floatingRentRiskReport, "floating"),
  // QUANT-1E
  "Asset Value Simulation": assetValueReport,
  // FD-1
  Faraid: faraidReport,
  Fitrana: fitranaReport,
  "Sadaqah Plan": sadaqahPlanReport,
  // GROUP-3
  "Home Finance Comparison": homeCompareReport,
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
