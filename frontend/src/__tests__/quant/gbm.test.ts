/**
 * QUANT-1E: GBM and Black-Scholes (lib/quant/gbm.ts). Reference values were checked outside the
 * repo with an independent implementation (its own random generator, a normal CDF by Simpson
 * integration of the density, and Black-Scholes written with the forward price). A small Simpson
 * CDF here repeats the CDF check. Tolerances: textbook prices to the 4 decimals quoted (5e-5);
 * put-call parity to 1e-9; the normal CDF to 1e-13; Monte Carlo means within 4 standard errors.
 */
import { describe, expect, it } from "vitest";
import {
  BS_MC_CHECKPOINTS,
  blackScholes,
  blackScholesMonteCarlo,
  gbmLowerTailMean,
  gbmMean,
  gbmQuantile,
  gbmSamples,
  gbmSd,
  gbmTerminal,
  parityGap,
  type BlackScholesInput,
} from "../../lib/quant/gbm";
import { normalCdf, normalInv } from "../../lib/quant/normal";

const near = (actual: number, expected: number, tolerance: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
const ATM: BlackScholesInput = { spot: 100, strike: 100, rate: 0.05, dividendYield: 0, sigma: 0.2, maturity: 1 };
const HULL: BlackScholesInput = { spot: 42, strike: 40, rate: 0.1, dividendYield: 0, sigma: 0.2, maturity: 0.5 };

/** Independent check: the normal CDF by Simpson's rule on the density (20,000 intervals). */
function simpsonCdf(x: number): number {
  const pdf = (t: number) => Math.exp(-0.5 * t * t) / Math.sqrt(2 * Math.PI);
  const a = Math.abs(x);
  const n = 20000;
  const h = a / n;
  let sum = pdf(0) + pdf(a);
  for (let i = 1; i < n; i += 1) sum += (i % 2 ? 4 : 2) * pdf(i * h);
  const half = (sum * h) / 3;
  return x >= 0 ? 0.5 + half : 0.5 - half;
}

describe("normal CDF accuracy (used by Black-Scholes and the exact GBM quantiles)", () => {
  it("agrees with Simpson integration to 1e-13 from -8 to 8; the textbook values; the inverse round-trips", () => {
    for (let x = -8; x <= 8; x += 0.25) near(normalCdf(x), simpsonCdf(x), 1e-13);
    near(normalCdf(1.96), 0.9750021048517795, 1e-15);
    near(normalCdf(-1.644854), 0.05, 1e-7);
    near(normalCdf(0), 0.5, 1e-16);
    for (const p of [1e-6, 0.01, 0.05, 0.5, 0.95, 0.99, 1 - 1e-6]) near(normalCdf(normalInv(p)), p, 1e-12 * Math.max(1, p / 1e-3));
  });
});

describe("Black-Scholes prices", () => {
  it("100/100, 5%, 20%, 1 year: call 10.4506, put 5.5735", () => {
    const price = blackScholes(ATM);
    near(price.call, 10.4506, 5e-5);
    near(price.put, 5.5735, 5e-5);
    near(price.call, 10.450583572185565, 1e-10);
    near(price.d1!, 0.35, 1e-12);
    near(price.d2!, 0.15, 1e-12);
  });

  it("Hull's example 42/40, 10%, 20%, 0.5 year: call 4.7594, put 0.8086", () => {
    const price = blackScholes(HULL);
    near(price.call, 4.7594, 5e-5);
    near(price.put, 0.8086, 5e-5);
  });

  it("put-call parity to 1e-9 over a grid (including dividends, negative rates and the edge cases)", () => {
    let checked = 0;
    for (const spot of [1, 42, 100]) for (const strike of [0, 1, 40, 100]) for (const rate of [-0.05, 0, 0.05, 0.5]) {
      for (const dividendYield of [0, 0.03, 0.5]) for (const sigma of [0, 0.01, 0.2, 1]) for (const maturity of [0, 0.5, 1, 50]) {
        const price = blackScholes({ spot, strike, rate, dividendYield, sigma, maturity });
        near(parityGap(price), 0, 1e-9);
        expect(price.call).toBeGreaterThanOrEqual(-1e-12);
        expect(price.put).toBeGreaterThanOrEqual(-1e-12);
        checked += 1;
      }
    }
    expect(checked).toBe(2304);
    // A dividend yield: 100/110, 3%, q 2%, 30%, 2 years (independent: 13.274018 / 20.789173).
    const withDividend = blackScholes({ spot: 100, strike: 110, rate: 0.03, dividendYield: 0.02, sigma: 0.3, maturity: 2 });
    near(withDividend.call, 13.274018, 1e-6);
    near(withDividend.put, 20.789173, 1e-6);
  });

  it("edge cases: T 0 gives the intrinsic values, sigma 0 the discounted forward gain, K 0 a call of S e^(-qT)", () => {
    const expiry = blackScholes({ spot: 105, strike: 100, rate: 0.05, dividendYield: 0.02, sigma: 0.2, maturity: 0 });
    expect([expiry.call, expiry.put, expiry.d1, expiry.d2]).toEqual([5, 0, null, null]);
    const below = blackScholes({ spot: 95, strike: 100, rate: 0.05, dividendYield: 0, sigma: 0.2, maturity: 0 });
    expect([below.call, below.put]).toEqual([0, 5]);
    const flat = blackScholes({ ...ATM, sigma: 0 });
    near(flat.call, 100 - 100 * Math.exp(-0.05), 1e-12);
    expect(flat.put).toBe(0);
    const zeroStrike = blackScholes({ ...ATM, strike: 0, dividendYield: 0.02 });
    near(zeroStrike.call, 100 * Math.exp(-0.02), 1e-12);
    expect(zeroStrike.put).toBe(0);
  });

  it("extreme inputs stay finite: spot and strike 1e12, rate 50%, q 50%, sigma 100%, 50 years; a tiny spot against a huge strike", () => {
    const big = blackScholes({ spot: 1e12, strike: 1e12, rate: 0.5, dividendYield: 0.5, sigma: 1, maturity: 50 });
    near(big.call, 13.882292, 1e-5);
    near(big.put, 13.882292, 1e-5);
    const deep = blackScholes({ spot: 0.01, strike: 1e12, rate: 0.5, dividendYield: 0, sigma: 0.01, maturity: 0.01 });
    expect(deep.call).toBe(0);
    near(deep.put / (1e12 * Math.exp(-0.005)), 1, 1e-12);
  });
});

describe("GBM", () => {
  it("exact mean and sd for S0 100, mu 5%, sigma 20%, T 1: 105.1271 and 21.2374", () => {
    near(gbmMean(100, 0.05, 1), 105.1271, 5e-5);
    near(gbmSd(100, 0.05, 0.2, 1), 21.237439, 1e-6);
    expect(gbmTerminal(100, 0.05, 0.2, 1, 0)).toBeCloseTo(100 * Math.exp(0.03), 12);
  });

  it("Monte Carlo mean within 4 standard errors (20,000 draws, plain and antithetic); the same seed gives the same draws", () => {
    const mean = gbmMean(100, 0.05, 1);
    const se = gbmSd(100, 0.05, 0.2, 1) / Math.sqrt(20000);
    for (const antithetic of [false, true]) {
      const draws = gbmSamples(100, 0.05, 0.2, 1, 20000, 12345, antithetic);
      const sample = draws.reduce((sum, value) => sum + value, 0) / draws.length;
      near(sample, mean, 4 * se);
    }
    // Snapshot of the fixed seed (checked independently): 105.148291 plain, 105.122997 antithetic.
    const plain = gbmSamples(100, 0.05, 0.2, 1, 20000, 12345);
    near(plain.reduce((s, v) => s + v, 0) / 20000, 105.148291, 1e-6);
    expect(gbmSamples(100, 0.05, 0.2, 1, 20000, 12345)).toEqual(plain);
    expect(gbmSamples(100, 0.05, 0.2, 1, 20000, 1)).not.toEqual(plain);
  });

  it("antithetic draws come in pairs: the second of each pair uses -Z, so the log returns mirror the drift", () => {
    const draws = gbmSamples(100, 0.05, 0.2, 1, 10, 7, true);
    const centre = Math.log(100) + 0.05 - 0.02;
    for (let index = 0; index < 10; index += 2) near(Math.log(draws[index]) - centre, -(Math.log(draws[index + 1]) - centre), 1e-12);
  });

  it("exact quantiles and the lower-tail mean (the VaR and ES references); sigma 0 is the certain value", () => {
    near(gbmQuantile(100, 0.05, 0.2, 1, 0.5), 100 * Math.exp(0.03), 1e-9);
    near(gbmQuantile(100, 0.05, 0.2, 1, 0.05), 100 * Math.exp(0.03 - 0.2 * 1.6448536269514722), 1e-6);
    // Mean below the 5% quantile, checked independently with the Simpson CDF.
    const z = normalInv(0.05);
    near(gbmLowerTailMean(100, 0.05, 0.2, 1, 0.05), (105.12710963760242 * simpsonCdf(z - 0.2)) / 0.05, 1e-8);
    expect(gbmLowerTailMean(100, 0.05, 0, 1, 0.05)).toBeCloseTo(100 * Math.exp(0.05), 10);
    expect(gbmQuantile(100, 0.05, 0, 3, 0.01)).toBeCloseTo(100 * Math.exp(0.15), 10);
  });
});

describe("Monte Carlo against the exact Black-Scholes price", () => {
  it("each checkpoint (up to 20,000 draws) is within 4 standard errors of the exact call and put; seeded snapshot", () => {
    const exact = blackScholes(ATM);
    const points = blackScholesMonteCarlo(ATM, 12345, [100, 1000, 5000, 20000]);
    expect(points.map((point) => point.draws)).toEqual([100, 1000, 5000, 20000]);
    for (const point of points) {
      near(point.call, exact.call, 4 * point.callError);
      near(point.put, exact.put, 4 * point.putError);
    }
    // The error shrinks like 1 / sqrt(n).
    expect(points[3].callError).toBeLessThan(points[0].callError / 10);
    near(points[1].call, 10.553784, 1e-6);
    expect(blackScholesMonteCarlo(ATM, 12345, [100, 1000, 5000, 20000])).toEqual(points);
    const hull = blackScholesMonteCarlo(HULL, 12345, [20000])[0];
    near(hull.call, blackScholes(HULL).call, 4 * hull.callError);
    near(hull.put, blackScholes(HULL).put, 4 * hull.putError);
  });

  it("the page's checkpoints run from 100 to 100,000 draws; sigma 0 and T 0 have no Monte Carlo error", () => {
    expect([...BS_MC_CHECKPOINTS]).toEqual([100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000]);
    const flat = blackScholesMonteCarlo({ ...ATM, sigma: 0 }, 12345, [100, 1000])[1];
    near(flat.call, blackScholes({ ...ATM, sigma: 0 }).call, 1e-9);
    expect(flat.callError).toBeLessThan(1e-9);
    const expiry = blackScholesMonteCarlo({ ...ATM, spot: 105, maturity: 0 }, 12345, [500])[0];
    expect([expiry.call, expiry.put, expiry.callError]).toEqual([5, 0, 0]);
  });
});
