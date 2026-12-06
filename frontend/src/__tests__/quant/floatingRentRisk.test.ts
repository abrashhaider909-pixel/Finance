/**
 * QUANT-1C: the floating rent risk maths (lib/quant/floatingRentRisk.ts). Every expected number
 * was checked outside the repo with an independent implementation (its own KIBOR sampler, rent
 * schedule and VaR / ES). Tolerances: exact rules to the cent; simulation against an exact answer
 * within 4 standard errors (VaR, mean, percentiles) or 10% (expected shortfall).
 */
import { describe, expect, it } from "vitest";
import { homeFinanceFloatingSchedule, totalRent, yearlyRentRates } from "../../lib/homeFinance";
import {
  DEFAULT_FLOATING_RISK_TEXT,
  FLOATING_RISK_MESSAGES as M,
  exactEqualRentRisk,
  floatingOutcome,
  floatingRentRates,
  floatingRiskInputErrors,
  kiborMoments,
  parseFloatingRiskText,
  simulateFloatingRisk,
  baseKiborPath,
  type FloatingRiskInput,
  type FloatingRiskText,
} from "../../lib/quant/floatingRentRisk";
import { normalInv } from "../../lib/quant/normal";

const text = (changes: Partial<FloatingRiskText> = {}): FloatingRiskText => ({ ...DEFAULT_FLOATING_RISK_TEXT, ...changes });
const parse = (changes: Partial<FloatingRiskText> = {}): FloatingRiskInput => {
  const parsed = parseFloatingRiskText(text(changes));
  if (!parsed.input) throw new Error(parsed.errors.join(" "));
  return parsed.input;
};
const near = (actual: number, expected: number, tolerance: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
const toCents = (value: number) => Math.round(value * 100) / 100;

const DEFAULTS = simulateFloatingRisk(parse());

describe("defaults and inputs", () => {
  it("the typed-in defaults: 300,000, 20% down, 25 years, Ijara, Equal, KIBOR 3% (b 3%), margin 2%, a 0.10, sigma 1%, 1,000 paths, seed 12345, 95%", () => {
    expect(parse()).toEqual({
      propertyPrice: 300000, downPaymentPercent: 20, tenureYears: 25, financeType: "Ijara", paymentMethod: "equal",
      startingKiborPercent: 3, longRunKiborPercent: 3, marginPercent: 2, capPercent: null, floorPercent: null,
      meanReversion: 0.1, volatilityPercent: 1, paths: 1000, seed: 12345, confidence: 95, monthlyIncome: null,
    });
  });

  it("one message per broken rule, in form order", () => {
    const errors = floatingRiskInputErrors(text({
      propertyPrice: "", downPaymentPercent: "100", tenureYears: "2.5", cap: "3", floor: "5", volatility: "12",
      paths: "500", seed: "-1", confidence: "90", income: "0",
    }));
    expect(errors).toEqual([M.propertyPrice, M.downPayment, M.tenure, M.floorAboveCap, M.volatility, M.paths, M.seed, M.confidence, M.income]);
    expect(floatingRiskInputErrors(text({ financeType: "Loan", paymentMethod: "x", startingKibor: "51", longRunKibor: "-6", margin: "-1" })))
      .toEqual([M.financeType, M.paymentMethod, M.startingKibor, M.longRunKibor, M.margin]);
    expect(floatingRiskInputErrors(text({ cap: "abc", floor: "51", meanReversion: "11", tenureYears: "41", paths: "2001" })))
      .toEqual([M.tenure, M.cap, M.floor, M.meanReversion, M.paths]);
    expect(parseFloatingRiskText(text({ propertyPrice: "0" })).input).toBeNull();
    expect(floatingRiskInputErrors(text())).toEqual([]);
    // Edges that are allowed.
    expect(floatingRiskInputErrors(text({
      downPaymentPercent: "0", tenureYears: "40", startingKibor: "-5", longRunKibor: "50", margin: "0", cap: "50", floor: "0",
      meanReversion: "0", volatility: "10", paths: "2000", seed: "4294967295", confidence: "99", income: "1",
    }))).toEqual([]);
  });

  it("the work limit: the largest valid run (2,000 paths x 40 years) is inside it; a bigger one throws its message", () => {
    expect(2000 * 40 * 12).toBeLessThanOrEqual(1_000_000);
    expect(() => simulateFloatingRisk({ ...parse({ tenureYears: "40" }), paths: 2100 })).toThrow(M.budget);
  });
});

describe("the anchor: sigma 0 and KIBOR at the long-run 3% with margin 2% equals fixed 5%", () => {
  it("Equal: total rent 150,500.00, total paid 450,500.00, highest payment 1,800.00, on every path", () => {
    const result = simulateFloatingRisk(parse({ volatility: "0" }));
    expect(toCents(result.base.totalRent)).toBe(150500);
    expect(toCents(result.base.totalPaid)).toBe(450500);
    expect(toCents(result.base.highestPayment)).toBe(1800);
    for (const value of [result.meanTotalRent, result.totalRent.p5, result.totalRent.p50, result.totalRent.p95]) expect(toCents(value)).toBe(150500);
    expect(toCents(result.meanTotalPaid)).toBe(450500);
    expect(result.valueAtRisk).toBe(0);
    expect(result.expectedShortfall).toBe(0);
    expect(result.histogram.counts).toEqual([1000]);
    expect(result.fan.p5.every((value) => value === 3)).toBe(true);
  });

  it("Level: total rent 180,903.62, total paid 480,903.62, highest payment 1,403.02", () => {
    const result = simulateFloatingRisk(parse({ volatility: "0", paymentMethod: "level" }));
    expect(toCents(result.base.totalRent)).toBe(180903.62);
    expect(toCents(result.base.totalPaid)).toBe(480903.62);
    expect(toCents(result.base.highestPayment)).toBe(1403.02);
    expect(toCents(result.totalRent.p95)).toBe(180903.62);
    expect(result.valueAtRisk).toBe(0);
  });

  it("the base case is the existing schedule unchanged: year 1 at the starting KIBOR, later years at b", () => {
    const input = parse({ startingKibor: "6" });
    expect(baseKiborPath(input)).toEqual([6, ...Array(24).fill(3)]);
    const rows = homeFinanceFloatingSchedule(240000, yearlyRentRates(baseKiborPath(input), 2), 25, "equal");
    expect(floatingOutcome(input, baseKiborPath(input)).totalRent).toBe(totalRent(rows));
  });

  it("Ijara and Diminishing Musharakah give the same numbers", () => {
    const musharakah = simulateFloatingRisk(parse({ financeType: "Diminishing Musharakah" }));
    expect(musharakah.meanTotalRent).toBe(DEFAULTS.meanTotalRent);
    expect(musharakah.valueAtRisk).toBe(DEFAULTS.valueAtRisk);
  });
});

describe("the default run (1,000 paths, seed 12345, Equal, 95%)", () => {
  it("total rent mean, P5, P50, P95, VaR and expected shortfall of extra rent, to the cent", () => {
    expect(toCents(DEFAULTS.base.totalRent)).toBe(150500);
    expect(toCents(DEFAULTS.meanTotalRent)).toBe(150230.06);
    expect(toCents(DEFAULTS.totalRent.p5)).toBe(95629.84);
    expect(toCents(DEFAULTS.totalRent.p50)).toBe(149919.62);
    expect(toCents(DEFAULTS.totalRent.p95)).toBe(205945.82);
    expect(toCents(DEFAULTS.valueAtRisk)).toBe(55445.82);
    expect(toCents(DEFAULTS.expectedShortfall)).toBe(70446.34);
    expect(DEFAULTS.tailCount).toBe(50);
    expect(DEFAULTS.fewTail).toBe(false);
    expect(toCents(DEFAULTS.meanTotalPaid)).toBe(450230.06);
    // VaR is the P95 of total rent minus the base case.
    expect(toCents(DEFAULTS.valueAtRisk)).toBe(toCents(DEFAULTS.totalRent.p95 - DEFAULTS.base.totalRent));
  });

  it("highest monthly payment spread 1,800.00 / 1,880.10 / 2,226.53; no income spread without an income", () => {
    expect(toCents(DEFAULTS.highestPayment.p5)).toBe(1800);
    expect(toCents(DEFAULTS.highestPayment.p50)).toBe(1880.1);
    expect(toCents(DEFAULTS.highestPayment.p95)).toBe(2226.53);
    expect(DEFAULTS.income).toBeNull();
  });

  it("KIBOR fan: 25 years, year 1 the starting KIBOR, year 5 P5 / P50 / P95 = 0.3885 / 2.9128 / 5.7093", () => {
    expect(DEFAULTS.fan.years).toEqual(Array.from({ length: 25 }, (_, index) => index + 1));
    expect([DEFAULTS.fan.p5[0], DEFAULTS.fan.p50[0], DEFAULTS.fan.p95[0]]).toEqual([3, 3, 3]);
    near(DEFAULTS.fan.p5[4], 0.3885, 5e-5);
    near(DEFAULTS.fan.p50[4], 2.9128, 5e-5);
    near(DEFAULTS.fan.p95[4], 5.7093, 5e-5);
  });

  it("KIBOR at year 5 against the exact Vasicek distribution: mean 3%, sd 1.6593237%", () => {
    const exact = kiborMoments(parse(), 5);
    near(exact.mean, 3, 1e-12);
    // sd = sigma sqrt((1 - e^(-2 a 4)) / 2a) with a 0.1, sigma 1, 4 years of steps.
    near(exact.sd, Math.sqrt((1 - Math.exp(-0.8)) / 0.2), 1e-12);
    near(exact.sd, 1.6593237, 1e-7);
    const z = normalInv(0.95);
    // Percentile standard error: sqrt(p(1-p)/n) / pdf(z) * sd, about 0.111; 4 of them.
    const quantileTolerance = 4 * (Math.sqrt(0.05 * 0.95 / 1000) / (Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI))) * exact.sd;
    near(DEFAULTS.fan.p5[4], exact.mean - z * exact.sd, quantileTolerance);
    near(DEFAULTS.fan.p95[4], exact.mean + z * exact.sd, quantileTolerance);
    near(DEFAULTS.fan.p50[4], exact.mean, 4 * 1.2533 * exact.sd / Math.sqrt(1000));
  });

  it("the histogram has 30 bars and counts every path", () => {
    expect(DEFAULTS.histogram.counts).toHaveLength(30);
    expect(DEFAULTS.histogram.counts.reduce((sum, value) => sum + value, 0)).toBe(1000);
  });
});

