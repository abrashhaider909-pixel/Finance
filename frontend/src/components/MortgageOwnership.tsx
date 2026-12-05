import { MORTGAGE_RATES_SCREEN } from "../lib/glossary";
import type { OwnershipPoint } from "../lib/homeFinance";

/**
 * "Your ownership" for Diminishing Musharakah (Phase 142A). Screen only: a line chart of the
 * customer's share over time and a short table. Nothing here is saved or exported.
 */

const WORDS = MORTGAGE_RATES_SCREEN.ownership;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentText = (value: number) => `${money.format(Math.abs(value) < 0.005 ? 0 : value)}%`;

const WIDTH = 720;
const TOP = 22;
const BOTTOM = 190;

/** The months the table shows, each once, with its label: start, month 1, year 1, year 5, half-term, end. */
export function ownershipRows(points: OwnershipPoint[]): Array<OwnershipPoint & { label: string }> {
  const last = points.length - 1;
  if (last < 1) return [];
  const half = last / 2;
  // Later entries win when two land on the same month (for example year 1 is also the end of a 1-year term).
  const wanted: Array<[number, string]> = [
    [1, WORDS.month1],
    [12, WORDS.year1],
    [60, WORDS.year5],
    [half, WORDS.half(half)],
    [last, WORDS.end(last)],
    [0, WORDS.start],
  ];
  const labels = new Map<number, string>();
  for (const [month, label] of wanted) {
    if (Number.isInteger(month) && month >= 0 && month <= last) labels.set(month, label);
  }
  return [...labels.entries()]
    .sort(([a], [b]) => a - b)
    .map(([month, label]) => ({ ...points[month], label }));
}

type Props = { points: OwnershipPoint[] };

export default function MortgageOwnership({ points }: Props) {
  const rows = ownershipRows(points);
  if (!rows.length) return null;
  const last = points.length - 1;
  const x = (month: number) => (month / last) * WIDTH;
  const y = (percent: number) => BOTTOM - (Math.min(100, Math.max(0, percent)) / 100) * (BOTTOM - TOP);
  const line = points.map((point, index) => `${index ? "L" : "M"} ${x(point.month)},${y(point.percent)}`).join(" ");
  return (
    <section className="panel mortgage-ownership-section" aria-labelledby="mortgage-ownership-title">
      <div className="mortgage-schedule-heading">
        <div><p className="eyebrow">{WORDS.eyebrow}</p><h2 id="mortgage-ownership-title">{WORDS.title}</h2></div>
      </div>
      <p className="mortgage-ownership-intro">{WORDS.intro}</p>
      <div className="ijara-area-chart-wrap">
        <svg
          className="ijara-area-chart mortgage-ownership-chart"
          viewBox={`0 0 ${WIDTH} ${BOTTOM + 18}`}
          role="img"
          aria-label={`Line chart of your share of the home, from ${percentText(points[0].percent)} at the start to ${percentText(points[last].percent)} at month ${last}`}
          preserveAspectRatio="none"
        >
          <line x1="0" y1={TOP} x2={WIDTH} y2={TOP} className="ijara-grid-line" />
          <line x1="0" y1={(TOP + BOTTOM) / 2} x2={WIDTH} y2={(TOP + BOTTOM) / 2} className="ijara-grid-line" />
          <line x1="0" y1={BOTTOM} x2={WIDTH} y2={BOTTOM} className="ijara-axis-line" />
          <path d={line} className="mortgage-ownership-line" />
          <text x="4" y={TOP - 6}>100%</text>
          <text x="4" y={(TOP + BOTTOM) / 2 - 6}>50%</text>
          <text x="0" y={BOTTOM + 15}>Start</text>
          <text x={WIDTH} y={BOTTOM + 15} textAnchor="end">Month {last}</text>
        </svg>
      </div>
      <div className="mortgage-ownership-scroll">
        <table className="mortgage-ownership-table">
          <thead>
            <tr><th>{WORDS.columns.when}</th><th>{WORDS.columns.amount}</th><th>{WORDS.columns.percent}</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.month}>
                <td>{row.label}</td>
                <td>{money.format(row.amount)}</td>
                <td>{percentText(row.percent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
