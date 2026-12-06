import { useEffect, useMemo, useRef, useState } from "react";
import Plot from "react-plotly.js";
import SaveCalculationButton from "../components/SaveCalculationButton";
import ActionBar from "../features/phase18/components/ActionBar";
import { useVault } from "../features/phase18/hooks/useVault";
import { useCalculatorAccess } from "../hooks/useCalculatorAccess";
import { calculatorReportFor } from "../lib/calculatorReports";
import { downloadCsv } from "../lib/csvExport";
import { RISK_LAB_ASSET as A, RISK_LAB_SCREEN, SUKUK_RISK_REPORT } from "../lib/glossary";
import { downloadReport, type ReportData } from "../lib/pdfReport";
import {
  ASSET_MESSAGES,
  ASSET_PATH_CHOICES,
  DEFAULT_ASSET_VALUE_TEXT,
  assetValueInputErrors,
  parseAssetValueText,
  simulateAssetValue,
  type AssetValueResult,
  type AssetValueText,
} from "../lib/quant/assetValue";
import { assetValueSaved, type AssetValueSaved } from "../lib/quant/assetValueReport";
import {
  BS_MESSAGES,
  DEFAULT_BLACK_SCHOLES_TEXT,
  blackScholesInputErrors,
  parseBlackScholesText,
  runBlackScholes,
  type BlackScholesResult,
  type BlackScholesText,
} from "../lib/quant/blackScholesReference";
import { downloadXlsx, xlsxFileName } from "../lib/xlsxExport";

/**
 * QUANT-1E: the Asset value tab of the Risk Lab, in two sections.
 * (1) Asset value simulation: a property's market value as geometric Brownian motion (seeded,
 *     sampled exactly) and the value of the customer's Diminishing Musharakah ownership share,
 *     with VaR and ES of that share. After a Run, Save to Dashboard, the PDF / CSV / Excel exports
 *     and the Vault bar appear, all using the saved form of the run shown (assetValueSaved),
 *     disabled while the inputs differ from it. Deal type "Asset Value Simulation".
 * (2) Black-Scholes reference pricing: exact call and put prices, the put-call parity check and a
 *     Monte Carlo price against the exact price as the number of draws grows. Screen only.
 * Each section runs only when its Run button is pressed; the free plan gets one run (either
 * section), then the inputs are locked, like the other calculators.
 *
 * SCHOLAR REVIEW: see lib/quant/assetValue.ts (the property's market value versus the agreed
 * buyout price) and lib/quant/gbm.ts (the Black-Scholes reference).
 */

const S = RISK_LAB_SCREEN.sukuk;
const B = A.blackScholes;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const price = new Intl.NumberFormat("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const years = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

const DEAL_TYPE = A.dealType;
const FILE_SLUG = "asset-value-simulation";

type AssetRun = {
  id: number;
  result: AssetValueResult;
  saved: AssetValueSaved;
  key: string;
  confidence: number;
  paths: number;
  seed: number;
  horizon: number;
  antithetic: boolean;
};

type PricingRun = { id: number; result: BlackScholesResult; key: string; seed: number };

function Card({ label, value, note, loss = false }: { label: string; value: string; note?: string; loss?: boolean }) {
  return (
    <article className={loss ? "panel risk-card risk-card-loss" : "panel risk-card"}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note ? <small>{note}</small> : null}
    </article>
  );
}

