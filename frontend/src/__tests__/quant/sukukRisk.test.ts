/**
 * QUANT-1A: Sukuk rate risk (lib). Exact values were checked outside the repo with an
 * independent implementation; simulated values are checked against the exact answers with
 * tolerances of 4 standard errors, and the seed-12345 numbers are pinned.
 */
import { describe, expect, it } from "vitest";
import { normalInv, normalPdf } from "../../lib/quant/normal";
import { priceInstrument } from "../../lib/pricingEngine";
import {
  DEFAULT_SUKUK_RISK_TEXT,
  SHOWN_MAX,
  STEPS_BY_HORIZON,
  SUKUK_RISK_MESSAGES as M,
  WORK_BUDGET,
  budgetError,
  exactSukukRisk,
  fromContinuous,
  horizonValuer,
  modelOf,
  parseSukukRiskText,
  simulateSukukRisk,
  sukukBaseValue,
  sukukCashflows,
  sukukRiskInputErrors,
  toContinuous,
  type SukukRiskInput,
  type SukukRiskText,
} from "../../lib/quant/sukukRisk";

const BASE: SukukRiskInput = parseSukukRiskText(DEFAULT_SUKUK_RISK_TEXT).input!;
const text = (changes: Partial<SukukRiskText>): SukukRiskText => ({ ...DEFAULT_SUKUK_RISK_TEXT, ...changes });

/** Standard error of a simulated VaR: quantile error of r_H times the value's slope there. */
function varStandardError(input: SukukRiskInput): number {
  const alpha = input.confidence / 100;
  const { params, horizon } = modelOf(input);
  const exact = exactSukukRisk(input);
  const z = normalInv(alpha);
  const valueAt = horizonValuer(sukukCashflows(input.face, input.rentalRatePercent, input.years, input.frequency), params, horizon);
  const rate = exact.rateMean + z * exact.rateSd;
  const slope = Math.abs((valueAt(rate + 1e-6) - valueAt(rate - 1e-6)) / 2e-6);
  return (Math.sqrt((alpha * (1 - alpha)) / input.paths) / normalPdf(z)) * exact.rateSd * slope;
}

describe("defaults and conventions", () => {
  it("the defaults are valid and match the Bond & Sukuk page; b starts equal to the current yield", () => {
    expect(sukukRiskInputErrors(DEFAULT_SUKUK_RISK_TEXT)).toEqual([]);
    expect(BASE).toEqual({
      face: 1000, rentalRatePercent: 6, currentYieldPercent: 5, years: 10, frequency: 2, meanReversion: 0.1,
      longRunRatePercent: 5, volatilityPercent: 1, horizonMonths: 12, paths: 5000, seed: 12345, confidence: 95,
    });
  });

  it("rates convert to continuous compounding and back", () => {
    expect(toContinuous(5, 2)).toBeCloseTo(0.04938522518074283, 15);
    expect(fromContinuous(toContinuous(5, 2), 2)).toBeCloseTo(5, 12);
    expect(fromContinuous(toContinuous(-5, 12), 12)).toBeCloseTo(-5, 12);
  });

  it("cash flows are the Bond & Sukuk schedule", () => {
    const flows = sukukCashflows(1000, 6, 10, 2);
    expect(flows).toHaveLength(20);
    expect(flows[0]).toEqual({ time: 0.5, amount: 30 });
    expect(flows[19]).toEqual({ time: 10, amount: 1030 });
  });

  it("sigma = 0 and b = yield: the base value is exactly the Bond & Sukuk price (1,077.95)", () => {
    const { r0, params } = modelOf({ ...BASE, volatilityPercent: 0 });
    const price = priceInstrument({ face: 1000, coupon: 6, yield: 5, years: 10, freq: 2 }, "sukuk").price;
    expect(sukukBaseValue(sukukCashflows(1000, 6, 10, 2), r0, params)).toBeCloseTo(1077.9458114282356, 9);
    expect(sukukBaseValue(sukukCashflows(1000, 6, 10, 2), r0, params)).toBeCloseTo(price, 6);
  });
});

