/**
 * QUANT-1C: floating rent risk for Ijara and Diminishing Musharakah home finance. KIBOR moves
 * each year as in the Vasicek model (seeded, so runs repeat), and each path's rent schedule comes
 * from the Islamic Mortgage page's own functions, called unchanged: yearlyRentRates (KIBOR +
 * margin, cap, floor) and homeFinanceFloatingSchedule (Equal or Level), then totalRent,
 * highestPayment and paymentToIncome.
 *
 * SCHOLAR REVIEW: KIBOR is used here as the benchmark for Ijara (and Diminishing Musharakah) rent.
 * Benchmarking rent to a conventional interest rate is common practice, but whether it is
 * acceptable for a given contract, and how the rent review clause should work, is for a scholar
 * to confirm. (Kept out of the app's text on purpose.)
 *
 * SCHOLAR REVIEW: the bank's share is bought at the agreed unit price (financed amount / months,
 * or the Level rule), not at the property's market value. This tab does not model the property's
 * market value; whether buyout units should follow market value instead of the agreed price is for
 * a scholar to confirm.
 *
 * Conventions:
 * - KIBOR, the margin, the cap and the floor are in % a year, as on the Islamic Mortgage page.
 *   The Vasicek model runs on KIBOR in % (a linear model, so % or decimals give the same paths).
 * - Year 1 uses the starting KIBOR (known when the deal starts). Year y + 1 uses KIBOR after y
 *   yearly steps, sampled exactly: K' = K e^(-a) + b (1 - e^(-a)) + sigma sqrt((1 - e^(-2a)) / 2a) Z.
 * - Rent rate each year = yearlyRentRates(KIBOR, margin, cap, floor), then floored at 0% here (only
 *   in this wrapper), because a rent rate below 0% is not used.
 * - Base case: year 1 at the starting KIBOR and every later year at the long-run rate b.
 * - Loss = a path's total rent - the base case's total rent ("extra rent"). VaR and ES are of that.
 */
import {
  highestPayment,
  homeFinanceFloatingSchedule,
  paymentToIncome,
  totalRent,
  yearlyRentRates,
  type PaymentMethod,
} from "../homeFinance";
import { createNormal, createRng, SEED_MAX } from "./random";
import { normalInv, normalPdf } from "./normal";
import { histogram, mean, MIN_TAIL_COUNT, percentileSorted, sortedCopy, tailRisk, type Histogram } from "./stats";
import { vasicekStep } from "./vasicek";

export const FLOATING_MONEY_MAX = 1e12;
export const FLOATING_RATE_MIN = -5;
export const FLOATING_RATE_MAX = 50;
export const FLOATING_VOLATILITY_MAX = 10;
export const FLOATING_MEAN_REVERSION_MAX = 10;
export const FLOATING_TENURE_MAX = 40;
export const FLOATING_PATHS_MIN = 1000;
export const FLOATING_PATHS_MAX = 2000;
export const FLOATING_PATH_CHOICES = [1000, 2000] as const;
export const FLOATING_DEFAULT_PATHS = 1000;
/** Paths x months may not exceed this, so the browser never freezes (2,000 x 480 = 960,000). */
export const FLOATING_WORK_BUDGET = 1_000_000;
/** Shown numbers above this are refused as too large. */
export const FLOATING_SHOWN_MAX = 1e15;
export const FINANCE_TYPES = ["Ijara", "Diminishing Musharakah"] as const;
export type FloatingFinanceType = (typeof FINANCE_TYPES)[number];
export const PAYMENT_METHODS = ["equal", "level"] as const;

