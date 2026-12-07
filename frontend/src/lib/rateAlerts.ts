/**
 * RATES-ALERTS: "what changed" in the hand-typed Pakistan rates since this browser last looked.
 *
 * - Remembered in this browser only, under "noorfinance-rates-seen-v1" (every call wrapped).
 * - A change is a difference of 0.01 or more. KIBOR lists bid and offer changes; the offer decides
 *   the row's up / down against its optional `previous` value in pkRatesData.ts.
 * - Nothing is fetched, sent, saved with a deal or exported.
 */

import { gregorianText } from "./hijri";
import { RATE_ALERTS_ON } from "./rateAlertsSwitch";
import { isRealDate, isUsablePercent, kiborRateState, policyRateState } from "./pkRates";
import type { KiborMonths, PkRatesData } from "./pkRatesData";

export const RATES_SEEN_KEY = "noorfinance-rates-seen-v1";

export type SeenSnapshot = {
  version: 1;
  policy: { percent: number | null; asOf: string | null };
  kibor: Array<{ months: KiborMonths; bid: number | null; offer: number | null; asOf: string | null }>;
};

export type Direction = "up" | "down" | "unchanged";

export type RateChange = { label: string; old: number; now: number; difference: number; direction: "up" | "down"; asOf: string | null };

export type ChangeReport = { changes: RateChange[]; dateOnly: boolean; latestAsOf: string | null };

const number = (value: unknown) => (isUsablePercent(value) ? value : null);
const date = (value: unknown) => (isRealDate(value) ? value : null);

/**
 * The difference in whole hundredths, or 0 when it is less than 0.01 (the allowance of 1e-9 only
 * absorbs floating-point error, so 2.22 -> 2.23 counts and 3.33 -> 3.3249 does not).
 */
function hundredths(old: number, now: number): number {
  const difference = now - old;
  if (Math.abs(difference) + 1e-9 < 0.01) return 0;
  return Math.sign(difference) * Math.max(1, Math.round(Math.abs(difference) * 100));
}

export const RATE_ALERTS_TEXT = {
  heading: "Pakistan rates: what changed",
  firstVisit: "These are the latest rates in NoorFinance. When they are updated, the changes will show here.",
  sinceLastLook: "Since you last looked:",
  noChange: (asOf: string) => `No change since you last looked. Latest rates as of ${gregorianText(asOf)}.`,
  noChangeNoDate: "No change since you last looked.",
  dateOnly: (asOf: string) => `No change. Rates confirmed as of ${gregorianText(asOf)}.`,
  policyLabel: "Policy rate",
  kiborLabel: (months: KiborMonths, side: "offer" | "bid") => `KIBOR ${months} months ${side}`,
  kiborRowLabel: (months: KiborMonths) => `KIBOR ${months} months offer`,
  changeLine: (change: RateChange) =>
    `${change.label}: ${change.old.toFixed(2)}% → ${change.now.toFixed(2)}% a year (${change.direction} ${Math.abs(change.difference).toFixed(2)})${change.asOf ? `, as of ${gregorianText(change.asOf)}` : ""}`,
  latestLine: (label: string, value: number, direction: Direction | null) => `${label}: ${value.toFixed(2)}% a year${direction ? ` (${RATE_ALERTS_TEXT.directions[direction]})` : ""}`,
  directions: { up: "Up", down: "Down", unchanged: "Unchanged" } as Record<Direction, string>,
  old: "Some of these rates may be out of date. NoorFinance updates them by hand.",
  floatingDeals: (count: number, low: number, high: number, todayLow: number, todayHigh: number) =>
    `Your ${count} saved floating-rent ${count === 1 ? "deal" : "deals"} started with KIBOR ${low === high ? `of ${low.toFixed(2)}%` : `from ${low.toFixed(2)}% to ${high.toFixed(2)}%`} a year. Today's KIBOR offer rates are ${todayLow === todayHigh ? `${todayLow.toFixed(2)}%` : `${todayLow.toFixed(2)}% to ${todayHigh.toFixed(2)}%`} a year.`,
  gotIt: "Got it",
  marked: "Marked as seen.",
  source: "Rates are typed in by hand from the State Bank of Pakistan's published sheets. They are not live.",
  storage: "What you have seen is remembered in this browser only.",
  advice: "For information only. Not financial advice.",
} as const;

// ---------------------------------------------------------------------------
// Snapshot (what this browser has seen)
// ---------------------------------------------------------------------------

export function snapshotOf(data: PkRatesData): SeenSnapshot {
  return {
    version: 1,
    policy: { percent: number(data.policyRate.percent), asOf: date(data.policyRate.asOf) },
    kibor: data.kibor.map((row) => ({ months: row.months, bid: number(row.bid), offer: number(row.offer), asOf: date(row.asOf) })),
  };
}

/** The stored snapshot, or null when missing, damaged or blocked. */
export function readSeen(): SeenSnapshot | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(RATES_SEEN_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<SeenSnapshot>;
    if (!value || value.version !== 1 || typeof value.policy !== "object" || value.policy === null || !Array.isArray(value.kibor)) return null;
    return {
      version: 1,
      policy: { percent: number(value.policy.percent), asOf: date(value.policy.asOf) },
      kibor: value.kibor
        .filter((row) => row && (row.months === 3 || row.months === 6 || row.months === 12))
        .map((row) => ({ months: row.months, bid: number(row.bid), offer: number(row.offer), asOf: date(row.asOf) })),
    };
  } catch {
    return null;
  }
}

