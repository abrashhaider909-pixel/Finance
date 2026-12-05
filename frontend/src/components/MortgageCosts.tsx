import { MORTGAGE_COSTS_SCREEN } from "../lib/glossary";
import type { HomeFinanceType, OwnershipCosts } from "../lib/homeFinance";

/**
 * "Total cost of ownership" on the Islamic Mortgage page (Phase 145A), all three finance types:
 * the upfront costs, the Takaful for the months the finance runs, the total cost of ownership and,
 * with an early payoff, the total cost with the payoff. A not-financial-advice note follows.
 * Takaful is "Takaful (as entered)" for Ijara and Diminishing Musharakah.
 */

const WORDS = MORTGAGE_COSTS_SCREEN;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Money as "1,800.00", never "-0.00", NaN or Infinity. */
const costMoneyText = (value: number) => (Number.isFinite(value) ? money.format(Math.abs(value) < 0.005 ? 0 : value) : "-");

type Props = {
  type: HomeFinanceType;
  costs: OwnershipCosts;
  totalCost: number;
  /** The payoff month and the total cost of ownership with the payoff, or null without a payoff. */
  withPayoff: { month: number; total: number } | null;
};

function Card({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="mortgage-costs-card">
      <span>{label}</span>
      <strong>{costMoneyText(value)}</strong>
      <small>{note}</small>
    </div>
  );
}

export default function MortgageCosts({ type, costs, totalCost, withPayoff }: Props) {
  return (
    <section className="panel mortgage-costs-section" aria-labelledby="mortgage-costs-title">
      <div className="mortgage-schedule-heading">
        <div><p className="eyebrow">{WORDS.eyebrow}</p><h2 id="mortgage-costs-title">{WORDS.title}</h2></div>
      </div>
      <p className="mortgage-costs-intro">{WORDS.intro}</p>
      <div className="mortgage-costs-cards">
        <Card label={WORDS.upfront.label} value={costs.upfront} note={WORDS.upfront.note} />
        <Card
          label={WORDS.takafulTotal(type)}
          value={costs.takaful}
          note={WORDS.takafulNote(costMoneyText(costs.yearlyTakaful), costs.takafulMonths)}
        />
        <Card label={WORDS.totalCost.label} value={totalCost} note={WORDS.totalCost.note} />
        {withPayoff ? (
          <Card label={WORDS.totalCostWithPayoff.label} value={withPayoff.total} note={WORDS.totalCostWithPayoff.note(withPayoff.month)} />
        ) : null}
      </div>
      <p className="calculator-assumption mortgage-costs-note">{WORDS.note}</p>
    </section>
  );
}