export const FLOATING_RISK_MESSAGES = {
  propertyPrice: "Property price must be a number above 0 and at most 1,000,000,000,000.",
  downPayment: "Down payment must be at least 0% and below 100%.",
  tenure: "Tenure must be a whole number of years from 1 to 40.",
  financeType: "Choose Ijara or Diminishing Musharakah.",
  paymentMethod: "Choose Equal unit purchase or Level monthly payment.",
  startingKibor: "Starting KIBOR must be between -5% and 50%.",
  longRunKibor: "Long-run KIBOR (b) must be between -5% and 50%.",
  margin: "Margin must be between 0% and 50%.",
  cap: "The cap must be blank or between 0% and 50%.",
  floor: "The floor must be blank or between 0% and 50%.",
  floorAboveCap: "The floor must not be above the cap.",
  meanReversion: "Mean reversion speed (a) must be between 0 and 10.",
  volatility: "KIBOR volatility must be between 0% and 10%.",
  paths: "Paths must be a whole number from 1,000 to 2,000.",
  budget: "Paths times months must be at most 1,000,000.",
  seed: "Seed must be a whole number from 0 to 4,294,967,295.",
  confidence: "Choose 95% or 99% confidence.",
  income: "Monthly income must be blank or a number above 0 and at most 1,000,000,000,000.",
  tooLarge: "These inputs give a result too large to show. Try smaller values.",
  fewTail: "Few simulated results lie beyond this confidence level, so VaR and expected shortfall are unstable. Use more paths.",
} as const;

export type FloatingRiskText = {
  propertyPrice: string;
  downPaymentPercent: string;
  tenureYears: string;
  financeType: string;
  paymentMethod: string;
  startingKibor: string;
  longRunKibor: string;
  margin: string;
  cap: string;
  floor: string;
  meanReversion: string;
  volatility: string;
  paths: string;
  seed: string;
  confidence: string;
  income: string;
};

export const DEFAULT_FLOATING_RISK_TEXT: FloatingRiskText = {
  propertyPrice: "300000",
  downPaymentPercent: "20",
  tenureYears: "25",
  financeType: "Ijara",
  paymentMethod: "equal",
  startingKibor: "3",
  longRunKibor: "3",
  margin: "2",
  cap: "",
  floor: "",
  meanReversion: "0.10",
  volatility: "1",
  paths: String(FLOATING_DEFAULT_PATHS),
  seed: "12345",
  confidence: "95",
  income: "",
};

export type FloatingRiskInput = {
  propertyPrice: number;
  downPaymentPercent: number;
  tenureYears: number;
  financeType: FloatingFinanceType;
  paymentMethod: PaymentMethod;
  startingKiborPercent: number;
  longRunKiborPercent: number;
  marginPercent: number;
  capPercent: number | null;
  floorPercent: number | null;
  meanReversion: number;
  volatilityPercent: number;
  paths: number;
  seed: number;
  confidence: number;
  monthlyIncome: number | null;
};

function readNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

const blank = (text: string) => text.trim() === "";

function between(value: number | null, low: number, high: number): value is number {
  return value !== null && value >= low && value <= high;
}

