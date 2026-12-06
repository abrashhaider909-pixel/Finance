/**
 * QUANT-1D: the CIR option for both Risk Lab tabs. The Vasicek functions (simulateSukukRisk,
 * simulateFloatingRisk) are not changed; these run the same inputs with the CIR model instead.
 *
 * - Rate model "vasicek" (default) or "cir". Only CIR adds an input: the CIR volatility sigma, typed
 *   in % (5 = 0.05). Rate moves scale with sqrt(rate): sigma sqrt(r) a year. The limit 0% to 10%
 *   keeps that under 10% a year at every allowed rate (at most 10% x sqrt(50%) = 7.1%), within
 *   the plan's 10% cap on rate volatility.
 * - CIR rates cannot be below 0%: a starting rate (current yield or starting KIBOR) or a long-run
 *   rate below 0% is refused with a message. 0% is allowed.
 * - Steps are monthly (full-truncation Euler, see cir.ts). Sukuk tab: one step a month up to the
 *   horizon. Floating rent tab: twelve steps a year; year y + 1 uses KIBOR after y years.
 * - Sukuk tab: the same cash flows and the same conventions as the Vasicek tab (rates typed at the
 *   payment frequency, continuous inside), with the CIR zero-coupon price for the base value and
 *   for the value at the horizon.
 * - Floating rent tab: each simulated KIBOR path goes through the same unchanged mortgage
 *   functions (floatingOutcome -> yearlyRentRates -> homeFinanceFloatingSchedule). The base case
 *   is the same as for Vasicek (starting KIBOR in year 1, the long-run rate after).
 */
import { cirAB, cirEulerStep, cirZeroPrice, CIR_DT, fellerHolds, type CirParams } from "./cir";
import {
  baseKiborPath,
  FLOATING_RISK_MESSAGES,
  FLOATING_SHOWN_MAX,
  FLOATING_WORK_BUDGET,
  floatingOutcome,
  type FloatingRiskInput,
  type FloatingRiskResult,
  type FloatingRiskText,
  type Spread,
} from "./floatingRentRisk";
import { createNormal, createRng } from "./random";
import { histogram, mean, MIN_TAIL_COUNT, percentileSorted, sortedCopy, tailRisk } from "./stats";
import {
  fromContinuous,
  SHOWN_MAX,
  SUKUK_RISK_MESSAGES,
  sukukCashflows,
  toContinuous,
  WORK_BUDGET,
  type FanChart,
  type SukukCashflow,
  type SukukRiskInput,
  type SukukRiskResult,
  type SukukRiskText,
} from "./sukukRisk";

export const RATE_MODELS = ["vasicek", "cir"] as const;
export type RateModel = (typeof RATE_MODELS)[number];
export const DEFAULT_RATE_MODEL: RateModel = "vasicek";
export const DEFAULT_CIR_VOLATILITY_TEXT = "5";
export const CIR_VOLATILITY_MAX_PERCENT = 10;

export const CIR_MESSAGES = {
  volatility: "CIR volatility must be between 0% and 10%.",
  currentYield: "With the CIR model the current yield must be 0% or more, because CIR rates cannot go below 0%.",
  longRunRate: "With the CIR model the long-run rate (b) must be 0% or more.",
  startingKibor: "With the CIR model the starting KIBOR must be 0% or more, because CIR rates cannot go below 0%.",
  longRunKibor: "With the CIR model the long-run KIBOR (b) must be 0% or more.",
} as const;

function readNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** The CIR volatility as typed, in %, or null when it is not between 0% and 10%. */
export function parseCirVolatility(text: string): number | null {
  const value = readNumber(text);
  return value !== null && value >= 0 && value <= CIR_VOLATILITY_MAX_PERCENT ? value : null;
}

function cirVolatilityErrors(cirVolatility: string): string[] {
  return parseCirVolatility(cirVolatility) === null ? [CIR_MESSAGES.volatility] : [];
}

/** The extra rules when CIR is chosen on the Sukuk tab (the Vasicek rules still apply as well). */
export function sukukCirErrors(text: SukukRiskText, cirVolatility: string): string[] {
  const errors: string[] = [];
  const yieldValue = readNumber(text.currentYield);
  if (yieldValue !== null && yieldValue < 0) errors.push(CIR_MESSAGES.currentYield);
  const longRun = readNumber(text.longRunRate);
  if (longRun !== null && longRun < 0) errors.push(CIR_MESSAGES.longRunRate);
  return [...errors, ...cirVolatilityErrors(cirVolatility)];
}

