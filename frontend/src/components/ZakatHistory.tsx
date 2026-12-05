import type { VaultDeal } from "../features/phase18/hooks/useVault";
import { gregorianText, localToday } from "../lib/hijri";
import { CURRENCY_SYMBOLS } from "../lib/zakat";

/**
 * "Your Zakat by year" on the Zakat page (Phase 140B). Read-only: it lists the deals the page
 * already has from the Vault and never saves, changes or deletes one.
 */

export type ZakatYear = {
  year: string;
  /** Text, for example "Rs 2,690.00", "2,690.00" (no currency saved) or "-". */
  zakat: string;
  /** For example "Due 18 Feb 2026" or "Saved 15 Jan 2026". */
  when: string;
  id: string;
};

const amountFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The day a deal counts for: its Hawl due date, else the day it was saved (in the user's time zone). */
function dealDay(deal: VaultDeal): { day: string; due: boolean } | null {
  const due = deal.inputs?.hawlDueDate;
  if (typeof due === "string" && /^\d{4}-\d\d-\d\d$/.test(due) && !Number.isNaN(Date.parse(due))) return { day: due, due: true };
  const saved = new Date(deal.created_at);
  return Number.isNaN(saved.getTime()) ? null : { day: localToday(saved), due: false };
}

/** The newest saved Zakat deal of each year, newest year first. */
export function zakatYears(deals: VaultDeal[]): ZakatYear[] {
  const newest = new Map<string, { deal: VaultDeal; day: string; due: boolean; savedAt: number }>();
  for (const deal of deals) {
    if (deal.calculator_type !== "Zakat") continue;
    const found = dealDay(deal);
    if (!found) continue;
    const year = found.day.slice(0, 4);
    const savedAt = Date.parse(deal.created_at) || 0;
    const current = newest.get(year);
    if (!current || savedAt > current.savedAt) newest.set(year, { deal, ...found, savedAt });
  }
  return [...newest.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([year, { deal, day, due }]) => {
      const amount = deal.results?.zakatPayable;
      const currency = deal.inputs?.currency;
      const symbol = typeof currency === "string" && currency in CURRENCY_SYMBOLS
        ? `${CURRENCY_SYMBOLS[currency as keyof typeof CURRENCY_SYMBOLS]} `
        : "";
      return {
        year,
        zakat: typeof amount === "number" && Number.isFinite(amount) ? `${symbol}${amountFormat.format(amount)}` : "-",
        when: `${due ? "Due" : "Saved"} ${gregorianText(day)}`,
        id: deal.id,
      };
    });
}

type Props = { deals: VaultDeal[]; loading: boolean; error: string | null };

export default function ZakatHistory({ deals, loading, error }: Props) {
  // While loading, or if the Vault cannot be read, show nothing: the calculator works without it.
  if (loading || error) return null;
  const years = zakatYears(deals);
  return (
    <section className="panel zakat-history" aria-labelledby="zakat-history-title">
      <h2 id="zakat-history-title">Your Zakat by year</h2>
      {years.length ? (
        <>
          <p className="zakat-help">The newest saved Zakat for each year, from your Vault. The Hawl due date decides the year.</p>
          <ul>
            {years.map(({ year, zakat, when, id }) => (
              <li key={id}>
                <strong>{year}</strong>
                <span>Zakat payable: <span className="zakat-history-amount">{zakat}</span></span>
                <small>{when}</small>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="zakat-help">No saved Zakat yet. Use Save to Vault to keep this year's calculation here.</p>
      )}
    </section>
  );
}
