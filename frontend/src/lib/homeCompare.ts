/**
 * GROUP-3 Stage 1: an Islamic home finance option and a conventional loan, side by side. Numbers
 * only; neither side is called better. Pure functions, no UI code.
 *
 * - Islamic side: the existing home finance maths, used as it is (homeFinance.ts is not changed).
 * - Conventional side: a fixed-rate repayment loan worked in whole cents (its own function here):
 *   the payment is the usual level payment rounded to the cent, interest each month is the
 *   remaining balance x rate / 12 rounded to the cent, and the last payment clears the balance, so
 *   the final balance is exactly 0.00.
 * At the same rate the Level method and the conventional loan give the same payments: the
 * difference between them is the contract, not this arithmetic (the page says so).
 */

import { homeFinanceScheduleFor, type HomeFinanceType, type PaymentMethod } from "./homeFinance";

export const ISLAMIC_TYPES: readonly HomeFinanceType[] = ["Diminishing Musharakah", "Ijara", "Murabaha"];
export const PRICE_MAX = 1e12;
export const RATE_MAX = 100;
export const YEARS_MAX = 40;

export type CompareText = {
  propertyPrice: string;
  downPaymentPercent: string;
  tenureYears: string;
  islamicType: HomeFinanceType;
  paymentMethod: PaymentMethod;
  islamicRatePercent: string;
  conventionalRatePercent: string;
};

/** One side of the table, money in whole cents. */
export type CompareSide = {
  financed: number;
  firstPayment: number;
  highestPayment: number;
  lastPayment: number;
  totalCost: number;
  totalPaid: number;
};

export type Comparison = { islamic: CompareSide; conventional: CompareSide; differenceInTotalPaid: number };

export const HOME_COMPARE_TEXT = {
  title: "Islamic and conventional home finance, side by side",
  card: "Compare an Islamic home finance option with a conventional loan: monthly payments and total cost over the term.",
  mainNote: "This page shows numbers only. An Islamic home finance contract and a conventional loan are different kinds of contract, even when the payments look alike.",
  sameRateNote: "With the same rate and the Level monthly payment, the monthly payments can be the same. The difference is in how the contract works, not in this arithmetic.",
  murabahaNote: "Murabaha profit is fixed when the sale is agreed and spread over the term, so its payments are not worked out the same way as a loan's.",
  ratesNote: "The Pakistan rates below are for reference. Finance is usually priced from KIBOR plus a margin set by the provider.",
  advice:
    "For education only. Not Shariah, financial or legal advice. Have any contract reviewed by a qualified Shariah scholar and check all terms with the provider.",
  fields: {
    propertyPrice: "Home price",
    downPaymentPercent: "Down payment (%)",
    tenureYears: "Term (years)",
    islamicType: "Islamic option",
    paymentMethod: "Payment method",
    islamicRatePercent: "Profit or rent rate (% a year)",
    conventionalRatePercent: "Conventional interest rate (% a year)",
  },
  methods: { equal: "Equal unit purchase", level: "Level monthly payment" } as Record<PaymentMethod, string>,
  columns: { row: "", islamic: (type: string) => `Islamic option (${type})`, conventional: "Conventional loan" },
  rows: {
    financed: "Amount financed",
    firstPayment: "First monthly payment",
    highestPayment: "Highest monthly payment",
    lastPayment: "Last monthly payment",
    totalCost: "Total cost of finance (profit, rent or interest)",
    totalPaid: "Total paid (including down payment)",
  },
  difference: (amount: string) => `Difference in total paid: ${amount}`,
  compare: "Compare",
  freeNote: "Calculate once to use your free calculation.",
  errors: {
    price: "Enter a home price above 0.",
    down: "Enter a down payment from 0 to less than 100%.",
    years: `Enter a term of 1 to ${YEARS_MAX} whole years.`,
    islamicRate: `Enter a profit or rent rate from 0 to ${RATE_MAX}%.`,
    conventionalRate: `Enter a conventional interest rate from 0 to ${RATE_MAX}%.`,
  },
} as const;