/** The extra rules when CIR is chosen on the Floating rent tab. */
export function floatingCirErrors(text: FloatingRiskText, cirVolatility: string): string[] {
  const errors: string[] = [];
  const start = readNumber(text.startingKibor);
  if (start !== null && start < 0) errors.push(CIR_MESSAGES.startingKibor);
  const longRun = readNumber(text.longRunKibor);
  if (longRun !== null && longRun < 0) errors.push(CIR_MESSAGES.longRunKibor);
  return [...errors, ...cirVolatilityErrors(cirVolatility)];
}

/** Sukuk tab: CIR parameters in decimals (continuous compounding for the rates). */
export function sukukCirModel(input: SukukRiskInput, cirVolatilityPercent: number): { r0: number; params: CirParams; horizon: number } {
  return {
    r0: toContinuous(input.currentYieldPercent, input.frequency),
    params: { a: input.meanReversion, b: toContinuous(input.longRunRatePercent, input.frequency), sigma: cirVolatilityPercent / 100 },
    horizon: input.horizonMonths / 12,
  };
}

/** Floating rent tab: CIR parameters in decimals (KIBOR % / 100). */
export function floatingCirModel(input: FloatingRiskInput, cirVolatilityPercent: number): { k0: number; params: CirParams } {
  return {
    k0: input.startingKiborPercent / 100,
    params: { a: input.meanReversion, b: input.longRunKiborPercent / 100, sigma: cirVolatilityPercent / 100 },
  };
}

/** Base value today with the CIR curve at r0. */
export function sukukCirBaseValue(cashflows: SukukCashflow[], r0: number, params: CirParams): number {
  return cashflows.reduce((total, flow) => total + flow.amount * cirZeroPrice(params, r0, flow.time), 0);
}

/** Value at the horizon with the CIR curve: rentals paid by then plus the rest discounted. */
export function sukukCirHorizonValuer(cashflows: SukukCashflow[], params: CirParams, horizon: number): (rate: number) => number {
  let received = 0;
  const amounts: number[] = [];
  const lnA: number[] = [];
  const bigB: number[] = [];
  for (const flow of cashflows) {
    if (flow.time <= horizon + 1e-12) {
      received += flow.amount;
    } else {
      // A and B are worked out once; each path then needs one exp per cash flow.
      const ab = cirAB(params, flow.time - horizon);
      amounts.push(flow.amount);
      lnA.push(ab.lnA);
      bigB.push(ab.B);
    }
  }
  return (rate: number) => {
    let total = received;
    for (let index = 0; index < amounts.length; index += 1) total += amounts[index] * Math.exp(lnA[index] - bigB[index] * rate);
    return total;
  };
}

export type CirExtra = { fellerHolds: boolean };

function allShowable(values: number[], limit: number): boolean {
  return values.every((value) => Number.isFinite(value) && Math.abs(value) <= limit);
}

/** Sukuk tab with CIR. Same result shape as simulateSukukRisk; steps = months to the horizon. */
export function simulateSukukRiskCir(input: SukukRiskInput, cirVolatilityPercent: number): SukukRiskResult & CirExtra {
  const { r0, params, horizon } = sukukCirModel(input, cirVolatilityPercent);
  if (r0 < 0) throw new Error(CIR_MESSAGES.currentYield);
  if (params.b < 0) throw new Error(CIR_MESSAGES.longRunRate);
  const steps = input.horizonMonths;
  const paths = input.paths;
  if (paths * steps > WORK_BUDGET) throw new Error(SUKUK_RISK_MESSAGES.budget);
  const cashflows = sukukCashflows(input.face, input.rentalRatePercent, input.years, input.frequency);
  const baseValue = sukukCirBaseValue(cashflows, r0, params);
  const valueAt = sukukCirHorizonValuer(cashflows, params, horizon);
  const normal = createNormal(createRng(input.seed));
  const width = steps + 1;
  const rates = new Float64Array(paths * width);
  const values = new Float64Array(paths);
  const losses = new Float64Array(paths);
  for (let path = 0; path < paths; path += 1) {
    let x = r0;
    const row = path * width;
    rates[row] = r0;
    for (let k = 1; k <= steps; k += 1) {
      x = cirEulerStep(params, x, CIR_DT, normal());
      rates[row + k] = x > 0 ? x : 0;
    }
    values[path] = valueAt(rates[row + steps]);
    losses[path] = baseValue - values[path];
  }
  const risk = tailRisk(losses, input.confidence / 100);
  const sortedValues = sortedCopy(values);
  const fan: FanChart = { months: [], p5: [], p50: [], p95: [] };
  const column = new Float64Array(paths);
  for (let k = 0; k <= steps; k += 1) {
    for (let path = 0; path < paths; path += 1) column[path] = rates[path * width + k];
    column.sort();
    fan.months.push(k);
    fan.p5.push(fromContinuous(percentileSorted(column, 0.05), input.frequency));
    fan.p50.push(fromContinuous(percentileSorted(column, 0.5), input.frequency));
    fan.p95.push(fromContinuous(percentileSorted(column, 0.95), input.frequency));
  }
  const result: SukukRiskResult & CirExtra = {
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
    fellerHolds: fellerHolds(params),
  };
  const shown = [
    result.baseValue, result.meanValue, result.valueAtRisk, result.expectedShortfall, result.p5, result.p50, result.p95,
    ...fan.p5, ...fan.p50, ...fan.p95, ...result.histogram.centers, result.histogram.width,
  ];
  if (!allShowable(shown, SHOWN_MAX)) throw new Error(SUKUK_RISK_MESSAGES.tooLarge);
  return result;
}

