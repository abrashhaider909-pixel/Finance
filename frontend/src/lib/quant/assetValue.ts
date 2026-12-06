/**
 * QUANT-1E: the Asset value simulation (Risk Lab, Asset value tab): a property's market value
 * moves as geometric Brownian motion (seeded, sampled exactly, see gbm.ts), and the customer's
 * Diminishing Musharakah ownership share is valued at that market value.
 *
 * SCHOLAR REVIEW: this values the customer's share at the property's simulated MARKET value. In
 * Diminishing Musharakah the bank's remaining share is usually bought at a price agreed in the
 * contract, not at market value, so the market value of the share is not what the customer pays
 * or receives on buyout. Whether buyout units should follow market value instead of the agreed
 * price, and how a fall in market value is shared between the partners, is for a scholar to
 * confirm. (Kept out of the app's text apart from the neutral note on the page.)
 *
 * Conventions:
 * - Drift (mu) and volatility (sigma) are typed in % a year; the horizon in years (decimals allowed).
 * - The fan chart reads the paths at up to 60 equal steps (monthly when the horizon is 5 years or
 *   less). Each step is an exact GBM step, so the value at the horizon is exactly
 *   S0 exp((mu - sigma^2 / 2) T + sigma sqrt(T) Z).
 * - With antithetic draws the paths come in pairs: the second path of a pair uses the opposite of
 *   every draw of the first. Every path choice is an even number.
 * - Share value = ownership share x property value. Loss = share value today - share value at the
 *   horizon (a gain is a negative loss). VaR and ES are of that loss (stats.ts definitions).
 */
import { createNormal, createRng, SEED_MAX } from "./random";
import { gbmLowerTailMean, gbmQuantile } from "./gbm";
import { histogram, mean, MIN_TAIL_COUNT, percentileSorted, sortedCopy, tailRisk, type Histogram } from "./stats";

export const ASSET_MONEY_MAX = 1e12;
export const ASSET_DRIFT_MIN = -50;
export const ASSET_DRIFT_MAX = 50;
export const ASSET_VOLATILITY_MAX = 100;
export const ASSET_HORIZON_MAX = 50;
export const ASSET_PATH_CHOICES = [1000, 5000, 10000] as const;
export const ASSET_DEFAULT_PATHS = 5000;
/** The fan chart uses at most this many steps (10,000 paths x 60 steps = 600,000 draws). */
export const ASSET_FAN_STEPS_MAX = 60;
/** Shown numbers above this are refused as too large. */
export const ASSET_SHOWN_MAX = 1e15;

export const ASSET_MESSAGES = {
  propertyValue: "Property market value must be a number above 0 and at most 1,000,000,000,000.",
  ownership: "Your ownership share must be above 0% and at most 100%.",
  drift: "Expected growth (drift) must be between -50% and 50% a year.",
  volatility: "Volatility must be between 0% and 100% a year.",
  horizon: "Horizon must be above 0 and at most 50 years.",
  paths: "Paths must be 1,000, 5,000 or 10,000.",
  seed: "Seed must be a whole number from 0 to 4,294,967,295.",
  confidence: "Choose 95% or 99% confidence.",
  tooLarge: "These inputs give a result too large to show. Try smaller values.",
  fewTail: "Few simulated results lie beyond this confidence level, so VaR and expected shortfall are unstable. Use more paths.",
} as const;

export type AssetValueText = {
  propertyValue: string;
  ownershipPercent: string;
  drift: string;
  volatility: string;
  horizonYears: string;
  confidence: string;
  paths: string;
  seed: string;
  /** "yes" or "no". */
  antithetic: string;
};

export const DEFAULT_ASSET_VALUE_TEXT: AssetValueText = {
  propertyValue: "300000",
  ownershipPercent: "20",
  drift: "5",
  volatility: "10",
  horizonYears: "5",
  confidence: "95",
  paths: String(ASSET_DEFAULT_PATHS),
  seed: "12345",
  antithetic: "no",
};

