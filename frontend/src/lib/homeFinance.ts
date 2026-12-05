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

import { MORTGAGE_COSTS_SCREEN, MORTGAGE_EXTRA_SCREEN, MORTGAGE_INCOME_SCREEN, MORTGAGE_FLOATING_SCREEN, MORTGAGE_LIVE_SCREEN, MORTGAGE_PAYOFF_SCREEN } from "./glossary";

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

// ---------------------------------------------------------------------------
// Phase 144A: floating rent (KIBOR + margin) for Ijara and Diminishing Musharakah. Murabaha has a
// fixed price, so it never floats. Every KIBOR value is typed by the user; nothing is fetched.
// The functions above are unchanged; with the same rate every year these give exactly their
// numbers.
// ---------------------------------------------------------------------------

/** "fixed": one profit rate (the default). "floating": KIBOR + margin, a rate for each year. */
export type RentBasis = "fixed" | "floating";

/**
 * The rate used each year (percent): KIBOR + margin, rounded to 8 decimals (so 2.1 + 2.9 is
 * exactly 5), then held at or under the cap and at or above the floor (each optional).
 */
export function yearlyRentRates(kibor: number[], margin: number, cap?: number | null, floor?: number | null): number[] {
  return kibor.map((value) => {
    let rate = Math.round((value + margin) * 1e8) / 1e8;
    if (cap !== null && cap !== undefined && Number.isFinite(cap)) rate = Math.min(rate, cap);
    if (floor !== null && floor !== undefined && Number.isFinite(floor)) rate = Math.max(rate, floor);
    return rate;
  });
}

/**
 * KIBOR for each year of the term: year 1 is the starting KIBOR; a later year left blank uses
 * the year before. `later` holds years 2, 3, ... as typed. Values that are not numbers give NaN
 * (floatingInputErrors reports them).
 */
export function kiborByYear(starting: number, later: string[], years: number): number[] {
  if (!Number.isInteger(years) || years < 1) return [];
  const values = [starting];
  for (let year = 2; year <= years; year += 1) {
    const text = later[year - 2] ?? "";
    values.push(text.trim() === "" ? values[year - 2] : Number(text));
  }
  return values;
}

export type FloatingInputText = {
  startingKibor: string;
  marginPercent: string;
  capPercent: string;
  floorPercent: string;
  /** KIBOR for years 2, 3, ... of the term, as typed (blank uses the year before). */
  laterKibor: string[];
};

/**
 * One message for each broken floating-rent rule, in form order; [] when all are usable.
 * A blank cap or floor is not used; a blank later year uses the year before.
 */
export function floatingInputErrors(text: FloatingInputText): string[] {
  const words = MORTGAGE_FLOATING_SCREEN.errors;
  const blank = (value: string) => value.trim() === "";
  const negative = (value: string) => !Number.isFinite(Number(value)) || Number(value) < 0;
  const errors: string[] = [];
  if (blank(text.startingKibor)) errors.push(words.startingKiborBlank);
  else if (negative(text.startingKibor)) errors.push(words.startingKiborRange);
  if (blank(text.marginPercent)) errors.push(words.marginBlank);
  else if (negative(text.marginPercent)) errors.push(words.marginRange);
  const capUsable = !blank(text.capPercent) && !negative(text.capPercent);
  const floorUsable = !blank(text.floorPercent) && !negative(text.floorPercent);
  if (!blank(text.capPercent) && !capUsable) errors.push(words.capRange);
  if (!blank(text.floorPercent) && !floorUsable) errors.push(words.floorRange);
  if (capUsable && floorUsable && Number(text.floorPercent) > Number(text.capPercent)) errors.push(words.floorAboveCap);
  const badYears = text.laterKibor
    .map((value, index) => ({ value, year: index + 2 }))
    .filter(({ value }) => !blank(value) && negative(value))
    .map(({ year }) => year);
  if (badYears.length) errors.push(words.yearsRange(badYears));
  return errors;
}

