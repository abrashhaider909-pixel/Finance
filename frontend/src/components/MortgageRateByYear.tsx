import { MORTGAGE_FLOATING_SCREEN } from "../lib/glossary";
import type { RentRateRow } from "../lib/homeFinance";

/**
 * "Rent rate by year" for floating rent (Phase 144A), on the Islamic Mortgage page. Screen only;
 * the PDF of a floating deal has the same table (built in islamicMortgageReport).
 */

const WORDS = MORTGAGE_FLOATING_SCREEN.table;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentText = (value: number) => (Number.isFinite(value) ? `${money.format(Math.abs(value) < 0.005 ? 0 : value)}%` : "-");

type Props = { rows: RentRateRow[] };

export default function MortgageRateByYear({ rows }: Props) {
  if (!rows.length) return null;
  return (
    <section className="panel mortgage-floating-section" aria-labelledby="mortgage-floating-title">
      <div className="mortgage-schedule-heading">
        <div><p className="eyebrow">{WORDS.eyebrow}</p><h2 id="mortgage-floating-title">{WORDS.title}</h2></div>
      </div>
      <div className="mortgage-floating-scroll">
        <table className="mortgage-floating-table">
          <thead>
            <tr>
              <th>{WORDS.columns.year}</th>
              <th>{WORDS.columns.kibor}</th>
              <th>{WORDS.columns.margin}</th>
              <th>{WORDS.columns.rate}</th>
              <th>{WORDS.columns.payment}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.year}>
                <td>{row.year}</td>
                <td>{percentText(row.kibor)}</td>
                <td>{percentText(row.margin)}</td>
                <td>
                  {percentText(row.rate)}
                  {row.limit ? <span className="mortgage-floating-limit"> ({WORDS[row.limit]})</span> : null}
                </td>
                <td>{row.firstPayment === null ? "-" : money.format(row.firstPayment)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
