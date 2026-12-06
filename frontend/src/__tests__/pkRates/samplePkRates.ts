import type { PkRatesData } from "../../lib/pkRatesData";

/**
 * PK-1: SAMPLE VALUES FOR TESTS ONLY - NOT REAL RATES. They never appear in the app.
 * Every test that checks a shown or filled number uses these, never the shipped pkRatesData.ts
 * (which is updated by hand every few weeks).
 */
export const SAMPLE_SOURCE = "SAMPLE SOURCE - TEST ONLY";

export const SAMPLE_PK_RATES: PkRatesData = {
  showCard: true,
  staleAfterDays: { policy: 90, kibor: 14 },
  policyRate: { percent: 1.11, asOf: "2026-01-01", source: SAMPLE_SOURCE },
  kibor: [
    { months: 3, bid: 2.0, offer: 2.22, asOf: "2026-01-10", source: SAMPLE_SOURCE },
    { months: 6, bid: 3.0, offer: 3.33, asOf: "2026-01-10", source: SAMPLE_SOURCE },
    { months: 12, bid: 4.0, offer: 4.44, asOf: "2026-01-10", source: SAMPLE_SOURCE },
  ],
};

/** The same sample with every rate not set. */
export const SAMPLE_NONE_SET: PkRatesData = {
  ...SAMPLE_PK_RATES,
  policyRate: { percent: null, asOf: null, source: null },
  kibor: SAMPLE_PK_RATES.kibor.map((row) => ({ ...row, bid: null, offer: null, asOf: null, source: null })),
};

/** Words that must never be in the card: a named standard or broken values. */
export const NO_STANDARD = /AAOIFI|IFSB|IFRS|\bstandard\b/i;