describe("other settings", () => {
  it("Level payment: mean 182,185.06, P5 / P50 / P95 107,138.70 / 180,260.90 / 265,468.13, VaR 84,564.51, ES 107,152.62", () => {
    const result = simulateFloatingRisk(parse({ paymentMethod: "level" }));
    expect(toCents(result.base.totalRent)).toBe(180903.62);
    expect(toCents(result.meanTotalRent)).toBe(182185.06);
    expect(toCents(result.totalRent.p5)).toBe(107138.7);
    expect(toCents(result.totalRent.p50)).toBe(180260.9);
    expect(toCents(result.totalRent.p95)).toBe(265468.13);
    expect(toCents(result.valueAtRisk)).toBe(84564.51);
    expect(toCents(result.expectedShortfall)).toBe(107152.62);
    expect([result.highestPayment.p5, result.highestPayment.p50, result.highestPayment.p95].map(toCents)).toEqual([1403.02, 1604.98, 1954.88]);
  });

  it("99%: VaR 77,569.82, ES 88,749.34, only 10 results in the tail, so the warning flag is set", () => {
    const result = simulateFloatingRisk(parse({ confidence: "99" }));
    expect(toCents(result.valueAtRisk)).toBe(77569.82);
    expect(toCents(result.expectedShortfall)).toBe(88749.34);
    expect(result.tailCount).toBe(10);
    expect(result.fewTail).toBe(true);
  });

  it("income 6,000: payment as % of income 30 / 31.34 / 37.11, 0.6% of paths above 40%; base 30%", () => {
    const result = simulateFloatingRisk(parse({ income: "6000" }));
    expect(result.base.incomePercent).toBe(30);
    expect(result.income).not.toBeNull();
    near(result.income!.p5, 30, 1e-9);
    near(result.income!.p50, 31.34, 1e-9);
    near(result.income!.p95, 37.11, 1e-9);
    near(result.income!.shareAbovePercent, 0.6, 1e-9);
    // The income changes nothing else.
    expect(result.meanTotalRent).toBe(DEFAULTS.meanTotalRent);
  });

  it("income 4,500: 40 / 41.78 / 49.48, 64.9% of paths above 40% (exactly 40.00% is not above)", () => {
    const result = simulateFloatingRisk(parse({ income: "4500" }));
    expect(result.base.incomePercent).toBe(40);
    expect(result.base.aboveIncomeLimit).toBe(false);
    near(result.income!.p5, 40, 1e-9);
    near(result.income!.p50, 41.78, 1e-9);
    near(result.income!.p95, 49.48, 1e-9);
    near(result.income!.shareAbovePercent, 64.9, 1e-9);
  });
});

