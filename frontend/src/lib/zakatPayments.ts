import { roundMoney } from "./zakat";

/**
 * Zakat payments (Phase 140C): the person's own record of what they have paid, kept with
 * one saved Zakat calculation as inputs.zakatPayments. Nothing here sends or pays money.
 * A payment stores only an id, a date, an amount and a category: never names or free text.
 * The saved results (Zakat payable and the rest) are never changed by a payment.
 */

/** The 8 categories of Zakat recipients. The keys are what is saved. */
export const RECIPIENT_CATEGORIES = {
  poor: "The poor",
  needy: "The needy",
  workers: "Zakat workers",
  hearts: "Those whose hearts are to be reconciled",
  captives: "Freeing captives",
  debtors: "Debtors",
  allah: "In the cause of Allah",
  travellers: "Travellers",
} as const;

export type RecipientCategory = keyof typeof RECIPIENT_CATEGORIES;

export type ZakatPayment = { id: string; date: string; amount: number; category: RecipientCategory };

export const MAX_PAYMENT = 1_000_000_000_000;
export const MAX_PAYMENTS = 200;
const EARLIEST_DATE = "1900-01-01";
const ID_MAX = 100;

function isCategory(value: unknown): value is RecipientCategory {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(RECIPIENT_CATEGORIES, value);
}

/** A real calendar day written as YYYY-MM-DD. */
function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function isSavedPayment(raw: unknown): raw is ZakatPayment {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const { id, date, amount, category } = raw as Record<string, unknown>;
  return typeof id === "string" && id.length > 0 && id.length <= ID_MAX
    && isDay(date) && date >= EARLIEST_DATE
    && typeof amount === "number" && Number.isFinite(amount) && amount > 0 && amount <= MAX_PAYMENT
    && isCategory(category);
}

function rawPayments(inputs: Record<string, unknown> | undefined): unknown[] {
  const list = inputs?.zakatPayments;
  return Array.isArray(list) ? list : [];
}

/** The usable payments saved with a deal, oldest date first. Damaged entries are left out. */
export function savedPayments(inputs: Record<string, unknown> | undefined): ZakatPayment[] {
  return rawPayments(inputs)
    .filter(isSavedPayment)
    .map(({ id, date, amount, category }) => ({ id, date, amount, category }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** True when the saved calculation has a Zakat payable above 0, so payments may be recorded. */
export function hasZakatToPay(results: Record<string, unknown> | undefined): boolean {
  const payable = finite(results?.zakatPayable);
  return payable !== null && payable > 0;
}

/** What is still owed before payments: Zakat after the bank's deduction, else Zakat payable. */
export function zakatDue(results: Record<string, unknown> | undefined): number | null {
  return finite(results?.remainingZakatToPay) ?? finite(results?.zakatPayable);
}

/** Paid so far and what remains (never below 0; null when the deal has no Zakat payable). */
export function paymentTotals(
  inputs: Record<string, unknown> | undefined,
  results: Record<string, unknown> | undefined,
): { paid: number; remaining: number | null } {
  const paid = roundMoney(savedPayments(inputs).reduce((sum, payment) => sum + payment.amount, 0));
  const due = zakatDue(results);
  return { paid, remaining: due === null ? null : roundMoney(Math.max(0, due - paid)) };
}

/** The amount as it will be saved (2 decimals), or null when it is not a number. */
export function paymentAmount(typed: string): number | null {
  if (!typed.trim()) return null;
  const value = Number(typed);
  return Number.isFinite(value) ? roundMoney(value) : null;
}

/** What is wrong with a new payment, or null. today is YYYY-MM-DD in the person's time zone. */
export function paymentError(typed: { amount: string; date: string; category: string }, today: string): string | null {
  const amount = paymentAmount(typed.amount);
  if (amount === null) return "Enter the amount you paid.";
  if (amount <= 0) return "Enter an amount above 0.";
  if (amount > MAX_PAYMENT) return "The amount can be at most 1,000,000,000,000.";
  if (!isDay(typed.date)) return "Enter the date you paid.";
  if (typed.date > today) return "The payment date cannot be in the future.";
  if (typed.date < EARLIEST_DATE) return "Check the year of the payment date.";
  if (!isCategory(typed.category)) return "Choose who received it.";
  return null;
}

/**
 * The deal's latest inputs with one more payment. Every other input, and every saved entry
 * (even one this page cannot read), is kept as it is. A payment id already there is not added twice.
 */
export function withPayment(latest: Record<string, unknown>, payment: ZakatPayment): Record<string, unknown> {
  const list = rawPayments(latest);
  const known = list.some((raw) => isSavedPayment(raw) && raw.id === payment.id);
  const clean: ZakatPayment = { id: payment.id, date: payment.date, amount: payment.amount, category: payment.category };
  return { ...latest, zakatPayments: known ? list : [...list, clean] };
}

/** The deal's latest inputs without the payment with this id. Everything else is kept. */
export function withoutPayment(latest: Record<string, unknown>, id: string): Record<string, unknown> {
  const list = rawPayments(latest).filter((raw) => !(isSavedPayment(raw) && raw.id === id));
  return { ...latest, zakatPayments: list };
}
