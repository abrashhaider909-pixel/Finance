/**
 * QUANT-1A: the Vasicek model. Closed-form values were checked outside the repo.
 */
import { describe, expect, it } from "vitest";
import { createNormal, createRng } from "../../lib/quant/random";
import { vasicekB, vasicekLnA, vasicekMoments, vasicekStep, vasicekZeroPrice } from "../../lib/quant/vasicek";

const PARAMS = { a: 0.1, b: 0.05, sigma: 0.01 };

describe("Vasicek closed forms", () => {
  it("P(0,5) = 0.843791 for r0 3%, a 0.1, b 5%, sigma 1%", () => {
    expect(vasicekZeroPrice(0.03, PARAMS, 5)).toBeCloseTo(0.843791331932963, 12);
  });

  it("E[r5] = 3.7869% and standard deviation 1.778%", () => {
    const { mean, sd } = vasicekMoments(0.03, PARAMS, 5);
    expect(mean * 100).toBeCloseTo(3.786939, 6);
    expect(sd * 100).toBeCloseTo(1.777808, 6);
  });

  it("tau = 0 gives a price of 1; sigma = 0 with r0 = b gives e^(-b tau)", () => {
    expect(vasicekZeroPrice(0.07, PARAMS, 0)).toBe(1);
    expect(vasicekZeroPrice(0.05, { ...PARAMS, sigma: 0 }, 7)).toBeCloseTo(Math.exp(-0.35), 14);
  });

  it("a near 0: the series and the direct formula agree, and a = 0 is the limit", () => {
    // a tau = 0.005 uses the direct formula, a tau = 0.0005 uses the series; both near the limit.
    const limit = Math.exp(-0.03 * 5 + (0.01 ** 2 * 125) / 6);
    expect(vasicekZeroPrice(0.03, { ...PARAMS, a: 0 }, 5)).toBeCloseTo(limit, 14);
    expect(vasicekZeroPrice(0.03, { ...PARAMS, a: 1e-9 }, 5)).toBeCloseTo(limit, 8);
    expect(vasicekB(0, 5)).toBe(5);
    // Either side of the switch (a tau = 0.001) the two forms agree to 1e-12. (The step in a is
    // 1e-15 so the true change, about b tau^2 / 2 x 2e-15, stays far below the tolerance.)
    const below = vasicekLnA({ ...PARAMS, a: 0.0002 - 1e-15 }, 5);
    const above = vasicekLnA({ ...PARAMS, a: 0.0002 + 1e-15 }, 5);
    expect(0.0002 - 1e-15 < 0.0002 && 0.0002 + 1e-15 > 0.0002).toBe(true);
    expect(Math.abs(below - above)).toBeLessThan(1e-12);
    // a = 0.01 and 0.001 (a tau = 0.05 and 0.005): the values checked outside the repo.
    expect(vasicekLnA({ ...PARAMS, a: 0.01 }, 5)).toBeCloseTo(-0.004140123331158145, 12);
    expect(vasicekLnA({ ...PARAMS, a: 0.001 }, 5)).toBeCloseTo(0.0014515793962032175, 12);
  });

  it("negative rates: allowed, and a price above 1", () => {
    expect(vasicekZeroPrice(-0.02, { a: 0.1, b: -0.02, sigma: 0.01 }, 5)).toBeGreaterThan(1);
  });

  it("exact sampling: simulated r5 matches the exact mean and sd (4 standard errors, n = 20,000)", () => {
    const step = vasicekStep(PARAMS, 5 / 60);
    const normal = createNormal(createRng(99));
    const n = 20000;
    const draws = new Float64Array(n);
    for (let path = 0; path < n; path += 1) {
      let rate = 0.03;
      for (let k = 0; k < 60; k += 1) rate = rate * step.decay + PARAMS.b * step.pull + step.sd * normal();
      draws[path] = rate;
    }
    const exact = vasicekMoments(0.03, PARAMS, 5);
    const m = draws.reduce((total, value) => total + value, 0) / n;
    const sd = Math.sqrt(draws.reduce((total, value) => total + (value - m) ** 2, 0) / n);
    expect(Math.abs(m - exact.mean)).toBeLessThan((4 * exact.sd) / Math.sqrt(n));
    expect(Math.abs(sd - exact.sd)).toBeLessThan((4 * exact.sd) / Math.sqrt(2 * n));
  });

  it("a = 0 step: no pull to b, variance sigma^2 dt", () => {
    const step = vasicekStep({ ...PARAMS, a: 0 }, 0.25);
    expect(step).toEqual({ decay: 1, pull: 0, sd: 0.01 * 0.5 });
  });
});