describe("the exact reference (Equal, no cap or floor binding: total rent is normal)", () => {
  const input = parse({ startingKibor: "8", longRunKibor: "8", paths: "2000" });
  const exact = exactEqualRentRisk(input);
  const simulated = simulateFloatingRisk(input);

  it("exact: mean 301,000.00 = base, sd 36,313.88, VaR95 59,731.01, ES95 74,905.10, VaR99 84,478.71, ES99 96,784.27", () => {
    near(exact.mean, 301000, 1e-6);
    near(exact.base, 301000, 1e-6);
    expect(toCents(simulated.base.totalRent)).toBe(301000);
    near(exact.sd, 36313.88, 0.005);
    near(exact.valueAtRisk, 59731.01, 0.005);
    near(exact.expectedShortfall, 74905.1, 0.005);
    const exact99 = exactEqualRentRisk({ ...input, confidence: 99 });
    near(exact99.valueAtRisk, 84478.71, 0.005);
    near(exact99.expectedShortfall, 96784.27, 0.005);
  });

  it("2,000 simulated paths agree: mean and VaR within 4 standard errors, ES within 10%", () => {
    near(simulated.meanTotalRent, exact.mean, (4 * exact.sd) / Math.sqrt(2000));
    const pdf = (z: number) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
    const z95 = normalInv(0.95);
    near(simulated.valueAtRisk, exact.valueAtRisk, 4 * (Math.sqrt(0.05 * 0.95 / 2000) / pdf(z95)) * exact.sd);
    near(simulated.expectedShortfall, exact.expectedShortfall, 0.1 * exact.expectedShortfall);
    expect(toCents(simulated.valueAtRisk)).toBe(59323.47);
    expect(toCents(simulated.expectedShortfall)).toBe(73836.72);
    const simulated99 = simulateFloatingRisk({ ...input, confidence: 99 });
    const exact99 = exactEqualRentRisk({ ...input, confidence: 99 });
    const z99 = normalInv(0.99);
    near(simulated99.valueAtRisk, exact99.valueAtRisk, 4 * (Math.sqrt(0.01 * 0.99 / 2000) / pdf(z99)) * exact99.sd);
    near(simulated99.expectedShortfall, exact99.expectedShortfall, 0.1 * exact99.expectedShortfall);
    expect(toCents(simulated99.valueAtRisk)).toBe(83388.84);
    expect(toCents(simulated99.expectedShortfall)).toBe(91280.28);
  });
});

