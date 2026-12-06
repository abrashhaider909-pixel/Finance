import Plot from "react-plotly.js";
import { RISK_LAB_MODELS as M } from "../lib/glossary";
import { RATE_MODELS, type RateModel } from "../lib/quant/cirRisk";

/**
 * QUANT-1D: the "Rate model" choice (Vasicek or CIR) shared by both Risk Lab tabs, and the
 * Vasicek versus CIR comparison shown after a CIR run (screen only).
 */

type PickerProps = {
  model: RateModel;
  onModel: (model: RateModel) => void;
  cirVolatility: string;
  onCirVolatility: (value: string) => void;
  /** false shows the Feller note; null or true shows nothing. */
  feller: boolean | null;
  disabled: boolean;
};

export function RateModelPicker({ model, onModel, cirVolatility, onCirVolatility, feller, disabled }: PickerProps) {
  return (
    <div className="risk-model">
      <div className="risk-model-choice" role="group" aria-label={M.label}>
        <span className="risk-model-label" aria-hidden="true">{M.label}</span>
        {RATE_MODELS.map((value) => (
          <button
            key={value}
            type="button"
            className={model === value ? "risk-model-option is-on" : "risk-model-option"}
            aria-pressed={model === value}
            disabled={disabled}
            onClick={() => onModel(value)}
          >
            {M.names[value]}
          </button>
        ))}
      </div>
      <small className="risk-help risk-model-line">{M.cirLine}</small>
      {model === "cir" ? (
        <label className="risk-cir-volatility">
          {M.cirVolatility}
          <input type="number" min="0" max="10" step="0.01" value={cirVolatility} disabled={disabled} onChange={(event) => onCirVolatility(event.target.value)} />
          <small className="risk-help">{M.cirVolatilityHelp}</small>
        </label>
      ) : null}
      {model === "cir" && feller === false ? <p className="risk-feller-note">{M.feller}</p> : null}
    </div>
  );
}

export type ComparisonRow = { label: string; vasicek: string; cir: string };
export type Bands = { x: number[]; p5: number[]; p50: number[]; p95: number[] };

type ComparisonProps = {
  rows: ComparisonRow[] | null;
  vasicek: Bands | null;
  cir: Bands;
  chartTitle: string;
  xTitle: string;
  yTitle: string;
};

/** A small table of key numbers for both models, and one chart overlaying their rate percentiles. */
export function RateModelComparison({ rows, vasicek, cir, chartTitle, xTitle, yTitle }: ComparisonProps) {
  const line = (bands: Bands, name: string, color: string) => [
    { x: bands.x, y: bands.p95, type: "scatter" as const, mode: "lines" as const, name: `${name}, 95th percentile`, line: { color, width: 1, dash: "dash" as const } },
    { x: bands.x, y: bands.p50, type: "scatter" as const, mode: "lines" as const, name: `${name}, median`, line: { color, width: 3 } },
    { x: bands.x, y: bands.p5, type: "scatter" as const, mode: "lines" as const, name: `${name}, 5th percentile`, line: { color, width: 1, dash: "dash" as const } },
  ];
  return (
    <section className="panel risk-compare" aria-label={M.compare.heading}>
      <h3 className="risk-heading">{M.compare.heading}</h3>
      <p className="risk-compare-note">{M.compare.note}</p>
      {rows ? (
        <div className="risk-compare-table-wrap">
          <table className="risk-compare-table">
            <thead>
              <tr><th scope="col">{M.compare.measure}</th><th scope="col">{M.compare.vasicek}</th><th scope="col">{M.compare.cir}</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}><th scope="row">{row.label}</th><td>{row.vasicek}</td><td>{row.cir}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="calculator-validation">{M.compare.unavailable}</p>
      )}
      <div className="risk-chart" role="img" aria-label={chartTitle}>
        <Plot
          data={[...(vasicek ? line(vasicek, M.vasicek, "#6b8f7d") : []), ...line(cir, M.cir, "#b45309")]}
          layout={{
            title: { text: chartTitle },
            xaxis: { title: { text: xTitle } },
            yaxis: { title: { text: yTitle } },
            margin: { t: 40, r: 20, b: 50, l: 60 },
            height: 340,
            autosize: true,
          }}
          config={{ displayModeBar: false, responsive: true }}
          style={{ width: "100%" }}
        />
      </div>
    </section>
  );
}
