import { MORTGAGE_COMPARE_SCREEN, MORTGAGE_INCOME_SCREEN, MORTGAGE_RATES_SCREEN } from "../lib/glossary";
import type { CompareCostEntry, CompareEntry, HomeFinanceType } from "../lib/homeFinance";

/**
 * The Compare all view of the Islamic Mortgage page (Phase 142B). Screen only: a table with a
 * column per finance type, a monthly payment line chart and a total paid bar chart. Nothing here
 * is saved or exported; Save and Export use the type selected in the form.
 */

const WORDS = MORTGAGE_COMPARE_SCREEN;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Money as "1,800.00", or "-" when there is no finite value. */
const moneyText = (value: number | undefined) => (value === undefined || !Number.isFinite(value) ? "-" : money.format(value));
/** A rate given as a fraction (0.05) as "5.00%", or "-" when there is none. Never "-0.00%". */
const rateText = (value: number | undefined) =>
  value === undefined || !Number.isFinite(value) ? "-" : `${money.format(Math.abs(value) < 0.00005 ? 0 : value * 100)}%`;

const WIDTH = 720;
const TOP = 22;
const BOTTOM = 190;

/** A short class name for each type, used by the chart lines, legend and bars. */
const KEY: Record<HomeFinanceType, string> = {
  Murabaha: "murabaha",
  Ijara: "ijara",
  "Diminishing Musharakah": "dm",
};

/** True when two schedules have the same payment every month (to the cent). */
function samePayments(a: CompareEntry | undefined, b: CompareEntry | undefined): boolean {
  if (!a || !b || a.rows.length !== b.rows.length) return false;
  return a.rows.every((row, index) => Math.abs(row.payment - b.rows[index].payment) < 0.005);
}

function PaymentChart({ entries }: { entries: CompareEntry[] }) {
  const months = Math.max(0, ...entries.map(({ rows }) => rows.length));
  const payments = entries.flatMap(({ rows }) => rows.map(({ payment }) => payment)).filter(Number.isFinite);
  const max = Math.max(0, ...payments);
  if (!months || !(max > 0)) return null;
  const x = (month: number) => (months > 1 ? ((month - 1) / (months - 1)) * WIDTH : WIDTH / 2);
  const y = (payment: number) => BOTTOM - (Math.min(max, Math.max(0, payment)) / max) * (BOTTOM - TOP);
  const line = (entry: CompareEntry) =>
    entry.rows
      .map((row, index) => `${index ? "L" : "M"} ${x(row.month)},${y(Number.isFinite(row.payment) ? row.payment : 0)}`)
      .join(" ");
  const byType = (type: HomeFinanceType) => entries.find((entry) => entry.type === type);
  const ijara = byType("Ijara");
  const match = samePayments(ijara, byType("Diminishing Musharakah"));
  // Ijara is drawn last (dashed) so it shows on top of Diminishing Musharakah where they match.
  const order = [...entries.filter(({ type }) => type !== "Ijara"), ...(ijara ? [ijara] : [])];
  return (
    <div className="mortgage-compare-chart">
      <div className="mortgage-compare-chart-heading">
        <h3>{WORDS.paymentChart.title}</h3>
        <div className="ijara-chart-legend mortgage-compare-legend">
          {entries.map(({ type }) => (
            <span key={type}><i className={`mortgage-compare-swatch mortgage-compare-swatch-${KEY[type]}`} /> {type}</span>
          ))}
        </div>
      </div>
      {match ? <p className="mortgage-compare-match-note">{WORDS.paymentChart.matchNote}</p> : null}
      <div className="ijara-area-chart-wrap">
        <svg
          className="ijara-area-chart mortgage-compare-line-chart"
          viewBox={`0 0 ${WIDTH} ${BOTTOM + 18}`}
          role="img"
          aria-label={`Line chart of the monthly payment for each finance type over ${months} months`}
          preserveAspectRatio="none"
        >
          <line x1="0" y1={TOP} x2={WIDTH} y2={TOP} className="ijara-grid-line" />
          <line x1="0" y1={(TOP + BOTTOM) / 2} x2={WIDTH} y2={(TOP + BOTTOM) / 2} className="ijara-grid-line" />
          <line x1="0" y1={BOTTOM} x2={WIDTH} y2={BOTTOM} className="ijara-axis-line" />
          {order.map((entry) => (
            <path key={entry.type} d={line(entry)} className={`mortgage-compare-line mortgage-compare-line-${KEY[entry.type]}`} />
          ))}
          <text x="4" y={TOP - 6}>{money.format(max)}</text>
          <text x="0" y={BOTTOM + 15}>Month 1</text>
          <text x={WIDTH} y={BOTTOM + 15} textAnchor="end">Month {months}</text>
        </svg>
      </div>
    </div>
  );
}