/** Save what has been seen. false when storage is blocked or full. */
export function writeSeen(snapshot: SeenSnapshot): boolean {
  try {
    window.localStorage.setItem(RATES_SEEN_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

/** Save the starting point only when nothing is stored yet (and the switch is on). Returns true when it wrote. */
export function saveStartingPoint(data: PkRatesData): boolean {
  if (!RATE_ALERTS_ON) return false;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(RATES_SEEN_KEY);
  } catch {
    return false;
  }
  if (raw !== null) return false;
  return writeSeen(snapshotOf(data));
}

// ---------------------------------------------------------------------------
// Changes and directions
// ---------------------------------------------------------------------------

function latest(...dates: Array<string | null>): string | null {
  return dates.filter((value): value is string => value !== null).sort().at(-1) ?? null;
}

/** What differs between what was seen and the data now. */
export function changesSince(seen: SeenSnapshot, data: PkRatesData): ChangeReport {
  const now = snapshotOf(data);
  const changes: RateChange[] = [];
  let newerDate = false;
  const compare = (label: string, old: number | null, value: number | null, asOf: string | null) => {
    if (old === null || value === null) return;
    const steps = hundredths(old, value);
    if (steps === 0) return;
    changes.push({ label, old, now: value, difference: steps / 100, direction: steps > 0 ? "up" : "down", asOf });
  };
  compare(RATE_ALERTS_TEXT.policyLabel, seen.policy.percent, now.policy.percent, now.policy.asOf);
  if (now.policy.asOf && (!seen.policy.asOf || now.policy.asOf > seen.policy.asOf)) newerDate = true;
  for (const row of now.kibor) {
    const before = seen.kibor.find((item) => item.months === row.months);
    if (!before) continue;
    compare(RATE_ALERTS_TEXT.kiborLabel(row.months, "offer"), before.offer, row.offer, row.asOf);
    compare(RATE_ALERTS_TEXT.kiborLabel(row.months, "bid"), before.bid, row.bid, row.asOf);
    if (row.asOf && (!before.asOf || row.asOf > before.asOf)) newerDate = true;
  }
  return {
    changes,
    dateOnly: changes.length === 0 && newerDate,
    latestAsOf: latest(now.policy.asOf, ...now.kibor.map((row) => row.asOf)),
  };
}

function direction(previous: number | null | undefined, value: number | null): Direction | null {
  const before = number(previous);
  const now = number(value);
  if (before === null || now === null) return null;
  const steps = hundredths(before, now);
  return steps > 0 ? "up" : steps < 0 ? "down" : "unchanged";
}

/** Each row's latest value and its direction against `previous` (null when unknown). Rows with no value are left out. */
export function latestRows(data: PkRatesData): Array<{ label: string; value: number; direction: Direction | null }> {
  const rows: Array<{ label: string; value: number; direction: Direction | null }> = [];
  const policy = number(data.policyRate.percent);
  if (policy !== null) rows.push({ label: RATE_ALERTS_TEXT.policyLabel, value: policy, direction: direction(data.policyRate.previous?.percent, policy) });
  for (const row of data.kibor) {
    const offer = number(row.offer);
    if (offer !== null) rows.push({ label: RATE_ALERTS_TEXT.kiborRowLabel(row.months), value: offer, direction: direction(row.previous?.offer, offer) });
  }
  return rows;
}

/** True when any row with a value is past its old-rate limit (the same rules as the rates card). */
export function anyOld(data: PkRatesData, today: string): boolean {
  const policy = policyRateState(data.policyRate.percent, data.policyRate.asOf, today, data.staleAfterDays.policy) === "old";
  return policy || data.kibor.some((row) => kiborRateState(row.bid, row.offer, row.asOf, today, data.staleAfterDays.kibor) === "old");
}

// ---------------------------------------------------------------------------
// Saved floating-rent deals (read from what the deals already store; nothing is changed)
// ---------------------------------------------------------------------------

export type DealLike = { calculator_type: string; inputs: Record<string, unknown> | null | undefined };

/** The starting KIBOR of one saved deal, or null when it is not a floating-rent deal or the value is broken. */
export function startingKiborOf(deal: DealLike): number | null {
  const inputs = deal.inputs ?? {};
  if (deal.calculator_type === "Islamic Mortgage" && inputs.rentBasis === "floating" && Array.isArray(inputs.kiborByYear)) {
    return number(inputs.kiborByYear[0]);
  }
  if (deal.calculator_type === "Floating Rent Risk") return number(inputs.startingKiborPercent);
  return null;
}

/** The saved floating-rent deals line, or null when there are no such deals or no usable KIBOR offer today. */
export function floatingDealsLine(deals: readonly DealLike[], data: PkRatesData): string | null {
  const starts = deals.map(startingKiborOf).filter((value): value is number => value !== null);
  const offers = data.kibor.map((row) => number(row.offer)).filter((value): value is number => value !== null);
  if (!starts.length || !offers.length) return null;
  return RATE_ALERTS_TEXT.floatingDeals(starts.length, Math.min(...starts), Math.max(...starts), Math.min(...offers), Math.max(...offers));
}
