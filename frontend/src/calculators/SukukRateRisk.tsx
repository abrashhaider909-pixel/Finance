import { useEffect, useMemo, useRef, useState } from "react";
import Plot from "react-plotly.js";
import SaveCalculationButton from "../components/SaveCalculationButton";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import { calculatorReportFor } from "../lib/calculatorReports";
import { downloadCsv } from "../lib/csvExport";
import { RISK_LAB_SCREEN, SUKUK_RISK_REPORT } from "../lib/glossary";
import { downloadReport, type ReportData } from "../lib/pdfReport";
import { sukukRiskSaved, type SukukRiskSaved } from "../lib/quant/sukukRiskReport";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";
import {
  CONFIDENCE_LEVELS,
  DEFAULT_SUKUK_RISK_TEXT,
  FREQUENCIES,
  HORIZON_MONTHS,
  PATH_CHOICES,
  SUKUK_RISK_MESSAGES,
  parseSukukRiskText,
  simulateSukukRisk,
  sukukRiskInputErrors,
  type SukukRiskResult,
  type SukukRiskText,
} from "../lib/quant/sukukRisk";

/**
 * QUANT-1A: Sukuk rate risk tab of the Risk Lab.
 * QUANT-1B: after a Run, Save to Dashboard, the PDF / CSV / Excel exports and the Vault bar
 * (Save to Vault, Share Link, Compare) appear. They all use the saved form of the run shown
 * (sukukRiskSaved), never the current inputs, and are disabled while the inputs differ from it.
 * Runs only when Run is pressed. The free plan gets one run, then the inputs are locked, like
 * the other calculators.
 *
 * SCHOLAR REVIEW: see lib/quant/sukukRisk.ts (valuing a Sukuk's risk through an interest-rate
 * model).
 */

const S = RISK_LAB_SCREEN.sukuk;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

type Run = {
  id: number;
  result: SukukRiskResult;
  saved: SukukRiskSaved;
  key: string;
  confidence: number;
  paths: number;
  seed: number;
  horizonMonths: number;
};

const DEAL_TYPE = SUKUK_RISK_REPORT.dealType;
const FILE_SLUG = "sukuk-rate-risk";

