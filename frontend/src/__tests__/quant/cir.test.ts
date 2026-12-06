/**
 * QUANT-1D: the CIR model (lib/quant/cir.ts). Reference values were checked outside the repo with
 * an independent implementation (the bond price and the moments by solving their differential
 * equations numerically, and a Monte Carlo with another random generator). A small RK4 solver
 * here repeats that check. Tolerances: closed forms to 1e-6 (prices) and 1e-12 (moments); the
 * Monte Carlo bond price within the plan's 0.5%; the Euler moments within 4 standard errors.
 */
import { describe, expect, it } from "vitest";
import {
  CIR_DT,
  CIR_SIGMA_TINY,
  cirAB,
  cirEulerStep,
  cirMoments,
  cirMonteCarloZeroPrice,
  cirZeroPrice,
  fellerHolds,
  type CirParams,
} from "../../lib/quant/cir";
import { createNormal, createRng } from "../../lib/quant/random";

const PLAN: CirParams = { a: 0.1, b: 0.05, sigma: 0.05 };
const near = (actual: number, expected: number, tolerance: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

/** Independent check: B' = 1 - aB - sigma^2 B^2 / 2 and (ln A)' = -abB from 0, by RK4. */
function odePrice({ a, b, sigma }: CirParams, r: number, tau: number, steps = 4000): number {
  let B = 0;
  let lnA = 0;
  const h = tau / steps;
  const f = (x: number) => 1 - a * x - 0.5 * sigma * sigma * x * x;
  for (let i = 0; i < steps; i += 1) {
    const k1 = f(B);
    const k2 = f(B + (h / 2) * k1);
    const k3 = f(B + (h / 2) * k2);
    const k4 = f(B + h * k3);
    lnA += (h / 6) * (-a * b) * (B + 2 * (B + (h / 2) * k1) + 2 * (B + (h / 2) * k2) + (B + h * k3));
    B += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
  }
  return Math.exp(lnA - B * r);
}

describe("CIR zero-coupon price (closed form)", () => {
  it("the plan's check: r0 3%, a 0.1, b 5%, sigma 5%, 5 years gives P(0,5) = 0.843549", () => {
    near(cirZeroPrice(PLAN, 0.03, 5), 0.843549, 5e-7);
    near(cirZeroPrice(PLAN, 0.03, 5), odePrice(PLAN, 0.03, 5), 1e-9);
  });

  it("other cases agree with the differential equations: r0 0%, a 0, a failing Feller condition, long and large", () => {
    near(cirZeroPrice(PLAN, 0, 5), 0.948336, 5e-7);
    near(cirZeroPrice({ a: 0, b: 0.05, sigma: 0.05 }, 0.03, 5), 0.862037, 5e-7);
    near(cirZeroPrice({ a: 0.1, b: 0.02, sigma: 0.2 }, 0.03, 5), 0.882616, 5e-7);
    for (const [params, r, tau] of [
      [PLAN, 0, 5], [{ a: 0, b: 0.05, sigma: 0.05 }, 0.03, 5], [{ a: 0.1, b: 0.02, sigma: 0.2 }, 0.03, 5], [PLAN, 0.03, 0.5],
    ] as Array<[CirParams, number, number]>) {
      near(cirZeroPrice(params, r, tau), odePrice(params, r, tau), 1e-9);
    }
    // Extremes stay finite and positive: a 10, b 50%, sigma 10%, r 50%, 50 years; and a 0.
    expect(cirZeroPrice({ a: 10, b: 0.5, sigma: 0.1 }, 0.5, 50) / 1.390526e-11).toBeCloseTo(1, 5);
    expect(cirZeroPrice({ a: 0, b: 0.5, sigma: 0.1 }, 0.5, 50) / 8.595799e-4).toBeCloseTo(1, 5);
  });

  it("sigma 0 (and below the tiny limit): the certain path, exp(-b tau - (r - b)(1 - e^(-a tau))/a) = 0.84256360", () => {
    const certain = Math.exp(-0.05 * 5 - (0.03 - 0.05) * (1 - Math.exp(-0.5)) / 0.1);
    near(cirZeroPrice({ ...PLAN, sigma: 0 }, 0.03, 5), certain, 1e-12);
    near(certain, 0.8425636, 5e-8);
    // Just above and just below the switch give the same price to 1e-8.
    near(cirZeroPrice({ ...PLAN, sigma: CIR_SIGMA_TINY * 1.0001 }, 0.03, 5), cirZeroPrice({ ...PLAN, sigma: CIR_SIGMA_TINY * 0.9999 }, 0.03, 5), 1e-8);
    // With b = r the rate never moves: P = e^(-r tau), as in Vasicek with sigma 0.
    near(cirZeroPrice({ a: 0.1, b: 0.04, sigma: 0 }, 0.04, 7), Math.exp(-0.28), 1e-12);
    expect(cirAB(PLAN, 0)).toEqual({ lnA: 0, B: 0 });
  });
});

describe("CIR moments and the Euler simulation", () => {
  it("exact mean and variance at year 5: 3.78693868%, variance 2.7574974e-4 (sd 1.66057141%)", () => {
    const m = cirMoments(0.03, PLAN, 5);
    near(m.mean, 0.0378693868, 1e-10);
    near(m.variance, 2.7574974e-4, 1e-12);
    near(m.sd, 0.0166057141, 1e-10);
    // a 0: the mean stays r0 and the variance is r0 sigma^2 t.
    const flat = cirMoments(0.03, { a: 0, b: 0.05, sigma: 0.05 }, 5);
    near(flat.mean, 0.03, 1e-15);
    near(flat.variance, 0.03 * 0.0025 * 5, 1e-15);
  });

  it("5,000 Euler paths of 60 monthly steps agree with the exact mean and sd at year 5 within 4 standard errors", () => {
    const normal = createNormal(createRng(12345));
    const paths = 5000;
    const finals = new Float64Array(paths);
    for (let path = 0; path < paths; path += 1) {
      let x = 0.03;
      for (let k = 0; k < 60; k += 1) x = cirEulerStep(PLAN, x, CIR_DT, normal());
      finals[path] = Math.max(x, 0);
    }
    const exact = cirMoments(0.03, PLAN, 5);
    const sampleMean = finals.reduce((s, v) => s + v, 0) / paths;
    const sampleSd = Math.sqrt(finals.reduce((s, v) => s + (v - sampleMean) ** 2, 0) / (paths - 1));
    near(sampleMean, exact.mean, (4 * exact.sd) / Math.sqrt(paths));
    // sd of the sample sd is about sd / sqrt(2n) for a near-normal shape; 4 of them.
    near(sampleSd, exact.sd, (4 * exact.sd) / Math.sqrt(2 * paths));
    expect(Math.min(...finals)).toBeGreaterThanOrEqual(0);
  });

  it("the Monte Carlo bond price is within 0.5% of the closed form (5,000 and 10,000 paths, seed 12345)", () => {
    const exact = cirZeroPrice(PLAN, 0.03, 5);
    for (const paths of [5000, 10000]) {
      const mc = cirMonteCarloZeroPrice(PLAN, 0.03, 5, paths, 12345);
      expect(Math.abs(mc / exact - 1)).toBeLessThan(0.005);
    }
    near(cirMonteCarloZeroPrice(PLAN, 0.03, 5, 5000, 12345), 0.843199, 5e-7);
    expect(cirMonteCarloZeroPrice(PLAN, 0.03, 5, 5000, 12345)).toBe(cirMonteCarloZeroPrice(PLAN, 0.03, 5, 5000, 12345));
  });

  it("full truncation: from 0% the step uses no volatility, and a state below 0 counts as 0% for drift and volatility", () => {
    expect(cirEulerStep(PLAN, 0, CIR_DT, 5)).toBeCloseTo(0.1 * 0.05 / 12, 15);
    expect(cirEulerStep(PLAN, -0.01, CIR_DT, -3)).toBeCloseTo(-0.01 + (0.1 * 0.05) / 12, 15);
    expect(cirEulerStep({ ...PLAN, sigma: 0 }, 0.05, CIR_DT, 2)).toBe(0.05);
  });
});

describe("Feller condition 2ab >= sigma^2", () => {
  it("holds, fails and the edge", () => {
    expect(fellerHolds(PLAN)).toBe(true); // 0.01 >= 0.0025
    expect(fellerHolds({ a: 0.1, b: 0.02, sigma: 0.2 })).toBe(false); // 0.004 < 0.04
    expect(fellerHolds({ a: 0.1, b: 0.0125, sigma: 0.05 })).toBe(true); // 0.0025 = 0.0025
    expect(fellerHolds({ a: 0, b: 0.05, sigma: 0.05 })).toBe(false); // no mean reversion
    expect(fellerHolds({ a: 0.1, b: 0, sigma: 0 })).toBe(true);
  });
});
