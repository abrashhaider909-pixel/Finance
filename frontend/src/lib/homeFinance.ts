/**
 * Home finance maths (Phase 141A), shared by the Islamic Mortgage page and the Ijara page.
 * Pure functions, no UI code.
 *
 * - Murabaha: flat profit on the financed amount, spread equally over the months.
 * - Ijara and Diminishing Musharakah: each month the customer buys an equal unit of the
 *   bank's share and pays rent on the bank's remaining share (remaining share x rate / 12).
 *
 * The steps match the mortgage page's maths before Phase 141A exactly, so Murabaha and
 * Diminishing Musharakah give the same numbers as before. Before Phase 141A, Ijara charged
 * rent on the original financed amount every month.
 */

import { MORTGAGE_LIVE_SCREEN } from "./glossary";

export type HomeFinanceType = "Murabaha" | "Diminishing Musharakah" | "Ijara";

export type HomeFinanceRow = {
  month: number;
  /** Unit purchase (or cost portion for Murabaha) plus rent (or profit). */
  payment: number;
  /** Unit purchase this month (cost portion for Murabaha). */
  unit: number;
  /** Rent this month (profit portion for Murabaha). */
  rent: number;
  /** The bank's remaining share after this month's payment. */
  balance: number;
};

/** The monthly schedule for an amount financed at an annual rate (percent) over whole years. */
export function homeFinanceSchedule(
  financed: number,
  annualRatePercent: number,
  years: number,
  type: HomeFinanceType,
): HomeFinanceRow[] {
  const months = years * 12;
  const unitPerMonth = financed / months;
  let balance = financed;
  return Array.from({ length: months }, (_, index) => {
    const month = index + 1;
    const rent = type === "Murabaha"
      ? financed * annualRatePercent / 100 * years / months
      : balance * annualRatePercent / 100 / 12;
    const unit = Math.min(unitPerMonth, balance);
    balance = Math.max(0, balance - unit);
    return { month, payment: unit + rent, unit, rent, balance };
  });
}

/** Total rent (or profit) of a schedule. */
export function totalRent(rows: HomeFinanceRow[]): number {
  return rows.reduce((sum, row) => sum + row.rent, 0);
}

// ---------------------------------------------------------------------------
// Phase 142A: rates and ownership (screen only; never saved or exported).
// ---------------------------------------------------------------------------

const IRR_RANGE_CAP = 1e6;

/**
 * The monthly rate at which the payments (one a month, starting a month after) are worth
 * exactly `amount` today. Bisection: the payments' value only falls as the rate rises, so it
 * always converges. Returns 0 when the payments add up to the amount (a 0% rate), and null when
 * there is no answer: nothing financed, no payments, payments worth less than the amount, or a
 * rate above the cap.
 */