/** One message per broken rule, in form order. Empty when the inputs can run. */
export function floatingRiskInputErrors(text: FloatingRiskText): string[] {
  const M = FLOATING_RISK_MESSAGES;
  const errors: string[] = [];
  const price = readNumber(text.propertyPrice);
  if (!(price !== null && price > 0 && price <= FLOATING_MONEY_MAX)) errors.push(M.propertyPrice);
  const down = readNumber(text.downPaymentPercent);
  if (!(down !== null && down >= 0 && down < 100)) errors.push(M.downPayment);
  const tenure = readNumber(text.tenureYears);
  const tenureOk = tenure !== null && Number.isInteger(tenure) && tenure >= 1 && tenure <= FLOATING_TENURE_MAX;
  if (!tenureOk) errors.push(M.tenure);
  if (!(FINANCE_TYPES as readonly string[]).includes(text.financeType)) errors.push(M.financeType);
  if (!(PAYMENT_METHODS as readonly string[]).includes(text.paymentMethod)) errors.push(M.paymentMethod);
  if (!between(readNumber(text.startingKibor), FLOATING_RATE_MIN, FLOATING_RATE_MAX)) errors.push(M.startingKibor);
  if (!between(readNumber(text.longRunKibor), FLOATING_RATE_MIN, FLOATING_RATE_MAX)) errors.push(M.longRunKibor);
  if (!between(readNumber(text.margin), 0, FLOATING_RATE_MAX)) errors.push(M.margin);
  const cap = readNumber(text.cap);
  const floor = readNumber(text.floor);
  const capOk = blank(text.cap) || between(cap, 0, FLOATING_RATE_MAX);
  const floorOk = blank(text.floor) || between(floor, 0, FLOATING_RATE_MAX);
  if (!capOk) errors.push(M.cap);
  if (!floorOk) errors.push(M.floor);
  if (capOk && floorOk && cap !== null && floor !== null && floor > cap) errors.push(M.floorAboveCap);
  if (!between(readNumber(text.meanReversion), 0, FLOATING_MEAN_REVERSION_MAX)) errors.push(M.meanReversion);
  if (!between(readNumber(text.volatility), 0, FLOATING_VOLATILITY_MAX)) errors.push(M.volatility);
  const paths = readNumber(text.paths);
  const pathsOk = paths !== null && Number.isInteger(paths) && paths >= FLOATING_PATHS_MIN && paths <= FLOATING_PATHS_MAX;
  if (!pathsOk) errors.push(M.paths);
  if (pathsOk && tenureOk && paths * tenure * 12 > FLOATING_WORK_BUDGET) errors.push(M.budget);
  const seed = readNumber(text.seed);
  if (!(seed !== null && Number.isInteger(seed) && seed >= 0 && seed <= SEED_MAX)) errors.push(M.seed);
  const confidence = readNumber(text.confidence);
  if (!(confidence === 95 || confidence === 99)) errors.push(M.confidence);
  const income = readNumber(text.income);
  if (!blank(text.income) && !(income !== null && income > 0 && income <= FLOATING_MONEY_MAX)) errors.push(M.income);
  return errors;
}

export function parseFloatingRiskText(text: FloatingRiskText): { input: FloatingRiskInput; errors: [] } | { input: null; errors: string[] } {
  const errors = floatingRiskInputErrors(text);
  if (errors.length) return { input: null, errors };
  const n = (value: string) => Number(value.trim());
  const optional = (value: string) => (blank(value) ? null : n(value));
  return {
    input: {
      propertyPrice: n(text.propertyPrice),
      downPaymentPercent: n(text.downPaymentPercent),
      tenureYears: n(text.tenureYears),
      financeType: text.financeType as FloatingFinanceType,
      paymentMethod: text.paymentMethod as PaymentMethod,
      startingKiborPercent: n(text.startingKibor),
      longRunKiborPercent: n(text.longRunKibor),
      marginPercent: n(text.margin),
      capPercent: optional(text.cap),
      floorPercent: optional(text.floor),
      meanReversion: n(text.meanReversion),
      volatilityPercent: n(text.volatility),
      paths: n(text.paths),
      seed: n(text.seed),
      confidence: n(text.confidence),
      monthlyIncome: optional(text.income),
    },
    errors: [],
  };
}

/** Rent rate (%) for each year: yearlyRentRates unchanged, then floored at 0% (this wrapper only). */
export function floatingRentRates(kibor: number[], input: Pick<FloatingRiskInput, "marginPercent" | "capPercent" | "floorPercent">): number[] {
  return yearlyRentRates(kibor, input.marginPercent, input.capPercent, input.floorPercent).map((rate) => Math.max(0, rate));
}

export function financedAmount(input: Pick<FloatingRiskInput, "propertyPrice" | "downPaymentPercent">): { financed: number; down: number } {
  const down = (input.propertyPrice * input.downPaymentPercent) / 100;
  return { financed: input.propertyPrice - down, down };
}

export type FloatingOutcome = {
  totalRent: number;
  totalPaid: number;
  highestPayment: number;
  /** Highest payment as % of the monthly income (2 decimals), or null without an income. */
  incomePercent: number | null;
  /** True when that percent is above 40.00%. */
  aboveIncomeLimit: boolean;
};