export default function SukukRateRisk() {
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const { deals: vaultDeals } = useVault();
  const runCount = useRef(0);
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  const [text, setText] = useState<SukukRiskText>(DEFAULT_SUKUK_RISK_TEXT);
  // The long-run rate follows the current yield until it is changed by hand.
  const [longRunTouched, setLongRunTouched] = useState(false);
  const [running, setRunning] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const errors = useMemo(() => sukukRiskInputErrors(text), [text]);
  const key = JSON.stringify(text);

  function update(field: keyof SukukRiskText, value: string) {
    setText((current) => {
      const next = { ...current, [field]: value };
      if (field === "currentYield" && !longRunTouched) next.longRunRate = value;
      return next;
    });
    if (field === "longRunRate") setLongRunTouched(true);
  }

  function handleRun() {
    if (running) return;
    const parsed = parseSukukRiskText(text);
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
        const result = simulateSukukRisk(input);
        runCount.current += 1;
        setRun({
          id: runCount.current,
          result,
          saved: sukukRiskSaved(input, result),
          key: runKey,
          confidence: input.confidence,
          paths: input.paths,
          seed: input.seed,
          horizonMonths: input.horizonMonths,
        });
      } catch (cause) {
        setRun(null);
        setError(cause instanceof Error && cause.message ? cause.message : SUKUK_RISK_MESSAGES.tooLarge);
      } finally {
        setRunning(false);
      }
    }, 0);
  }

  const locked = freeLimitReached || running;
  const field = (name: keyof SukukRiskText, label: string, props: { min?: string; max?: string; step?: string } = {}) => (
    <label>
      {label}
      <input type="number" value={text[name]} disabled={locked} onChange={(event) => update(name, event.target.value)} {...props} />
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
  const loss = (value: number, confidence: number) => (value > 0 ? money.format(value) : S.noLoss(confidence));

  return (
    <div className="risk-tab risk-sukuk">
      <p className="risk-intro">{S.intro}</p>
      <div className="panel risk-inputs">
        <div className="risk-input-grid">
          {field("face", S.fields.face, { min: "0.01", step: "0.01" })}
          {field("rentalRate", S.fields.rentalRate, { min: "0", max: "50", step: "0.01" })}
          {field("currentYield", S.fields.currentYield, { min: "-5", max: "50", step: "0.01" })}
          {field("years", S.fields.years, { min: "0.01", max: "50", step: "0.01" })}
          <label>
            {S.fields.frequency}
            <select value={text.frequency} disabled={locked} onChange={(event) => update("frequency", event.target.value)}>
              {FREQUENCIES.map((value) => <option key={value} value={String(value)}>{S.frequencies[value]}</option>)}
            </select>
          </label>
          {field("meanReversion", S.fields.meanReversion, { min: "0", max: "10", step: "0.01" })}
          <label>
            {S.fields.longRunRate}
            <input type="number" min="-5" max="50" step="0.01" value={text.longRunRate} disabled={locked} onChange={(event) => update("longRunRate", event.target.value)} />
            <small className="risk-help">{S.longRunHelp}</small>
          </label>
          {field("volatility", S.fields.volatility, { min: "0", max: "10", step: "0.01" })}
          <label>
            {S.fields.horizon}
            <select value={text.horizonMonths} disabled={locked} onChange={(event) => update("horizonMonths", event.target.value)}>
              {HORIZON_MONTHS.map((value) => <option key={value} value={String(value)}>{S.horizons[value]}</option>)}
            </select>
          </label>
          <label>
            {S.fields.confidence}
            <select value={text.confidence} disabled={locked} onChange={(event) => update("confidence", event.target.value)}>
              {CONFIDENCE_LEVELS.map((value) => <option key={value} value={String(value)}>{value}%</option>)}
            </select>
          </label>
        </div>
        <details className="risk-advanced">
          <summary>{S.advanced}</summary>
          <div className="risk-input-grid">
            <label>
              {S.fields.paths}
              <select value={text.paths} disabled={locked} onChange={(event) => update("paths", event.target.value)}>
                {PATH_CHOICES.map((value) => <option key={value} value={String(value)}>{count.format(value)}</option>)}
              </select>
            </label>
            <label>
              {S.fields.seed}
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
        <section className="risk-results" aria-label={RISK_LAB_SCREEN.tabs.sukuk}>
          {run.key !== key ? <p className="risk-stale">{S.stale}</p> : null}
          <p className="risk-summary">{S.runSummary(count.format(run.paths), String(run.seed), S.horizons[run.horizonMonths])}</p>
          <div className="risk-cards">
            <article className="panel risk-card">
              <span>{S.cards.base}</span>
              <strong>{money.format(result.baseValue)}</strong>
              <small className="risk-base-note">{SUKUK_RISK_REPORT.baseNote}</small>
            </article>
            <article className="panel risk-card"><span>{S.cards.mean}</span><strong>{money.format(result.meanValue)}</strong></article>
            <article className="panel risk-card risk-card-loss">
              <span>{S.cards.valueAtRisk(run.confidence)}</span>
              <strong>{loss(result.valueAtRisk, run.confidence)}</strong>
              <small>{S.lossNote}</small>
            </article>
            <article className="panel risk-card risk-card-loss">
              <span>{S.cards.expectedShortfall(run.confidence)}</span>
              <strong>{loss(result.expectedShortfall, run.confidence)}</strong>
              <small>{S.shortfallNote}</small>
            </article>
            <article className="panel risk-card"><span>{S.cards.p5}</span><strong>{money.format(result.p5)}</strong></article>
            <article className="panel risk-card"><span>{S.cards.p50}</span><strong>{money.format(result.p50)}</strong></article>
            <article className="panel risk-card"><span>{S.cards.p95}</span><strong>{money.format(result.p95)}</strong></article>
          </div>
          {result.fewTail ? <p className="calculator-validation risk-tail-warning">{SUKUK_RISK_MESSAGES.fewTail}</p> : null}
          <div className="risk-charts">
            <div className="panel risk-chart" role="img" aria-label={S.fanChart.title}>
              <Plot
                data={[
                  { x: result.fan.months, y: result.fan.p95, type: "scatter", mode: "lines", name: S.fanChart.p95, line: { color: "#6b8f7d", width: 1 } },
                  { x: result.fan.months, y: result.fan.p5, type: "scatter", mode: "lines", name: S.fanChart.p5, fill: "tonexty", fillcolor: "rgba(26, 61, 46, 0.15)", line: { color: "#6b8f7d", width: 1 } },
                  { x: result.fan.months, y: result.fan.p50, type: "scatter", mode: "lines", name: S.fanChart.p50, line: { color: "#1A3D2E", width: 3 } },
                ]}
                layout={{
                  title: { text: S.fanChart.title },
                  xaxis: { title: { text: S.fanChart.x } },
                  yaxis: { title: { text: S.fanChart.y } },
                  margin: { t: 40, r: 20, b: 50, l: 60 },
                  height: 340,
                  autosize: true,
                }}
                config={{ displayModeBar: false, responsive: true }}
                style={{ width: "100%" }}
              />
            </div>
            <div className="panel risk-chart" role="img" aria-label={S.histogramChart.title}>
              <Plot
                data={[
                  {
                    x: result.histogram.centers,
                    y: result.histogram.counts,
                    type: "bar",
                    width: result.histogram.width > 0 ? result.histogram.width : undefined,
                    name: S.histogramChart.y,
                    marker: { color: "#1A3D2E" },
                  },
                ]}
                layout={{
                  title: { text: S.histogramChart.title },
                  xaxis: { title: { text: S.histogramChart.x } },
                  yaxis: { title: { text: S.histogramChart.y } },
                  shapes: [{ type: "line", x0: result.baseValue, x1: result.baseValue, yref: "paper", y0: 0, y1: 1, line: { color: "#b42318", dash: "dash" } }],
                  annotations: [{ x: result.baseValue, yref: "paper", y: 1, text: S.histogramChart.base, showarrow: false, yanchor: "bottom" }],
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
