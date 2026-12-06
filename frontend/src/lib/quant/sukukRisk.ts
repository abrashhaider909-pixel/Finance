/**
 * QUANT-1A: Sukuk rate risk. How much the value of a fixed-rental Sukuk could change over a
 * horizon if rates move as in the Vasicek model, simulated with seeded random numbers.
 *
 * SCHOLAR REVIEW: this frames the risk of a Sukuk's value through an interest-rate model and
 * uses a market yield to discount its rentals. Benchmarking Sukuk rentals and values to market
 * rates is common practice, but whether this framing is appropriate for a given Sukuk is for a
 * scholar to confirm. (Kept out of the app's text on purpose.)
 *
 * Conventions:
 * - The current yield and the long-run rate b are typed in percent, compounded at the Sukuk's
 *   payment frequency, like the Bond & Sukuk page. The model works in continuous compounding:
 *   r = f ln(1 + y / f). Rates shown back to people are converted the other way.
 *   With sigma = 0 and b = the current yield, the base value is exactly the Bond & Sukuk price.
 * - Cash flows: n = round(years x frequency) payments of face x rate / frequency at i / frequency
 *   years, plus the face value with the last one (the same schedule as lib/pricingEngine.ts).
 * - Base value V0 = sum of cash flows x P(0, t; r0).
 * - Value at the horizon H = rentals paid by H (not reinvested) + remaining cash flows x
 *   P(H, t; r_H). Loss = V0 - value at H (negative = a gain).
 * - Value at H falls as r_H rises, so the exact VaR is the loss at the upper alpha quantile of
 *   r_H; exactSukukRisk gives it (and ES by numerical integration) as a check for the simulation.
 */
import { createNormal, createRng, SEED_MAX } from "./random";
import { normalInv, normalPdf } from "./normal";
import { histogram, mean, MIN_TAIL_COUNT, percentileSorted, sortedCopy, tailRisk, type Histogram } from "./stats";
import { vasicekB, vasicekLnA, vasicekMoments, vasicekStep, type VasicekParams } from "./vasicek";

export const MONEY_MAX = 1e12;
export const RATE_MIN_PERCENT = -5;
export const RATE_MAX_PERCENT = 50;
export const RENTAL_MAX_PERCENT = 50;
export const VOLATILITY_MAX_PERCENT = 10;
export const MEAN_REVERSION_MAX = 10;
export const YEARS_MAX = 50;
export const PATHS_MIN = 1000;
export const PATHS_MAX = 10000;
export const PATH_CHOICES = [1000, 5000, 10000] as const;
export const DEFAULT_PATHS = 5000;
export const DEFAULT_SEED = 12345;
export const FREQUENCIES = [1, 2, 4, 12] as const;
export const HORIZON_MONTHS = [1, 3, 12] as const;
export const CONFIDENCE_LEVELS = [95, 99] as const;
/** Paths x steps may not exceed this, so the browser never freezes. */
export const WORK_BUDGET = 1_000_000;
/** Weekly steps for the fan chart: 1 month = 4, 3 months = 13, 1 year = 52. */
export const STEPS_BY_HORIZON: Readonly<Record<number, number>> = { 1: 4, 3: 13, 12: 52 };

export const SUKUK_RISK_MESSAGES = {
  face: "Face value must be a number above 0 and at most 1,000,000,000,000.",
  rentalRate: "Rental rate must be between 0% and 50%.",
  currentYield: "Current yield must be between -5% and 50%.",
  years: "Years to maturity must be above 0 and at most 50.",
  noPayment: "Years to maturity must give at least one payment at this frequency.",
  frequency: "Choose a payment frequency: annual, semiannual, quarterly or monthly.",
  meanReversion: "Mean reversion speed (a) must be between 0 and 10.",
  longRunRate: "Long-run rate (b) must be between -5% and 50%.",
  volatility: "Rate volatility must be between 0% and 10%.",
  horizon: "Choose a horizon of 1 month, 3 months or 1 year.",
  horizonBeforeMaturity: "The horizon must be before the Sukuk matures.",
  paths: "Paths must be a whole number from 1,000 to 10,000.",
  budget: "Paths times steps must be at most 1,000,000.",
  seed: "Seed must be a whole number from 0 to 4,294,967,295.",
  confidence: "Choose 95% or 99% confidence.",
  tooLarge: "These inputs give a result too large to show. Try smaller values.",
  fewTail: "Few simulated results lie beyond this confidence level, so VaR and expected shortfall are unstable. Use more paths.",
} as const;

