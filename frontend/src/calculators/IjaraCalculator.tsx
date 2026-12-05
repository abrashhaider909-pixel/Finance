import { useMemo, useState, type FormEvent } from "react";
import { saveCalculation } from "./history";
import SaveCalculationButton from "../components/SaveCalculationButton";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { downloadReport, type ReportData } from "../lib/pdfReport";
import { downloadCsv } from "../lib/csvExport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import { ijaraReport } from "../lib/calculatorReports";
import { HOME_FINANCE_SCREEN, IJARA, formLabel } from "../lib/glossary";
import { homeFinanceSchedule } from "../lib/homeFinance";

const F = IJARA.fields;
const COLUMNS = IJARA.tables.schedule.columns;

type Inputs = {
  propertyPrice: string;
  downPaymentPercent: string;
  ijaraRate: string;
  leaseTermYears: string;
  residualValuePercent: string;
};

type PaymentRow = {
  month: number;
  year: number;
  monthlyPayment: number;
  rent: number;
  equity: number;
  cumulativeEquity: number;
  remainingFinanced: number;
  cumulativeRent: number;
};

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const initialInputs: Inputs = {
  propertyPrice: "300000",
  downPaymentPercent: "20",
  ijaraRate: "5",
  leaseTermYears: "25",
  residualValuePercent: "0",
};

/**
 * Phase 141A: the shared schedule (lib/homeFinance.ts). Rent is charged on the bank's remaining
 * share, so it falls each month. The row keys are the same as before.
 */
function buildPaymentRows(financed: number, ratePercent: number, termYears: number): PaymentRow[] {
  let cumulativeEquity = 0;
  let cumulativeRent = 0;

  return homeFinanceSchedule(financed, ratePercent, termYears, "Ijara").map(({ month, payment, unit, rent }) => {
    cumulativeEquity += unit;
    cumulativeRent += rent;
    return {
      month,
      year: Math.ceil(month / 12),
      monthlyPayment: payment,
      rent,
      equity: unit,
      cumulativeEquity: Math.min(financed, cumulativeEquity),
      remainingFinanced: Math.max(0, financed - cumulativeEquity),
      cumulativeRent,
    };
  });
}

function buildAreaPath(values: number[], maxValue: number, width: number, top: number, bottom: number): string {
  const step = width / Math.max(values.length - 1, 1);
  const plotHeight = bottom - top;
  const points = values.map((value, index) => {
    const x = index * step;
    const y = bottom - (maxValue > 0 ? value / maxValue : 0) * plotHeight;
    return `${x},${y}`;
  });
  return `M 0,${bottom} L ${points.join(" L ")} L ${width},${bottom} Z`;
}

function buildStackedAreaPath(
  lowerValues: number[],
  upperValues: number[],
  maxValue: number,
  width: number,
  top: number,
  bottom: number,
): string {
  const step = width / Math.max(upperValues.length - 1, 1);
  const plotHeight = bottom - top;
  const upperPoints = upperValues.map((value, index) => {
    const x = index * step;
    const y = bottom - (maxValue > 0 ? value / maxValue : 0) * plotHeight;
    return `${x},${y}`;
  });
  const lowerPoints = lowerValues.map((value, index) => {
    const x = (lowerValues.length - 1 - index) * step;
    const y = bottom - (maxValue > 0 ? value / maxValue : 0) * plotHeight;
    return `${x},${y}`;
  });
  return `M ${upperPoints.join(" L ")} L ${lowerPoints.join(" L ")} Z`;
}