describe("exact answers (closed form and integration)", () => {
  it("defaults, 95%: base value 1,084.16, VaR 26.674685, ES 45.594036", () => {
    const { r0, params } = modelOf(BASE);
    expect(sukukBaseValue(sukukCashflows(1000, 6, 10, 2), r0, params)).toBeCloseTo(1084.161491220015, 9);
    const exact = exactSukukRisk(BASE);
    expect(exact.valueAtRisk).toBeCloseTo(26.674685, 5);
    expect(exact.expectedShortfall).toBeCloseTo(45.594036, 5);
    expect(exact.rateMean).toBeCloseTo(0.04938522518074283, 14);
    expect(exact.rateSd).toBeCloseTo(0.00952022181784695, 14);
  });

  it("defaults, 99%: VaR 57.580671, ES 72.439116", () => {
    const exact = exactSukukRisk({ ...BASE, confidence: 99 });
    expect(exact.valueAtRisk).toBeCloseTo(57.580671, 5);
    expect(exact.expectedShortfall).toBeCloseTo(72.439116, 5);
  });

  it("the exact VaR is the loss at the upper quantile of r_H (value falls as the rate rises)", () => {
    const { r0, params, horizon } = modelOf(BASE);
    const flows = sukukCashflows(1000, 6, 10, 2);
    const valueAt = horizonValuer(flows, params, horizon);
    const exact = exactSukukRisk(BASE);
    expect(valueAt(0.06)).toBeLessThan(valueAt(0.05));
    const upper = exact.rateMean + normalInv(0.95) * exact.rateSd;
    expect(exact.valueAtRisk).toBeCloseTo(sukukBaseValue(flows, r0, params) - valueAt(upper), 10);
  });
});

