import { useMemo, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import CalculatorLayout from "../components/CalculatorLayout";
import PkRatesCard from "../components/PkRatesCard";
import PlanGate from "../components/PlanGate";
import SaveCalculationButton from "../components/SaveCalculationButton";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import { downloadCsv } from "../lib/csvExport";
import type { HomeFinanceType, PaymentMethod } from "../lib/homeFinance";
import { HOME_COMPARE_TEXT as T, ISLAMIC_TYPES, compareErrors, compareHomeFinance, type CompareSide, type CompareText } from "../lib/homeCompare";
import { homeCompareReport } from "../lib/homeCompareReport";
import { HOME_COMPARE_ON } from "../lib/homeCompareSwitch";
import { downloadReport } from "../lib/pdfReport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import "./HomeCompareCalculator.css";

/** GROUP-3 Stage 1: /calculators/home-finance-compare. Basic plan with the one free calculation. Kill switch off: back to /calculators. */
export default function HomeCompareRoute() {
  if (!HOME_COMPARE_ON) return <Navigate to="/calculators" replace />;
  return (
    <PlanGate>
      <CalculatorLayout title={T.title} description={T.card}>
        <HomeCompareCalculator />
      </CalculatorLayout>
    </PlanGate>
  );
}

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DEAL_TYPE = "Home Finance Comparison";
const ROWS = ["financed", "firstPayment", "highestPayment", "lastPayment", "totalCost", "totalPaid"] as const;

export function HomeCompareCalculator() {
  const { deals: vaultDeals } = useVault();
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  const [hasCalculated, setHasCalculated] = useState(false);
  const [text, setText] = useState<CompareText>({
    propertyPrice: "300000",
    downPaymentPercent: "20",
    tenureYears: "25",
    islamicType: "Diminishing Musharakah",
    paymentMethod: "equal",
    islamicRatePercent: "5",
    conventionalRatePercent: "5",
  });
  const errors = compareErrors(text);
  const valid = errors.length === 0;
  const key = JSON.stringify(text);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const result = useMemo(() => (valid ? compareHomeFinance(text) : null), [key, valid]);
  const shown = result !== null && !(isFree && !hasCalculated);
  const murabaha = text.islamicType === "Murabaha";

  const savedInputs = useMemo(
    () => ({
      propertyPrice: Number(text.propertyPrice),
      downPaymentPercent: Number(text.downPaymentPercent),
      tenureYears: Number(text.tenureYears),
      islamicType: text.islamicType,
      paymentMethod: murabaha ? "equal" : text.paymentMethod,
      islamicRatePercent: Number(text.islamicRatePercent),
      conventionalRatePercent: Number(text.conventionalRatePercent),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  const savedResults = useMemo(() => {
    if (!result) return {};
    const values: Record<string, number> = { financed: result.islamic.financed };
    for (const row of ROWS.slice(1)) {
      const name = `${row.charAt(0).toUpperCase()}${row.slice(1)}`;
      values[`islamic${name}`] = result.islamic[row];
      values[`conventional${name}`] = result.conventional[row];
    }
    values.differenceInTotalPaid = result.differenceInTotalPaid;
    return values;
  }, [result]);

  function set<K extends keyof CompareText>(field: K, value: CompareText[K]) {
    setText((current) => ({ ...current, [field]: value }));
  }

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return;
    if (!consumeFreeCalculation()) return;
    setHasCalculated(true);
  }

  function report() {
    if (!shown) throw new Error("Enter valid values and compare before exporting.");
    return homeCompareReport(savedInputs, savedResults);
  }

  const cell = (side: CompareSide, row: (typeof ROWS)[number]) => money.format(side[row]);

  return (
    <div className="special-calculator home-compare">
      <p className="home-compare-note">{T.mainNote}</p>
      <form className="panel inputs special-calculator-inputs" onSubmit={calculate}>
        <label>{T.fields.propertyPrice}
          <input type="number" min="0.01" step="0.01" value={text.propertyPrice} disabled={freeLimitReached} onChange={(event) => set("propertyPrice", event.target.value)} />
        </label>
        <label>{T.fields.downPaymentPercent}
          <input type="number" min="0" max="99.99" step="0.01" value={text.downPaymentPercent} disabled={freeLimitReached} onChange={(event) => set("downPaymentPercent", event.target.value)} />
        </label>
        <label>{T.fields.tenureYears}
          <input type="number" min="1" max="40" step="1" value={text.tenureYears} disabled={freeLimitReached} onChange={(event) => set("tenureYears", event.target.value)} />
        </label>
        <label>{T.fields.islamicType}
          <select value={text.islamicType} disabled={freeLimitReached} onChange={(event) => set("islamicType", event.target.value as HomeFinanceType)}>
            {ISLAMIC_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
        </label>
        {!murabaha ? (
          <label>{T.fields.paymentMethod}
            <select value={text.paymentMethod} disabled={freeLimitReached} onChange={(event) => set("paymentMethod", event.target.value as PaymentMethod)}>
              <option value="equal">{T.methods.equal}</option>
              <option value="level">{T.methods.level}</option>
            </select>
          </label>
        ) : null}
        <label>{T.fields.islamicRatePercent}
          <input type="number" min="0" max="100" step="0.01" value={text.islamicRatePercent} disabled={freeLimitReached} onChange={(event) => set("islamicRatePercent", event.target.value)} />
        </label>
        <label>{T.fields.conventionalRatePercent}
          <input type="number" min="0" max="100" step="0.01" value={text.conventionalRatePercent} disabled={freeLimitReached} onChange={(event) => set("conventionalRatePercent", event.target.value)} />
        </label>
        <button className="go" type="submit" disabled={!valid || freeLimitReached}>{T.compare}</button>
      </form>

      {!valid ? <ul className="calculator-validation" role="alert">{errors.map((error) => <li key={error}>{error}</li>)}</ul> : null}
      {valid && isFree && !hasCalculated ? <p className="calculator-validation">{T.freeNote}</p> : null}

      {shown && result ? (
        <>
          <div className="table-wrap">
            <table className="home-compare-table">
              <thead>
                <tr>
                  <th scope="col"><span className="visually-hidden">Item</span></th>
                  <th scope="col">{T.columns.islamic(text.islamicType)}</th>
                  <th scope="col">{T.columns.conventional}</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((row) => (
                  <tr key={row}>
                    <th scope="row">{T.rows[row]}</th>
                    <td>{cell(result.islamic, row)}</td>
                    <td>{cell(result.conventional, row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="home-compare-difference">{T.difference(money.format(Math.abs(result.differenceInTotalPaid)))}</p>
          <p className="home-compare-note">{T.sameRateNote}</p>
          {murabaha ? <p className="home-compare-note">{T.murabahaNote}</p> : null}
        </>
      ) : null}

      <p className="home-compare-note">{T.ratesNote}</p>
      <PkRatesCard />
      <p className="home-compare-advice">{T.advice}</p>

      <SaveCalculationButton
        calculatorType={DEAL_TYPE}
        inputs={savedInputs}
        results={savedResults}
        disabled={!shown}
        onExportPdf={async () => downloadReport(report())}
        onExportCsv={() => downloadCsv(report(), "home-finance-comparison")}
        onExportXlsx={async () => downloadXlsx(report(), xlsxFileName("home-finance-comparison"))}
      />
      {shown ? <ActionBar dealType={DEAL_TYPE} vaultDealCount={vaultDeals.length} inputs={savedInputs} results={savedResults} /> : null}
    </div>
  );
}