export default function AssetValue() {
  const { consumeFreeCalculation, freeCalculationsUsed, isFree } = useCalculatorAccess();
  const { deals: vaultDeals } = useVault();
  const runCount = useRef(0);
  const freeLimitReached = isFree && freeCalculationsUsed >= 1;
  const timers = useRef<number[]>([]);
  useEffect(() => () => {
    for (const id of timers.current) window.clearTimeout(id);
  }, []);
  function later(work: () => void) {
    const id = window.setTimeout(() => {
      timers.current = timers.current.filter((item) => item !== id);
      work();
    }, 0);
    timers.current.push(id);
  }

  // (1) Asset value simulation
  const [text, setText] = useState<AssetValueText>(DEFAULT_ASSET_VALUE_TEXT);
  const [running, setRunning] = useState(false);
  const [run, setRun] = useState<AssetRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errors = useMemo(() => assetValueInputErrors(text), [text]);
  const key = JSON.stringify(text);

  // (2) Black-Scholes reference pricing
  const [bsText, setBsText] = useState<BlackScholesText>(DEFAULT_BLACK_SCHOLES_TEXT);
  const [pricing, setPricing] = useState(false);
  const [bsRun, setBsRun] = useState<PricingRun | null>(null);
  const [bsError, setBsError] = useState<string | null>(null);
  const bsErrors = useMemo(() => blackScholesInputErrors(bsText), [bsText]);
  const bsKey = JSON.stringify(bsText);

  const busy = running || pricing;
  const locked = freeLimitReached || busy;

  function handleRun() {
    if (busy) return;
    const parsed = parseAssetValueText(text);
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
    later(() => {
      try {
        const result = simulateAssetValue(input);
        runCount.current += 1;
        setRun({
          id: runCount.current,
          result,
          saved: assetValueSaved(input, result),
          key: runKey,
          confidence: input.confidence,
          paths: input.paths,
          seed: input.seed,
          horizon: input.horizonYears,
          antithetic: input.antithetic,
        });
      } catch (cause) {
        setRun(null);
        setError(cause instanceof Error && cause.message ? cause.message : ASSET_MESSAGES.tooLarge);
      } finally {
        setRunning(false);
      }
    });
  }

  function handlePricing() {
    if (busy) return;
    const parsed = parseBlackScholesText(bsText);
    if (!parsed.input) return;
    if (!consumeFreeCalculation()) {
      setBsError(S.freeUsed);
      return;
    }
    const input = parsed.input;
    const runKey = bsKey;
    setBsError(null);
    setPricing(true);
    later(() => {
      try {
        const result = runBlackScholes(input);
        runCount.current += 1;
        setBsRun({ id: runCount.current, result, key: runKey, seed: input.seed });
      } catch (cause) {
        setBsRun(null);
        setBsError(cause instanceof Error && cause.message ? cause.message : BS_MESSAGES.tooLarge);
      } finally {
        setPricing(false);
      }
    });
  }

  const field = (name: keyof AssetValueText, label: string, props: { min?: string; max?: string; step?: string } = {}) => (
    <label>
      {label}
      <input type="number" value={text[name]} disabled={locked} onChange={(event) => setText((current) => ({ ...current, [name]: event.target.value }))} {...props} />
    </label>
  );
  const bsField = (name: keyof BlackScholesText, label: string, props: { min?: string; max?: string; step?: string } = {}) => (
    <label>
      {label}
      <input type="number" value={bsText[name]} disabled={locked} onChange={(event) => setBsText((current) => ({ ...current, [name]: event.target.value }))} {...props} />
    </label>
  );

  const result = run?.result ?? null;
  const stale = run !== null && run.key !== key;
  const bsResult = bsRun?.result ?? null;
  const bsStale = bsRun !== null && bsRun.key !== bsKey;

  /** The report of the run shown (the same builder the Vault and the share page use). */
  function report(): ReportData {
    if (!run || stale) throw new Error(SUKUK_RISK_REPORT.staleSave);
    const data = calculatorReportFor(DEAL_TYPE, run.saved.inputs, run.saved.results);
    if (!data) throw new Error(SUKUK_RISK_REPORT.staleSave);
    return data;
  }
  const loss = (value: number, confidence: number) => (value > 0 ? money.format(value) : A.noLoss(confidence));
  const C = A.cards;
  const lastPoint = bsResult?.monteCarlo ? bsResult.monteCarlo[bsResult.monteCarlo.length - 1] : null;

  return (
    <div className="risk-tab risk-asset">
      <section className="risk-asset-section" aria-label={A.heading}>
        <h3 className="risk-heading">{A.heading}</h3>
        <p className="risk-intro">{A.intro}</p>
        <p className="risk-assumption">{A.assumption}</p>
        <div className="panel risk-inputs">
          <div className="risk-input-grid">
            {field("propertyValue", A.fields.propertyValue, { min: "0.01", step: "0.01" })}
            {field("ownershipPercent", A.fields.ownershipPercent, { min: "0.01", max: "100", step: "0.01" })}
            {field("drift", A.fields.drift, { min: "-50", max: "50", step: "0.01" })}
            {field("volatility", A.fields.volatility, { min: "0", max: "100", step: "0.01" })}
            {field("horizonYears", A.fields.horizonYears, { min: "0.25", max: "50", step: "0.25" })}
            <label>
              {A.fields.confidence}
              <select value={text.confidence} disabled={locked} onChange={(event) => setText((current) => ({ ...current, confidence: event.target.value }))}>
                {[95, 99].map((value) => <option key={value} value={String(value)}>{value}%</option>)}
              </select>
            </label>
          </div>
          <details className="risk-advanced">
            <summary>{S.advanced}</summary>
            <div className="risk-input-grid">
              <label>
                {A.fields.paths}
                <select value={text.paths} disabled={locked} onChange={(event) => setText((current) => ({ ...current, paths: event.target.value }))}>
                  {ASSET_PATH_CHOICES.map((value) => <option key={value} value={String(value)}>{count.format(value)}</option>)}
                </select>
              </label>
              <label>
                {A.fields.seed}
                <input type="number" min="0" step="1" value={text.seed} disabled={locked} onChange={(event) => setText((current) => ({ ...current, seed: event.target.value }))} />
                <small className="risk-help">{S.seedHelp}</small>
              </label>
              <label className="risk-checkbox">
                <input
                  type="checkbox"
                  checked={text.antithetic === "yes"}
                  disabled={locked}
                  onChange={(event) => setText((current) => ({ ...current, antithetic: event.target.checked ? "yes" : "no" }))}
                />
                {A.fields.antithetic}
                <small className="risk-help">{A.antitheticHelp}</small>
              </label>
            </div>
          </details>
          <button className="risk-run" type="button" disabled={errors.length > 0 || locked} onClick={handleRun}>
            {running ? S.running : A.run}
          </button>
          {running ? <p className="risk-running" role="status">{S.running}</p> : null}
        </div>

        {errors.length ? (
          <ul className="calculator-validation risk-validation-list" role="alert">
            {errors.map((message) => <li key={message}>{message}</li>)}
          </ul>
        ) : null}
        {error ? <p className="calculator-validation risk-error" role="alert">{error}</p> : null}
        {isFree && !freeLimitReached && !result && !bsResult ? <p className="calculator-validation risk-free-note">{S.freeFirst}</p> : null}
        {isFree && freeLimitReached && (result || bsResult) ? <p className="risk-free-note">{S.freeUsed}</p> : null}

        {result && run ? (
          <section className="risk-results" aria-label={A.tab}>
            {stale ? <p className="risk-stale">{S.stale}</p> : null}
            <p className="risk-summary">{A.runSummary(count.format(run.paths), String(run.seed), years.format(run.horizon), run.antithetic)}</p>
            <p className="risk-base-case">{A.shareNote}</p>
            <h3 className="risk-heading">{A.todayHeading}</h3>
            <div className="risk-cards risk-cards-base">
              <Card label={C.propertyToday} value={money.format(result.propertyToday)} />
              <Card label={C.shareToday} value={money.format(result.shareToday)} />
            </div>
            <h3 className="risk-heading">{A.simulatedHeading}</h3>
            <div className="risk-cards risk-cards-simulated">
              <Card label={C.meanValue} value={money.format(result.meanValue)} />
              <Card label={C.p5Value} value={money.format(result.value.p5)} />
              <Card label={C.p50Value} value={money.format(result.value.p50)} />
              <Card label={C.p95Value} value={money.format(result.value.p95)} />
              <Card label={C.meanShare} value={money.format(result.meanShare)} />
              <Card label={C.p5Share} value={money.format(result.share.p5)} />
              <Card label={C.p50Share} value={money.format(result.share.p50)} />
              <Card label={C.p95Share} value={money.format(result.share.p95)} />
              <Card label={C.valueAtRisk(run.confidence)} value={loss(result.valueAtRisk, run.confidence)} note={A.lossNote(run.confidence)} loss />
              <Card label={C.expectedShortfall(run.confidence)} value={loss(result.expectedShortfall, run.confidence)} note={A.shortfallNote(run.confidence)} loss />
            </div>
            {result.fewTail ? <p className="calculator-validation risk-tail-warning">{ASSET_MESSAGES.fewTail}</p> : null}
            <div className="risk-charts">
              <div className="panel risk-chart" role="img" aria-label={A.fanChart.title}>
                <Plot
                  data={[
                    { x: result.fan.years, y: result.fan.p95, type: "scatter", mode: "lines", name: A.fanChart.p95, line: { color: "#6b8f7d", width: 1 } },
                    { x: result.fan.years, y: result.fan.p5, type: "scatter", mode: "lines", name: A.fanChart.p5, fill: "tonexty", fillcolor: "rgba(26, 61, 46, 0.15)", line: { color: "#6b8f7d", width: 1 } },
                    { x: result.fan.years, y: result.fan.p50, type: "scatter", mode: "lines", name: A.fanChart.p50, line: { color: "#1A3D2E", width: 3 } },
                  ]}
                  layout={{
                    title: { text: A.fanChart.title },
                    xaxis: { title: { text: A.fanChart.x } },
                    yaxis: { title: { text: A.fanChart.y } },
                    margin: { t: 40, r: 20, b: 50, l: 70 },
                    height: 340,
                    autosize: true,
                  }}
                  config={{ displayModeBar: false, responsive: true }}
                  style={{ width: "100%" }}
                />
              </div>
              <div className="panel risk-chart" role="img" aria-label={A.histogramChart.title}>
                <Plot
                  data={[
                    {
                      x: result.histogram.centers,
                      y: result.histogram.counts,
                      type: "bar",
                      width: result.histogram.width > 0 ? result.histogram.width : undefined,
                      name: A.histogramChart.y,
                      marker: { color: "#1A3D2E" },
                    },
                  ]}
                  layout={{
                    title: { text: A.histogramChart.title },
                    xaxis: { title: { text: A.histogramChart.x } },
                    yaxis: { title: { text: A.histogramChart.y } },
                    shapes: [{ type: "line", x0: result.propertyToday, x1: result.propertyToday, yref: "paper", y0: 0, y1: 1, line: { color: "#b42318", dash: "dash" } }],
                    annotations: [{ x: result.propertyToday, yref: "paper", y: 1, text: A.histogramChart.base, showarrow: false, yanchor: "bottom" }],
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
      </section>

      <section className="risk-asset-section risk-black-scholes" aria-label={B.heading}>
        <h3 className="risk-heading">{B.heading}</h3>
        <p className="risk-bs-note" role="note">{B.note}</p>
        <p className="risk-intro">{B.intro}</p>
        <div className="panel risk-inputs">
          <div className="risk-input-grid">
            {bsField("spot", B.fields.spot, { min: "0.01", step: "0.01" })}
            {bsField("strike", B.fields.strike, { min: "0", step: "0.01" })}
            {bsField("rate", B.fields.rate, { min: "-5", max: "50", step: "0.01" })}
            {bsField("dividend", B.fields.dividend, { min: "0", max: "50", step: "0.01" })}
            {bsField("volatility", B.fields.volatility, { min: "0", max: "100", step: "0.01" })}
            {bsField("maturity", B.fields.maturity, { min: "0", max: "50", step: "0.25" })}
          </div>
          <details className="risk-advanced">
            <summary>{S.advanced}</summary>
            <div className="risk-input-grid">
              {bsField("seed", B.fields.seed, { min: "0", step: "1" })}
            </div>
          </details>
          <button className="risk-run" type="button" disabled={bsErrors.length > 0 || locked} onClick={handlePricing}>
            {pricing ? S.running : B.run}
          </button>
          {pricing ? <p className="risk-running" role="status">{S.running}</p> : null}
        </div>

        {bsErrors.length ? (
          <ul className="calculator-validation risk-validation-list" role="alert">
            {bsErrors.map((message) => <li key={message}>{message}</li>)}
          </ul>
        ) : null}
        {bsError ? <p className="calculator-validation risk-error" role="alert">{bsError}</p> : null}

        {bsResult && bsRun ? (
          <section className="risk-results risk-bs-results">
            {bsStale ? <p className="risk-stale">{S.stale}</p> : null}
            {lastPoint ? <p className="risk-summary">{B.runSummary(count.format(lastPoint.draws), String(bsRun.seed))}</p> : null}
            {bsResult.edge ? <p className="risk-base-case">{B.edges[bsResult.edge]}</p> : null}
            <div className="risk-cards risk-cards-bs">
              <Card label={B.cards.call} value={price.format(bsResult.price.call)} />
              <Card label={B.cards.put} value={price.format(bsResult.price.put)} />
              <Card label={B.cards.callMinusPut} value={price.format(bsResult.price.call - bsResult.price.put)} />
              <Card label={B.cards.forwardGap} value={price.format(bsResult.price.discountedSpot - bsResult.price.discountedStrike)} />
              <Card label={B.cards.parity} value={bsResult.parityHolds ? B.parityHolds : B.parityFails} note={B.parityNote} />
              {lastPoint ? (
                <>
                  <Card label={B.cards.monteCarloCall(count.format(lastPoint.draws))} value={price.format(lastPoint.call)} />
                  <Card label={B.cards.monteCarloPut(count.format(lastPoint.draws))} value={price.format(lastPoint.put)} />
                </>
              ) : null}
            </div>
            {bsResult.monteCarlo ? (
              <section className="risk-convergence" aria-label={B.convergence.heading}>
                <h3 className="risk-heading">{B.convergence.heading}</h3>
                <p className="risk-compare-note">{B.convergence.note}</p>
                <div className="panel risk-chart" role="img" aria-label={B.convergence.chartTitle}>
                  <Plot
                    data={[
                      {
                        x: bsResult.monteCarlo.map((point) => point.draws),
                        y: bsResult.monteCarlo.map((point) => point.call + 1.96 * point.callError),
                        type: "scatter",
                        mode: "lines",
                        name: B.convergence.band,
                        line: { color: "#6b8f7d", width: 1, dash: "dot" },
                      },
                      {
                        x: bsResult.monteCarlo.map((point) => point.draws),
                        y: bsResult.monteCarlo.map((point) => point.call - 1.96 * point.callError),
                        type: "scatter",
                        mode: "lines",
                        name: B.convergence.band,
                        showlegend: false,
                        fill: "tonexty",
                        fillcolor: "rgba(26, 61, 46, 0.12)",
                        line: { color: "#6b8f7d", width: 1, dash: "dot" },
                      },
                      {
                        x: bsResult.monteCarlo.map((point) => point.draws),
                        y: bsResult.monteCarlo.map((point) => point.call),
                        type: "scatter",
                        mode: "lines+markers",
                        name: B.convergence.monteCarlo,
                        line: { color: "#1A3D2E", width: 2 },
                      },
                      {
                        x: bsResult.monteCarlo.map((point) => point.draws),
                        y: bsResult.monteCarlo.map(() => bsResult.price.call),
                        type: "scatter",
                        mode: "lines",
                        name: B.convergence.exact,
                        line: { color: "#b07d20", width: 2, dash: "dash" },
                      },
                    ]}
                    layout={{
                      title: { text: B.convergence.chartTitle },
                      xaxis: { title: { text: B.convergence.x }, type: "log" },
                      yaxis: { title: { text: B.convergence.y } },
                      margin: { t: 40, r: 20, b: 50, l: 60 },
                      height: 340,
                      autosize: true,
                    }}
                    config={{ displayModeBar: false, responsive: true }}
                    style={{ width: "100%" }}
                  />
                </div>
                <div className="table-wrap">
                  <table className="risk-compare-table risk-convergence-table">
                    <thead>
                      <tr>
                        <th scope="col">{B.convergence.draws}</th>
                        <th scope="col">{B.convergence.mcCall}</th>
                        <th scope="col">{B.convergence.exactCall}</th>
                        <th scope="col">{B.convergence.difference}</th>
                        <th scope="col">{B.convergence.error}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bsResult.monteCarlo.map((point) => (
                        <tr key={point.draws}>
                          <th scope="row">{count.format(point.draws)}</th>
                          <td>{price.format(point.call)}</td>
                          <td>{price.format(bsResult.price.call)}</td>
                          <td>{price.format(point.call - bsResult.price.call)}</td>
                          <td>{price.format(point.callError)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : (
              <p className="calculator-validation risk-tail-warning">{B.convergence.unavailable}</p>
            )}
          </section>
        ) : null}
      </section>
      <p className="risk-advice">{S.advice}</p>
    </div>
  );
}