describe("simulation", () => {
  it("seed 12345, 5,000 paths, 95%: the pinned numbers (same as the independent check)", () => {
    const result = simulateSukukRisk(BASE);
    expect(result.baseValue).toBeCloseTo(1084.161491220015, 8);
    expect(result.meanValue).toBeCloseTo(1138.191001789511, 6);
    expect(result.valueAtRisk).toBeCloseTo(26.567962281555765, 6);
    expect(result.expectedShortfall).toBeCloseTo(45.757279807276035, 6);
    expect(result.p5).toBeCloseTo(1057.5885347877968, 6);
    expect(result.p50).toBeCloseTo(1137.113844359181, 6);
    expect(result.p95).toBeCloseTo(1222.3824428859562, 6);
    expect(result.tailCount).toBe(250);
    expect(result.fewTail).toBe(false);
    expect(result.steps).toBe(52);
  });

  it("the same seed gives identical results; another seed gives different ones", () => {
    expect(simulateSukukRisk(BASE)).toEqual(simulateSukukRisk(BASE));
    expect(simulateSukukRisk({ ...BASE, seed: 54321 }).valueAtRisk).not.toBe(simulateSukukRisk(BASE).valueAtRisk);
  });

  it.each([95, 99])("10,000 paths, %s%%: VaR within 4 standard errors of the exact VaR, ES within 5%%", (confidence) => {
    const input = { ...BASE, paths: 10000, confidence };
    const result = simulateSukukRisk(input);
    const exact = exactSukukRisk(input);
    expect(Math.abs(result.valueAtRisk - exact.valueAtRisk)).toBeLessThan(4 * varStandardError(input));
    expect(Math.abs(result.expectedShortfall / exact.expectedShortfall - 1)).toBeLessThan(0.05);
  });

  it("percentiles of the value match the exact quantiles (P5, P50, P95 within 0.5%)", () => {
    const result = simulateSukukRisk({ ...BASE, paths: 10000 });
    const { params, horizon } = modelOf(BASE);
    const valueAt = horizonValuer(sukukCashflows(1000, 6, 10, 2), params, horizon);
    const exact = exactSukukRisk(BASE);
    const z = normalInv(0.95);
    expect(result.p5 / valueAt(exact.rateMean + z * exact.rateSd)).toBeCloseTo(1, 2);
    expect(result.p50 / valueAt(exact.rateMean)).toBeCloseTo(1, 2);
    expect(result.p95 / valueAt(exact.rateMean - z * exact.rateSd)).toBeCloseTo(1, 2);
    expect(valueAt(exact.rateMean)).toBeCloseTo(1136.734221259502, 6);
  });

  it("fan chart starts at the current yield and has one point per weekly step", () => {
    const result = simulateSukukRisk(BASE);
    expect(result.fan.months).toHaveLength(53);
    expect(result.fan.months[0]).toBe(0);
    expect(result.fan.months[52]).toBe(12);
    expect(result.fan.p50[0]).toBeCloseTo(5, 12);
    expect(result.fan.p5[52]).toBeLessThan(result.fan.p50[52]);
    expect(result.fan.p50[52]).toBeLessThan(result.fan.p95[52]);
    expect(result.histogram.counts.reduce((total, value) => total + value, 0)).toBe(5000);
    expect(STEPS_BY_HORIZON).toEqual({ 1: 4, 3: 13, 12: 52 });
  });

  it("sigma = 0: one outcome, a gain of 53.82 (VaR -53.821007), flat fan, one histogram bar", () => {
    const result = simulateSukukRisk({ ...BASE, volatilityPercent: 0 });
    expect(result.baseValue).toBeCloseTo(1077.9458114282356, 9);
    expect(result.valueAtRisk).toBeCloseTo(-53.8210067035543, 8);
    expect(result.expectedShortfall).toBeCloseTo(-53.8210067035543, 8);
    expect(result.p5).toBe(result.p95);
    expect(result.p5).toBeCloseTo(1131.7668181317897, 8);
    expect(new Set(result.fan.p50.map((value) => value.toFixed(10)))).toEqual(new Set(["5.0000000000"]));
    expect(result.histogram.counts).toEqual([5000]);
  });

  it("negative rates: a -2% yield and b runs, base value 1,902.70", () => {
    const input = { ...BASE, currentYieldPercent: -2, longRunRatePercent: -2 };
    const { r0, params } = modelOf(input);
    expect(sukukBaseValue(sukukCashflows(1000, 6, 10, 2), r0, params)).toBeCloseTo(1902.7018785314974, 8);
    const result = simulateSukukRisk(input);
    expect(Number.isFinite(result.valueAtRisk)).toBe(true);
    expect(result.fan.p50[0]).toBeCloseTo(-2, 12);
  });

  it("a = 0 (no mean reversion) runs and stays finite", () => {
    const result = simulateSukukRisk({ ...BASE, meanReversion: 0 });
    for (const value of [result.baseValue, result.meanValue, result.valueAtRisk, result.expectedShortfall]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it("tiny samples: 1,000 paths at 99% leaves 10 tail results and warns; at 95% it leaves 50 and does not", () => {
    expect(simulateSukukRisk({ ...BASE, paths: 1000, confidence: 99 })).toMatchObject({ tailCount: 10, fewTail: true });
    expect(simulateSukukRisk({ ...BASE, paths: 1000, confidence: 95 })).toMatchObject({ tailCount: 50, fewTail: false });
    expect(simulateSukukRisk({ ...BASE, confidence: 99 })).toMatchObject({ tailCount: 50, fewTail: false });
  });

  it("huge inputs: face 1e12 works; a meaningless giant result is refused, never shown", () => {
    const large = simulateSukukRisk({ ...BASE, face: 1e12, paths: 1000 });
    expect(large.baseValue).toBeCloseTo(1.084161491220015e12, -1);
    expect(() =>
      simulateSukukRisk({
        ...BASE, face: 1e12, rentalRatePercent: 50, currentYieldPercent: -5, longRunRatePercent: -5,
        volatilityPercent: 10, meanReversion: 0, years: 50, frequency: 12, paths: 1000,
      }),
    ).toThrow(M.tooLarge);
    expect(SHOWN_MAX).toBe(1e15);
  });

  it("the largest allowed run (10,000 paths x 52 steps, 50 years monthly) stays within the budget", () => {
    expect(10000 * 52).toBeLessThanOrEqual(WORK_BUDGET);
    const started = performance.now();
    const result = simulateSukukRisk({ ...BASE, paths: 10000, years: 50, frequency: 12 });
    expect(Number.isFinite(result.valueAtRisk)).toBe(true);
    expect(performance.now() - started).toBeLessThan(10000);
  });
});

describe("validation: one message per broken rule", () => {
  it.each<[string, Partial<SukukRiskText>, string[]]>([
    ["blank face", { face: "" }, [M.face]],
    ["zero face", { face: "0" }, [M.face]],
    ["face above 1e12", { face: "1000000000001" }, [M.face]],
    ["face 1e12 is fine", { face: "1000000000000" }, []],
    ["text face", { face: "abc" }, [M.face]],
    ["negative rental rate", { rentalRate: "-1" }, [M.rentalRate]],
    ["rental rate 50.01", { rentalRate: "50.01" }, [M.rentalRate]],
    ["yield below -5", { currentYield: "-5.01", longRunRate: "5" }, [M.currentYield]],
    ["yield -5 is fine", { currentYield: "-5" }, []],
    ["yield above 50", { currentYield: "50.5" }, [M.currentYield]],
    ["years 0", { years: "0" }, [M.years]],
    ["years 51", { years: "51" }, [M.years]],
    ["years too short for one payment", { years: "0.2", frequency: "1" }, [M.noPayment]],
    ["bad frequency", { frequency: "3" }, [M.frequency]],
    ["a negative", { meanReversion: "-0.1" }, [M.meanReversion]],
    ["a above 10", { meanReversion: "10.5" }, [M.meanReversion]],
    ["a = 0 is fine", { meanReversion: "0" }, []],
    ["b below -5", { longRunRate: "-6" }, [M.longRunRate]],
    ["sigma negative", { volatility: "-1" }, [M.volatility]],
    ["sigma above 10", { volatility: "10.01" }, [M.volatility]],
    ["sigma 0 is fine", { volatility: "0" }, []],
    ["bad horizon", { horizonMonths: "6" }, [M.horizon]],
    ["horizon at maturity", { years: "1", horizonMonths: "12" }, [M.horizonBeforeMaturity]],
    ["horizon before maturity is fine", { years: "0.5", horizonMonths: "3" }, []],
    ["paths below 1,000", { paths: "999" }, [M.paths]],
    ["paths above 10,000", { paths: "10001" }, [M.paths]],
    ["paths not whole", { paths: "1500.5" }, [M.paths]],
    ["seed negative", { seed: "-1" }, [M.seed]],
    ["seed too large", { seed: "4294967296" }, [M.seed]],
    ["seed not whole", { seed: "1.5" }, [M.seed]],
    ["seed largest is fine", { seed: "4294967295" }, []],
    ["bad confidence", { confidence: "90" }, [M.confidence]],
    ["several at once, in form order", { face: "", volatility: "11", seed: "x" }, [M.face, M.volatility, M.seed]],
  ])("%s", (_name, changes, expected) => {
    expect(sukukRiskInputErrors(text(changes))).toEqual(expected);
    const parsed = parseSukukRiskText(text(changes));
    expect(parsed.input === null).toBe(expected.length > 0);
  });

  it("paths x steps budget: at most 1,000,000", () => {
    expect(budgetError(10000, 52)).toBeNull();
    expect(budgetError(20000, 50)).toBeNull();
    expect(budgetError(20000, 51)).toBe(M.budget);
    expect(() => simulateSukukRisk({ ...BASE, paths: 30000 })).toThrow(M.budget);
  });
});