/** The form, as typed. */
export type SukukRiskText = {
  face: string;
  rentalRate: string;
  currentYield: string;
  years: string;
  frequency: string;
  meanReversion: string;
  longRunRate: string;
  volatility: string;
  horizonMonths: string;
  paths: string;
  seed: string;
  confidence: string;
};

export const DEFAULT_SUKUK_RISK_TEXT: SukukRiskText = {
  face: "1000",
  rentalRate: "6",
  currentYield: "5",
  years: "10",
  frequency: "2",
  meanReversion: "0.10",
  longRunRate: "5",
  volatility: "1",
  horizonMonths: "12",
  paths: String(DEFAULT_PATHS),
  seed: String(DEFAULT_SEED),
  confidence: "95",
};

export type SukukRiskInput = {
  face: number;
  rentalRatePercent: number;
  currentYieldPercent: number;
  years: number;
  frequency: number;
  meanReversion: number;
  longRunRatePercent: number;
  volatilityPercent: number;
  horizonMonths: number;
  paths: number;
  seed: number;
  /** 95 or 99. */
  confidence: number;
};

/** A typed number, or null when blank or not a number. */
function readNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function between(value: number | null, low: number, high: number): value is number {
  return value !== null && value >= low && value <= high;
}

export function paymentCount(years: number, frequency: number): number {
  return Math.round(years * frequency);
}

/** Paths x steps budget check (null when within the budget). */
export function budgetError(paths: number, steps: number): string | null {
  return paths * steps > WORK_BUDGET ? SUKUK_RISK_MESSAGES.budget : null;
}

/** One message per broken rule, in form order. Empty when the inputs can run. */
export function sukukRiskInputErrors(text: SukukRiskText): string[] {
  const errors: string[] = [];
  const face = readNumber(text.face);
  if (!(face !== null && face > 0 && face <= MONEY_MAX)) errors.push(SUKUK_RISK_MESSAGES.face);
  if (!between(readNumber(text.rentalRate), 0, RENTAL_MAX_PERCENT)) errors.push(SUKUK_RISK_MESSAGES.rentalRate);
  if (!between(readNumber(text.currentYield), RATE_MIN_PERCENT, RATE_MAX_PERCENT)) errors.push(SUKUK_RISK_MESSAGES.currentYield);
  const years = readNumber(text.years);
  const frequency = readNumber(text.frequency);
  const yearsOk = years !== null && years > 0 && years <= YEARS_MAX;
  if (!yearsOk) errors.push(SUKUK_RISK_MESSAGES.years);
  const frequencyOk = frequency !== null && (FREQUENCIES as readonly number[]).includes(frequency);
  if (!frequencyOk) errors.push(SUKUK_RISK_MESSAGES.frequency);
  const payments = yearsOk && frequencyOk ? paymentCount(years, frequency) : 0;
  if (yearsOk && frequencyOk && payments < 1) errors.push(SUKUK_RISK_MESSAGES.noPayment);
  if (!between(readNumber(text.meanReversion), 0, MEAN_REVERSION_MAX)) errors.push(SUKUK_RISK_MESSAGES.meanReversion);
  if (!between(readNumber(text.longRunRate), RATE_MIN_PERCENT, RATE_MAX_PERCENT)) errors.push(SUKUK_RISK_MESSAGES.longRunRate);
  if (!between(readNumber(text.volatility), 0, VOLATILITY_MAX_PERCENT)) errors.push(SUKUK_RISK_MESSAGES.volatility);
  const horizon = readNumber(text.horizonMonths);
  const horizonOk = horizon !== null && (HORIZON_MONTHS as readonly number[]).includes(horizon);
  if (!horizonOk) errors.push(SUKUK_RISK_MESSAGES.horizon);
  if (horizonOk && payments >= 1 && frequency !== null && horizon / 12 >= payments / frequency) {
    errors.push(SUKUK_RISK_MESSAGES.horizonBeforeMaturity);
  }
  const paths = readNumber(text.paths);
  const pathsOk = paths !== null && Number.isInteger(paths) && paths >= PATHS_MIN && paths <= PATHS_MAX;
  if (!pathsOk) errors.push(SUKUK_RISK_MESSAGES.paths);
  if (pathsOk && horizonOk) {
    const budget = budgetError(paths, STEPS_BY_HORIZON[horizon]);
    if (budget) errors.push(budget);
  }
  const seed = readNumber(text.seed);
  if (!(seed !== null && Number.isInteger(seed) && seed >= 0 && seed <= SEED_MAX)) errors.push(SUKUK_RISK_MESSAGES.seed);
  const confidence = readNumber(text.confidence);
  if (!(confidence !== null && (CONFIDENCE_LEVELS as readonly number[]).includes(confidence))) errors.push(SUKUK_RISK_MESSAGES.confidence);
  return errors;
}