/** One KIBOR path (% a year, one per year) through the mortgage page's own schedule. */
export function floatingOutcome(input: FloatingRiskInput, kibor: number[]): FloatingOutcome {
  const { financed, down } = financedAmount(input);
  const rows = homeFinanceFloatingSchedule(financed, floatingRentRates(kibor, input), input.tenureYears, input.paymentMethod);
  const payments = rows.map((row) => row.payment);
  const high = highestPayment(payments);
  const share = input.monthlyIncome === null ? null : paymentToIncome(high, input.monthlyIncome);
  return {
    totalRent: totalRent(rows),
    totalPaid: down + payments.reduce((sum, payment) => sum + payment, 0),
    highestPayment: high,
    incomePercent: share ? share.percent : null,
    aboveIncomeLimit: share ? share.above : false,
  };
}

/** Base case KIBOR: the starting KIBOR in year 1, the long-run rate in every later year. */
export function baseKiborPath(input: FloatingRiskInput): number[] {
  return Array.from({ length: input.tenureYears }, (_, index) => (index === 0 ? input.startingKiborPercent : input.longRunKiborPercent));
}

export type Spread = { p5: number; p50: number; p95: number };

export type FloatingRiskResult = {
  base: FloatingOutcome;
  meanTotalRent: number;
  totalRent: Spread;
  meanTotalPaid: number;
  valueAtRisk: number;
  expectedShortfall: number;
  tailCount: number;
  fewTail: boolean;
  highestPayment: Spread;
  /** Only with an income: payment as % of income, and the % of paths above 40%. */
  income: (Spread & { shareAbovePercent: number }) | null;
  /** KIBOR percentiles (%) for years 1 to the tenure. */
  fan: { years: number[]; p5: number[]; p50: number[]; p95: number[] };
  histogram: Histogram;
};

function spreadOf(values: ArrayLike<number>): Spread {
  const sorted = sortedCopy(values);
  return { p5: percentileSorted(sorted, 0.05), p50: percentileSorted(sorted, 0.5), p95: percentileSorted(sorted, 0.95) };
}

function showable(values: number[]): boolean {
  return values.every((value) => Number.isFinite(value) && Math.abs(value) <= FLOATING_SHOWN_MAX);
}

/** Runs the simulation. Throws Error(message) for the budget or a result too large to show. */
export function simulateFloatingRisk(input: FloatingRiskInput): FloatingRiskResult {
  const years = input.tenureYears;
  const paths = input.paths;
  if (paths * years * 12 > FLOATING_WORK_BUDGET) throw new Error(FLOATING_RISK_MESSAGES.budget);
  const base = floatingOutcome(input, baseKiborPath(input));
  const step = vasicekStep({ a: input.meanReversion, b: input.longRunKiborPercent, sigma: input.volatilityPercent }, 1);
  const drift = input.longRunKiborPercent * step.pull;
  const normal = createNormal(createRng(input.seed));
  const kiborAll = new Float64Array(paths * years);
  const rents = new Float64Array(paths);
  const paid = new Float64Array(paths);
  const highs = new Float64Array(paths);
  const incomes = new Float64Array(input.monthlyIncome === null ? 0 : paths);
  let above = 0;
  const kibor = new Array<number>(years);
  for (let path = 0; path < paths; path += 1) {
    let value = input.startingKiborPercent;
    for (let year = 0; year < years; year += 1) {
      if (year > 0) value = value * step.decay + drift + step.sd * normal();
      kibor[year] = value;
      kiborAll[path * years + year] = value;
    }
    const outcome = floatingOutcome(input, kibor);
    rents[path] = outcome.totalRent;
    paid[path] = outcome.totalPaid;
    highs[path] = outcome.highestPayment;
    if (input.monthlyIncome !== null) {
      incomes[path] = outcome.incomePercent ?? Number.NaN;
      if (outcome.aboveIncomeLimit) above += 1;
    }
  }
  const losses = rents.map((rent) => rent - base.totalRent);
  const risk = tailRisk(losses, input.confidence / 100);
  const fan = { years: [] as number[], p5: [] as number[], p50: [] as number[], p95: [] as number[] };
  const column = new Float64Array(paths);
  for (let year = 0; year < years; year += 1) {
    for (let path = 0; path < paths; path += 1) column[path] = kiborAll[path * years + year];
    const spread = spreadOf(column);
    fan.years.push(year + 1);
    fan.p5.push(spread.p5);
    fan.p50.push(spread.p50);
    fan.p95.push(spread.p95);
  }
  const result: FloatingRiskResult = {
    base,
    meanTotalRent: mean(rents),
    totalRent: spreadOf(rents),
    meanTotalPaid: mean(paid),
    valueAtRisk: risk.valueAtRisk,
    expectedShortfall: risk.expectedShortfall,
    tailCount: risk.tailCount,
    fewTail: risk.tailCount < MIN_TAIL_COUNT,
    highestPayment: spreadOf(highs),
    income: input.monthlyIncome === null ? null : { ...spreadOf(incomes), shareAbovePercent: (above / paths) * 100 },
    fan,
    histogram: histogram(rents),
  };
  const shown = [
    base.totalRent, base.totalPaid, base.highestPayment, base.incomePercent ?? 0,
    result.meanTotalRent, result.totalRent.p5, result.totalRent.p50, result.totalRent.p95, result.meanTotalPaid,
    result.valueAtRisk, result.expectedShortfall, result.highestPayment.p5, result.highestPayment.p50, result.highestPayment.p95,
    ...(result.income ? [result.income.p5, result.income.p50, result.income.p95, result.income.shareAbovePercent] : []),
    ...fan.p5, ...fan.p50, ...fan.p95, ...result.histogram.centers, result.histogram.width,
  ];
  if (!showable(shown)) throw new Error(FLOATING_RISK_MESSAGES.tooLarge);
  return result;
}

