/**
 * PK-1: pure helpers and the wording for the "Pakistan rates (for reference)" card.
 * The numbers live in pkRatesData.ts. Nothing here is fetched, saved with a deal or exported.
 */

import { gregorianText } from "./hijri";
import type { KiborMonths } from "./pkRatesData";

/**
 * - "ok": a usable number and a real date, not too old.
 * - "old": as "ok", but older than the row's staleAfterDays (shows a warning; the button stays).
 * - "unset": no usable number (null, not finite, below 0 or above 100).
 * - "badDate": the date is missing, not a real "YYYY-MM-DD" date, or after today.
 * - "badNumbers": KIBOR bid above offer.
 */
export type PkRateState = "ok" | "old" | "unset" | "badDate" | "badNumbers";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A percent the card can show: a finite number from 0 to 100. */
export function isUsablePercent(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

/** True for a real calendar date written "YYYY-MM-DD". */
export function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Whole days from asOf to today (both "YYYY-MM-DD"), in UTC. */
export function rateAgeDays(asOf: string, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / DAY_MS);
}

/** The state of the date part of a row. */
function dateState(asOf: string | null, today: string, staleAfterDays: number): PkRateState {
  if (!isRealDate(asOf) || !isRealDate(today)) return "badDate";
  const age = rateAgeDays(asOf, today);
  if (age < 0) return "badDate";
  return age > staleAfterDays ? "old" : "ok";
}

/** The policy rate row. */
export function policyRateState(percent: number | null, asOf: string | null, today: string, staleAfterDays: number): PkRateState {
  if (!isUsablePercent(percent)) return "unset";
  return dateState(asOf, today, staleAfterDays);
}

/** A KIBOR row: the offer must be usable; a usable bid must not be above the offer. */
export function kiborRateState(
  bid: number | null,
  offer: number | null,
  asOf: string | null,
  today: string,
  staleAfterDays: number,
): PkRateState {
  if (!isUsablePercent(offer)) return "unset";
  if (bid !== null && (!isUsablePercent(bid) || bid > offer)) return "badNumbers";
  return dateState(asOf, today, staleAfterDays);
}

/** For example 12 -> "12.00%". */
export function formatPercent(value: number): string {
  return `${value.toFixed(2)}%`;
}

/** The text put into a field by "Use this rate": the number as stored, never rounded. */
export function fillValue(value: number): string {
  return String(value);
}

/** Every visible word of the card, in plain English. */
export const PK_RATES_TEXT = {
  heading: "Pakistan rates (for reference)",
  intro:
    "These rates are typed into NoorFinance by hand. They are not live and may be out of date. Check the current rate with your bank before you rely on it.",
  policyLabel: "Policy rate",
  kiborLabel: (months: KiborMonths) => `KIBOR ${months} months`,
  value: (value: number) => `${formatPercent(value)} a year`,
  offer: (value: number) => `Offer: ${formatPercent(value)} a year`,
  bid: (value: number) => `Bid: ${formatPercent(value)} a year`,
  bidNotSet: "Bid: not set yet",
  asOf: (date: string) => `As of ${gregorianText(date)}`,
  source: (source: string) => `Source: ${source}`,
  notSet: "Not set yet",
  noneSet: "No rates have been added yet.",
  badDate: "The date for this rate is not valid, so it cannot be used.",
  badNumbers: "The bid for this rate is above the offer, so it cannot be used.",
  old: (days: number) => `This rate is more than ${days} days old. Look for a newer rate before you use it.`,
  policyNote: "Shown for reference only. It does not fill any field.",
  use: "Use this rate",
  advice: "For information only. Not financial advice.",
  mortgageHint:
    "Use this rate copies the KIBOR offer rate into Starting KIBOR (%). You can still change it. Your bank's margin is not added.",
  riskLabHint:
    "Use this rate copies the KIBOR offer rate into Starting KIBOR (% a year). Long-run KIBOR follows it until you change it. Your bank's margin is not added.",
  riskLabSampleNote: "The starting values on this tab are examples, not today's rates.",
} as const;
