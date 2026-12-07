import { useMemo, useState, type FormEvent } from "react";
import SaveCalculationButton from "../components/SaveCalculationButton";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { downloadReport, type ReportData } from "../lib/pdfReport";
import { downloadCsv } from "../lib/csvExport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import { islamicMortgageReport, mortgageComparisonReport } from "../lib/calculatorReports";
import MortgageOwnership from "../components/MortgageOwnership";
import MortgageCompare from "../components/MortgageCompare";
import MortgageRateByYear from "../components/MortgageRateByYear";
import MortgagePayoff from "../components/MortgagePayoff";
import MortgageExtra, { type ExtraSummary } from "../components/MortgageExtra";
import MortgageCosts from "../components/MortgageCosts";
import MortgageReportActions from "../components/MortgageReportActions";
import PkRatesCard from "../components/PkRatesCard";
import {
  HOME_FINANCE_SCREEN,
  ISLAMIC_MORTGAGE,
  MORTGAGE_COMPARE_SCREEN,
  MORTGAGE_COSTS_SCREEN,
  MORTGAGE_EXTRA_SCREEN,
  MORTGAGE_FLOATING_SCREEN,
  MORTGAGE_INCOME_SCREEN,
  MORTGAGE_LEVEL_SCREEN,
  MORTGAGE_LIVE_SCREEN,
  MORTGAGE_PAYOFF_SCREEN,
  MORTGAGE_RATES_SCREEN,
  formLabel,
  mortgageScheduleColumns,
  mortgageScheduleTitle,
  mortgageTotalProfit,
} from "../lib/glossary";
import {
  compareAllFloating,
  compareAllFor,
  compareCosts,
  comparisonSummary,
  costInputErrors,
  earlyPayoff,
  extraInputErrors,
  extraRequestedAt,
  floatingInputErrors,
  homeFinanceExtrasSchedule,
  homeFinanceFloatingSchedule,
  homeFinanceScheduleFor,
  highestPayment,
  incomeInputErrors,
  kiborByYear,
  mortgageInputErrors,
  ownershipAtMonths,
  ownershipCosts,
  ownershipPath,
  payoffInputErrors,
  paymentToIncome,
  rateSummary,
  rentRateRows,
  totalCostOfOwnership,
  yearlyRentRates,
  type CostInputs,
  type ExtraMode,
  type ExtraPayments,
  type HomeFinanceType,
  type PaymentMethod,
  type RentBasis,
} from "../lib/homeFinance";

const F = ISLAMIC_MORTGAGE.fields;
const FLOAT = MORTGAGE_FLOATING_SCREEN;
const PAYOFF = MORTGAGE_PAYOFF_SCREEN;
const EXTRA = MORTGAGE_EXTRA_SCREEN;
const COSTS = MORTGAGE_COSTS_SCREEN;
const INCOME = MORTGAGE_INCOME_SCREEN;
/** Phase 145A: a typed cost as a number, or null when blank. */
const typedNumber = (text: string) => (text.trim() ? Number(text) : null);
/** Phase 144A: the KIBOR fields for years 2 to 40 (the longest term). */
const LATER_YEARS = 39;

type FinanceType = HomeFinanceType;
type PaymentRow = {
  month: number;
  payment: number;
  principal: number;
  profit: number;
  balance: number;
};

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** A rate given as a fraction (0.05) as "5.00%", or "-" when there is none. Never "-0.00%". */
const rateText = (value: number | undefined) =>
  value === undefined || !Number.isFinite(value) ? "-" : `${money.format(Math.abs(value) < 0.00005 ? 0 : value * 100)}%`;
/** Phase 143C: a money value to whole cents (used only for a Level deal's saved results). */
const toCents = (value: number) => Math.round(value * 100) / 100;
/** Phase 143A: the months of the "Ownership after 5 / 10 / 15 years" card. */
const OWNERSHIP_YEAR_MONTHS = [60, 120, 180];

/**
 * The shared schedule (lib/homeFinance.ts), with this page's row keys as saved before Phase 141A.
 * Phase 143B: Level only for Ijara and Diminishing Musharakah; Equal unit purchase otherwise.
 */
function buildSchedule(principal: number, annualRatePercent: number, years: number, type: FinanceType, method: PaymentMethod): PaymentRow[] {
  return homeFinanceScheduleFor(principal, annualRatePercent, years, type, method).map(({ month, payment, unit, rent, balance }) => ({
    month, payment, principal: unit, profit: rent, balance,
  }));
}

/** Phase 144A: the floating-rent schedule (Ijara and Diminishing Musharakah), with the same row keys. */
function buildFloatingSchedule(principal: number, rates: number[], years: number, method: PaymentMethod): PaymentRow[] {
  return homeFinanceFloatingSchedule(principal, rates, years, method).map(({ month, payment, unit, rent, balance }) => ({
    month, payment, principal: unit, profit: rent, balance,
  }));
}