/** Whole cents. */
export function cents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** One message per broken rule, in form order; [] when usable. */
export function compareErrors(text: CompareText): string[] {
  const E = HOME_COMPARE_TEXT.errors;
  const blank = (value: string) => value.trim() === "";
  const num = (value: string) => (blank(value) ? Number.NaN : Number(value));
  const errors: string[] = [];
  const price = num(text.propertyPrice);
  const down = num(text.downPaymentPercent);
  const years = num(text.tenureYears);
  const islamic = num(text.islamicRatePercent);
  const conventional = num(text.conventionalRatePercent);
  if (!Number.isFinite(price) || !(price > 0) || price > PRICE_MAX) errors.push(E.price);
  if (!Number.isFinite(down) || down < 0 || down >= 100) errors.push(E.down);
  if (!Number.isInteger(years) || years < 1 || years > YEARS_MAX) errors.push(E.years);
  if (!Number.isFinite(islamic) || islamic < 0 || islamic > RATE_MAX) errors.push(E.islamicRate);
  if (!Number.isFinite(conventional) || conventional < 0 || conventional > RATE_MAX) errors.push(E.conventionalRate);
  return errors;
}

export type LoanRow = { month: number; payment: number; interest: number; principal: number; balance: number };

/** A fixed-rate repayment loan, month by month, in whole cents (see the file comment). */
export function conventionalSchedule(financed: number, annualRatePercent: number, years: number): LoanRow[] {
  const months = years * 12;
  if (!Number.isInteger(months) || months < 1 || !Number.isFinite(financed) || !(financed > 0)) return [];
  const r = annualRatePercent / 100 / 12;
  const level = r === 0 ? financed / months : (financed * r) / (1 - (1 + r) ** -months);
  const paymentCents = Math.round(level * 100);
  let balanceCents = Math.round(financed * 100);
  const rows: LoanRow[] = [];
  for (let month = 1; month <= months; month += 1) {
    const interestCents = balanceCents > 0 ? Math.round(balanceCents * r) : 0;
    const principalCents = month === months ? balanceCents : Math.max(0, Math.min(paymentCents - interestCents, balanceCents));
    balanceCents -= principalCents;
    rows.push({ month, payment: (principalCents + interestCents) / 100, interest: interestCents / 100, principal: principalCents / 100, balance: balanceCents / 100 });
  }
  return rows;
}

function side(financed: number, down: number, payments: number[], cost: number): CompareSide {
  const total = payments.reduce((sum, value) => sum + value, 0);
  return {
    financed: cents(financed),
    firstPayment: cents(payments[0] ?? 0),
    highestPayment: cents(payments.length ? Math.max(...payments) : 0),
    lastPayment: cents(payments.at(-1) ?? 0),
    totalCost: cents(cost),
    totalPaid: cents(total + down),
  };
}

/** Both sides for usable text (call compareErrors first). */
export function compareHomeFinance(text: CompareText): Comparison {
  const price = Number(text.propertyPrice);
  const down = cents((price * Number(text.downPaymentPercent)) / 100);
  const financed = price - down;
  const years = Number(text.tenureYears);
  const method: PaymentMethod = text.islamicType === "Murabaha" ? "equal" : text.paymentMethod;
  const islamicRows = homeFinanceScheduleFor(financed, Number(text.islamicRatePercent), years, text.islamicType, method);
  const islamic = side(financed, down, islamicRows.map((row) => row.payment), islamicRows.reduce((sum, row) => sum + row.rent, 0));
  const loanRows = conventionalSchedule(financed, Number(text.conventionalRatePercent), years);
  const conventional = side(financed, down, loanRows.map((row) => row.payment), loanRows.reduce((sum, row) => sum + row.interest, 0));
  return { islamic, conventional, differenceInTotalPaid: cents(conventional.totalPaid - islamic.totalPaid) };
}
