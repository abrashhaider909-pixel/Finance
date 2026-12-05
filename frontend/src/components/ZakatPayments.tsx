import { useEffect, useState, type FormEvent } from "react";
import { readVaultDeals, type VaultDeal } from "../features/phase18/hooks/localVault";
import { gregorianText, localToday } from "../lib/hijri";
import { getVaultDeal, VaultError } from "../lib/vault";
import { ZAKAT } from "../lib/glossary";
import { CURRENCY_SYMBOLS } from "../lib/zakat";
import {
  MAX_PAYMENTS,
  RECIPIENT_CATEGORIES,
  hasZakatToPay,
  paymentAmount,
  paymentError,
  paymentTotals,
  savedPayments,
  withPayment,
  withoutPayment,
  type RecipientCategory,
} from "../lib/zakatPayments";

/**
 * Payments for one saved Zakat calculation (Phase 140C). Only the person's own record:
 * nothing is sent or paid. Each change re-reads the latest copy of the deal, adds or removes
 * one payment by its id, and saves the deal's full inputs back. Results are never sent.
 */

export type UpdateDealInputs = (id: string, changes: { inputs: Record<string, unknown> }) => Promise<void>;

type Props = {
  deal: VaultDeal;
  /** For example "2026": names the panel for screen readers. */
  year: string;
  canEdit: boolean;
  mode: "local" | "cloud";
  updateDeal: UpdateDealInputs;
};

const amountFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "Rs 1,000.00", or "1,000.00" when the deal has no known currency. */
export function moneyText(amount: number, inputs: Record<string, unknown> | undefined): string {
  const currency = inputs?.currency;
  const symbol = typeof currency === "string" && currency in CURRENCY_SYMBOLS
    ? `${CURRENCY_SYMBOLS[currency as keyof typeof CURRENCY_SYMBOLS]} `
    : "";
  return `${symbol}${amountFormat.format(amount)}`;
}

/** A message the person should see as it is. */
class PaymentProblem extends Error {}

/** The latest saved inputs of the deal, read again just before a change. */
async function latestInputs(mode: "local" | "cloud", id: string): Promise<Record<string, unknown>> {
  if (mode === "cloud") return (await getVaultDeal(id)).inputs;
  const found = readVaultDeals().find((deal) => deal.id === id);
  if (!found) throw new PaymentProblem("This saved calculation was not found. It may have been deleted.");
  return found.inputs;
}

function newPaymentId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ZakatPayments({ deal, year, canEdit, mode, updateDeal }: Props) {
  const [inputs, setInputs] = useState<Record<string, unknown>>(deal.inputs ?? {});
  useEffect(() => setInputs(deal.inputs ?? {}), [deal.inputs]);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => localToday());
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const payments = savedPayments(inputs);
  const { paid, remaining } = paymentTotals(inputs, deal.results);
  const payable = hasZakatToPay(deal.results);
  const allowed = canEdit && payable;
  const fields = ZAKAT.fields;

  async function save(change: (latest: Record<string, unknown>) => Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    setStatus("");
    try {
      const next = change(await latestInputs(mode, deal.id));
      await updateDeal(deal.id, { inputs: next });
      setInputs(next);
      return true;
    } catch (cause) {
      setError(cause instanceof PaymentProblem || cause instanceof VaultError
        ? cause.message
        : "The payment could not be saved. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const problem = paymentError({ amount, date, category }, localToday());
    if (problem) {
      setError(problem);
      setStatus("");
      return;
    }
    const payment = { id: newPaymentId(), date, amount: paymentAmount(amount) as number, category: category as RecipientCategory };
    const saved = await save((latest) => {
      if (savedPayments(latest).length >= MAX_PAYMENTS) {
        throw new PaymentProblem(`A saved calculation can hold at most ${MAX_PAYMENTS} payments.`);
      }
      return withPayment(latest, payment);
    });
    if (saved) {
      setAmount("");
      setCategory("");
      setStatus("Payment recorded.");
    }
  }

  async function remove(id: string) {
    const saved = await save((latest) => withoutPayment(latest, id));
    setConfirmId(null);
    if (saved) setStatus("Payment deleted.");
  }

  const formId = `zakat-payment-${deal.id}`;
  return (
    <div className="zakat-payments" role="region" aria-label={`Payments for ${year}`}>
      <p className="zakat-help">
        Record a payment. This is only your own record. It does not send or pay money to anyone.
        {" "}Payments belong to this saved calculation.
      </p>
      <p className="zakat-payments-totals">
        <span>{fields.zakatPaid.label}: <strong>{moneyText(paid, inputs)}</strong></span>
        <span>
          {fields.remainingAfterPayments.label}: <strong>{remaining === null ? "-" : moneyText(remaining, inputs)}</strong>
        </span>
      </p>
      {payments.length > 0 && (
        <ul className="zakat-payments-list">
          {payments.map((payment) => {
            const text = `${moneyText(payment.amount, inputs)} on ${gregorianText(payment.date)}`;
            return (
              <li key={payment.id}>
                <span>{gregorianText(payment.date)}</span>
                <span className="zakat-history-amount">{moneyText(payment.amount, inputs)}</span>
                <span>{RECIPIENT_CATEGORIES[payment.category]}</span>
                {allowed && (confirmId === payment.id ? (
                  <span className="zakat-payments-confirm">
                    Delete this payment?
                    <button type="button" className="button-secondary" disabled={busy} onClick={() => void remove(payment.id)}>
                      Yes, delete
                    </button>
                    <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirmId(null)}>
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={busy}
                    aria-label={`Delete payment of ${text}`}
                    onClick={() => setConfirmId(payment.id)}
                  >
                    Delete
                  </button>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {!payable ? (
        <p className="zakat-help">This saved calculation has no Zakat payable, so payments cannot be added.</p>
      ) : !canEdit ? (
        <p className="zakat-help">You can view these payments but not change them.</p>
      ) : (
        <form className="zakat-payments-form" onSubmit={(event) => void add(event)} noValidate>
          <label htmlFor={`${formId}-amount`}>
            Amount paid
            <input
              id={`${formId}-amount`}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <label htmlFor={`${formId}-date`}>
            Date paid
            <input
              id={`${formId}-date`}
              type="date"
              min="1900-01-01"
              max={localToday()}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label htmlFor={`${formId}-category`}>
            Category
            <select id={`${formId}-category`} value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">Choose a category</option>
              {Object.entries(RECIPIENT_CATEGORIES).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="button-primary" disabled={busy}>Add payment</button>
        </form>
      )}
      {error && <p className="zakat-validation" role="alert">{error}</p>}
      <p className="zakat-payments-status" role="status" aria-live="polite">{status}</p>
    </div>
  );
}
