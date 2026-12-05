/**
 * QUANT-1A: percentiles, Value at Risk and expected shortfall from simulated samples.
 *
 * Definitions (the same everywhere in the app):
 * - Percentile p of n sorted values (smallest first): the value at position ceil(p * n), counted
 *   from 1. So P50 of an even count is the lower middle value.
 * - Losses are sorted smallest first. VaR at level alpha is the loss at position ceil(alpha * n).
 * - Expected shortfall is the mean of the k = n - ceil(alpha * n) largest losses.
 *   (n = 5,000 at 95%: VaR is the 4,750th loss, ES the mean of the largest 250.)
 * A VaR of 0 or less means no loss at that level (the screen says so instead of a minus sign).
 */

// ceil() of a product such as 0.95 * 5000 must not jump up because of rounding error.
const EPS = 1e-9;

/** Number of values at or below the alpha level: ceil(alpha * n). */
export function levelCount(alpha: number, n: number): number {
  return Math.min(n, Math.max(1, Math.ceil(alpha * n - EPS)));
}

/** Percentile p (0 < p <= 1) of values already sorted smallest first. */
export function percentileSorted(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  return sorted[levelCount(p, n) - 1];
}

/** Sorted copy (smallest first). */
export function sortedCopy(values: ArrayLike<number>): Float64Array {
  return Float64Array.from(values).sort();
}

export function mean(values: ArrayLike<number>): number {
  let total = 0;
  for (let index = 0; index < values.length; index += 1) total += values[index];
  return values.length ? total / values.length : Number.NaN;
}

export type TailRisk = {
  /** Value at Risk: the loss at position ceil(alpha * n). */
  valueAtRisk: number;
  /** Expected shortfall: the mean of the losses beyond the VaR position. */
  expectedShortfall: number;
  /** How many losses lie beyond the VaR position (the ES sample). */
  tailCount: number;
};

/** VaR and ES from losses (positive = loss). Needs at least 2 losses and 0 < alpha < 1. */
export function tailRisk(losses: ArrayLike<number>, alpha: number): TailRisk {
  const sorted = sortedCopy(losses);
  const n = sorted.length;
  if (n < 2 || !(alpha > 0 && alpha < 1)) {
    return { valueAtRisk: Number.NaN, expectedShortfall: Number.NaN, tailCount: 0 };
  }
  const m = Math.min(levelCount(alpha, n), n - 1);
  const tailCount = n - m;
  let total = 0;
  for (let index = m; index < n; index += 1) total += sorted[index];
  return { valueAtRisk: sorted[m - 1], expectedShortfall: total / tailCount, tailCount };
}

/** Below this many losses in the tail, the screen warns that VaR and ES are unstable. */
export const MIN_TAIL_COUNT = 50;

export type Histogram = {
  /** Centre of each bar. */
  centers: number[];
  counts: number[];
  /** Width of each bar (0 when every value is the same). */
  width: number;
};

/** Equal-width histogram between the smallest and largest value. One bar when all are equal. */
export function histogram(values: ArrayLike<number>, bins = 30): Histogram {
  const n = values.length;
  if (n === 0) return { centers: [], counts: [], width: 0 };
  let low = Infinity;
  let high = -Infinity;
  for (let index = 0; index < n; index += 1) {
    if (values[index] < low) low = values[index];
    if (values[index] > high) high = values[index];
  }
  const span = high - low;
  if (!(span > Math.abs(high) * 1e-12)) return { centers: [low], counts: [n], width: 0 };
  const width = span / bins;
  const counts = new Array<number>(bins).fill(0);
  for (let index = 0; index < n; index += 1) {
    const bin = Math.min(bins - 1, Math.floor((values[index] - low) / width));
    counts[bin] += 1;
  }
  return { centers: counts.map((_, bin) => low + (bin + 0.5) * width), counts, width };
}