describe("caps, floors and the 0% rent floor", () => {
  it("the 0% floor is in this wrapper only: yearlyRentRates is unchanged and still gives -1%", () => {
    expect(yearlyRentRates([-3], 2)).toEqual([-1]);
    expect(floatingRentRates([-3, 1], { marginPercent: 2, capPercent: null, floorPercent: null })).toEqual([0, 3]);
  });

  it("KIBOR -3% with margin 2%: rent 0, total paid 300,000.00, highest payment 800.00, never a negative rent", () => {
    const result = simulateFloatingRisk(parse({ startingKibor: "-3", longRunKibor: "-3", volatility: "0" }));
    expect(result.base.totalRent).toBe(0);
    expect(toCents(result.base.totalPaid)).toBe(300000);
    expect(toCents(result.base.highestPayment)).toBe(800);
    const moving = simulateFloatingRisk(parse({ startingKibor: "-3", longRunKibor: "-3", volatility: "3" }));
    expect(moving.totalRent.p5).toBeGreaterThanOrEqual(0);
  });

  it("cap 6% and floor 4% with sigma 3%: P5 / P50 / P95 124,782.03 / 150,896.69 / 175,916.91, VaR 25,416.91, highest 1,800 / 1,904 / 1,952", () => {
    const result = simulateFloatingRisk(parse({ cap: "6", floor: "4", volatility: "3" }));
    expect(toCents(result.totalRent.p5)).toBe(124782.03);
    expect(toCents(result.totalRent.p50)).toBe(150896.69);
    expect(toCents(result.totalRent.p95)).toBe(175916.91);
    expect(toCents(result.valueAtRisk)).toBe(25416.91);
    expect([result.highestPayment.p5, result.highestPayment.p50, result.highestPayment.p95].map(toCents)).toEqual([1800, 1904, 1952]);
    // Between the fixed-4% and fixed-6% answers on every path.
    expect(result.totalRent.p5).toBeGreaterThanOrEqual(120400 - 0.005);
    expect(result.totalRent.p95).toBeLessThanOrEqual(180600 + 0.005);
  });

  it("a cap that always binds gives the fixed-6% answer 180,600.00 on every path; a floor that always binds gives 120,400.00", () => {
    const capped = simulateFloatingRisk(parse({ startingKibor: "20", longRunKibor: "20", cap: "6" }));
    expect([capped.base.totalRent, capped.totalRent.p5, capped.totalRent.p95].map(toCents)).toEqual([180600, 180600, 180600]);
    expect(capped.valueAtRisk).toBe(0);
    const floored = simulateFloatingRisk(parse({ startingKibor: "-5", longRunKibor: "-5", floor: "4", volatility: "0.5" }));
    expect([floored.base.totalRent, floored.totalRent.p5, floored.totalRent.p95].map(toCents)).toEqual([120400, 120400, 120400]);
  });
});