/** The typed inputs as numbers, or the messages when any rule is broken. */
export function parseSukukRiskText(text: SukukRiskText): { input: SukukRiskInput; errors: [] } | { input: null; errors: string[] } {
  const errors = sukukRiskInputErrors(text);
  if (errors.length) return { input: null, errors };
  const n = (value: string) => Number(value.trim());
  return {
    input: {
      face: n(text.face),
      rentalRatePercent: n(text.rentalRate),
      currentYieldPercent: n(text.currentYield),
      years: n(text.years),
      frequency: n(text.frequency),
      meanReversion: n(text.meanReversion),
      longRunRatePercent: n(text.longRunRate),
      volatilityPercent: n(text.volatility),
      horizonMonths: n(text.horizonMonths),
      paths: n(text.paths),
      seed: n(text.seed),
      confidence: n(text.confidence),
    },
    errors: [],
  };
}

/** Percent compounded f times a year -> continuous decimal. */
export function toContinuous(ratePercent: number, frequency: number): number {
  return frequency * Math.log1p(ratePercent / 100 / frequency);
}

/** Continuous decimal -> percent compounded f times a year. */
export function fromContinuous(rate: number, frequency: number): number {
  return frequency * Math.expm1(rate / frequency) * 100;
}

export type SukukCashflow = { time: number; amount: number };

export function sukukCashflows(face: number, rentalRatePercent: number, years: number, frequency: number): SukukCashflow[] {
  const count = paymentCount(years, frequency);
  const rental = (face * rentalRatePercent) / 100 / frequency;
  return Array.from({ length: count }, (_, index) => ({
    time: (index + 1) / frequency,
    amount: rental + (index === count - 1 ? face : 0),
  }));
}

/** The model inputs in decimals (continuous compounding for the rates). */
export function modelOf(input: SukukRiskInput): { r0: number; params: VasicekParams; horizon: number } {
  return {
    r0: toContinuous(input.currentYieldPercent, input.frequency),
    params: {
      a: input.meanReversion,
      b: toContinuous(input.longRunRatePercent, input.frequency),
      sigma: input.volatilityPercent / 100,
    },
    horizon: input.horizonMonths / 12,
  };
}

/** Base value today: every cash flow discounted with the Vasicek curve at r0. */
export function sukukBaseValue(cashflows: SukukCashflow[], r0: number, params: VasicekParams): number {
  return cashflows.reduce(
    (total, flow) => total + flow.amount * Math.exp(vasicekLnA(params, flow.time) - vasicekB(params.a, flow.time) * r0),
    0,
  );
}

/**
 * Value at the horizon as a function of the short rate then: rentals paid by the horizon plus
 * the remaining cash flows discounted with the Vasicek curve. A and B are worked out once.
 */
export function horizonValuer(cashflows: SukukCashflow[], params: VasicekParams, horizon: number): (rate: number) => number {
  let received = 0;
  const amounts: number[] = [];
  const lnA: number[] = [];
  const bigB: number[] = [];
  for (const flow of cashflows) {
    if (flow.time <= horizon + 1e-12) {
      received += flow.amount;
    } else {
      const tau = flow.time - horizon;
      amounts.push(flow.amount);
      lnA.push(vasicekLnA(params, tau));
      bigB.push(vasicekB(params.a, tau));
    }
  }
  return (rate: number) => {
    let total = received;
    for (let index = 0; index < amounts.length; index += 1) total += amounts[index] * Math.exp(lnA[index] - bigB[index] * rate);
    return total;
  };
}

export type FanChart = {
  /** Months from today, one per step (0 first). */
  months: number[];
  /** Short rate percentiles in percent, at the Sukuk's compounding. */
  p5: number[];
  p50: number[];
  p95: number[];
};

export type SukukRiskResult = {
  baseValue: number;
  meanValue: number;
  valueAtRisk: number;
  expectedShortfall: number;
  p5: number;
  p50: number;
  p95: number;
  tailCount: number;
  /** True when fewer than MIN_TAIL_COUNT results lie beyond the VaR level. */
  fewTail: boolean;
  steps: number;
  fan: FanChart;
  histogram: Histogram;
};

/**
 * Shown numbers above this size are refused as too large (1,000 x the face value limit). With
 * no mean reversion, 10% volatility and 50 years, the Vasicek convexity term alone is about
 * e^208, which is finite but meaningless on screen.
 */
export const SHOWN_MAX = 1e15;

function allShowable(values: number[]): boolean {
  return values.every((value) => Number.isFinite(value) && Math.abs(value) <= SHOWN_MAX);
}