export type AssetValueInput = {
  propertyValue: number;
  ownershipPercent: number;
  driftPercent: number;
  volatilityPercent: number;
  horizonYears: number;
  confidence: number;
  paths: number;
  seed: number;
  antithetic: boolean;
};

function readNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function between(value: number | null, low: number, high: number): value is number {
  return value !== null && value >= low && value <= high;
}

/** One message per broken rule, in form order. Empty when the inputs can run. */
export function assetValueInputErrors(text: AssetValueText): string[] {
  const M = ASSET_MESSAGES;
  const errors: string[] = [];
  const value = readNumber(text.propertyValue);
  if (!(value !== null && value > 0 && value <= ASSET_MONEY_MAX)) errors.push(M.propertyValue);
  const share = readNumber(text.ownershipPercent);
  if (!(share !== null && share > 0 && share <= 100)) errors.push(M.ownership);
  if (!between(readNumber(text.drift), ASSET_DRIFT_MIN, ASSET_DRIFT_MAX)) errors.push(M.drift);
  if (!between(readNumber(text.volatility), 0, ASSET_VOLATILITY_MAX)) errors.push(M.volatility);
  const horizon = readNumber(text.horizonYears);
  if (!(horizon !== null && horizon > 0 && horizon <= ASSET_HORIZON_MAX)) errors.push(M.horizon);
  const confidence = readNumber(text.confidence);
  if (!(confidence === 95 || confidence === 99)) errors.push(M.confidence);
  const paths = readNumber(text.paths);
  if (!(paths !== null && (ASSET_PATH_CHOICES as readonly number[]).includes(paths))) errors.push(M.paths);
  const seed = readNumber(text.seed);
  if (!(seed !== null && Number.isInteger(seed) && seed >= 0 && seed <= SEED_MAX)) errors.push(M.seed);
  return errors;
}

export function parseAssetValueText(text: AssetValueText): { input: AssetValueInput; errors: [] } | { input: null; errors: string[] } {
  const errors = assetValueInputErrors(text);
  if (errors.length) return { input: null, errors };
  const n = (value: string) => Number(value.trim());
  return {
    input: {
      propertyValue: n(text.propertyValue),
      ownershipPercent: n(text.ownershipPercent),
      driftPercent: n(text.drift),
      volatilityPercent: n(text.volatility),
      horizonYears: n(text.horizonYears),
      confidence: n(text.confidence),
      paths: n(text.paths),
      seed: n(text.seed),
      antithetic: text.antithetic === "yes",
    },
    errors: [],
  };
}

/** Steps of the fan chart: monthly up to 5 years, then 60 equal steps. At least 1. */
export function assetFanSteps(horizonYears: number): number {
  return Math.min(ASSET_FAN_STEPS_MAX, Math.max(1, Math.round(horizonYears * 12)));
}

export type AssetSpread = { p5: number; p50: number; p95: number };

export type AssetValueResult = {
  propertyToday: number;
  shareToday: number;
  meanValue: number;
  value: AssetSpread;
  meanShare: number;
  share: AssetSpread;
  valueAtRisk: number;
  expectedShortfall: number;
  tailCount: number;
  fewTail: boolean;
  /** Property value percentiles at 0 (today) and each step, in years from today. */
  fan: { years: number[]; p5: number[]; p50: number[]; p95: number[] };
  /** Property value at the horizon. */
  histogram: Histogram;
};

function spreadOf(sorted: Float64Array): AssetSpread {
  return { p5: percentileSorted(sorted, 0.05), p50: percentileSorted(sorted, 0.5), p95: percentileSorted(sorted, 0.95) };
}