export default function IjaraCalculator() {
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const { deals: vaultDeals } = useVault();
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  const [inputs, setInputs] = useState<Inputs>(initialInputs);
  const [error, setError] = useState<string | null>(null);
  const [hasCalculated, setHasCalculated] = useState(false);
  const propertyPrice = Number(inputs.propertyPrice);
  const downPaymentPercent = Number(inputs.downPaymentPercent);
  const rate = Number(inputs.ijaraRate);
  const termYears = Number(inputs.leaseTermYears);
  const residualPercent = Number(inputs.residualValuePercent);
  const downAmount = propertyPrice * downPaymentPercent / 100;
  const financed = propertyPrice * (1 - downPaymentPercent / 100);
  const monthCount = termYears * 12;
  const residualValue = propertyPrice * residualPercent / 100;
  const valid =
    Number.isFinite(propertyPrice) &&
    propertyPrice > 0 &&
    Number.isFinite(downPaymentPercent) &&
    downPaymentPercent >= 0 &&
    downPaymentPercent <= 100 &&
    Number.isFinite(rate) &&
    rate >= 0 &&
    Number.isInteger(termYears) &&
    termYears >= 1 &&
    termYears <= 30 &&
    Number.isFinite(residualPercent) &&
    residualPercent >= 0 &&
    residualPercent <= 100;

  const rows = useMemo(
    () => valid ? buildPaymentRows(financed, rate, termYears) : [],
    [financed, rate, termYears, valid],
  );
  // Phase 141A: from the schedule, so rent is on the remaining share. Total paid includes the down payment.
  const monthlyPayment = rows[0]?.monthlyPayment ?? 0;
  const totalRent = rows.reduce((sum, row) => sum + row.rent, 0);
  const totalPaid = downAmount + financed + totalRent;
  // Phase 141B, screen only (never saved or exported): the last payment and how total paid splits.
  const lastMonthlyPayment = rows.at(-1)?.monthlyPayment ?? 0;
  const monthlyPaymentsTotal = rows.reduce((sum, row) => sum + row.monthlyPayment, 0);
  // Phase 141B: each line starts at 0 before the first payment, so the chart starts at the bottom left.
  const rentValues = rows.length ? [0, ...rows.map((row) => row.cumulativeRent)] : [];
  const equityValues = rows.length ? [0, ...rows.map((row) => row.cumulativeEquity)] : [];
  const chartWidth = 720;
  const chartTop = 22;
  const chartBottom = 190;
  const totalValues = rentValues.map((rentValue, index) => rentValue + equityValues[index]);
  // Phase 141B: the top of the chart is everything paid in monthly payments (it used to include the
  // down payment, so the areas never reached the top). The areas start at 0.
  const maxCumulativePaid = totalValues.length ? Math.max(...totalValues) : 0;
  const equityPath = buildAreaPath(equityValues, maxCumulativePaid, chartWidth, chartTop, chartBottom);
  const rentPath = buildStackedAreaPath(
    equityValues,
    totalValues,
    maxCumulativePaid,
    chartWidth,
    chartTop,
    chartBottom,
  );

  function update(key: keyof Inputs, value: string) {
    setInputs((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  function saveResult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!valid) {
      setError("Check the entered values. Term must be 1–30 whole years and percentages must be 0–100.");
      return;
    }
    if (!consumeFreeCalculation()) {
      setError("The free plan includes one calculation. Upgrade to continue.");
      return;
    }
    setHasCalculated(true);
    try {
      saveCalculation({
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        instrument: "Ijara",
        face: propertyPrice,
        coupon: rate,
        yieldRate: 0,
        years: termYears,
        frequency: 12,
        price: totalPaid,
      });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "browser storage is unavailable";
      setError(`Calculation completed, but could not be saved to local history: ${reason}`);
    }
  }

  function getReportData(): ReportData | null {
    if (!valid) return null;
    return ijaraReport(
      {
        propertyPrice,
        downPaymentPercent,
        ijaraRate: rate,
        leaseTermYears: termYears,
        residualValuePercent: residualPercent,
        rentOnRemaining: true,
      },
      { monthlyPayment, totalPaid, totalRent, downAmount, financed, residualValue, amortizationSchedule: rows },
    );
  }

  function exportCsv() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Ijara values before exporting a CSV.");
    downloadCsv(data, "ijara");
  }

  async function exportXlsx() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Ijara values before exporting an Excel file.");
    await downloadXlsx(data, xlsxFileName("ijara"));
  }

  async function exportReport() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Ijara values before exporting a PDF.");
    await downloadReport(data);
  }

  const fields: { key: keyof Inputs; label: string; suffix?: string; min: number; max?: number; step: string }[] = [
    { key: "propertyPrice", label: formLabel(F.propertyPrice), min: 0.01, step: "0.01" },
    { key: "downPaymentPercent", label: formLabel(F.downPaymentPercent), suffix: "%", min: 0, max: 100, step: "0.01" },
    { key: "ijaraRate", label: formLabel(F.ijaraRate), min: 0, step: "0.01" },
    { key: "leaseTermYears", label: formLabel(F.leaseTermYears), min: 1, max: 30, step: "1" },
    { key: "residualValuePercent", label: formLabel(F.residualValuePercent), suffix: "%", min: 0, max: 100, step: "0.01" },
  ];

  return (
    <div className="ijara-calculator">
      <form className="panel inputs ijara-inputs" onSubmit={saveResult}>
        {fields.map(({ key, label, suffix, min, max, step }) => (
          <label key={key}>
            {label}
            <span className="ijara-input-wrap">
              <input
                type="number"
                min={min}
                max={max}
                step={step}
                required
                value={inputs[key]}
                disabled={freeLimitReached}
                onChange={(event) => update(key, event.target.value)}
              />
              {suffix ? <span className="ijara-input-suffix">{suffix}</span> : null}
            </span>
          </label>
        ))}
        <button className="go" type="submit" disabled={!valid}>Save Calculation</button>
        {error ? <p className="err" role="alert">{error}</p> : null}
      </form>

      {isFree && !hasCalculated ? (
        <p className="calculator-validation">Submit once to use your free calculation.</p>
      ) : !valid ? (
        <p className="ijara-validation" role="alert">
          Enter a positive property price, percentages from 0–100, and a whole lease term from 1–30 years.
        </p>
      ) : (
        <>
          <section className="ijara-summary" aria-label="Ijara calculation summary">
            <article className="panel ijara-metric">
              <span>{F.monthlyPayment.label}</span>
              <strong>{money.format(monthlyPayment)}</strong>
              <small>{F.monthlyPayment.note}</small>
            </article>
            <article className="panel ijara-metric">
              <span>{HOME_FINANCE_SCREEN.lastMonthlyPayment.label}</span>
              <strong>{money.format(lastMonthlyPayment)}</strong>
            </article>
            <article className="panel ijara-metric">
              <span>{F.totalPaid.label}</span>
              <strong>{money.format(totalPaid)}</strong>
              <small>{F.totalPaid.note}</small>
              <small className="home-finance-split">
                {HOME_FINANCE_SCREEN.paidSplit(money.format(monthlyPaymentsTotal), money.format(downAmount))}
              </small>
            </article>
            <article className="panel ijara-metric">
              <span>{F.totalRent.label}</span>
              <strong>{money.format(totalRent)}</strong>
            </article>
            <article className="panel ijara-metric">
              <span>{F.downAmount.label}</span>
              <strong>{money.format(downAmount)}</strong>
            </article>
            <article className="panel ijara-metric">
              <span>{F.financed.label}</span>
              <strong>{money.format(financed)}</strong>
            </article>
            <article className="panel ijara-metric ijara-residual">
              <span>{F.residualValue.label}</span>
              <strong>{money.format(residualValue)}</strong>
              <small>{F.residualValue.note}</small>
            </article>
          </section>

          <section className="panel ijara-chart-section">
            <div className="ijara-section-heading">
              <div>
                <p className="eyebrow">PAYMENT COMPOSITION</p>
                <h2>Rent and unit purchases over time</h2>
              </div>
              <div className="ijara-chart-legend">
                <span><i className="ijara-legend-rent" /> Rent</span>
                <span><i className="ijara-legend-equity" /> Unit purchases</span>
              </div>
            </div>
            <div className="ijara-area-chart-wrap">
              <svg
                className="ijara-area-chart"
                viewBox={`0 0 ${chartWidth} ${chartBottom + 18}`}
                role="img"
                aria-label="Stacked area chart showing cumulative rent and unit purchases over the lease term"
                preserveAspectRatio="none"
              >
                <line x1="0" y1={chartTop} x2={chartWidth} y2={chartTop} className="ijara-grid-line" />
                <line x1="0" y1={(chartTop + chartBottom) / 2} x2={chartWidth} y2={(chartTop + chartBottom) / 2} className="ijara-grid-line" />
                <line x1="0" y1={chartBottom} x2={chartWidth} y2={chartBottom} className="ijara-axis-line" />
                <path d={equityPath} className="ijara-area-equity" />
                <path d={rentPath} className="ijara-area-rent" />
                <text x="0" y={chartBottom + 15}>Start</text>
                <text x={chartWidth} y={chartBottom + 15} textAnchor="end">Month {monthCount}</text>
              </svg>
            </div>
          </section>

          <section className="panel ijara-table-section">
            <div className="ijara-section-heading">
              <div>
                <p className="eyebrow">MONTH-BY-MONTH SCHEDULE</p>
                <h2>{IJARA.tables.schedule.title}</h2>
              </div>
              <span className="ijara-term-chip">{termYears} {termYears === 1 ? "year" : "years"} · {rows.length} months</span>
            </div>
            <div className="cashflow-scroll ijara-table-scroll">
              <table className="cashflow-table ijara-table">
                <thead>
                  <tr>
                    <th>{COLUMNS.year}</th>
                    <th>{COLUMNS.month}</th>
                    <th>{COLUMNS.monthlyPayment}</th>
                    <th>{COLUMNS.rent}</th>
                    <th>{COLUMNS.equity}</th>
                    <th>{COLUMNS.cumulativeEquity}</th>
                    <th>{COLUMNS.remainingFinanced}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.month}>
                      <td>{row.year}</td>
                      <td>{row.month}</td>
                      <td>{money.format(row.monthlyPayment)}</td>
                      <td>{money.format(row.rent)}</td>
                      <td>{money.format(row.equity)}</td>
                      <td>{money.format(row.cumulativeEquity)}</td>
                      <td>{money.format(row.remainingFinanced)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <p className="ijara-note home-finance-type-note">{HOME_FINANCE_SCREEN.notes.Ijara}</p>
          <p className="ijara-note">{HOME_FINANCE_SCREEN.ijaraIllustration}</p>
          <p className="ijara-residual-disclaimer">
            Residual value is shown for reference only and is not included in the payment formula or total paid.
          </p>
        </>
      )}
      <SaveCalculationButton
        calculatorType="Ijara"
        onExportPdf={exportReport}
        onExportCsv={exportCsv}
        onExportXlsx={exportXlsx}
        disabled={!valid}
        inputs={{
          propertyPrice,
          downPaymentPercent,
          ijaraRate: rate,
          leaseTermYears: termYears,
          residualValuePercent: residualPercent,
          rentOnRemaining: true,
        }}
        results={{ monthlyPayment, totalPaid, totalRent, totalProfit: totalRent, downAmount, financed, residualValue, amortizationSchedule: rows }}
      />
      {valid && hasCalculated ? (
        <ActionBar
          dealType="Ijara"
          vaultDealCount={vaultDeals.length}
          inputs={{
            propertyPrice,
            downPaymentPercent,
            ijaraRate: rate,
            leaseTermYears: termYears,
            residualValuePercent: residualPercent,
            rentOnRemaining: true,
          }}
          results={{ monthlyPayment, totalPaid, totalRent, totalProfit: totalRent, yield: rate, downAmount, financed, residualValue, amortizationSchedule: rows }}
        />
      ) : null}
    </div>
  );
}