/** Exact mean and sd of KIBOR in a year (1 = the starting KIBOR, so sd 0). */
export function kiborMoments(input: Pick<FloatingRiskInput, "startingKiborPercent" | "longRunKiborPercent" | "meanReversion" | "volatilityPercent">, year: number): { mean: number; sd: number } {
  const step = vasicekStep({ a: input.meanReversion, b: input.longRunKiborPercent, sigma: input.volatilityPercent }, year - 1);
  return { mean: input.startingKiborPercent * step.decay + input.longRunKiborPercent * step.pull, sd: step.sd };
}

/**
 * Exact answer for the Equal method when no cap, floor or the 0% floor ever binds (a check for the
 * tests): the balances do not depend on the rates, so total rent is a fixed weighted sum of the
 * yearly rates, hence normal, with the Vasicek covariances Cov(K_s, K_t) =
 * sigma^2 e^(-a (t - s)) (1 - e^(-2 a s)) / 2a for s <= t (years from the start).
 */
export function exactEqualRentRisk(input: FloatingRiskInput): { mean: number; sd: number; base: number; valueAtRisk: number; expectedShortfall: number } {
  const { financed } = financedAmount(input);
  const years = input.tenureYears;
  const months = years * 12;
  const unit = financed / months;
  const weights = Array.from({ length: years }, (_, year) => {
    let sum = 0;
    for (let m = year * 12; m < year * 12 + 12; m += 1) sum += Math.max(0, financed - m * unit);
    return sum / 1200;
  });
  const { meanReversion: a, volatilityPercent: sigma, marginPercent: margin } = input;
  const covariance = (s: number, t: number) => {
    const low = Math.min(s, t);
    const gap = Math.abs(t - s);
    const variance = a === 0 ? low : -Math.expm1(-2 * a * low) / (2 * a);
    return sigma * sigma * Math.exp(-a * gap) * variance;
  };
  let meanRent = 0;
  let variance = 0;
  for (let y = 0; y < years; y += 1) {
    meanRent += weights[y] * (kiborMoments(input, y + 1).mean + margin);
    for (let x = 0; x < years; x += 1) variance += weights[y] * weights[x] * covariance(y, x);
  }
  const base = baseKiborPath(input).reduce((sum, value, year) => sum + weights[year] * (value + margin), 0);
  const sd = Math.sqrt(Math.max(0, variance));
  const alpha = input.confidence / 100;
  const z = normalInv(alpha);
  return { mean: meanRent, sd, base, valueAtRisk: meanRent - base + z * sd, expectedShortfall: meanRent - base + (sd * normalPdf(z)) / (1 - alpha) };
}
