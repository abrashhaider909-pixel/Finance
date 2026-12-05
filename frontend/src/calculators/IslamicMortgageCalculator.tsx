import { useMemo, useState, type FormEvent } from "react";
import SaveCalculationButton from "../components/SaveCalculationButton";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { downloadReport, type ReportData } from "../lib/pdfReport";
import { downloadCsv } from "../lib/csvExport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import { islamicMortgageReport } from "../lib/calculatorReports";
import MortgageOwnership from "../components/MortgageOwnership";
import MortgageCompare from "../components/MortgageCompare";
import {
  HOME_FINANCE_SCREEN,
  ISLAMIC_MORTGAGE,
  MORTGAGE_COMPARE_SCREEN,
  MORTGAGE_LEVEL_SCREEN,
  MORTGAGE_LIVE_SCREEN,
  MORTGAGE_RATES_SCREEN,
  formLabel,
  mortgageScheduleColumns,
  mortgageScheduleTitle,
  mortgageTotalProfit,
} from "../lib/glossary";
import {
  compareAllFor,
  homeFinanceScheduleFor,
  mortgageInputErrors,
  ownershipAtMonths,
  ownershipPath,
  rateSummary,
  type HomeFinanceType,
  type PaymentMethod,
} from "../lib/homeFinance";

const F = ISLAMIC_MORTGAGE.fields;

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

  const price = Number(propertyPrice);
  const downPercent = Number(downPaymentPercent);
  const rate = Number(profitRatePercent);
  const years = Number(tenureYears);
  const financed = price * (1 - downPercent / 100);
  // Phase 143A: one message per broken rule. A blank down payment or rate is an error (it used to count as 0).
  const inputErrors = mortgageInputErrors({ propertyPrice, downPaymentPercent, profitRatePercent, tenureYears });
  const valid =
    inputErrors.length === 0 &&
    Number.isFinite(price) && price > 0 &&
    Number.isFinite(downPercent) && downPercent >= 0 && downPercent <= 100 &&
    Number.isFinite(rate) && rate >= 0 &&
    Number.isInteger(years) && years >= 1 && years <= 40;
  const schedule = useMemo(
    () => valid ? buildSchedule(financed, rate, years, type, usedMethod) : [],
    [financed, rate, years, type, usedMethod, valid],
  );
  const totalProfit = schedule.reduce((sum, row) => sum + row.profit, 0);
  const totalPaid = price * downPercent / 100 + financed + totalProfit;
  const monthlyPayment = schedule[0]?.payment ?? 0;
  // Phase 141B, screen only (never saved or exported): the last payment and how total paid splits.
  const lastMonthlyPayment = schedule.at(-1)?.payment ?? 0;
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
  // Phase 143A, screen only (never saved or exported): Diminishing Musharakah ownership after 5, 10 and 15 years.
  const ownershipYears = useMemo(() => ownershipAtMonths(ownership, OWNERSHIP_YEAR_MONTHS), [ownership]);
  const ownershipYearsText = ownershipYears
    .map(({ percent, termEnded }) => `${money.format(Math.abs(percent) < 0.005 ? 0 : percent)}%${termEnded ? ` (${MORTGAGE_LIVE_SCREEN.ownershipYears.termEnded})` : ""}`)
    .join(" / ");
  // Phase 142B, screen only (never saved or exported): every finance type with the same inputs.
  const compared = useMemo(
    () => (view === "compare" && valid ? compareAllFor(price, downPercent, rate, years, usedMethod) : []),
    [view, valid, price, downPercent, rate, years, usedMethod],
  );
  const inputs = useMemo(
    () => ({
      propertyPrice: price, downPaymentPercent: downPercent, profitRatePercent: rate, tenureYears: years, type,
      // Phase 141A: Ijara deals saved from now on charge rent on the remaining share.
      ...(type === "Ijara" ? { rentOnRemaining: true } : {}),
      // Phase 143B: saved only for Level (Ijara and Diminishing Musharakah). No key means Equal unit purchase.
      ...(usedMethod === "level" ? { paymentMethod: "level" as const } : {}),
    }),
    [price, downPercent, rate, years, type, usedMethod],
  );
  // Phase 143C: a Level deal's saved results are rounded to whole cents, so a running total such
  // as 180903.6199999999 is saved as 180903.62. Every saved result key the same way (the schedule
  // rows are already whole cents, so rounding them changes nothing). Equal unit purchase and
  // Murabaha are saved exactly as before.
  const results = useMemo(
    () => (usedMethod === "level"
      ? {
        monthlyPayment: toCents(monthlyPayment),
        totalProfit: toCents(totalProfit),
        totalPaid: toCents(totalPaid),
        amortizationSchedule: schedule.map(({ month, payment, principal, profit, balance }) => ({
          month, payment: toCents(payment), principal: toCents(principal), profit: toCents(profit), balance: toCents(balance),
        })),
      }
      : { monthlyPayment, totalProfit, totalPaid, amortizationSchedule: schedule }),
    [usedMethod, monthlyPayment, totalProfit, totalPaid, schedule],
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
          <input type="number" min="0" step="0.01" required value={profitRatePercent} disabled={freeLimitReached} onChange={(event) => setProfitRatePercent(event.target.value)} />
        </label>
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
          {view === "compare" ? <MortgageCompare entries={compared} methodNote={usedMethod === "level" ? MORTGAGE_LEVEL_SCREEN.compareNote : undefined} /> : (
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
              </section>
              <p className="calculator-assumption home-finance-rate-note">{MORTGAGE_RATES_SCREEN.rateNote}</p>
              <section className="panel mortgage-schedule-section">
                <div className="mortgage-schedule-heading">
                  <div><p className="eyebrow">PAYMENT PLAN</p><h2>{mortgageScheduleTitle(type)}</h2></div>
                  <span>{schedule.length} monthly payments</span>
                </div>
                <div className="cashflow-scroll">
                  <table className="cashflow-table">
                    <thead><tr><th>{COLUMNS.month}</th><th>{COLUMNS.payment}</th><th>{COLUMNS.principal}</th><th>{COLUMNS.profit}</th><th>{COLUMNS.balance}</th></tr></thead>
                    <tbody>
                      {schedule.map((row) => (
                        <tr key={row.month}>
                          <td>{row.month}</td>
                          <td>{money.format(row.payment)}</td>
                          <td>{money.format(row.principal)}</td>
                          <td>{money.format(row.profit)}</td>
                          <td>{money.format(row.balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              {ownership.length ? <MortgageOwnership points={ownership} /> : null}
              <p className="calculator-assumption home-finance-type-note">{HOME_FINANCE_SCREEN.notes[type]}</p>
              {usedMethod === "level" ? <p className="calculator-assumption home-finance-level-note">{MORTGAGE_LEVEL_SCREEN.note}</p> : null}
            </>
          )}
          <p className="calculator-assumption">
            Illustrative estimate, not a bank quote. Fees, taxes, insurance, residual value, and contract-specific terms are excluded.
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
          results={{ ...results, totalProfit: results.totalProfit, totalProfitOrRent: results.totalProfit, yield: rate }}
        />
      ) : null}
    </div>
  );
}