/** Runs the simulation. Throws Error(message) when a result is too large to show. */
export function simulateAssetValue(input: AssetValueInput): AssetValueResult {
  const { propertyValue: s0, paths } = input;
  const mu = input.driftPercent / 100;
  const sigma = input.volatilityPercent / 100;
  const weight = input.ownershipPercent / 100;
  const steps = assetFanSteps(input.horizonYears);
  const dt = input.horizonYears / steps;
  const drift = (mu - 0.5 * sigma * sigma) * dt;
  const shock = sigma * Math.sqrt(dt);
  const normal = createNormal(createRng(input.seed));
  // Log growth of every path at every step (paths x steps), then exp once per point.
  const logAll = new Float64Array(paths * steps);
  const draws = new Float64Array(steps);
  for (let path = 0; path < paths; path += 1) {
    const mirror = input.antithetic && path % 2 === 1;
    let log = 0;
    for (let step = 0; step < steps; step += 1) {
      const z = mirror ? -draws[step] : normal();
      if (!mirror) draws[step] = z;
      log += drift + shock * z;
      logAll[path * steps + step] = log;
    }
  }
  const finals = new Float64Array(paths);
  for (let path = 0; path < paths; path += 1) finals[path] = s0 * Math.exp(logAll[path * steps + steps - 1]);
  const shareToday = weight * s0;
  const losses = finals.map((value) => shareToday - weight * value);
  const risk = tailRisk(losses, input.confidence / 100);
  const sortedFinals = sortedCopy(finals);
  const value = spreadOf(sortedFinals);
  const fan = { years: [0] as number[], p5: [s0] as number[], p50: [s0] as number[], p95: [s0] as number[] };
  const column = new Float64Array(paths);
  for (let step = 0; step < steps; step += 1) {
    for (let path = 0; path < paths; path += 1) column[path] = logAll[path * steps + step];
    const sorted = column.slice().sort();
    fan.years.push(((step + 1) * input.horizonYears) / steps);
    fan.p5.push(s0 * Math.exp(percentileSorted(sorted, 0.05)));
    fan.p50.push(s0 * Math.exp(percentileSorted(sorted, 0.5)));
    fan.p95.push(s0 * Math.exp(percentileSorted(sorted, 0.95)));
  }
  const meanValue = mean(finals);
  const result: AssetValueResult = {
    propertyToday: s0,
    shareToday,
    meanValue,
    value,
    meanShare: weight * meanValue,
    share: { p5: weight * value.p5, p50: weight * value.p50, p95: weight * value.p95 },
    valueAtRisk: risk.valueAtRisk,
    expectedShortfall: risk.expectedShortfall,
    tailCount: risk.tailCount,
    fewTail: risk.tailCount < MIN_TAIL_COUNT,
    fan,
    histogram: histogram(finals),
  };
  const shown = [
    result.meanValue, value.p5, value.p50, value.p95, result.meanShare, result.valueAtRisk, result.expectedShortfall,
    ...fan.p5, ...fan.p50, ...fan.p95, ...result.histogram.centers, result.histogram.width,
  ];
  if (!shown.every((number) => Number.isFinite(number) && Math.abs(number) <= ASSET_SHOWN_MAX)) throw new Error(ASSET_MESSAGES.tooLarge);
  return result;
}

/**
 * The exact VaR and ES of the share's loss (a check for the tests). The loss falls as the value
 * rises, so VaR at alpha is the loss at the (1 - alpha) quantile of the value, and ES uses the
 * mean of the value below that quantile.
 */
export function exactAssetRisk(input: Pick<AssetValueInput, "propertyValue" | "ownershipPercent" | "driftPercent" | "volatilityPercent" | "horizonYears" | "confidence">): {
  mean: number;
  valueAtRisk: number;
  expectedShortfall: number;
  p5: number;
  p50: number;
  p95: number;
} {
  const s0 = input.propertyValue;
  const mu = input.driftPercent / 100;
  const sigma = input.volatilityPercent / 100;
  const t = input.horizonYears;
  const w = input.ownershipPercent / 100;
  const p = 1 - input.confidence / 100;
  const quantile = (q: number) => (sigma === 0 ? s0 * Math.exp(mu * t) : gbmQuantile(s0, mu, sigma, t, q));
  return {
    mean: s0 * Math.exp(mu * t),
    valueAtRisk: w * (s0 - quantile(p)),
    expectedShortfall: w * (s0 - gbmLowerTailMean(s0, mu, sigma, t, p)),
    p5: quantile(0.05),
    p50: quantile(0.5),
    p95: quantile(0.95),
  };
}
