import { useState } from "react";
import type { VaultDeal } from "../features/phase18/hooks/useVault";
import { ZAKAT } from "../lib/glossary";
import { gregorianText, localToday } from "../lib/hijri";
import { CURRENCY_SYMBOLS } from "../lib/zakat";
import { paymentTotals, savedPayments } from "../lib/zakatPayments";
import ZakatPayments, { moneyText, type UpdateDealInputs } from "./ZakatPayments";

/**
 * "Your Zakat by year" on the Zakat page (Phase 140B). It lists the deals the page already has
 * from the Vault. Phase 140C adds a Payments button on each row: the only change it can make is
 * to add or delete a payment of that saved deal (see ZakatPayments). It never saves a new deal
 * or deletes one.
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

type Props = {
  deals: VaultDeal[];
  loading: boolean;
  error: string | null;
  /** Phase 140C. Without updateDeal there is no Payments button. */
  canEdit?: (deal: VaultDeal) => boolean;
  updateDeal?: UpdateDealInputs;
  mode?: "local" | "cloud";
};

export default function ZakatHistory({ deals, loading, error, canEdit, updateDeal, mode = "local" }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  // Draws the list again after a payment is saved, so the row totals show the saved deal.
  const [, setSaves] = useState(0);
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
            {years.map(({ year, zakat, when, id }) => {
              const deal = deals.find((item) => item.id === id);
              const paid = deal && savedPayments(deal.inputs).length > 0 ? paymentTotals(deal.inputs, deal.results) : null;
              const panelId = `zakat-payments-${id}`;
              return (
                <li key={id}>
                  <strong>{year}</strong>
                  <span>Zakat payable: <span className="zakat-history-amount">{zakat}</span></span>
                  <small>{when}</small>
                  {deal && paid && (
                    <span className="zakat-history-paid">
                      {ZAKAT.fields.zakatPaid.label}: <span className="zakat-history-amount">{moneyText(paid.paid, deal.inputs)}</span>
                      {paid.remaining !== null && (
                        <>
                          {" "}&middot; {ZAKAT.fields.remainingAfterPayments.label}:{" "}
                          <span className="zakat-history-amount">{moneyText(paid.remaining, deal.inputs)}</span>
                        </>
                      )}
                    </span>
                  )}
                  {deal && updateDeal && (
                    // The visible word "Payments" is drawn by CSS (.zakat-payments-toggle::before);
                    // the button's name for screen readers comes from aria-label.
                    <button
                      type="button"
                      className="button-secondary zakat-payments-toggle"
                      aria-label={`Payments for ${year}`}
                      aria-expanded={open === id}
                      aria-controls={panelId}
                      onClick={() => setOpen(open === id ? null : id)}
                    />
                  )}
                  {deal && updateDeal && open === id && (
                    <div id={panelId} className="zakat-payments-wrap">
                      <ZakatPayments
                        deal={deal}
                        year={year}
                        canEdit={canEdit ? canEdit(deal) : false}
                        mode={mode}
                        updateDeal={async (dealId, changes) => {
                          await updateDeal(dealId, changes);
                          setSaves((count) => count + 1);
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="zakat-help">No saved Zakat yet. Use Save to Vault to keep this year's calculation here.</p>
      )}
    </section>
  );
}