describe("seeds and extreme inputs", () => {
  it("the same seed gives identical results; another seed gives different ones", () => {
    expect(simulateFloatingRisk(parse())).toEqual(DEFAULTS);
    const other = simulateFloatingRisk(parse({ seed: "1" }));
    expect(other.meanTotalRent).not.toBe(DEFAULTS.meanTotalRent);
    near(other.meanTotalRent, 150521.22, 0.005);
  });

  it("the largest inputs (1e12, 0% down, 40 years, Level, KIBOR 50% + margin 50%, sigma 10%, a 0, 2,000 paths) stay finite and showable", () => {
    const result = simulateFloatingRisk(parse({
      propertyPrice: "1000000000000", downPaymentPercent: "0", tenureYears: "40", paymentMethod: "level",
      startingKibor: "50", longRunKibor: "50", margin: "50", volatility: "10", meanReversion: "0", paths: "2000", income: "1",
    }));
    const numbers = [
      result.meanTotalRent, result.totalRent.p5, result.totalRent.p95, result.valueAtRisk, result.expectedShortfall,
      result.highestPayment.p95, result.income!.p95, ...result.fan.p95, ...result.histogram.centers,
    ];
    expect(numbers.every((value) => Number.isFinite(value) && Math.abs(value) <= 1e15)).toBe(true);
    near(result.meanTotalRent / 1e13, 3.919, 0.001);
    near(result.income!.shareAbovePercent, 100, 1e-9);
  });
});
