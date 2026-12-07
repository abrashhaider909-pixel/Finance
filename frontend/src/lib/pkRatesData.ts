/**
 * PK-1: Pakistan rates shown on the "Pakistan rates (for reference)" card.
 *
 * THIS IS THE ONLY FILE TO EDIT BY HAND when the rates change. Step by step: docs/pk-rates/PHASE_PK1.md.
 *
 * - Every percent is "% a year", typed exactly as published (do not round). null = not set yet.
 * - asOf is the date the rate applies to, as "YYYY-MM-DD".
 * - source is short plain text shown under the rate.
 * - showCard: false hides the card everywhere (kill switch). Nothing else changes.
 * - Nothing here is ever saved with a deal or put in an export.
 */

export type PolicyRateData = {
  percent: number | null;
  asOf: string | null;
  source: string | null;
  /** RATES-ALERTS (optional): the value before this one, for up / down / unchanged. Leave out when unknown. */
  previous?: { percent: number | null; asOf: string | null };
};

export type KiborMonths = 3 | 6 | 12;

export type KiborRateData = {
  months: KiborMonths;
  bid: number | null;
  offer: number | null;
  asOf: string | null;
  source: string | null;
  /** RATES-ALERTS (optional): the values before these ones; the offer decides up / down. Leave out when unknown. */
  previous?: { bid: number | null; offer: number | null; asOf: string | null };
};

export type PkRatesData = {
  showCard: boolean;
  /** A rate older than this many days shows the old-rate warning (it still keeps its button). */
  staleAfterDays: { policy: number; kibor: number };
  policyRate: PolicyRateData;
  kibor: readonly KiborRateData[];
};

export const PK_RATES_DATA: PkRatesData = {
  showCard: true,
  staleAfterDays: { policy: 90, kibor: 14 },
  policyRate: {
    percent: 12.00,
    asOf: "2026-10-27",
    source: "SBP Structure of Interest Rates (published 1 Dec 2026)",
  },
  kibor: [
    { months: 3, bid: 12.04, offer: 12.29, asOf: "2026-12-04", source: "SBP KIBOR sheet, 4 Dec 2026" },
    { months: 6, bid: 12.26, offer: 12.51, asOf: "2026-12-04", source: "SBP KIBOR sheet, 4 Dec 2026" },
    { months: 12, bid: 12.36, offer: 12.86, asOf: "2026-12-04", source: "SBP KIBOR sheet, 4 Dec 2026" },
  ],
};
