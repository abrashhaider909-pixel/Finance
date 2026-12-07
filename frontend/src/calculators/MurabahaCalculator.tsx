import { useMemo, useState, type FormEvent } from "react";
import { saveCalculation } from "./history";
import SaveCalculationButton from "../components/SaveCalculationButton";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import { downloadReport, type ReportData } from "../lib/pdfReport";
import { downloadCsv } from "../lib/csvExport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import { murabahaReport } from "../lib/calculatorReports";
import { MURABAHA, formLabel } from "../lib/glossary";

const F = MURABAHA.fields;
const COLUMNS = MURABAHA.tables.schedule.columns;

type Installment = {
  month: number;
  payment: number;
  profit: number;
  principal: number;
  balance: number;
};

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPercent = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function MurabahaCalculator() {
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const { deals: vaultDeals } = useVault();
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  const [hasCalculated, setHasCalculated] = useState(false);
  const [assetCost, setAssetCost] = useState("10000");
  const [profitRate, setProfitRate] = useState("8");
  const [tenureMonths, setTenureMonths] = useState("24");
  const [downPayment, setDownPayment] = useState("1000");
  const [error, setError] = useState<string | null>(null);

  const cost = Number(assetCost);
  const rate = Number(profitRate);
  const tenure = Number(tenureMonths);
  const down = Number(downPayment);
  const profitAmount = cost * (rate / 100) * (tenure / 12);
  const totalPayable = cost + profitAmount;
  const monthlyInstallment = tenure > 0 ? (totalPayable - down) / tenure : 0;
  const profitRatio = cost > 0 ? (profitAmount / cost) * 100 : 0;
  const hasValidInputs =
    Number.isFinite(cost) &&
    cost > 0 &&
    Number.isFinite(rate) &&
    rate >= 0 &&
    Number.isInteger(tenure) &&
    tenure > 0 &&
    Number.isFinite(down) &&
    down >= 0 &&
    down <= totalPayable;

  const installments = useMemo<Installment[]>(() => {
    if (!hasValidInputs) return [];

    let balance = totalPayable - down;
    const monthlyProfit = profitAmount / tenure;
    return Array.from({ length: tenure }, (_, index) => {
      const payment = Math.min(monthlyInstallment, balance);
      const profit = Math.min(monthlyProfit, payment);
      const principal = payment - profit;
      balance = Math.max(0, balance - payment);
      return { month: index + 1, payment, profit, principal, balance };
    });
  }, [down, hasValidInputs, monthlyInstallment, profitAmount, tenure, totalPayable]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!hasValidInputs) {
      setError("Enter a positive asset cost and tenure, and a down payment no greater than the total payable.");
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
        instrument: "Murabaha",
        face: cost,
        coupon: rate,
        yieldRate: 0,
        years: tenure / 12,
        frequency: 12,
        price: totalPayable,
      });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "browser storage is unavailable";
      setError(`Calculation completed, but could not be saved to local history: ${reason}`);
    }
  }

  function getReportData(): ReportData | null {
    if (!hasValidInputs) return null;
    return murabahaReport(
      { assetCost: cost, profitRate: rate, tenureMonths: tenure, downPayment: down },
      { totalPayable, monthlyInstallment, profitAmount, profitRatio, amortizationSchedule: installments },
    );
  }

  function exportCsv() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Murabaha values before exporting a CSV.");
    downloadCsv(data, "murabaha");
  }

  async function exportXlsx() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Murabaha values before exporting an Excel file.");
    await downloadXlsx(data, xlsxFileName("murabaha"));
  }

  async function exportReport() {
    const data = getReportData();
    if (!data) throw new Error("Enter valid Murabaha values before exporting a PDF.");
    await downloadReport(data);
  }

  const maxPayment = Math.max(...installments.map((item) => item.payment), 0);

  return (
    <div className="murabaha-calculator">
      <form className="panel inputs murabaha-inputs" onSubmit={handleSubmit}>
        <label>
          {formLabel(F.assetCost)}
          <input
            type="number"
            min="0.01"
            step="0.01"
            required
            value={assetCost}
            disabled={freeLimitReached}
            onChange={(event) => setAssetCost(event.target.value)}
          />
        </label>
        <label>
          {formLabel(F.profitRate)}
          <input
            type="number"
            min="0"
            step="0.01"
            required
            value={profitRate}
            disabled={freeLimitReached}
            onChange={(event) => setProfitRate(event.target.value)}
          />
        </label>
        <label>
          {formLabel(F.tenureMonths)}
          <input
            type="number"
            min="1"
            step="1"
            required
            value={tenureMonths}
            disabled={freeLimitReached}
            onChange={(event) => setTenureMonths(event.target.value)}
          />
        </label>
        <label>
          {formLabel(F.downPayment)}
          <input
            type="number"
            min="0"
            step="0.01"
            required
            value={downPayment}
            disabled={freeLimitReached}
            onChange={(event) => setDownPayment(event.target.value)}
          />
        </label>
        <button className="go" type="submit">Save Calculation</button>
        {error ? <p className="err" role="alert">{error}</p> : null}
      </form>

      {isFree && !hasCalculated ? (
        <p className="murabaha-validation">Submit once to use your free calculation.</p>
      ) : !hasValidInputs ? (
        <p className="murabaha-validation" role="alert">
          Check the entered values. Down payment must not exceed total payable.
        </p>
      ) : (
        <>
          <section className="murabaha-summary" aria-label="Murabaha calculation summary">
            <article className="panel murabaha-metric">
              <span>{F.totalPayable.label}</span>
              <strong>{money.format(totalPayable)}</strong>
              <small>{F.totalPayable.note}</small>
            </article>
            <article className="panel murabaha-metric">
              <span>{F.monthlyInstallment.label}</span>
              <strong>{money.format(monthlyInstallment)}</strong>
            </article>
            <article className="panel murabaha-metric">
              <span>{F.profitAmount.label}</span>
              <strong>{money.format(profitAmount)}</strong>
            </article>
            <article className="panel murabaha-metric">
              <span>{F.profitRatio.label}</span>
              <strong>{fmtPercent.format(profitRatio)}%</strong>
            </article>
          </section>

          <section className="panel murabaha-chart-section">
            <h2>Monthly payment schedule</h2>
            <div className="murabaha-chart" role="img" aria-label="Monthly Murabaha installment amounts">
              {installments.map((item) => (
                <div className="murabaha-bar-column" key={item.month}>
                  <div className="murabaha-bar-track">
                    <div
                      className="murabaha-bar"
                      style={{ height: `${maxPayment ? (item.payment / maxPayment) * 100 : 0}%` }}
                      title={`Month ${item.month}: ${money.format(item.payment)}`}
                    />
                  </div>
                  <span>{item.month}</span>
                </div>
              ))}
            </div>
            <div className="murabaha-chart-caption">Month</div>
          </section>

          <section className="panel murabaha-table-section">
            <h2>{MURABAHA.tables.schedule.title}</h2>
            <div className="cashflow-scroll">
              <table className="cashflow-table">
                <thead>
                  <tr><th>{COLUMNS.month}</th><th>{COLUMNS.payment}</th><th>{COLUMNS.profit}</th><th>{COLUMNS.principal}</th><th>{COLUMNS.balance}</th></tr>
                </thead>
                <tbody>
                  {installments.map((item) => (
                    <tr key={item.month}>
                      <td>{item.month}</td>
                      <td>{money.format(item.payment)}</td>
                      <td>{money.format(item.profit)}</td>
                      <td>{money.format(item.principal)}</td>
                      <td>{money.format(item.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <p className="murabaha-note">
            Murabaha is a cost-plus sale, not an interest-based loan. This calculator is for education only and is not Shariah advice. Have any contract reviewed by a qualified Shariah scholar.
          </p>
        </>
      )}
      <SaveCalculationButton
        calculatorType="Murabaha"
        onExportPdf={exportReport}
        onExportCsv={exportCsv}
        onExportXlsx={exportXlsx}
        disabled={!hasValidInputs}
        inputs={{ assetCost: cost, profitRate: rate, tenureMonths: tenure, downPayment: down }}
        results={{ totalPayable, monthlyInstallment, profitAmount, profitRatio, amortizationSchedule: installments }}
      />
      {hasCalculated && hasValidInputs ? (
        <ActionBar
          dealType="Murabaha"
          vaultDealCount={vaultDeals.length}
          inputs={{ assetCost: cost, profitRate: rate, tenureMonths: tenure, downPayment: down }}
          results={{ totalPayable, monthlyInstallment, monthlyPayment: monthlyInstallment, profitAmount, totalProfit: profitAmount, profitRatio, amortizationSchedule: installments }}
        />
      ) : null}
    </div>
  );
}