/** The rate (percent) for a month of the term: year 1 is months 1-12, and so on. */
function rateForMonth(rates: number[], month: number): number {
  const index = Math.ceil(month / 12) - 1;
  return rates[Math.min(index, rates.length - 1)];
}

/**
 * The schedule with a rate for each year (Ijara and Diminishing Musharakah). A new rate starts in
 * month 12k + 1, on the bank's remaining share after month 12k's payment.
 * - "equal": the same steps as homeFinanceSchedule (an equal unit each month, rent on the
 *   remaining share at that year's rate), so one rate every year gives exactly its rows.
 * - "level": the same cent rule as homeFinanceLevelSchedule. The payment is worked out again,
 *   over the months left, only at the start of a year whose rate differs from the year before
 *   (so one rate every year gives exactly its rows). The last month buys the whole remaining share.
 * Returns [] when there is no rate or the term is not usable.
 */
export function homeFinanceFloatingSchedule(financed: number, rates: number[], years: number, method: PaymentMethod): HomeFinanceRow[] {
  const months = years * 12;
  if (!Number.isInteger(months) || months < 1 || !rates.length || !rates.every((rate) => Number.isFinite(rate) && rate >= 0)) return [];
  if (method !== "level") {
    const unitPerMonth = financed / months;
    let balance = financed;
    return Array.from({ length: months }, (_, index) => {
      const month = index + 1;
      const rent = balance * rateForMonth(rates, month) / 100 / 12;
      const unit = Math.min(unitPerMonth, balance);
      balance = Math.max(0, balance - unit);
      return { month, payment: unit + rent, unit, rent, balance };
    });
  }
  let paymentCents = Math.round(levelMonthlyPayment(financed, rates[0], years) * 100);
  let balanceCents = Number.isFinite(financed) && financed > 0 ? Math.round(financed * 100) : 0;
  return Array.from({ length: months }, (_, index) => {
    const month = index + 1;
    const annual = rateForMonth(rates, month);
    const r = annual / 12 / 100;
    if (month > 1 && (month - 1) % 12 === 0 && annual !== rateForMonth(rates, month - 1) && balanceCents > 0) {
      const left = months - month + 1;
      paymentCents = Math.round(r === 0 ? balanceCents / left : balanceCents * r / (1 - (1 + r) ** -left));
    }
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

/**
 * Compare all with floating rent: Ijara and Diminishing Musharakah use the yearly rates (and the
 * payment method); Murabaha's price is fixed at the start, so it uses the year-1 rate. The lowest
 * total paid is marked again. Returns [] when the inputs are not usable.
 */
export function compareAllFloating(
  price: number,
  downPercent: number,
  rates: number[],
  years: number,
  method: PaymentMethod,
): CompareEntry[] {
  if (!rates.length || !rates.every((rate) => Number.isFinite(rate) && rate >= 0) || rates.length < years) return [];
  const entries = compareAll(price, downPercent, rates[0], years);
  if (!entries.length) return entries;
  const downAmount = price * downPercent / 100;
  const financed = price * (1 - downPercent / 100);
  const floating = entries.map((entry) => {
    if (entry.type === "Murabaha") return entry;
    const rows = homeFinanceFloatingSchedule(financed, rates, years, method);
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
  const finite = floating.map(({ totalPaid }) => totalPaid).filter(Number.isFinite);
  if (!finite.length) return floating.map((entry) => ({ ...entry, lowest: false }));
  const lowestPaid = Math.min(...finite);
  return floating.map((entry) => ({
    ...entry,
    lowest: Number.isFinite(entry.totalPaid) && entry.totalPaid - lowestPaid < 0.005,
  }));
}

export type RentRateRow = {
  year: number;
  kibor: number;
  margin: number;
  /** The rate used that year (percent), after the cap and floor. */
  rate: number;
  /** "cap" or "floor" when that limit changed the rate; null otherwise. */
  limit: "cap" | "floor" | null;
  /** The first monthly payment of that year, or null when the schedule has no such month. */
  firstPayment: number | null;
};

/**
 * The Rent rate by year rows (screen table and PDF-only table): KIBOR, margin, the rate used and
 * which limit, if any, changed it, with the first payment of each year read from the payments.
 */
export function rentRateRows(
  kibor: number[],
  margin: number,
  cap: number | null | undefined,
  floor: number | null | undefined,
  payments: number[],
): RentRateRow[] {
  const rates = yearlyRentRates(kibor, margin, cap, floor);
  return kibor.map((value, index) => {
    const raw = Math.round((value + margin) * 1e8) / 1e8;
    const limit = rates[index] !== raw ? (cap !== null && cap !== undefined && raw > cap ? "cap" : "floor") : null;
    const payment = payments[index * 12];
    return { year: index + 1, kibor: value, margin, rate: rates[index], limit, firstPayment: Number.isFinite(payment) ? payment : null };
  });
}

// ---------------------------------------------------------------------------
// Phase 144B: early payoff, for all three finance types. It reads a finished schedule's rows
// (fixed or floating rent, Equal unit purchase or Level), so it works on any schedule.
// ---------------------------------------------------------------------------

/** What earlyPayoff reads from each schedule row (HomeFinanceRow has these fields). */
export type PayoffRow = { payment: number; rent: number; balance: number };

export type EarlyPayoff = {
  /** The payoff month X: paid off at the end of month X, after that month's normal payment. */
  month: number;
  /** True when the schedule ends at or before month X (nothing is left to pay off). */
  ended: boolean;
  /** The schedule's last month. */
  endMonth: number;
  /**
   * Ijara and Diminishing Musharakah: the bank's remaining share after month X.
   * Murabaha: the remaining amount (every instalment still to come: cost portion + profit portion).
   */
  payoffAmount: number;
  /** Ijara and Diminishing Musharakah: the rent of months X+1 to the end. Murabaha: null (the price is fixed). */
  saving: number | null;
  /** The cost (Murabaha) or the bank's share still owed after month X. */
  costPortion: number;
  /** The profit (Murabaha) or rent of months X+1 to the end. */
  profitPortion: number;
  /** The payments of months 1 to X. */
  paidToMonth: number;
  /** The down payment + the payments of months 1 to X + the payoff amount. */
  totalWithPayoff: number;
};

/**
 * Paying off at the end of month X, compared with the same deal kept to the end: the rent saved
 * is the rent the schedule would charge in months X+1 to the end, which equals the total paid
 * kept to the end minus the total paid with payoff. Returns null when there are no rows or X is
 * not a whole number of 1 or more.
 */
export function earlyPayoff(rows: PayoffRow[], month: number, type: HomeFinanceType, downAmount: number): EarlyPayoff | null {
  if (!rows.length || !Number.isInteger(month) || month < 1) return null;
  const down = Number.isFinite(downAmount) ? Math.max(0, downAmount) : 0;
  const sum = (list: PayoffRow[], key: "payment" | "rent") => list.reduce((total, row) => total + (Number.isFinite(row[key]) ? row[key] : 0), 0);
  const endMonth = rows.length;
  const ended = month >= endMonth;
  const done = rows.slice(0, Math.min(month, endMonth));
  const left = ended ? [] : rows.slice(month);
  const paidToMonth = sum(done, "payment");
  const costPortion = ended ? 0 : Math.max(0, rows[month - 1].balance);
  const profitPortion = sum(left, "rent");
  const payoffAmount = type === "Murabaha" ? sum(left, "payment") : costPortion;
  return {
    month,
    ended,
    endMonth,
    payoffAmount,
    saving: type === "Murabaha" ? null : profitPortion,
    costPortion,
    profitPortion,
    paidToMonth,
    totalWithPayoff: down + paidToMonth + payoffAmount,
  };
}

/**
 * The payoff month's rule: a whole number from 1 to the term's last month - 1. One message, or []
 * when it is usable or the term itself is not usable (the tenure message covers that).
 */
export function payoffInputErrors(text: string, years: number): string[] {
  if (!Number.isInteger(years) || years < 1 || years > 40) return [];
  const last = years * 12 - 1;
  const words = MORTGAGE_PAYOFF_SCREEN.errors;
  if (text.trim() === "") return [words.blank(last)];
  const month = Number(text);
  if (!Number.isInteger(month) || month < 1 || month > last) return [words.range(last)];
  return [];
}

// ---------------------------------------------------------------------------
// Phase 144C: extra payments (Ijara and Diminishing Musharakah), with fixed or floating rent and
// Equal unit purchase or Level. An extra payment is made at the end of its month, after that
// month's payment, and buys more of the bank's share. It is never more than the remaining share.
// ---------------------------------------------------------------------------

/** After an extra payment: keep the payment and end earlier ("term"), or keep the end and pay less ("payment"). */
export type ExtraMode = "term" | "payment";

export type ExtraPayments = {
  /** One extra payment at the end of a month from 1 to the term's last month - 1, or null. */
  once: { month: number; amount: number } | null;
  /** An extra payment at the end of months 12, 24 and so on (never in the last month); 0 for none. */
  yearly: number;
  mode: ExtraMode;
};

/** A schedule row with the extra payment made that month (already inside payment and unit). */
export type ExtrasRow = HomeFinanceRow & { extra: number };

const usableExtras = (extras: ExtraPayments) =>
  (!!extras.once && Number.isFinite(extras.once.amount) && extras.once.amount > 0) ||
  (Number.isFinite(extras.yearly) && extras.yearly > 0);

/** The extra payment asked for at the end of a month (before it is cut to the remaining share). */
export function extraRequestedAt(extras: ExtraPayments, month: number, months: number): number {
  if (month >= months) return 0;
  let requested = 0;
  if (extras.once && extras.once.month === month && Number.isFinite(extras.once.amount) && extras.once.amount > 0) {
    requested += extras.once.amount;
  }
  if (Number.isFinite(extras.yearly) && extras.yearly > 0 && month % 12 === 0) requested += extras.yearly;
  return requested;
}

export type ExtraInputText = { once: string; onceMonth: string; yearly: string };

/**
 * The extra payment rules, one message per broken rule. The month range is checked only when the
 * term is usable (the tenure message covers the rest). An amount larger than what is still owed is
 * not an error: the schedule cuts it to the remaining share.
 */
export function extraInputErrors(text: ExtraInputText, years: number): string[] {
  const words = MORTGAGE_EXTRA_SCREEN.errors;
  const blank = (value: string) => value.trim() === "";
  if (blank(text.once) && blank(text.yearly)) return [words.none];
  const errors: string[] = [];
  const positive = (value: string) => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0;
  };
  if ((!blank(text.once) && !positive(text.once)) || (!blank(text.yearly) && !positive(text.yearly))) errors.push(words.positive);
  if (!blank(text.once)) {
    if (blank(text.onceMonth)) {
      errors.push(words.month);
    } else if (Number.isInteger(years) && years >= 1 && years <= 40) {
      const last = years * 12 - 1;
      const month = Number(text.onceMonth);
      if (!Number.isInteger(month) || month < 1 || month > last) errors.push(words.monthRange(last));
    }
  }
  return errors;
}

/**
 * The schedule with extra payments, a rate for each year (one rate every year for fixed rent).
 * With no extra payments it gives exactly homeFinanceFloatingSchedule's rows (with extra 0).
 * - "equal": an equal unit each month. Reduce term keeps the unit, so the schedule ends earlier;
 *   Reduce payment makes the unit the remaining share / the months left.
 * - "level": in whole cents, as homeFinanceFloatingSchedule. Reduce term keeps the payment and
 *   moves the planned end E to the fewest months that still pay off the share (a later rate change
 *   works the payment out over the months to E); Reduce payment works the payment out again over
 *   the months left. Month E buys the whole remaining share; no extra payment is made in month E.
 * The schedule stops in the month the bank's share reaches 0. Returns [] when there is no rate or
 * the term is not usable.
 */
export function homeFinanceExtrasSchedule(
  financed: number,
  rates: number[],
  years: number,
  method: PaymentMethod,
  extras: ExtraPayments,
): ExtrasRow[] {
  const months = years * 12;
  if (!Number.isInteger(months) || months < 1 || !rates.length || !rates.every((rate) => Number.isFinite(rate) && rate >= 0)) return [];
  const used = usableExtras(extras);
  const rows: ExtrasRow[] = [];
  if (method !== "level") {
    let unitNow = financed / months;
    let balance = financed;
    const tiny = 1e-9 * Math.max(1, Math.abs(financed));
    for (let month = 1; month <= months; month += 1) {
      const rent = balance * rateForMonth(rates, month) / 100 / 12;
      const unit = month === months && used ? balance : Math.min(unitNow, balance);
      balance = Math.max(0, balance - unit);
      let extra = Math.min(extraRequestedAt(extras, month, months), balance);
      balance = Math.max(0, balance - extra);
      // A share left over only by floating-point noise is bought with the extra payment.
      if (used && balance <= tiny) {
        extra += balance;
        balance = 0;
      }
      rows.push({ month, payment: unit + extra + rent, unit: unit + extra, rent, balance, extra });
      if (extra > 0 && extras.mode === "payment" && month < months) unitNow = balance / (months - month);
      if (used && balance === 0) break;
    }
    return rows;
  }
  const annuityCents = (balanceCents: number, annual: number, left: number) => {
    const r = annual / 12 / 100;
    return Math.round(r === 0 ? balanceCents / left : balanceCents * r / (1 - (1 + r) ** -left));
  };
  // The fewest months that pay off balanceCents at paymentCents a month (null when it never does).
  const monthsToPay = (balanceCents: number, annual: number, paymentCents: number) => {
    const r = annual / 12 / 100;
    if (!(paymentCents > 0)) return null;
    if (r === 0) return Math.ceil(balanceCents / paymentCents);
    const x = 1 - balanceCents * r / paymentCents;
    if (!(x > 0)) return null;
    const count = Math.ceil(-Math.log(x) / Math.log(1 + r) - 1e-9);
    return Number.isFinite(count) ? count : null;
  };
  let end = months;
  let paymentCents = Math.round(levelMonthlyPayment(financed, rates[0], years) * 100);
  let balanceCents = Number.isFinite(financed) && financed > 0 ? Math.round(financed * 100) : 0;
  for (let month = 1; month <= months; month += 1) {
    const annual = rateForMonth(rates, month);
    const r = annual / 12 / 100;
    if (month > 1 && (month - 1) % 12 === 0 && annual !== rateForMonth(rates, month - 1) && balanceCents > 0) {
      paymentCents = annuityCents(balanceCents, annual, end - month + 1);
    }
    const rentCents = balanceCents > 0 ? Math.round(balanceCents * r) : 0;
    const unitCents = month === end ? balanceCents : Math.max(0, Math.min(paymentCents - rentCents, balanceCents));
    balanceCents -= unitCents;
    const extraCents = month < end ? Math.min(Math.round(extraRequestedAt(extras, month, months) * 100), balanceCents) : 0;
    balanceCents -= extraCents;
    rows.push({
      month,
      payment: (unitCents + extraCents + rentCents) / 100,
      unit: (unitCents + extraCents) / 100,
      rent: rentCents / 100,
      balance: balanceCents / 100,
      extra: extraCents / 100,
    });
    if (used && balanceCents === 0) break;
    if (extraCents > 0 && balanceCents > 0) {
      if (extras.mode === "payment") {
        paymentCents = annuityCents(balanceCents, annual, end - month);
      } else {
        const count = monthsToPay(balanceCents, annual, paymentCents);
        if (count !== null) end = Math.min(end, month + count);
      }
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Phase 145A: costs and total cost of ownership, for all three finance types. Every cost is
// optional and typed by the user; nothing is looked up. Worked in whole cents.
//
// For a scholar's review (kept out of the app's text on purpose):
// - In Ijara the bank, as owner, normally bears the Takaful on the property; here any Takaful the
//   customer types is shown as a cost to them, labelled "Takaful (as entered)" for Ijara and
//   Diminishing Musharakah.
// - Takaful is taken as a percent of the whole property price, not only the bank's share.
// - The processing fee is a typed amount, never a percent of the amount financed.
// - "Total cost of ownership" is the label for every type, including Ijara, where the customer
//   owns the home only at the end.
// ---------------------------------------------------------------------------

/** The largest amount each money cost field takes, so every sum in cents stays exact. */
export const COSTS_MONEY_MAX = 1e12;

/** The typed costs (null or blank: none). Takaful is a percent of the property price per year. */
export type CostInputs = {
  takafulPercent: number | null;
  processingFee: number | null;
  registrationFee: number | null;
  otherUpfrontCosts: number | null;
};

export type OwnershipCosts = {
  /** Processing fee + registration and stamp duty + other upfront costs (each to the cent). */
  upfront: number;
  /** The property price x the Takaful percent, to the cent. */
  yearlyTakaful: number;
  /** The months Takaful is charged: the months the finance runs, or 0 when nothing is financed. */
  takafulMonths: number;
  /** The yearly Takaful x months / 12, to the cent. */
  takaful: number;
};

const costCents = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 100) : 0);

/**
 * The upfront costs and the Takaful for the months the finance runs (`months`: the schedule's
 * length, or the payoff month for the total with payoff). Takaful is charged monthly, so it stops
 * when the finance ends; nothing financed means no Takaful.
 */
export function ownershipCosts(price: number, financed: number, months: number, inputs: CostInputs): OwnershipCosts {
  const upfrontCents = costCents(inputs.processingFee) + costCents(inputs.registrationFee) + costCents(inputs.otherUpfrontCosts);
  const percent = typeof inputs.takafulPercent === "number" && Number.isFinite(inputs.takafulPercent) ? inputs.takafulPercent : 0;
  // price x percent / 100, in cents: price x percent.
  const yearlyCents = Number.isFinite(price) && price > 0 ? Math.round(price * percent) : 0;
  const takafulMonths = Number.isFinite(financed) && financed > 0 && Number.isInteger(months) && months > 0 ? months : 0;
  return {
    upfront: upfrontCents / 100,
    yearlyTakaful: yearlyCents / 100,
    takafulMonths,
    takaful: Math.round(yearlyCents * takafulMonths / 12) / 100,
  };
}

/** Total paid (to the cent) + upfront costs + Takaful, in whole cents. */
export function totalCostOfOwnership(totalPaid: number, costs: OwnershipCosts): number {
  return (Math.round(totalPaid * 100) + costCents(costs.upfront) + costCents(costs.takaful)) / 100;
}

export type CostInputText = { takafulPercent: string; processingFee: string; registrationFee: string; otherUpfrontCosts: string };

/**
 * The cost rules, one message per broken rule, in form order; [] when all are usable. Each field
 * is optional, but at least one must be typed while Costs is on.
 */
export function costInputErrors(text: CostInputText): string[] {
  const words = MORTGAGE_COSTS_SCREEN.errors;
  const blank = (value: string) => value.trim() === "";
  if ([text.takafulPercent, text.processingFee, text.registrationFee, text.otherUpfrontCosts].every(blank)) return [words.none];
  const errors: string[] = [];
  const inRange = (value: string, max: number) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= max;
  };
  if (!blank(text.takafulPercent) && !inRange(text.takafulPercent, 100)) errors.push(words.takaful);
  const money = [
    [text.processingFee, MORTGAGE_COSTS_SCREEN.fields.processingFee],
    [text.registrationFee, MORTGAGE_COSTS_SCREEN.fields.registrationFee],
    [text.otherUpfrontCosts, MORTGAGE_COSTS_SCREEN.fields.otherUpfrontCosts],
  ] as const;
  for (const [value, name] of money) {
    if (!blank(value) && !inRange(value, COSTS_MONEY_MAX)) errors.push(words.money(name));
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Phase 145B: monthly income (affordability), and the cost and income rows of Compare all. The
// income is optional and typed by the user. compareAll, compareAllFor and compareAllFloating are
// unchanged; the Compare all rows below are worked out from their entries.
// ---------------------------------------------------------------------------

/** The largest monthly income the field takes. */
export const INCOME_MAX = 1e12;

/** The share of income (percent) above which the page shows the warning. */
export const INCOME_WARNING_PERCENT = 40;

export type IncomeShare = {
  /** The payment as a percent of the income, to 2 decimals (30 = 30.00%). */
  percent: number;
  /** True when that percent, to 2 decimals, is strictly above 40.00 (exactly 40.00: false). */
  above: boolean;
};

/** The highest finite payment of a list, or 0 when there is none. */
export function highestPayment(payments: number[]): number {
  return payments.reduce((high, payment) => (Number.isFinite(payment) && payment > high ? payment : high), 0);
}

/**
 * A monthly payment as a percent of a monthly income, both taken to the cent; the percent is
 * rounded to 2 decimals and the warning compares that rounded percent, so the page and the
 * exports always agree. Returns null when the income is not above 0 or a value is not usable.
 */
export function paymentToIncome(payment: number, income: number): IncomeShare | null {
  if (!Number.isFinite(payment) || !Number.isFinite(income)) return null;
  const paymentCents = Math.max(0, Math.round(payment * 100));
  const incomeCents = Math.round(income * 100);
  if (!(incomeCents > 0)) return null;
  const hundredths = Math.round(paymentCents * 10000 / incomeCents);
  if (!Number.isFinite(hundredths)) return null;
  return { percent: hundredths / 100, above: hundredths > INCOME_WARNING_PERCENT * 100 };
}

/** The income rule: blank is fine (the feature is off); typed, it must be above 0 and at most the cap. */
export function incomeInputErrors(text: string): string[] {
  if (text.trim() === "") return [];
  const words = MORTGAGE_INCOME_SCREEN.errors;
  const income = Number(text);
  if (!Number.isFinite(income) || !(income > 0)) return [words.positive];
  if (income > INCOME_MAX) return [words.max];
  return [];
}

export type CompareCostEntry = {
  type: HomeFinanceType;
  /** The costs with Takaful for the type's full term, or null when costs are not used. */
  costs: OwnershipCosts | null;
  /** Total paid + the costs, or null when costs are not used. */
  totalCost: number | null;
  /** The highest monthly payment of the type's schedule as a share of the income, or null. */
  income: IncomeShare | null;
};

/**
 * The Compare all cost and income rows, one per entry, in the entries' order. Compare all leaves
 * out early payoff and extra payments, so Takaful runs every month of each type's schedule.
 */
export function compareCosts(
  entries: CompareEntry[],
  price: number,
  downPercent: number,
  costInputs: CostInputs | null,
  income: number | null,
): CompareCostEntry[] {
  const financed = price * (1 - downPercent / 100);
  return entries.map((entry) => {
    const costs = costInputs ? ownershipCosts(price, financed, entry.rows.length, costInputs) : null;
    return {
      type: entry.type,
      costs,
      totalCost: costs ? totalCostOfOwnership(entry.totalPaid, costs) : null,
      income: income !== null ? paymentToIncome(highestPayment(entry.rows.map((row) => row.payment)), income) : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Phase 145C: the yearly summary and the comparison summary for the PDF comparison report and
// "Save comparison". Worked in whole cents; the rates and the income share to 2 decimals.
// ---------------------------------------------------------------------------

/** One year of a schedule: what was paid, split into unit purchase (or cost portion) and rent (or profit). */
export type YearSummaryRow = {
  year: number;
  /** Unit purchase + rent of the year, to the cent. */
  paid: number;
  unit: number;
  rent: number;
  /** The bank's remaining share (or amount still owed) after the year's last payment. */
  balance: number;
};

/** What yearlySummary reads from each schedule row. */
export type SummaryRow = { unit: number; rent: number; balance: number };

const toCentsNumber = (value: number) => (Number.isFinite(value) ? Math.round(value * 100) : 0);

/**
 * The schedule year by year (months 1-12 are year 1, and so on; a last, shorter year is kept).
 * The unit purchases and the rent of each year are added up and taken to the cent; paid is their sum.
 */
export function yearlySummary(rows: SummaryRow[]): YearSummaryRow[] {
  const years = Math.ceil(rows.length / 12);
  return Array.from({ length: years }, (_, index) => {
    const year = rows.slice(index * 12, index * 12 + 12);
    const unitCents = toCentsNumber(year.reduce((sum, row) => sum + (Number.isFinite(row.unit) ? row.unit : 0), 0));
    const rentCents = toCentsNumber(year.reduce((sum, row) => sum + (Number.isFinite(row.rent) ? row.rent : 0), 0));
    return {
      year: index + 1,
      paid: (unitCents + rentCents) / 100,
      unit: unitCents / 100,
      rent: rentCents / 100,
      balance: toCentsNumber(year.at(-1)!.balance) / 100,
    };
  });
}

/** The most points a payment chart has: one a year, and a term is at most 40 years. */
export const CHART_MAX_POINTS = 40;

/** The first payment of each year (months 1, 13, 25 ...), to the cent; at most 40 points. */
export function yearlyFirstPayments(payments: number[]): number[] {
  return Array.from({ length: Math.min(Math.ceil(payments.length / 12), CHART_MAX_POINTS) }, (_, index) => toCentsNumber(payments[index * 12]) / 100);
}

/** One finance type in a saved comparison. Cost and income keys only when they were used. */
export type ComparisonSummaryEntry = {
  type: HomeFinanceType;
  first: number;
  last: number;
  totalRent: number;
  totalPaid: number;
  /** The two annual rates in percent (5.12 = 5.12%), or null when there is none. */
  annualMonthlyPercent: number | null;
  trueEffectivePercent: number | null;
  lowest: boolean;
  /** The first payment of each year, for the payment chart. */
  yearlyFirstPayments: number[];
  upfrontCosts?: number;
  takafulTotal?: number;
  totalCostOfOwnership?: number;
  paymentToIncomePercent?: number;
};

const ratePercent = (fraction: number | undefined) =>
  fraction !== undefined && Number.isFinite(fraction) ? Math.round(fraction * 10000) / 100 : null;

/**
 * The Compare all entries (and, when costs or income are used, their cost and income rows) as
 * plain numbers in whole cents, ready to save and to print.
 */
export function comparisonSummary(entries: CompareEntry[], costRows: CompareCostEntry[]): ComparisonSummaryEntry[] {
  return entries.map((entry) => {
    const extra = costRows.find((row) => row.type === entry.type);
    return {
      type: entry.type,
      first: toCentsNumber(entry.first) / 100,
      last: toCentsNumber(entry.last) / 100,
      totalRent: toCentsNumber(entry.totalRent) / 100,
      totalPaid: toCentsNumber(entry.totalPaid) / 100,
      annualMonthlyPercent: ratePercent(entry.rates?.annualMonthly),
      trueEffectivePercent: ratePercent(entry.rates?.trueEffective),
      lowest: entry.lowest,
      yearlyFirstPayments: yearlyFirstPayments(entry.rows.map((row) => row.payment)),
      ...(extra?.costs && extra.totalCost !== null
        ? {
          upfrontCosts: toCentsNumber(extra.costs.upfront) / 100,
          takafulTotal: toCentsNumber(extra.costs.takaful) / 100,
          totalCostOfOwnership: toCentsNumber(extra.totalCost) / 100,
        }
        : {}),
      ...(extra?.income ? { paymentToIncomePercent: extra.income.percent } : {}),
    };
  });
}
