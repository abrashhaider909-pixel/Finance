import { useEffect, useMemo, useRef, useState } from "react";
import Plot from "react-plotly.js";
import SaveCalculationButton from "../components/SaveCalculationButton";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import { calculatorReportFor } from "../lib/calculatorReports";
import { downloadCsv } from "../lib/csvExport";
import { RISK_LAB_FLOATING as F, RISK_LAB_SCREEN, SUKUK_RISK_REPORT } from "../lib/glossary";
import { downloadReport, type ReportData } from "../lib/pdfReport";
import { floatingRiskSaved, type FloatingRiskSaved } from "../lib/quant/floatingRentReport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import {
  DEFAULT_FLOATING_RISK_TEXT,
  FINANCE_TYPES,
  FLOATING_PATH_CHOICES,
  FLOATING_RISK_MESSAGES,
  PAYMENT_METHODS,
  floatingRiskInputErrors,
  parseFloatingRiskText,
  simulateFloatingRisk,
  type FloatingRiskResult,
  type FloatingRiskText,
} from "../lib/quant/floatingRentRisk";

/**
 * QUANT-1C: Floating rent risk tab of the Risk Lab (Ijara and Diminishing Musharakah). KIBOR is
 * simulated each year (Vasicek, seeded) and each path's rent comes from the Islamic Mortgage
 * page's own schedule functions (see lib/quant/floatingRentRisk.ts). After a Run, Save to
 * Dashboard, the PDF / CSV / Excel exports and the Vault bar appear, all using the saved form of
 * the run shown (floatingRiskSaved), disabled while the inputs differ from it. Runs only when Run
 * is pressed; the free plan gets one run, then the inputs are locked, like the other calculators.
 *
 * SCHOLAR REVIEW: see lib/quant/floatingRentRisk.ts (KIBOR as the Ijara benchmark; the agreed
 * buyout price versus the property's market value).
 */

const S = RISK_LAB_SCREEN.sukuk;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const percent = (value: number) => `${money.format(value)}%`;

type Run = {
  id: number;
  result: FloatingRiskResult;
  saved: FloatingRiskSaved;
  key: string;
  confidence: number;
  paths: number;
  seed: number;
  years: number;
};

const DEAL_TYPE = F.dealType;
const FILE_SLUG = "floating-rent-risk";

function Card({ label, value, note, loss = false }: { label: string; value: string; note?: string; loss?: boolean }) {
  return (
    <article className={loss ? "panel risk-card risk-card-loss" : "panel risk-card"}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note ? <small>{note}</small> : null}
    </article>
  );
}

