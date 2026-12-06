/**
 * QUANT-1A: seeded random numbers, the normal distribution, percentiles, VaR and ES.
 * Reference values were checked outside the repo with an independent implementation
 * (series / continued-fraction normal CDF and bisection, not the algorithms used here).
 */
import { describe, expect, it } from "vitest";
import { createNormal, createRng, SEED_MAX } from "../../lib/quant/random";
import { normalCdf, normalInv, normalPdf } from "../../lib/quant/normal";
import { histogram, levelCount, mean, MIN_TAIL_COUNT, percentileSorted, sortedCopy, tailRisk } from "../../lib/quant/stats";

describe("seeded generator (mulberry32) and Box-Muller normals", () => {
  it("seed 12345 gives a fixed sequence", () => {
    const rng = createRng(12345);
    expect([rng(), rng(), rng()]).toEqual([0.9797282677609473, 0.3067522644996643, 0.484205421525985]);
  });

  it("the same seed repeats exactly; another seed differs; no shared state between generators", () => {
    const a = createNormal(createRng(7));
    const b = createNormal(createRng(7));
    const first = Array.from({ length: 1000 }, () => a());
    const other = createNormal(createRng(8));
    const second = Array.from({ length: 1000 }, () => b());
    expect(second).toEqual(first);
    expect(Array.from({ length: 10 }, () => other())).not.toEqual(first.slice(0, 10));
  });

  it("uniforms stay in [0, 1), also for seed 0 and the largest seed", () => {
    for (const seed of [0, 1, SEED_MAX]) {
      const rng = createRng(seed);
      let outside = 0;
      for (let index = 0; index < 10000; index += 1) {
        const value = rng();
        if (!(value >= 0 && value < 1)) outside += 1;
      }
      expect(outside).toBe(0);
    }
  });

  it("normals have mean 0 and variance 1 (within 4 standard errors, n = 100,000)", () => {
    const normal = createNormal(createRng(12345));
    const n = 100000;
    let sum = 0;
    let sumSq = 0;
    let notFinite = 0;
    for (let index = 0; index < n; index += 1) {
      const z = normal();
      if (!Number.isFinite(z)) notFinite += 1;
      sum += z;
      sumSq += z * z;
    }
    expect(notFinite).toBe(0);
    const m = sum / n;
    const variance = sumSq / n - m * m;
    expect(Math.abs(m)).toBeLessThan(4 / Math.sqrt(n));
    expect(Math.abs(variance - 1)).toBeLessThan(4 * Math.sqrt(2 / n));
  });
});

describe("normal distribution", () => {
  it("CDF known values", () => {
    expect(normalCdf(0)).toBe(0.5);
    expect(normalCdf(1.96)).toBeCloseTo(0.9750021048517795, 14);
    expect(normalCdf(-3)).toBeCloseTo(0.0013498980316300952, 15);
    expect(normalCdf(-8) / 6.220960574271826e-16).toBeCloseTo(1, 6);
    expect(normalCdf(40)).toBe(1);
    expect(normalCdf(-40)).toBe(0);
    expect(normalCdf(0.7) + normalCdf(-0.7)).toBeCloseTo(1, 15);
    expect(Number.isNaN(normalCdf(Number.NaN))).toBe(true);
  });

  it("z values and expected shortfall multipliers at 95% and 99%", () => {
    expect(normalInv(0.95)).toBeCloseTo(1.644853627, 8);
    expect(normalInv(0.99)).toBeCloseTo(2.326347874, 8);
    expect(normalPdf(normalInv(0.95)) / 0.05).toBeCloseTo(2.0627128075, 8);
    expect(normalPdf(normalInv(0.99)) / 0.01).toBeCloseTo(2.6652142203, 8);
  });

  it("inverse undoes the CDF across the range, and is NaN outside (0, 1)", () => {
    for (const p of [1e-10, 0.001, 0.02, 0.0243, 0.3, 0.5, 0.8, 0.9757, 0.999, 1 - 1e-10]) {
      expect(normalCdf(normalInv(p)) / p).toBeCloseTo(1, 9);
    }
    expect(Number.isNaN(normalInv(0))).toBe(true);
    expect(Number.isNaN(normalInv(1))).toBe(true);
  });
});

describe("percentiles, VaR and expected shortfall", () => {
  const values = Array.from({ length: 100 }, (_, index) => 100 - index); // 100 .. 1, unsorted order

  it("percentile p is the value at position ceil(p n) of the sorted values", () => {
    const sorted = sortedCopy(values);
    expect(percentileSorted(sorted, 0.05)).toBe(5);
    expect(percentileSorted(sorted, 0.5)).toBe(50);
    expect(percentileSorted(sorted, 0.95)).toBe(95);
    expect(percentileSorted(sorted, 1)).toBe(100);
    expect(Number.isNaN(percentileSorted(new Float64Array(0), 0.5))).toBe(true);
  });

  it("ceil(alpha n) does not jump up because of rounding (0.95 x 5,000 = 4,750)", () => {
    expect(levelCount(0.95, 5000)).toBe(4750);
    expect(levelCount(0.99, 10000)).toBe(9900);
    expect(levelCount(0.95, 1000)).toBe(950);
    expect(5000 - levelCount(0.95, 5000)).toBe(250);
  });

  it("VaR is the loss at position ceil(alpha n); ES is the mean of the larger losses", () => {
    const risk = tailRisk(values, 0.95);
    expect(risk.valueAtRisk).toBe(95);
    expect(risk.tailCount).toBe(5);
    expect(risk.expectedShortfall).toBe((96 + 97 + 98 + 99 + 100) / 5);
    const risk99 = tailRisk(values, 0.99);
    expect(risk99.valueAtRisk).toBe(99);
    expect(risk99.expectedShortfall).toBe(100);
    expect(risk99.tailCount).toBe(1);
  });

  it("all losses equal: VaR = ES = that loss; negative losses (gains) stay negative", () => {
    expect(tailRisk([-3, -3, -3, -3], 0.95)).toEqual({ valueAtRisk: -3, expectedShortfall: -3, tailCount: 1 });
  });

  it("tiny samples: fewer than 2 losses or a bad level give NaN, never a crash", () => {
    expect(Number.isNaN(tailRisk([1], 0.95).valueAtRisk)).toBe(true);
    expect(Number.isNaN(tailRisk([1, 2, 3], 1).valueAtRisk)).toBe(true);
    expect(MIN_TAIL_COUNT).toBe(50);
  });

  it("mean and histogram", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    const bars = histogram(values, 10);
    expect(bars.counts).toHaveLength(10);
    expect(bars.counts.reduce((total, value) => total + value, 0)).toBe(100);
    expect(bars.width).toBeCloseTo(9.9, 12);
    expect(bars.centers[0]).toBeCloseTo(1 + 4.95, 12);
    expect(histogram([5, 5, 5])).toEqual({ centers: [5], counts: [3], width: 0 });
    expect(histogram([])).toEqual({ centers: [], counts: [], width: 0 });
  });
});
