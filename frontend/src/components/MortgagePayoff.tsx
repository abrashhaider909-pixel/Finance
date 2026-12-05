import { MORTGAGE_PAYOFF_SCREEN } from "../lib/glossary";
import type { EarlyPayoff, HomeFinanceType } from "../lib/homeFinance";

/**
 * "Early payoff" on the Islamic Mortgage page (Phase 144B). Ijara and Diminishing Musharakah: the
 * payoff amount, the rent saved, what was paid up to the payoff month and the total paid with the
 * payoff. Murabaha: the remaining amount, split into cost and profit portions, and the note that
 * any discount for paying early is at the bank's choice (no saved figure). The schedule and every
 * other section are unchanged.
 */

const WORDS = MORTGAGE_PAYOFF_SCREEN;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Money as "1,800.00", never "-0.00", NaN or Infinity. */
const moneyText = (value: number) => (Number.isFinite(value) ? money.format(Math.abs(value) < 0.005 ? 0 : value) : "-");

type Props = {
  type: HomeFinanceType;
  payoff: EarlyPayoff;
  /** True when nothing is financed (a 100% down payment). */
  nothingFinanced: boolean;
};

function Card({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="mortgage-payoff-card">
      <span>{label}</span>
      <strong>{moneyText(value)}</strong>
      {note ? <small>{note}</small> : null}
    </div>
  );
}

export default function MortgagePayoff({ type, payoff, nothingFinanced }: Props) {
  const { month } = payoff;
  return (
    <section className="panel mortgage-payoff-section" aria-labelledby="mortgage-payoff-title">
      <div className="mortgage-schedule-heading">
        <div><p className="eyebrow">{WORDS.eyebrow}</p><h2 id="mortgage-payoff-title">{WORDS.title}</h2></div>
      </div>
      {payoff.ended ? (
        <p className="mortgage-payoff-intro">{WORDS.ended(payoff.endMonth)}</p>
      ) : (
        <>
          <p className="mortgage-payoff-intro">{WORDS.intro(month)}</p>
          {nothingFinanced ? <p className="mortgage-payoff-nothing">{WORDS.nothingFinanced}</p> : null}
          {type === "Murabaha" ? (
            <>
              <div className="mortgage-payoff-cards">
                <Card label={WORDS.remaining(month)} value={payoff.payoffAmount} />
                <Card label={WORDS.costPortion} value={payoff.costPortion} />
                <Card label={WORDS.profitPortion} value={payoff.profitPortion} />
              </div>
              <p className="calculator-assumption mortgage-payoff-murabaha-note">{WORDS.murabahaNote}</p>
            </>
          ) : (
            <div className="mortgage-payoff-cards">
              <Card label={WORDS.payoffAmount(month)} value={payoff.payoffAmount} />
              <Card label={WORDS.rentSaved} value={payoff.saving ?? 0} />
              <Card label={WORDS.paidTo(month)} value={payoff.paidToMonth} />
              <Card label={WORDS.totalWithPayoff.label} value={payoff.totalWithPayoff} note={WORDS.totalWithPayoff.note} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