function spreadOf(values: ArrayLike<number>): Spread {
  const sorted = sortedCopy(values);
  return { p5: percentileSorted(sorted, 0.05), p50: percentileSorted(sorted, 0.5), p95: percentileSorted(sorted, 0.95) };
}

/** Floating rent tab with CIR. Same result shape as simulateFloatingRisk. */
export function simulateFloatingRiskCir(input: FloatingRiskInput, cirVolatilityPercent: number): FloatingRiskResult & CirExtra {
  const years = input.tenureYears;
  const paths = input.paths;
  if (paths * years * 12 > FLOATING_WORK_BUDGET) throw new Error(FLOATING_RISK_MESSAGES.budget);
  const { k0, params } = floatingCirModel(input, cirVolatilityPercent);
  if (k0 < 0) throw new Error(CIR_MESSAGES.startingKibor);
  if (params.b < 0) throw new Error(CIR_MESSAGES.longRunKibor);
  const base = floatingOutcome(input, baseKiborPath(input));
  const normal = createNormal(createRng(input.seed));
  const kiborAll = new Float64Array(paths * years);
  const rents = new Float64Array(paths);
  const paid = new Float64Array(paths);
  const highs = new Float64Array(paths);
  const incomes = new Float64Array(input.monthlyIncome === null ? 0 : paths);
  let above = 0;
  const kibor = new Array<number>(years);
  for (let path = 0; path < paths; path += 1) {
    let x = k0;
    for (let year = 0; year < years; year += 1) {
      if (year > 0) for (let month = 0; month < 12; month += 1) x = cirEulerStep(params, x, CIR_DT, normal());
      // KIBOR in % a year, never below 0%.
      kibor[year] = (x > 0 ? x : 0) * 100;
      kiborAll[path * years + year] = kibor[year];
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
  const result: FloatingRiskResult & CirExtra = {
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
    fellerHolds: fellerHolds(params),
  };
  const shown = [
    base.totalRent, base.totalPaid, base.highestPayment, base.incomePercent ?? 0,
    result.meanTotalRent, result.totalRent.p5, result.totalRent.p50, result.totalRent.p95, result.meanTotalPaid,
    result.valueAtRisk, result.expectedShortfall, result.highestPayment.p5, result.highestPayment.p50, result.highestPayment.p95,
    ...(result.income ? [result.income.p5, result.income.p50, result.income.p95, result.income.shareAbovePercent] : []),
    ...fan.p5, ...fan.p50, ...fan.p95, ...result.histogram.centers, result.histogram.width,
  ];
  if (!allShowable(shown, FLOATING_SHOWN_MAX)) throw new Error(FLOATING_RISK_MESSAGES.tooLarge);
  return result;
}

/** Feller check for the typed inputs, or null when they cannot be read yet. */
export function sukukFeller(input: SukukRiskInput | null, cirVolatilityPercent: number | null): boolean | null {
  if (!input || cirVolatilityPercent === null) return null;
  return fellerHolds(sukukCirModel(input, cirVolatilityPercent).params);
}

export function floatingFeller(input: FloatingRiskInput | null, cirVolatilityPercent: number | null): boolean | null {
  if (!input || cirVolatilityPercent === null) return null;
  return fellerHolds(floatingCirModel(input, cirVolatilityPercent).params);
}
