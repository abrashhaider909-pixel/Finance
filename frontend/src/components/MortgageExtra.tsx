import { MORTGAGE_EXTRA_SCREEN } from "../lib/glossary";
import type { ExtraMode } from "../lib/homeFinance";

/**
 * "Extra payments" on the Islamic Mortgage page (Phase 144C), Ijara and Diminishing Musharakah
 * only: the extra payments made, the rent they save compared with the same deal without them, and
 * the new term (Reduce term) or the monthly payment after the extra payment (Reduce payment). A
 * note says when an extra payment was cut to the whole remaining share.
 */

const WORDS = MORTGAGE_EXTRA_SCREEN;
const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Money as "1,800.00", never "-0.00", NaN or Infinity. */
const extraMoneyText = (value: number) => (Number.isFinite(value) ? money.format(Math.abs(value) < 0.005 ? 0 : value) : "-");

export type ExtraSummary = {
  mode: ExtraMode;
  /** The extra payments made (after any cut). */
  made: number;
  /** The rent of the same deal without extra payments minus the rent with them. */
  saving: number;
  /** The schedule's length with extra payments. */
  months: number;
  /** The term's months minus the schedule's length. */
  fewer: number;
  /** The regular payment of the month after the first extra payment, or null when there is none. */
  paymentAfter: number | null;
  /** The extra payment cut to the whole remaining share, or null. */
  cut: { month: number; amount: number } | null;
};

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="mortgage-extra-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export default function MortgageExtra({ summary }: { summary: ExtraSummary }) {
  const { mode, made, saving, months, fewer, paymentAfter, cut } = summary;
  return (
    <section className="panel mortgage-extra-section" aria-labelledby="mortgage-extra-title">
      <div className="mortgage-schedule-heading">
        <div><p className="eyebrow">{WORDS.eyebrow}</p><h2 id="mortgage-extra-title">{WORDS.title}</h2></div>
      </div>
      <p className="mortgage-extra-intro">{WORDS.intro}</p>
      <div className="mortgage-extra-cards">
        <Card label={WORDS.made} value={extraMoneyText(made)} />
        <Card label={WORDS.rentSaved} value={extraMoneyText(saving)} />
        {mode === "term" ? <Card label={WORDS.term.label} value={WORDS.term.value(months, fewer)} /> : null}
        {mode === "payment" && paymentAfter !== null ? <Card label={WORDS.paymentAfter} value={extraMoneyText(paymentAfter)} /> : null}
      </div>
      {cut ? <p className="calculator-assumption mortgage-extra-cut">{WORDS.cut(cut.month, extraMoneyText(cut.amount))}</p> : null}
    </section>
  );
}