/**
 * Runs the simulation. Throws Error(SUKUK_RISK_MESSAGES.tooLarge) when any shown number would not
 * be finite or would be above SHOWN_MAX, so the screen never shows NaN, Infinity or a meaningless
 * giant number.
 */
export function simulateSukukRisk(input: SukukRiskInput): SukukRiskResult {
  const { r0, params, horizon } = modelOf(input);
  const steps = STEPS_BY_HORIZON[input.horizonMonths];
  const paths = input.paths;
  if (!steps || budgetError(paths, steps)) throw new Error(SUKUK_RISK_MESSAGES.budget);
  const cashflows = sukukCashflows(input.face, input.rentalRatePercent, input.years, input.frequency);
  const baseValue = sukukBaseValue(cashflows, r0, params);
  const valueAt = horizonValuer(cashflows, params, horizon);
  const step = vasicekStep(params, horizon / steps);
  const normal = createNormal(createRng(input.seed));
  const width = steps + 1;
  const rates = new Float64Array(paths * width);
  const values = new Float64Array(paths);
  const losses = new Float64Array(paths);
  const drift = params.b * step.pull;
  for (let path = 0; path < paths; path += 1) {
    let rate = r0;
    const row = path * width;
    rates[row] = rate;
    for (let k = 1; k <= steps; k += 1) {
      rate = rate * step.decay + drift + step.sd * normal();
      rates[row + k] = rate;
    }
    values[path] = valueAt(rate);
    losses[path] = baseValue - values[path];
  }
  const alpha = input.confidence / 100;
  const risk = tailRisk(losses, alpha);
  const sortedValues = sortedCopy(values);
  const fan: FanChart = { months: [], p5: [], p50: [], p95: [] };
  const column = new Float64Array(paths);
  for (let k = 0; k <= steps; k += 1) {
    for (let path = 0; path < paths; path += 1) column[path] = rates[path * width + k];
    column.sort();
    fan.months.push((k * input.horizonMonths) / steps);
    fan.p5.push(fromContinuous(percentileSorted(column, 0.05), input.frequency));
    fan.p50.push(fromContinuous(percentileSorted(column, 0.5), input.frequency));
    fan.p95.push(fromContinuous(percentileSorted(column, 0.95), input.frequency));
  }
  const result: SukukRiskResult = {
    baseValue,
    meanValue: mean(values),
    valueAtRisk: risk.valueAtRisk,
    expectedShortfall: risk.expectedShortfall,
    p5: percentileSorted(sortedValues, 0.05),
    p50: percentileSorted(sortedValues, 0.5),
    p95: percentileSorted(sortedValues, 0.95),
    tailCount: risk.tailCount,
    fewTail: risk.tailCount < MIN_TAIL_COUNT,
    steps,
    fan,
    histogram: histogram(values),
  };
  const shown = [
    result.baseValue, result.meanValue, result.valueAtRisk, result.expectedShortfall, result.p5, result.p50, result.p95,
    ...fan.p5, ...fan.p50, ...fan.p95, ...result.histogram.centers, result.histogram.width,
  ];
  if (!allShowable(shown)) throw new Error(SUKUK_RISK_MESSAGES.tooLarge);
  return result;
}

/**
 * The exact answer the simulation estimates (used by the tests as a check): VaR is the loss at
 * the upper alpha quantile of r_H; ES integrates the loss over the normal tail (Simpson's rule).
 */
export function exactSukukRisk(input: SukukRiskInput): { valueAtRisk: number; expectedShortfall: number; rateMean: number; rateSd: number } {
  const { r0, params, horizon } = modelOf(input);
  const cashflows = sukukCashflows(input.face, input.rentalRatePercent, input.years, input.frequency);
  const baseValue = sukukBaseValue(cashflows, r0, params);
  const valueAt = horizonValuer(cashflows, params, horizon);
  const { mean: rateMean, sd: rateSd } = vasicekMoments(r0, params, horizon);
  const alpha = input.confidence / 100;
  const z = normalInv(alpha);
  const loss = (zz: number) => baseValue - valueAt(rateMean + zz * rateSd);
  const intervals = 4000;
  const span = 12;
  const h = span / intervals;
  let total = 0;
  for (let index = 0; index <= intervals; index += 1) {
    const zz = z + index * h;
    const weight = index === 0 || index === intervals ? 1 : index % 2 ? 4 : 2;
    total += weight * loss(zz) * normalPdf(zz);
  }
  return { valueAtRisk: loss(z), expectedShortfall: (total * h) / 3 / (1 - alpha), rateMean, rateSd };
}