export default function IslamicMortgageCalculator() {
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const { deals: vaultDeals } = useVault();
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  const [hasCalculated, setHasCalculated] = useState(false);
  const [propertyPrice, setPropertyPrice] = useState("300000");
  const [downPaymentPercent, setDownPaymentPercent] = useState("20");
  const [profitRatePercent, setProfitRatePercent] = useState("5");
  const [tenureYears, setTenureYears] = useState("25");
  const [type, setType] = useState<FinanceType>("Diminishing Musharakah");
  // Phase 142B: which view the results show. Plain page state: never saved, resets on reload.
  const [view, setView] = useState<"single" | "compare">("single");
  // Phase 143B: the payment method for Ijara and Diminishing Musharakah. Kept while Murabaha is
  // selected (hidden and ignored there), so it comes back when switching back.
  const [method, setMethod] = useState<PaymentMethod>("equal");
  const usedMethod: PaymentMethod = type === "Murabaha" ? "equal" : method;
  // Phase 144A: floating rent (KIBOR + margin), Ijara and Diminishing Musharakah only. The choice
  // is kept while Murabaha is selected (hidden and ignored there). Every KIBOR value is typed.
  const [rentBasis, setRentBasis] = useState<RentBasis>("fixed");
  const [startingKibor, setStartingKibor] = useState("");
  const [marginPercent, setMarginPercent] = useState("");
  const [capPercent, setCapPercent] = useState("");
  const [floorPercent, setFloorPercent] = useState("");
  const [laterKibor, setLaterKibor] = useState<string[]>(() => Array.from({ length: LATER_YEARS }, () => ""));
  const floating = rentBasis === "floating" && type !== "Murabaha";
  // Phase 144B: early payoff (all three finance types), off by default.
  const [payoffOn, setPayoffOn] = useState(false);
  const [payoffMonthText, setPayoffMonthText] = useState("");
  // Phase 144C: extra payments, Ijara and Diminishing Musharakah only, off by default. The choice
  // is kept while Murabaha is selected (hidden and ignored there).
  const [extrasOn, setExtrasOn] = useState(false);
  const [extraOnceText, setExtraOnceText] = useState("");
  const [extraOnceMonthText, setExtraOnceMonthText] = useState("");
  const [extraYearlyText, setExtraYearlyText] = useState("");
  const [extraMode, setExtraMode] = useState<ExtraMode>("term");
  const extrasUsed = extrasOn && type !== "Murabaha";
  // Phase 145A: costs (all three finance types), off by default. Every field is optional.
  const [costsOn, setCostsOn] = useState(false);
  const [takafulText, setTakafulText] = useState("");
  const [processingFeeText, setProcessingFeeText] = useState("");
  const [registrationFeeText, setRegistrationFeeText] = useState("");
  const [otherCostsText, setOtherCostsText] = useState("");
  // Phase 145B: monthly income (optional). Blank means the feature is off.
  const [incomeText, setIncomeText] = useState("");

  const price = Number(propertyPrice);
  const downPercent = Number(downPaymentPercent);
  const years = Number(tenureYears);
  const yearsUsable = Number.isInteger(years) && years >= 1 && years <= 40;
  const laterTyped = yearsUsable ? laterKibor.slice(0, years - 1) : [];
  const floatingErrors = floating
    ? floatingInputErrors({ startingKibor, marginPercent, capPercent, floorPercent, laterKibor: laterTyped })
    : [];
  const floatingReady = floating && floatingErrors.length === 0;
  const capNumber = capPercent.trim() ? Number(capPercent) : null;
  const floorNumber = floorPercent.trim() ? Number(floorPercent) : null;
  const marginNumber = Number(marginPercent);
  const startingNumber = startingKibor.trim() ? Number(startingKibor) : Number.NaN;
  const yearOneRate = floatingReady ? yearlyRentRates([startingNumber], marginNumber, capNumber, floorNumber)[0] : Number.NaN;
  // The typed later years as one string, so the yearly values are worked out again only when one changes.
  const laterKey = laterTyped.join("|");
  const kibor = useMemo(
    () => (floatingReady && yearsUsable ? kiborByYear(startingNumber, laterKey.split("|"), years) : []),
    [floatingReady, yearsUsable, startingNumber, laterKey, years],
  );
  const yearRates = useMemo(
    () => yearlyRentRates(kibor, marginNumber, capNumber, floorNumber),
    [kibor, marginNumber, capNumber, floorNumber],
  );
  // With floating rent the profit rate is the year-1 rate (shown in the disabled field and saved).
  const rate = floating ? yearOneRate : Number(profitRatePercent);
  const payoffErrors = payoffOn ? payoffInputErrors(payoffMonthText, years) : [];
  const payoffMonth = Number(payoffMonthText);
  // Phase 144C: the extra payment values (checked by extraInputErrors before they are used).
  const extraErrors = extrasUsed
    ? extraInputErrors({ once: extraOnceText, onceMonth: extraOnceMonthText, yearly: extraYearlyText }, years)
    : [];
  const extraOnce = extraOnceText.trim() ? Number(extraOnceText) : null;
  const extraOnceMonth = Number(extraOnceMonthText);
  const extraYearly = extraYearlyText.trim() ? Number(extraYearlyText) : null;
  // Phase 145A: the cost values (checked by costInputErrors before they are used). Money to the cent.
  const costErrors = costsOn
    ? costInputErrors({ takafulPercent: takafulText, processingFee: processingFeeText, registrationFee: registrationFeeText, otherUpfrontCosts: otherCostsText })
    : [];
  const takafulPercent = typedNumber(takafulText);
  const processingFee = typedNumber(processingFeeText);
  const registrationFee = typedNumber(registrationFeeText);
  const otherUpfrontCosts = typedNumber(otherCostsText);
  // Phase 145B: the income (checked by incomeInputErrors before it is used).
  const incomeErrors = incomeInputErrors(incomeText);
  const income = typedNumber(incomeText);
  const financed = price * (1 - downPercent / 100);
  // Phase 143A: one message per broken rule. A blank down payment or rate is an error (it used to count as 0).
  // Phase 144A: with floating rent the profit rate field is not typed, so it is checked through the
  // floating rules instead, whose messages follow.
  const inputErrors = [
    ...mortgageInputErrors({
      propertyPrice,
      downPaymentPercent,
      profitRatePercent: floating ? (floatingReady ? String(yearOneRate) : "0") : profitRatePercent,
      tenureYears,
    }),
    ...floatingErrors,
    ...payoffErrors,
    ...extraErrors,
    ...costErrors,
    ...incomeErrors,
  ];
  const valid =
    inputErrors.length === 0 &&
    Number.isFinite(price) && price > 0 &&
    Number.isFinite(downPercent) && downPercent >= 0 && downPercent <= 100 &&
    Number.isFinite(rate) && rate >= 0 &&
    Number.isInteger(years) && years >= 1 && years <= 40;
  // The schedule without extra payments (every deal before 144C).
  const plainSchedule = useMemo(
    () => (!valid ? [] : floating
      ? buildFloatingSchedule(financed, yearRates, years, usedMethod)
      : buildSchedule(financed, rate, years, type, usedMethod)),
    [financed, rate, years, type, usedMethod, valid, floating, yearRates],
  );
  // Phase 144C: the schedule with extra payments (fixed rent uses the same rate every year).
  const extras = useMemo<ExtraPayments | null>(
    () => (extrasUsed && valid
      ? {
        once: extraOnce !== null ? { month: extraOnceMonth, amount: extraOnce } : null,
        yearly: extraYearly ?? 0,
        mode: extraMode,
      }
      : null),
    [extrasUsed, valid, extraOnce, extraOnceMonth, extraYearly, extraMode],
  );
  const extraRows = useMemo(
    () => (extras
      ? homeFinanceExtrasSchedule(financed, floating ? yearRates : Array.from({ length: years }, () => rate), years, usedMethod, extras)
      : []),
    [extras, financed, floating, yearRates, years, rate, usedMethod],
  );
  const schedule: PaymentRow[] = useMemo(
    () => (extras
      ? extraRows.map(({ month, payment, unit, rent, balance }) => ({ month, payment, principal: unit, profit: rent, balance }))
      : plainSchedule),
    [extras, extraRows, plainSchedule],
  );
  // Phase 144C: the payment of each month without its extra payment (the same as the payment when there are none).
  const regularPayments = useMemo(
    () => schedule.map((row, index) => row.payment - (extras ? extraRows[index].extra : 0)),
    [schedule, extras, extraRows],
  );
  // Phase 144A, screen only: the Rent rate by year rows and the Rent rate range card.
  const rentRows = useMemo(
    () => (floating && valid ? rentRateRows(kibor, marginNumber, capNumber, floorNumber, regularPayments) : []),
    [floating, valid, kibor, marginNumber, capNumber, floorNumber, regularPayments],
  );
  const rateRangeText = (() => {
    if (!rentRows.length) return "";
    const low = Math.min(...rentRows.map((row) => row.rate)) / 100;
    const high = Math.max(...rentRows.map((row) => row.rate)) / 100;
    return low === high ? rateText(low) : `${rateText(low)} to ${rateText(high)}`;
  })();
  const totalProfit = schedule.reduce((sum, row) => sum + row.profit, 0);
  const totalPaid = price * downPercent / 100 + financed + totalProfit;
  // Phase 144C: with extra payments, the first and last monthly payments are the regular payments.
  const monthlyPayment = regularPayments[0] ?? 0;
  // Phase 141B, screen only (never saved or exported): the last payment and how total paid splits.
  const lastMonthlyPayment = regularPayments.at(-1) ?? 0;
  const monthlyPaymentsTotal = schedule.reduce((sum, row) => sum + row.payment, 0);
  const downAmount = price * downPercent / 100;
  const COLUMNS = mortgageScheduleColumns(type);
  // Phase 142A, screen only (never saved or exported): the two annual rates and, for Diminishing
  // Musharakah, the customer's ownership over time.
  const rates = useMemo(
    () => (schedule.length ? rateSummary(financed, schedule.map((row) => row.payment)) : null),
    [financed, schedule],
  );
  const ownership = useMemo(
    () => (type === "Diminishing Musharakah" && schedule.length
      ? ownershipPath(price, downAmount, schedule.map((row) => row.principal))
      : []),
    [type, schedule, price, downAmount],
  );
  // Phase 144B: paying off at the end of the payoff month, read from the finished schedule.
  const payoff = useMemo(
    () => (payoffOn && valid
      ? earlyPayoff(schedule.map(({ payment, profit, balance }) => ({ payment, rent: profit, balance })), payoffMonth, type, downAmount)
      : null),
    [payoffOn, valid, schedule, payoffMonth, type, downAmount],
  );
  // Phase 144C: what the extra payments did, compared with the same deal without them.
  const extraSummary = useMemo<ExtraSummary | null>(() => {
    if (!extras || !extraRows.length) return null;
    const plainRent = plainSchedule.reduce((sum, row) => sum + row.profit, 0);
    const extraRent = extraRows.reduce((sum, row) => sum + row.rent, 0);
    const months = years * 12;
    const first = extraRows.findIndex((row) => row.extra > 0);
    // An extra payment is cut when less than asked was paid (the share left was smaller).
    const cutRow = extraRows.find((row) => row.extra > 0 && extraRequestedAt(extras, row.month, months) - row.extra >= 0.005);
    return {
      mode: extras.mode,
      made: extraRows.reduce((sum, row) => sum + row.extra, 0),
      saving: plainRent - extraRent,
      months: extraRows.length,
      fewer: months - extraRows.length,
      paymentAfter: first >= 0 && first + 1 < regularPayments.length ? regularPayments[first + 1] : null,
      cut: cutRow ? { month: cutRow.month, amount: cutRow.extra } : null,
    };
  }, [extras, extraRows, plainSchedule, years, regularPayments]);
  // Phase 145A: costs and total cost of ownership, only when costs are used. Takaful runs for the
  // months of the schedule (shorter with extra payments); with an early payoff, the total with the
  // payoff counts Takaful up to the payoff month only.
  const costsUsed = costsOn && valid;
  const costValues = useMemo<CostInputs>(
    () => ({ takafulPercent, processingFee, registrationFee, otherUpfrontCosts }),
    [takafulPercent, processingFee, registrationFee, otherUpfrontCosts],
  );
  const costs = useMemo(
    () => (costsUsed ? ownershipCosts(price, financed, schedule.length, costValues) : null),
    [costsUsed, price, financed, schedule.length, costValues],
  );
  const totalCost = costs ? totalCostOfOwnership(totalPaid, costs) : null;
  const payoffCost = useMemo(
    () => (costs && payoff && !payoff.ended
      ? { month: payoff.month, total: totalCostOfOwnership(payoff.totalWithPayoff, ownershipCosts(price, financed, payoff.month, costValues)) }
      : null),
    [costs, payoff, price, financed, costValues],
  );
  // Phase 145B: the highest regular monthly payment (without extras or Takaful) as a share of the
  // income, only when an income is typed.
  const incomeUsed = income !== null && valid;
  const highestRegular = highestPayment(regularPayments);
  const incomeShare = incomeUsed ? paymentToIncome(highestRegular, income) : null;
  // Phase 143A, screen only (never saved or exported): Diminishing Musharakah ownership after 5, 10 and 15 years.
  const ownershipYears = useMemo(() => ownershipAtMonths(ownership, OWNERSHIP_YEAR_MONTHS), [ownership]);
  const ownershipYearsText = ownershipYears
    .map(({ percent, termEnded }) => `${money.format(Math.abs(percent) < 0.005 ? 0 : percent)}%${termEnded ? ` (${MORTGAGE_LIVE_SCREEN.ownershipYears.termEnded})` : ""}`)
    .join(" / ");
  // Phase 142B, screen only (never saved or exported): every finance type with the same inputs.
  const compared = useMemo(
    () => (view !== "compare" || !valid ? []
      : floating ? compareAllFloating(price, downPercent, yearRates, years, usedMethod)
        : compareAllFor(price, downPercent, rate, years, usedMethod)),
    [view, valid, price, downPercent, rate, years, usedMethod, floating, yearRates],
  );
  // Phase 145B: the Compare all cost and income rows, only when costs or income are used. They
  // leave out early payoff and extra payments, like the rest of Compare all.
  const comparedCosts = useMemo(
    () => (compared.length && (costsUsed || incomeUsed)
      ? compareCosts(compared, price, downPercent, costsUsed ? costValues : null, incomeUsed ? income : null)
      : []),
    [compared, costsUsed, incomeUsed, price, downPercent, costValues, income],
  );
  // Phase 143B and 144A: the line(s) under the Compare all export note.
  const compareNote = [
    usedMethod === "level" ? MORTGAGE_LEVEL_SCREEN.compareNote : "",
    floating ? FLOAT.compareNote(rateText(yearOneRate / 100)) : "",
    payoffOn || extrasUsed ? PAYOFF.compareNote : "",
  ].filter(Boolean).join(" ") || undefined;
  const inputs = useMemo(
    () => ({
      propertyPrice: price, downPaymentPercent: downPercent, profitRatePercent: rate, tenureYears: years, type,
      // Phase 141A: Ijara deals saved from now on charge rent on the remaining share.
      ...(type === "Ijara" ? { rentOnRemaining: true } : {}),
      // Phase 143B: saved only for Level (Ijara and Diminishing Musharakah). No key means Equal unit purchase.
      ...(usedMethod === "level" ? { paymentMethod: "level" as const } : {}),
      // Phase 144A: saved only for floating rent (Ijara and Diminishing Musharakah). No key means a fixed rate.
      ...(floating
        ? {
          rentBasis: "floating" as const,
          kiborByYear: kibor,
          marginPercent: marginNumber,
          ...(capNumber !== null ? { capPercent: capNumber } : {}),
          ...(floorNumber !== null ? { floorPercent: floorNumber } : {}),
        }
        : {}),
      // Phase 144B: saved only when early payoff is used.
      ...(payoffOn ? { payoffMonth } : {}),
      // Phase 144C: saved only when extra payments are used, each amount only when typed.
      ...(extrasUsed
        ? {
          ...(extraOnce !== null ? { extraOnce, extraOnceMonth } : {}),
          ...(extraYearly !== null ? { extraYearly } : {}),
          extraMode,
        }
        : {}),
      // Phase 145A: saved only when costs are used, each only when typed; money in whole cents.
      ...(costsUsed
        ? {
          ...(takafulPercent !== null ? { takafulPercent } : {}),
          ...(processingFee !== null ? { processingFee: toCents(processingFee) } : {}),
          ...(registrationFee !== null ? { registrationFee: toCents(registrationFee) } : {}),
          ...(otherUpfrontCosts !== null ? { otherUpfrontCosts: toCents(otherUpfrontCosts) } : {}),
        }
        : {}),
      // Phase 145B: saved only when an income is typed, in whole cents.
      ...(incomeUsed && income !== null ? { monthlyIncome: toCents(income) } : {}),
    }),
    [price, downPercent, rate, years, type, usedMethod, floating, kibor, marginNumber, capNumber, floorNumber, payoffOn, payoffMonth,
      extrasUsed, extraOnce, extraOnceMonth, extraYearly, extraMode, costsUsed, takafulPercent, processingFee, registrationFee, otherUpfrontCosts,
      incomeUsed, income],
  );
  // Phase 143C: a Level deal's saved results are rounded to whole cents, so a running total such
  // as 180903.6199999999 is saved as 180903.62. Every saved result key the same way (the schedule
  // rows are already whole cents, so rounding them changes nothing). Equal unit purchase and
  // Murabaha are saved exactly as before.
  // Phase 144A: floating-rent deals (Equal or Level) are saved in whole cents the same way.
  // Phase 144C: deals with extra payments are saved in whole cents the same way.
  const baseResults = useMemo(
    () => (usedMethod === "level" || floating || extrasUsed
      ? {
        monthlyPayment: toCents(monthlyPayment),
        totalProfit: toCents(totalProfit),
        totalPaid: toCents(totalPaid),
        amortizationSchedule: schedule.map(({ month, payment, principal, profit, balance }) => ({
          month, payment: toCents(payment), principal: toCents(principal), profit: toCents(profit), balance: toCents(balance),
        })),
      }
      : { monthlyPayment, totalProfit, totalPaid, amortizationSchedule: schedule }),
    [usedMethod, floating, extrasUsed, monthlyPayment, totalProfit, totalPaid, schedule],
  );
  // Phase 144B: saved only when early payoff is used, in whole cents. Murabaha saves the remaining
  // amount only (its price is fixed, so there is no saving figure).
  const payoffResults = useMemo(
    () => (payoff && !payoff.ended
      ? {
        payoffAmount: toCents(payoff.payoffAmount),
        ...(payoff.saving !== null ? { payoffSaving: toCents(payoff.saving) } : {}),
      }
      : {}),
    [payoff],
  );
  // Phase 144C: saved only when extra payments are used, in whole cents.
  const extraResults = useMemo(
    () => (extraSummary ? { extraSaving: toCents(extraSummary.saving) } : {}),
    [extraSummary],
  );
  // Phase 145A: saved only when costs are used, after every earlier key, in whole cents.
  const costResults = useMemo(
    () => (costs && totalCost !== null
      ? {
        upfrontCosts: toCents(costs.upfront),
        takafulTotal: toCents(costs.takaful),
        totalCostOfOwnership: toCents(totalCost),
        ...(payoffCost ? { totalCostWithPayoff: toCents(payoffCost.total) } : {}),
      }
      : {}),
    [costs, totalCost, payoffCost],
  );
  // Phase 145B: saved only when an income is used, after the 145A keys, to 2 decimals.
  const incomeResults = useMemo(
    () => (incomeShare ? { paymentToIncomePercent: incomeShare.percent } : {}),
    [incomeShare],
  );
  const results = useMemo(
    () => ({ ...baseResults, ...payoffResults, ...extraResults, ...costResults, ...incomeResults }),
    [baseResults, payoffResults, extraResults, costResults, incomeResults],
  );

  function getReportData(): ReportData | null {
    if (!valid) return null;
    return islamicMortgageReport(inputs, results);
  }

  function exportCsv() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid mortgage values before exporting a CSV.");
    downloadCsv(data, "islamic-mortgage");
  }

  async function exportXlsx() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid mortgage values before exporting an Excel file.");
    await downloadXlsx(data, xlsxFileName("islamic-mortgage"));
  }

  // Phase 145C, Compare all view only: the comparison (whole cents, rates to 2 decimals). It is
  // saved only by "Save comparison", added after every earlier key; the normal saves and the
  // exports never include it.
  const comparison = useMemo(
    () => (compared.length ? comparisonSummary(compared, comparedCosts) : null),
    [compared, comparedCosts],
  );
  const comparisonResults = useMemo(
    () => (comparison ? { ...results, comparison } : null),
    [results, comparison],
  );

  async function downloadComparisonReport() {
    if (!valid || !comparisonResults) throw new Error("Enter valid mortgage values before downloading the PDF report.");
    await downloadReport(mortgageComparisonReport(inputs, comparisonResults));
  }

  async function exportReport() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid mortgage values before exporting a PDF.");
    await downloadReport(data);
  }

  function handleCalculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return;
    if (!consumeFreeCalculation()) return;
    setHasCalculated(true);
  }

  return (
    <div className="special-calculator">
      <form className="panel inputs special-calculator-inputs" onSubmit={handleCalculate}>
        <label>{formLabel(F.propertyPrice)}
          <input type="number" min="0.01" step="0.01" required value={propertyPrice} disabled={freeLimitReached} onChange={(event) => setPropertyPrice(event.target.value)} />
        </label>
        <label>{formLabel(F.downPaymentPercent)}
          <input type="number" min="0" max="100" step="0.01" required value={downPaymentPercent} disabled={freeLimitReached} onChange={(event) => setDownPaymentPercent(event.target.value)} />
        </label>
        <label>{formLabel(F.profitRatePercent)}
          <input
            type="number"
            min="0"
            step="0.01"
            required
            value={floating ? (Number.isFinite(yearOneRate) ? String(yearOneRate) : "") : profitRatePercent}
            disabled={freeLimitReached || floating}
            onChange={(event) => setProfitRatePercent(event.target.value)}
          />
        </label>
        {floating ? <p className="mortgage-floating-rate-hint">{FLOAT.profitRateNote}</p> : null}
        <label>{formLabel(F.tenureYears)}
          <input type="number" min="1" max="40" step="1" required value={tenureYears} disabled={freeLimitReached} onChange={(event) => setTenureYears(event.target.value)} />
        </label>
        <label>{formLabel(F.type)}
          <select value={type} disabled={freeLimitReached} onChange={(event) => setType(event.target.value as FinanceType)}>
            <option value="Murabaha">Murabaha</option>
            <option value="Diminishing Musharakah">Diminishing Musharakah</option>
            <option value="Ijara">Ijara</option>
          </select>
        </label>
        {type !== "Murabaha" ? (
          <div className="mortgage-method-toggle" role="group" aria-label={MORTGAGE_LEVEL_SCREEN.toggle.label}>
            <span className="mortgage-method-toggle-label">{MORTGAGE_LEVEL_SCREEN.toggle.label}</span>
            <div className="mortgage-method-toggle-buttons">
              {(["equal", "level"] as const).map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={method === choice}
                  className={method === choice ? "is-on" : undefined}
                  disabled={freeLimitReached}
                  onClick={() => setMethod(choice)}
                >
                  {MORTGAGE_LEVEL_SCREEN.toggle[choice]}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {type !== "Murabaha" ? (
          <div className="mortgage-floating-toggle" role="group" aria-label={FLOAT.toggle.label}>
            <span className="mortgage-floating-toggle-label">{FLOAT.toggle.label}</span>
            <div className="mortgage-floating-toggle-buttons">
              {(["fixed", "floating"] as const).map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={rentBasis === choice}
                  className={rentBasis === choice ? "is-on" : undefined}
                  disabled={freeLimitReached}
                  onClick={() => setRentBasis(choice)}
                >
                  {FLOAT.toggle[choice]}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {floating ? (
          <div className="mortgage-floating-inputs">
            <label>{FLOAT.fields.startingKibor}
              <input type="number" min="0" step="0.01" value={startingKibor} disabled={freeLimitReached} onChange={(event) => setStartingKibor(event.target.value)} />
            </label>
            <label>{FLOAT.fields.margin}
              <input type="number" min="0" step="0.01" value={marginPercent} disabled={freeLimitReached} onChange={(event) => setMarginPercent(event.target.value)} />
            </label>
            <label>{FLOAT.fields.cap}
              <input type="number" min="0" step="0.01" value={capPercent} disabled={freeLimitReached} onChange={(event) => setCapPercent(event.target.value)} />
            </label>
            <label>{FLOAT.fields.floor}
              <input type="number" min="0" step="0.01" value={floorPercent} disabled={freeLimitReached} onChange={(event) => setFloorPercent(event.target.value)} />
            </label>
            {yearsUsable && years > 1 ? (
              <div className="mortgage-floating-years" role="group" aria-label={FLOAT.yearsTitle}>
                <span className="mortgage-floating-years-title">{FLOAT.yearsTitle}</span>
                <small className="mortgage-floating-years-hint">{FLOAT.yearsHint}</small>
                <div className="mortgage-floating-years-list">
                  <p className="mortgage-floating-year-one">1: {FLOAT.yearOne}</p>
                  {laterTyped.map((value, index) => {
                    const year = index + 2;
                    // The value a blank year uses: the year before, as worked out so far.
                    const used = kiborByYear(startingNumber, laterTyped, year)[year - 2];
                    return (
                      <label key={year}>{FLOAT.fields.year(year)}
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={value}
                          placeholder={Number.isFinite(used) ? String(used) : ""}
                          disabled={freeLimitReached}
                          onChange={(event) => {
                            const next = [...laterKibor];
                            next[index] = event.target.value;
                            setLaterKibor(next);
                          }}
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {floating ? <PkRatesCard onUse={setStartingKibor} disabled={freeLimitReached} place="mortgage" /> : null}
        <div className="mortgage-payoff-toggle">
          <button
            type="button"
            aria-pressed={payoffOn}
            className={payoffOn ? "is-on" : undefined}
            disabled={freeLimitReached}
            onClick={() => setPayoffOn(!payoffOn)}
          >
            {PAYOFF.toggle}
          </button>
        </div>
        {payoffOn ? (
          <label className="mortgage-payoff-field">{PAYOFF.field}
            <input type="number" min="1" step="1" value={payoffMonthText} disabled={freeLimitReached} onChange={(event) => setPayoffMonthText(event.target.value)} />
          </label>
        ) : null}
        {type !== "Murabaha" ? (
          <div className="mortgage-extra-toggle">
            <button
              type="button"
              aria-pressed={extrasOn}
              className={extrasOn ? "is-on" : undefined}
              disabled={freeLimitReached}
              onClick={() => setExtrasOn(!extrasOn)}
            >
              {EXTRA.toggle}
            </button>
          </div>
        ) : null}
        {extrasUsed ? (
          <div className="mortgage-extra-inputs">
            <label>{EXTRA.fields.once}
              <input type="number" min="0.01" step="0.01" value={extraOnceText} disabled={freeLimitReached} onChange={(event) => setExtraOnceText(event.target.value)} />
            </label>
            <label>{EXTRA.fields.onceMonth}
              <input type="number" min="1" step="1" value={extraOnceMonthText} disabled={freeLimitReached} onChange={(event) => setExtraOnceMonthText(event.target.value)} />
            </label>
            <label>{EXTRA.fields.yearly}
              <input type="number" min="0.01" step="0.01" value={extraYearlyText} disabled={freeLimitReached} onChange={(event) => setExtraYearlyText(event.target.value)} />
            </label>
            <small className="mortgage-extra-hint">{EXTRA.yearlyHint}</small>
            <div className="mortgage-extra-mode" role="group" aria-label={EXTRA.mode.label}>
              <span className="mortgage-extra-mode-label">{EXTRA.mode.label}</span>
              <div className="mortgage-extra-mode-buttons">
                {(["term", "payment"] as const).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={extraMode === choice}
                    className={extraMode === choice ? "is-on" : undefined}
                    disabled={freeLimitReached}
                    onClick={() => setExtraMode(choice)}
                  >
                    {EXTRA.mode[choice]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
        <div className="mortgage-costs-toggle">
          <button
            type="button"
            aria-pressed={costsOn}
            className={costsOn ? "is-on" : undefined}
            disabled={freeLimitReached}
            onClick={() => setCostsOn(!costsOn)}
          >
            {COSTS.toggle}
          </button>
        </div>
        {costsOn ? (
          <div className="mortgage-costs-inputs">
            <label>{COSTS.fields.takaful(type)}
              <input type="number" min="0" max="100" step="0.01" value={takafulText} disabled={freeLimitReached} onChange={(event) => setTakafulText(event.target.value)} />
            </label>
            <label>{COSTS.fields.processingFee}
              <input type="number" min="0" step="0.01" value={processingFeeText} disabled={freeLimitReached} onChange={(event) => setProcessingFeeText(event.target.value)} />
            </label>
            <label>{COSTS.fields.registrationFee}
              <input type="number" min="0" step="0.01" value={registrationFeeText} disabled={freeLimitReached} onChange={(event) => setRegistrationFeeText(event.target.value)} />
            </label>
            <label>{COSTS.fields.otherUpfrontCosts}
              <input type="number" min="0" step="0.01" value={otherCostsText} disabled={freeLimitReached} onChange={(event) => setOtherCostsText(event.target.value)} />
            </label>
            <small className="mortgage-costs-hint">{COSTS.hint}</small>
          </div>
        ) : null}
        <label className="mortgage-income-field">{INCOME.field}
          <input type="number" min="0.01" step="0.01" value={incomeText} disabled={freeLimitReached} onChange={(event) => setIncomeText(event.target.value)} />
        </label>
        <button className="go" type="submit" disabled={!valid || freeLimitReached}>Save Calculation</button>
      </form>

      {isFree && !hasCalculated ? (
        <p className="calculator-validation">Calculate once to use your free calculation.</p>
      ) : !valid ? (
        <ul className="calculator-validation mortgage-validation-list" role="alert">
          {inputErrors.map((message) => <li key={message}>{message}</li>)}
        </ul>
      ) : (
        <>
          <div className="mortgage-view-toggle" role="group" aria-label={MORTGAGE_COMPARE_SCREEN.toggle.label}>
            <button type="button" aria-pressed={view === "single"} className={view === "single" ? "is-on" : undefined} onClick={() => setView("single")}>
              {MORTGAGE_COMPARE_SCREEN.toggle.single}
            </button>
            <button type="button" aria-pressed={view === "compare"} className={view === "compare" ? "is-on" : undefined} onClick={() => setView("compare")}>
              {MORTGAGE_COMPARE_SCREEN.toggle.compare}
            </button>
          </div>
          {view === "compare" ? (
            <>
              <MortgageCompare entries={compared} methodNote={compareNote} costRows={comparedCosts} />
              {comparisonResults ? (
                <MortgageReportActions
                  inputs={inputs}
                  results={comparisonResults}
                  onDownload={downloadComparisonReport}
                  disabled={!valid || (isFree && !hasCalculated)}
                />
              ) : null}
            </>
          ) : (
            <>
              <section className="special-calculator-summary" aria-label="Islamic mortgage calculation results">
                <article className="panel special-calculator-metric"><span>{F.monthlyPayment.label}</span><strong>{money.format(monthlyPayment)}</strong></article>
                <article className="panel special-calculator-metric"><span>{HOME_FINANCE_SCREEN.lastMonthlyPayment.label}</span><strong>{money.format(lastMonthlyPayment)}</strong></article>
                <article className="panel special-calculator-metric"><span>{mortgageTotalProfit(type).label}</span><strong>{money.format(totalProfit)}</strong></article>
                <article className="panel special-calculator-metric">
                  <span>{F.totalPaid.label}</span><strong>{money.format(totalPaid)}</strong><small>{F.totalPaid.note}</small>
                  <small className="home-finance-split">{HOME_FINANCE_SCREEN.paidSplit(money.format(monthlyPaymentsTotal), money.format(downAmount))}</small>
                </article>
                <article className="panel special-calculator-metric home-finance-financed">
                  <span>{MORTGAGE_LIVE_SCREEN.financed.label}</span><strong>{money.format(financed)}</strong><small>{MORTGAGE_LIVE_SCREEN.financed.note}</small>
                </article>
                <article className="panel special-calculator-metric home-finance-rate">
                  <span>{MORTGAGE_RATES_SCREEN.annualMonthly.label}</span><strong>{rateText(rates?.annualMonthly)}</strong><small>{MORTGAGE_RATES_SCREEN.annualMonthly.note}</small>
                </article>
                <article className="panel special-calculator-metric home-finance-rate">
                  <span>{MORTGAGE_RATES_SCREEN.trueEffective.label}</span><strong>{rateText(rates?.trueEffective)}</strong><small>{MORTGAGE_RATES_SCREEN.trueEffective.note}</small>
                </article>
                {ownershipYears.length ? (
                  <article className="panel special-calculator-metric home-finance-ownership-years">
                    <span>{MORTGAGE_LIVE_SCREEN.ownershipYears.label}</span><strong>{ownershipYearsText}</strong><small>{MORTGAGE_LIVE_SCREEN.ownershipYears.note}</small>
                  </article>
                ) : null}
                {rateRangeText ? (
                  <article className="panel special-calculator-metric mortgage-floating-range">
                    <span>{FLOAT.range.label}</span><strong>{rateRangeText}</strong><small>{FLOAT.range.note}</small>
                  </article>
                ) : null}
                {incomeShare && income !== null ? (
                  <article className={`panel special-calculator-metric mortgage-income-card${incomeShare.above ? " is-above" : ""}`}>
                    <span>{INCOME.card.label}</span><strong>{`${money.format(incomeShare.percent)}%`}</strong>
                    <small>{INCOME.card.note(money.format(highestRegular), money.format(income))}</small>
                  </article>
                ) : null}
              </section>
              {incomeShare?.above ? <p className="mortgage-income-warning" role="status">{INCOME.warning}</p> : null}
              {incomeShare && !costs ? <p className="calculator-assumption mortgage-income-note">{INCOME.note}</p> : null}
              <p className="calculator-assumption home-finance-rate-note">{MORTGAGE_RATES_SCREEN.rateNote}</p>
              {floating ? <p className="calculator-assumption mortgage-floating-rate-note">{FLOAT.rateNote}</p> : null}
              {costs && totalCost !== null ? <MortgageCosts type={type} costs={costs} totalCost={totalCost} withPayoff={payoffCost} /> : null}
              <section className="panel mortgage-schedule-section">
                <div className="mortgage-schedule-heading">
                  <div><p className="eyebrow">PAYMENT PLAN</p><h2>{mortgageScheduleTitle(type)}</h2></div>
                  <span>{schedule.length} monthly payments</span>
                </div>
                <div className="cashflow-scroll">
                  <table className="cashflow-table">
                    <thead>
                      <tr>
                        <th>{COLUMNS.month}</th><th>{COLUMNS.payment}</th>
                        {extras ? <th className="mortgage-extra-col">{EXTRA.column}</th> : null}
                        <th>{COLUMNS.principal}</th><th>{COLUMNS.profit}</th><th>{COLUMNS.balance}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {schedule.map((row, index) => (
                        <tr key={row.month}>
                          <td>{row.month}</td>
                          <td>{money.format(row.payment)}</td>
                          {extras ? <td className="mortgage-extra-col">{money.format(extraRows[index]?.extra ?? 0)}</td> : null}
                          <td>{money.format(row.principal)}</td>
                          <td>{money.format(row.profit)}</td>
                          <td>{money.format(row.balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              {extraSummary ? <MortgageExtra summary={extraSummary} /> : null}
              {extraSummary ? <p className="calculator-assumption mortgage-extra-note">{EXTRA.note}</p> : null}
              {rentRows.length ? <MortgageRateByYear rows={rentRows} /> : null}
              {payoff ? <MortgagePayoff type={type} payoff={payoff} nothingFinanced={!(financed > 0)} /> : null}
              {ownership.length ? <MortgageOwnership points={ownership} /> : null}
              {ownership.length && payoff && !payoff.ended
                ? <p className="calculator-assumption mortgage-payoff-ownership-note">{PAYOFF.ownership(payoff.month)}</p>
                : null}
              <p className="calculator-assumption home-finance-type-note">{HOME_FINANCE_SCREEN.notes[type]}</p>
              {usedMethod === "level" ? <p className="calculator-assumption home-finance-level-note">{MORTGAGE_LEVEL_SCREEN.note}</p> : null}
              {floating ? <p className="calculator-assumption mortgage-floating-note">{FLOAT.note}</p> : null}
            </>
          )}
          <p className="calculator-assumption">
            {costsUsed
              ? COSTS.assumption
              : "Illustrative estimate, not a bank quote. Fees, taxes, insurance, residual value, and contract-specific terms are excluded."}
          </p>
        </>
      )}
      <SaveCalculationButton
        calculatorType="Islamic Mortgage"
        onExportPdf={exportReport}
        onExportCsv={exportCsv}
        onExportXlsx={exportXlsx}
        inputs={inputs}
        results={results}
        disabled={!valid || (isFree && !hasCalculated)}
      />
      {valid && hasCalculated ? (
        <ActionBar
          dealType="Islamic Mortgage"
          vaultDealCount={vaultDeals.length}
          inputs={inputs}
          // Phase 144B, 144C, 145A and 145B: the payoff, extra, cost and income results go after the earlier keys, so the Vault card shows the same four items.
          results={{ ...baseResults, totalProfit: baseResults.totalProfit, totalProfitOrRent: baseResults.totalProfit, yield: rate, ...payoffResults, ...extraResults, ...costResults, ...incomeResults }}
        />
      ) : null}
    </div>
  );
}