export function monthlyIrr(amount: number, payments: number[]): number | null {
  if (!Number.isFinite(amount) || !(amount > 0) || !payments.length || !payments.every(Number.isFinite)) return null;
  const surplus = (rate: number) => {
    let value = 0;
    let discount = 1;
    for (const payment of payments) {
      discount /= 1 + rate;
      value += payment * discount;
    }
    return value - amount;
  };
  const tolerance = 1e-9 * amount;
  const atZero = surplus(0);
  if (atZero <= tolerance) return Math.abs(atZero) <= tolerance ? 0 : null;
  let low = 0;
  let high = 1;
  while (surplus(high) > 0) {
    high *= 2;
    if (high > IRR_RANGE_CAP) return null;
  }
  for (let step = 0; step < 200 && high - low > 1e-15; step += 1) {
    const middle = (low + high) / 2;
    if (surplus(middle) > 0) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

export type RateSummary = {
  /** Monthly IRR x 12, as a fraction (0.05 = 5%). */
  annualMonthly: number;
  /** (1 + monthly IRR)^12 - 1, as a fraction. */
  trueEffective: number;
};

/** The two annual rates for a financed amount and its monthly payments, or null when there is none. */
export function rateSummary(financed: number, payments: number[]): RateSummary | null {
  const monthly = monthlyIrr(financed, payments);
  if (monthly === null) return null;
  const summary = { annualMonthly: monthly * 12, trueEffective: (1 + monthly) ** 12 - 1 };
  return Number.isFinite(summary.annualMonthly) && Number.isFinite(summary.trueEffective) ? summary : null;
}

export type OwnershipPoint = {
  /** 0 is the start (the down payment only). */
  month: number;
  /** What the customer owns, in money. */
  amount: number;
  /** The customer's share of the property, 0 to 100. */
  percent: number;
};

/** The customer's share after each month: the down payment plus every unit bought so far. */
export function ownershipPath(price: number, downAmount: number, units: number[]): OwnershipPoint[] {
  if (!Number.isFinite(price) || !(price > 0) || !Number.isFinite(downAmount)) return [];
  let amount = Math.min(price, Math.max(0, downAmount));
  const points: OwnershipPoint[] = [{ month: 0, amount, percent: amount / price * 100 }];
  units.forEach((unit, index) => {
    amount = Math.min(price, amount + (Number.isFinite(unit) ? unit : 0));
    points.push({ month: index + 1, amount, percent: amount / price * 100 });
  });
  return points;
}

// ---------------------------------------------------------------------------
// Phase 142B: the Compare all view (screen only; never saved or exported).
// ---------------------------------------------------------------------------

/** The order of the Compare all columns. */
export const COMPARE_TYPES: readonly HomeFinanceType[] = ["Murabaha", "Ijara", "Diminishing Musharakah"];

export type CompareEntry = {
  type: HomeFinanceType;
  rows: HomeFinanceRow[];
  /** The first and last monthly payments. */
  first: number;
  last: number;
  /** Total profit (Murabaha) or total rent. */
  totalRent: number;
  /** Down payment + financed amount + total profit or rent, as on the page. */
  totalPaid: number;
  rates: RateSummary | null;
  /** True for every type whose total paid is the lowest (to the cent); ties are all marked. */
  lowest: boolean;
};

/**
 * The same price, down payment, rate and term worked out for each finance type, with the same
 * steps as the page. Returns [] when the inputs are not usable.
 */
export function compareAll(price: number, downPercent: number, annualRatePercent: number, years: number): CompareEntry[] {
  const usable =
    Number.isFinite(price) && price > 0 &&
    Number.isFinite(downPercent) && downPercent >= 0 && downPercent <= 100 &&
    Number.isFinite(annualRatePercent) && annualRatePercent >= 0 &&
    Number.isInteger(years) && years >= 1;
  if (!usable) return [];
  const downAmount = price * downPercent / 100;
  const financed = price * (1 - downPercent / 100);
  const entries = COMPARE_TYPES.map((type) => {
    const rows = homeFinanceSchedule(financed, annualRatePercent, years, type);
    const rent = totalRent(rows);
    return {
      type,
      rows,
      first: rows[0]?.payment ?? 0,
      last: rows.at(-1)?.payment ?? 0,
      totalRent: rent,
      totalPaid: downAmount + financed + rent,
      rates: rows.length ? rateSummary(financed, rows.map((row) => row.payment)) : null,
      lowest: false,
    };
  });
  const finite = entries.map(({ totalPaid }) => totalPaid).filter(Number.isFinite);
  if (!finite.length) return entries;
  const lowestPaid = Math.min(...finite);
  return entries.map((entry) => ({
    ...entry,
    lowest: Number.isFinite(entry.totalPaid) && entry.totalPaid - lowestPaid < 0.005,
  }));
}

// ---------------------------------------------------------------------------
// Phase 143A: input checks and ownership at given months (screen only; never saved or exported).
// ---------------------------------------------------------------------------

export type MortgageInputText = {
  propertyPrice: string;
  downPaymentPercent: string;
  profitRatePercent: string;
  tenureYears: string;
};

/**
 * One message for each broken rule, as the user typed the inputs, in form order; [] when all are
 * usable. The same rules as the page before Phase 143A, except that a blank down payment or a
 * blank profit rate is now an error (it used to count as 0).
 */
export function mortgageInputErrors(text: MortgageInputText): string[] {
  const words = MORTGAGE_LIVE_SCREEN.errors;
  const blank = (value: string) => value.trim() === "";
  const price = Number(text.propertyPrice);
  const down = Number(text.downPaymentPercent);
  const rate = Number(text.profitRatePercent);
  const years = Number(text.tenureYears);
  const errors: string[] = [];
  if (blank(text.propertyPrice) || !Number.isFinite(price) || !(price > 0)) errors.push(words.propertyPrice);
  if (blank(text.downPaymentPercent)) errors.push(words.downPaymentBlank);
  else if (!Number.isFinite(down) || down < 0 || down > 100) errors.push(words.downPaymentRange);
  if (blank(text.profitRatePercent)) errors.push(words.profitRateBlank);
  else if (!Number.isFinite(rate) || rate < 0) errors.push(words.profitRateRange);
  if (blank(text.tenureYears) || !Number.isInteger(years) || years < 1 || years > 40) errors.push(words.tenureYears);
  return errors;
}

export type OwnershipAt = OwnershipPoint & {
  /** True when the month asked for is after the last payment: the customer then owns the end share. */
  termEnded: boolean;
};

/**
 * The ownership path (see ownershipPath) at each month asked for. A month after the end of the
 * term gives the share at the end, marked termEnded. Returns [] when there is no path.
 */
export function ownershipAtMonths(points: OwnershipPoint[], months: number[]): OwnershipAt[] {
  if (!points.length) return [];
  const last = points.length - 1;
  return months
    .filter((month) => Number.isInteger(month) && month >= 0)
    .map((month) => (month <= last
      ? { ...points[month], termEnded: false }
      : { ...points[last], month, termEnded: true }));
}

// ---------------------------------------------------------------------------
// Phase 143B: the Level monthly payment for Ijara and Diminishing Musharakah. Murabaha has no
// payment method. Equal unit purchase (the functions above) stays the default.
// ---------------------------------------------------------------------------

/** "equal": an equal unit purchase each month (the default). "level": the same payment each month. */
export type PaymentMethod = "equal" | "level";

/**
 * The exact (unrounded) level payment: financed x r / (1 - (1 + r)^-n), with r = rate / 12 / 100
 * and n = years x 12; financed / n at a 0% rate. 0 when nothing is financed or the inputs are
 * not usable.
 */
export function levelMonthlyPayment(financed: number, annualRatePercent: number, years: number): number {
  const months = years * 12;
  if (!Number.isFinite(financed) || !(financed > 0) || !Number.isInteger(months) || months < 1 ||
    !Number.isFinite(annualRatePercent) || annualRatePercent < 0) return 0;
  const r = annualRatePercent / 12 / 100;
  return r === 0 ? financed / months : financed * r / (1 - (1 + r) ** -months);
}

/**
 * The Level schedule, worked in whole cents so every row adds up exactly:
 * - the payment is the level payment rounded to the cent;
 * - each month the rent is the bank's remaining share x r, rounded to the cent, and the unit
 *   purchase is the payment minus the rent;
 * - in the last month the customer buys the whole remaining share, so the rounding lands in the
 *   last payment and the final balance is exactly 0.00.
 * The financed amount is taken to the nearest cent. Nothing financed: a row of zeros each month.
 */
export function homeFinanceLevelSchedule(financed: number, annualRatePercent: number, years: number): HomeFinanceRow[] {
  const months = years * 12;
  if (!Number.isInteger(months) || months < 1) return [];
  const r = annualRatePercent / 12 / 100;
  const paymentCents = Math.round(levelMonthlyPayment(financed, annualRatePercent, years) * 100);
  let balanceCents = Number.isFinite(financed) && financed > 0 ? Math.round(financed * 100) : 0;
  return Array.from({ length: months }, (_, index) => {
    const month = index + 1;
    const rentCents = balanceCents > 0 ? Math.round(balanceCents * r) : 0;
    const unitCents = month === months
      ? balanceCents
      : Math.max(0, Math.min(paymentCents - rentCents, balanceCents));
    balanceCents -= unitCents;
    return {
      month,
      payment: (unitCents + rentCents) / 100,
      unit: unitCents / 100,
      rent: rentCents / 100,
      balance: balanceCents / 100,
    };
  });
}

/** The schedule for a type and payment method: Level only for Ijara and Diminishing Musharakah. */
export function homeFinanceScheduleFor(
  financed: number,
  annualRatePercent: number,
  years: number,
  type: HomeFinanceType,
  method: PaymentMethod,
): HomeFinanceRow[] {
  return method === "level" && type !== "Murabaha"
    ? homeFinanceLevelSchedule(financed, annualRatePercent, years)
    : homeFinanceSchedule(financed, annualRatePercent, years, type);
}

/**
 * compareAll with a payment method. "equal" returns compareAll exactly. "level" works out Ijara
 * and Diminishing Musharakah with the Level schedule (Murabaha unchanged) and marks the lowest
 * total paid again. Returns [] when the inputs are not usable.
 */
export function compareAllFor(
  price: number,
  downPercent: number,
  annualRatePercent: number,
  years: number,
  method: PaymentMethod,
): CompareEntry[] {
  const entries = compareAll(price, downPercent, annualRatePercent, years);
  if (method !== "level" || !entries.length) return entries;
  const downAmount = price * downPercent / 100;
  const financed = price * (1 - downPercent / 100);
  const level = entries.map((entry) => {
    if (entry.type === "Murabaha") return entry;
    const rows = homeFinanceLevelSchedule(financed, annualRatePercent, years);
    const rent = totalRent(rows);
    return {
      type: entry.type,
      rows,
      first: rows[0]?.payment ?? 0,
      last: rows.at(-1)?.payment ?? 0,
      totalRent: rent,
      totalPaid: downAmount + financed + rent,
      rates: rows.length ? rateSummary(financed, rows.map((row) => row.payment)) : null,
      lowest: false,
    };
  });
  const finite = level.map(({ totalPaid }) => totalPaid).filter(Number.isFinite);
  if (!finite.length) return level.map((entry) => ({ ...entry, lowest: false }));
  const lowestPaid = Math.min(...finite);
  return level.map((entry) => ({
    ...entry,
    lowest: Number.isFinite(entry.totalPaid) && entry.totalPaid - lowestPaid < 0.005,
  }));
}