export default function FloatingRentRisk() {
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const { deals: vaultDeals } = useVault();
  const runCount = useRef(0);
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  const [text, setText] = useState<FloatingRiskText>(DEFAULT_FLOATING_RISK_TEXT);
  // The long-run KIBOR follows the starting KIBOR until it is changed by hand.
  const [longRunTouched, setLongRunTouched] = useState(false);
  const [running, setRunning] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const errors = useMemo(() => floatingRiskInputErrors(text), [text]);
  const key = JSON.stringify(text);

  function update(field: keyof FloatingRiskText, value: string) {
    setText((current) => {
      const next = { ...current, [field]: value };
      if (field === "startingKibor" && !longRunTouched) next.longRunKibor = value;
      return next;
    });
    if (field === "longRunKibor") setLongRunTouched(true);
  }

  function handleRun() {
    if (running) return;
    const parsed = parseFloatingRiskText(text);
    if (!parsed.input) return;
    if (!consumeFreeCalculation()) {
      setError(S.freeUsed);
      return;
    }
    const input = parsed.input;
    const runKey = key;
    setError(null);
    setRunning(true);
    // Let "Running…" paint before the simulation takes the main thread.
    timer.current = window.setTimeout(() => {
      timer.current = null;
      try {
        const result = simulateFloatingRisk(input);
        runCount.current += 1;
        setRun({
          id: runCount.current,
          result,
          saved: floatingRiskSaved(input, result),
          key: runKey,
          confidence: input.confidence,
          paths: input.paths,
          seed: input.seed,
          years: input.tenureYears,
        });
      } catch (cause) {
        setRun(null);
        setError(cause instanceof Error && cause.message ? cause.message : FLOATING_RISK_MESSAGES.tooLarge);
      } finally {
        setRunning(false);
      }
    }, 0);
  }

  const locked = freeLimitReached || running;
  const field = (name: keyof FloatingRiskText, label: string, props: { min?: string; max?: string; step?: string } = {}, help?: string) => (
    <label>
      {label}
      <input type="number" value={text[name]} disabled={locked} onChange={(event) => update(name, event.target.value)} {...props} />
      {help ? <small className="risk-help">{help}</small> : null}
    </label>
  );

  const result = run?.result ?? null;
  const stale = run !== null && run.key !== key;

  /** The report of the run shown (the same builder the Vault and the share page use). */
  function report(): ReportData {
    if (!run || stale) throw new Error(SUKUK_RISK_REPORT.staleSave);
    const data = calculatorReportFor(DEAL_TYPE, run.saved.inputs, run.saved.results);
    if (!data) throw new Error(SUKUK_RISK_REPORT.staleSave);
    return data;
  }
  const loss = (value: number, confidence: number) => (value > 0 ? money.format(value) : F.noLoss(confidence));
  const C = F.cards;

  return (
    <div className="risk-tab risk-floating">
      <p className="risk-intro">{F.intro}</p>
      <p className="risk-assumption">{F.assumption}</p>
      <div className="panel risk-inputs">
        <div className="risk-input-grid">
          {field("propertyPrice", F.fields.propertyPrice, { min: "0.01", step: "0.01" })}
          {field("downPaymentPercent", F.fields.downPaymentPercent, { min: "0", max: "99.99", step: "0.01" })}
          {field("tenureYears", F.fields.tenureYears, { min: "1", max: "40", step: "1" })}
          <label>
            {F.fields.financeType}
            <select value={text.financeType} disabled={locked} onChange={(event) => update("financeType", event.target.value)}>
              {FINANCE_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <small className="risk-help">{F.typeHelp}</small>
          </label>
          <label>
            {F.fields.paymentMethod}
            <select value={text.paymentMethod} disabled={locked} onChange={(event) => update("paymentMethod", event.target.value)}>
              {PAYMENT_METHODS.map((value) => <option key={value} value={value}>{F.methods[value]}</option>)}
            </select>
          </label>
          {field("startingKibor", F.fields.startingKibor, { min: "-5", max: "50", step: "0.01" })}
          {field("longRunKibor", F.fields.longRunKibor, { min: "-5", max: "50", step: "0.01" }, F.longRunHelp)}
          {field("margin", F.fields.margin, { min: "0", max: "50", step: "0.01" })}
          {field("cap", F.fields.cap, { min: "0", max: "50", step: "0.01" })}
          {field("floor", F.fields.floor, { min: "0", max: "50", step: "0.01" })}
          {field("meanReversion", F.fields.meanReversion, { min: "0", max: "10", step: "0.01" })}
          {field("volatility", F.fields.volatility, { min: "0", max: "10", step: "0.01" })}
          <label>
            {F.fields.confidence}
            <select value={text.confidence} disabled={locked} onChange={(event) => update("confidence", event.target.value)}>
              {[95, 99].map((value) => <option key={value} value={String(value)}>{value}%</option>)}
            </select>
          </label>
          {field("income", F.fields.income, { min: "0.01", step: "0.01" })}
        </div>
        <details className="risk-advanced">
          <summary>{S.advanced}</summary>
          <div className="risk-input-grid">
            <label>
              {F.fields.paths}
              <select value={text.paths} disabled={locked} onChange={(event) => update("paths", event.target.value)}>
                {FLOATING_PATH_CHOICES.map((value) => <option key={value} value={String(value)}>{count.format(value)}</option>)}
              </select>
            </label>
            <label>
              {F.fields.seed}
              <input type="number" min="0" step="1" value={text.seed} disabled={locked} onChange={(event) => update("seed", event.target.value)} />
              <small className="risk-help">{S.seedHelp}</small>
            </label>
          </div>
        </details>
        <button className="risk-run" type="button" disabled={errors.length > 0 || locked} onClick={handleRun}>
          {running ? S.running : S.run}
        </button>
        {running ? <p className="risk-running" role="status">{S.running}</p> : null}
      </div>

      {errors.length ? (
        <ul className="calculator-validation risk-validation-list" role="alert">
          {errors.map((message) => <li key={message}>{message}</li>)}
        </ul>
      ) : null}
      {error ? <p className="calculator-validation risk-error" role="alert">{error}</p> : null}
      {isFree && !freeLimitReached && !result ? <p className="calculator-validation risk-free-note">{S.freeFirst}</p> : null}
      {isFree && freeLimitReached && result ? <p className="risk-free-note">{S.freeUsed}</p> : null}

      {result && run ? (
        <section className="risk-results" aria-label={F.tab}>
          {stale ? <p className="risk-stale">{S.stale}</p> : null}
          <p className="risk-summary">{F.runSummary(count.format(run.paths), String(run.seed), run.years)}</p>
          <h3 className="risk-heading">{F.baseHeading}</h3>
          <p className="risk-base-case">{F.baseCase}</p>
          <div className="risk-cards risk-cards-base">
            <Card label={C.baseTotalRent} value={money.format(result.base.totalRent)} />
            <Card label={C.baseTotalPaid} value={money.format(result.base.totalPaid)} />
            <Card label={C.baseHighestPayment} value={money.format(result.base.highestPayment)} />
            {result.income && result.base.incomePercent !== null ? <Card label={C.basePaymentToIncome} value={percent(result.base.incomePercent)} /> : null}
          </div>
          <h3 className="risk-heading">{F.simulatedHeading}</h3>
          <div className="risk-cards risk-cards-simulated">
            <Card label={C.meanTotalRent} value={money.format(result.meanTotalRent)} />
            <Card label={C.p5TotalRent} value={money.format(result.totalRent.p5)} />
            <Card label={C.p50TotalRent} value={money.format(result.totalRent.p50)} />
            <Card label={C.p95TotalRent} value={money.format(result.totalRent.p95)} />
            <Card label={C.valueAtRisk(run.confidence)} value={loss(result.valueAtRisk, run.confidence)} note={F.lossNote(run.confidence)} loss />
            <Card label={C.expectedShortfall(run.confidence)} value={loss(result.expectedShortfall, run.confidence)} note={F.shortfallNote(run.confidence)} loss />
            <Card label={C.meanTotalPaid} value={money.format(result.meanTotalPaid)} />
            <Card label={C.highestP5} value={money.format(result.highestPayment.p5)} />
            <Card label={C.highestP50} value={money.format(result.highestPayment.p50)} />
            <Card label={C.highestP95} value={money.format(result.highestPayment.p95)} />
            {result.income ? (
              <>
                <Card label={C.incomeP5} value={percent(result.income.p5)} />
                <Card label={C.incomeP50} value={percent(result.income.p50)} />
                <Card label={C.incomeP95} value={percent(result.income.p95)} />
                <Card label={C.shareAbove} value={percent(result.income.shareAbovePercent)} />
              </>
            ) : null}
          </div>
          {result.fewTail ? <p className="calculator-validation risk-tail-warning">{FLOATING_RISK_MESSAGES.fewTail}</p> : null}
          <div className="risk-charts">
            <div className="panel risk-chart" role="img" aria-label={F.fanChart.title}>
              <Plot
                data={[
                  { x: result.fan.years, y: result.fan.p95, type: "scatter", mode: "lines", name: F.fanChart.p95, line: { color: "#6b8f7d", width: 1 } },
                  { x: result.fan.years, y: result.fan.p5, type: "scatter", mode: "lines", name: F.fanChart.p5, fill: "tonexty", fillcolor: "rgba(26, 61, 46, 0.15)", line: { color: "#6b8f7d", width: 1 } },
                  { x: result.fan.years, y: result.fan.p50, type: "scatter", mode: "lines", name: F.fanChart.p50, line: { color: "#1A3D2E", width: 3 } },
                ]}
                layout={{
                  title: { text: F.fanChart.title },
                  xaxis: { title: { text: F.fanChart.x } },
                  yaxis: { title: { text: F.fanChart.y } },
                  margin: { t: 40, r: 20, b: 50, l: 60 },
                  height: 340,
                  autosize: true,
                }}
                config={{ displayModeBar: false, responsive: true }}
                style={{ width: "100%" }}
              />
            </div>
            <div className="panel risk-chart" role="img" aria-label={F.histogramChart.title}>
              <Plot
                data={[
                  {
                    x: result.histogram.centers,
                    y: result.histogram.counts,
                    type: "bar",
                    width: result.histogram.width > 0 ? result.histogram.width : undefined,
                    name: F.histogramChart.y,
                    marker: { color: "#1A3D2E" },
                  },
                ]}
                layout={{
                  title: { text: F.histogramChart.title },
                  xaxis: { title: { text: F.histogramChart.x } },
                  yaxis: { title: { text: F.histogramChart.y } },
                  shapes: [{ type: "line", x0: result.base.totalRent, x1: result.base.totalRent, yref: "paper", y0: 0, y1: 1, line: { color: "#b42318", dash: "dash" } }],
                  annotations: [{ x: result.base.totalRent, yref: "paper", y: 1, text: F.histogramChart.base, showarrow: false, yanchor: "bottom" }],
                  margin: { t: 40, r: 20, b: 50, l: 60 },
                  height: 340,
                  autosize: true,
                  bargap: 0.05,
                }}
                config={{ displayModeBar: false, responsive: true }}
                style={{ width: "100%" }}
              />
            </div>
          </div>
          <div className="risk-save">
            <p className="risk-save-note">{stale ? SUKUK_RISK_REPORT.staleSave : SUKUK_RISK_REPORT.saveNote}</p>
            <SaveCalculationButton
              calculatorType={DEAL_TYPE}
              inputs={run.saved.inputs}
              results={run.saved.results}
              disabled={stale}
              onExportPdf={async () => downloadReport(report())}
              onExportCsv={() => downloadCsv(report(), FILE_SLUG)}
              onExportXlsx={async () => downloadXlsx(report(), xlsxFileName(FILE_SLUG))}
            />
            {/* ActionBar has no disabled switch; a disabled fieldset disables its buttons. A new
                key for each run, so a deal saved from an earlier run is never shared again. */}
            <fieldset className="risk-save-actions" disabled={stale}>
              <ActionBar key={run.id} dealType={DEAL_TYPE} inputs={run.saved.inputs} results={run.saved.results} vaultDealCount={vaultDeals.length} />
            </fieldset>
          </div>
        </section>
      ) : null}
      <p className="risk-advice">{S.advice}</p>
    </div>
  );
}