function CostChart({ entries }: { entries: CompareEntry[] }) {
  const max = Math.max(0, ...entries.map(({ totalPaid }) => totalPaid).filter(Number.isFinite));
  if (!(max > 0)) return null;
  return (
    <div className="mortgage-compare-chart">
      <div className="mortgage-compare-chart-heading"><h3>{WORDS.costChart.title}</h3></div>
      <p className="mortgage-compare-chart-note">{WORDS.costChart.note}</p>
      <ul className="mortgage-compare-bars" aria-label="Bar chart of total paid for each finance type">
        {entries.map((entry) => {
          const share = Number.isFinite(entry.totalPaid) ? Math.min(100, Math.max(0, (entry.totalPaid / max) * 100)) : 0;
          return (
            <li key={entry.type} className={entry.lowest ? "mortgage-compare-bar is-lowest" : "mortgage-compare-bar"}>
              <span className="mortgage-compare-bar-label">{entry.type}</span>
              <svg className="mortgage-compare-bar-track" aria-hidden="true" focusable="false">
                <rect width={`${share}%`} height="100%" rx="3" className={`mortgage-compare-bar-fill mortgage-compare-swatch-${KEY[entry.type]}`} />
              </svg>
              <span className="mortgage-compare-bar-value">{moneyText(entry.totalPaid)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Props = {
  entries: CompareEntry[];
  /** Phase 143B: one line under the export note (the Level payment method). Not given: nothing. */
  methodNote?: string;
  /**
   * Phase 145B: the cost and income rows, one per entry in the same order. Not given or empty:
   * the table is exactly as before. The cost rows show only when costs are used, the income row
   * only when an income is used.
   */
  costRows?: CompareCostEntry[];
};

const INCOME = MORTGAGE_INCOME_SCREEN;

/** Phase 145B: the cost and income rows of the table, after the ownership row. */
function CostRows({ entries, costRows }: { entries: CompareEntry[]; costRows: CompareCostEntry[] }) {
  const byType = (type: HomeFinanceType) => costRows.find((row) => row.type === type);
  const withCosts = costRows.some((row) => row.costs);
  const withIncome = costRows.some((row) => row.income);
  const asEntered = (type: HomeFinanceType) => type === "Ijara" || type === "Diminishing Musharakah";
  return (
    <>
      {withCosts ? (
        <>
          <tr className="mortgage-income-compare-row">
            <th scope="row">{INCOME.compare.upfront}</th>
            {entries.map(({ type }) => <td key={type}>{moneyText(byType(type)?.costs?.upfront)}</td>)}
          </tr>
          <tr className="mortgage-income-compare-row">
            <th scope="row">{INCOME.compare.takaful}</th>
            {entries.map(({ type }) => (
              <td key={type}>
                <span className="mortgage-compare-value">{moneyText(byType(type)?.costs?.takaful)}</span>
                {asEntered(type) ? <small className="mortgage-income-as-entered"> {INCOME.compare.asEntered}</small> : null}
              </td>
            ))}
          </tr>
          <tr className="mortgage-income-compare-row mortgage-income-total-row">
            <th scope="row">{INCOME.compare.totalCost}</th>
            {entries.map(({ type }) => <td key={type}>{moneyText(byType(type)?.totalCost ?? undefined)}</td>)}
          </tr>
        </>
      ) : null}
      {withIncome ? (
        <tr className="mortgage-income-compare-row mortgage-income-share-row">
          <th scope="row">{INCOME.compare.income}</th>
          {entries.map(({ type }) => {
            const share = byType(type)?.income;
            return (
              <td key={type} className={share?.above ? "is-above" : undefined}>
                <span className="mortgage-compare-value">{share ? `${money.format(share.percent)}%` : "-"}</span>
                {share?.above ? <span className="mortgage-income-above">{INCOME.compare.above}</span> : null}
              </td>
            );
          })}
        </tr>
      ) : null}
    </>
  );
}

export default function MortgageCompare({ entries, methodNote, costRows = [] }: Props) {
  if (!entries.length) return null;
  const anyAbove = costRows.some((row) => row.income?.above);
  const rows: Array<{ label: string; cell: (entry: CompareEntry) => string }> = [
    { label: WORDS.rows.first, cell: (entry) => moneyText(entry.first) },
    { label: WORDS.rows.last, cell: (entry) => moneyText(entry.last) },
    { label: WORDS.rows.totalRent, cell: (entry) => moneyText(entry.totalRent) },
  ];
  const rateRows: Array<{ label: string; cell: (entry: CompareEntry) => string }> = [
    { label: WORDS.rows.annualMonthly, cell: (entry) => rateText(entry.rates?.annualMonthly) },
    { label: WORDS.rows.trueEffective, cell: (entry) => rateText(entry.rates?.trueEffective) },
  ];
  return (
    <section className="panel mortgage-compare-section" aria-labelledby="mortgage-compare-title">
      <div className="mortgage-schedule-heading">
        <div><p className="eyebrow">{WORDS.eyebrow}</p><h2 id="mortgage-compare-title">{WORDS.title}</h2></div>
      </div>
      <p className="mortgage-compare-intro">{WORDS.intro}</p>
      <p className="mortgage-compare-export-note">{WORDS.exportNote}</p>
      {methodNote ? <p className="mortgage-compare-method-note">{methodNote}</p> : null}
      <div className="mortgage-compare-scroll">
        <table className="mortgage-compare-table">
          <thead>
            <tr>
              <th scope="col">{WORDS.corner}</th>
              {entries.map(({ type }) => <th scope="col" key={type}>{type}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, cell }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {entries.map((entry) => <td key={entry.type}>{cell(entry)}</td>)}
              </tr>
            ))}
            <tr className="mortgage-compare-total-row">
              <th scope="row">{WORDS.rows.totalPaid}</th>
              {entries.map((entry) => (
                <td key={entry.type} className={entry.lowest ? "is-lowest" : undefined}>
                  <span className="mortgage-compare-value">{moneyText(entry.totalPaid)}</span>
                  {entry.lowest ? <span className="mortgage-compare-lowest">{WORDS.lowest}</span> : null}
                </td>
              ))}
            </tr>
            {rateRows.map(({ label, cell }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {entries.map((entry) => <td key={entry.type}>{cell(entry)}</td>)}
              </tr>
            ))}
            <tr className="mortgage-compare-ownership-row">
              <th scope="row">{WORDS.rows.ownership}</th>
              {entries.map(({ type }) => <td key={type}>{WORDS.ownership[type]}</td>)}
            </tr>
            {costRows.length ? <CostRows entries={entries} costRows={costRows} /> : null}
          </tbody>
        </table>
      </div>
      {costRows.length ? <p className="calculator-assumption mortgage-income-compare-note">{`${INCOME.compare.note} ${INCOME.note}`}</p> : null}
      {anyAbove ? <p className="mortgage-income-warning" role="status">{INCOME.warning}</p> : null}
      <p className="calculator-assumption mortgage-compare-rate-note">{MORTGAGE_RATES_SCREEN.rateNote}</p>
      <PaymentChart entries={entries} />
      <CostChart entries={entries} />
    </section>
  );
}
