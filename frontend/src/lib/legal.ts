/**
 * Settings for the Terms, Privacy and Refund pages (Phase 133).
 *
 * Edit the values here; the three pages and the footer read them from this file.
 * !!! NOT REVIEWED BY A LAWYER !!! These pages are drafts written with an AI. A lawyer must
 * review all three before you sell anything (docs/billing/GO_LIVE_CHECKLIST.md, part 1).
 */
export const LEGAL = {
  businessName: "NoorFinance",
  operator: "an individual developer based in Pakistan",
  contactEmail: "pakistanumair123@gmail.com",
  governingLaw: "the laws of Pakistan",
  /** Shown as "Last updated" on all three pages. Change it whenever you edit a page. */
  lastUpdated: "7 December 2026",
  /** The youngest age allowed to use the service. */
  minimumAge: 18,
  refunds: {
    /** Basic and Pro monthly plans: days after the FIRST payment, once per customer. */
    monthlyFirstPaymentDays: 7,
    /** Lifetime Enterprise plan: days after the payment. */
    lifetimeDays: 14,
  },
} as const;

/** Paths of the three pages. */
export const LEGAL_PATHS = {
  terms: "/terms",
  privacy: "/privacy",
  refunds: "/refunds",
} as const;

/** The short disclaimer, used on the Terms and Privacy pages and in the tests. */
export const LEGAL_DISCLAIMER =
  `${LEGAL.businessName} is a calculation and educational tool. Results are estimates based on the numbers you enter. ` +
  "It does not give investment, financial, tax, legal or religious (Shariah) advice. It does not hold or move any money, " +
  "does not carry out trades, and is not a licensed advisor. Check every result with a qualified professional and a " +
  "qualified scholar before you rely on it.";

/** The one-line version shown in the site footer. */
export const FOOTER_DISCLAIMER =
  "Educational calculation tool. Not investment, financial, tax, legal or Shariah advice.";
