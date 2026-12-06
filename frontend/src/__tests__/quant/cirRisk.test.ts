/**
 * QUANT-1D: the CIR option on both tabs (lib/quant/cirRisk.ts). Every expected number was checked
 * outside the repo with an independent implementation (its own random generator copy, rent
 * schedule and CIR price written another way). Money to the cent; rates to 5e-5 (%).
 * The Vasicek functions are unchanged: their 1A and 1C reference values are checked again here.
 */
import { describe, expect, it } from "vitest";
import { cirMoments } from "../../lib/quant/cir";
import {
  CIR_MESSAGES,
  floatingCirErrors,
  parseCirVolatility,
  simulateFloatingRiskCir,
  simulateSukukRiskCir,
  sukukCirErrors,
  sukukCirModel,
} from "../../lib/quant/cirRisk";
import { DEFAULT_FLOATING_RISK_TEXT, parseFloatingRiskText, simulateFloatingRisk, type FloatingRiskText } from "../../lib/quant/floatingRentRisk";
import { DEFAULT_SUKUK_RISK_TEXT, parseSukukRiskText, simulateSukukRisk, type SukukRiskText } from "../../lib/quant/sukukRisk";

const su = (changes: Partial<SukukRiskText> = {}) => parseSukukRiskText({ ...DEFAULT_SUKUK_RISK_TEXT, ...changes }).input!;
const fl = (changes: Partial<FloatingRiskText> = {}) => parseFloatingRiskText({ ...DEFAULT_FLOATING_RISK_TEXT, ...changes }).input!;
const toCents = (value: number) => Math.round(value * 100) / 100;
const near = (actual: number, expected: number, tolerance: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
const last = (values: number[]) => values[values.length - 1];

const SUKUK = simulateSukukRiskCir(su(), 5);
const FLOATING = simulateFloatingRiskCir(fl(), 5);

describe("inputs and messages", () => {
  it("CIR volatility: 0% to 10%, else its message; blank or text refused", () => {
    expect(parseCirVolatility("5")).toBe(5);
    expect(parseCirVolatility("0")).toBe(0);
    expect(parseCirVolatility("10")).toBe(10);
    for (const bad of ["10.01", "-0.1", "", "abc"]) expect(parseCirVolatility(bad)).toBeNull();
    expect(sukukCirErrors(DEFAULT_SUKUK_RISK_TEXT, "11")).toEqual([CIR_MESSAGES.volatility]);
    expect(CIR_MESSAGES.volatility).toBe("CIR volatility must be between 0% and 10%.");
  });

  it("a starting or long-run rate below 0% is refused for CIR with a clear message; 0% is allowed", () => {
    expect(sukukCirErrors({ ...DEFAULT_SUKUK_RISK_TEXT, currentYield: "-1", longRunRate: "-2" }, "5")).toEqual([CIR_MESSAGES.currentYield, CIR_MESSAGES.longRunRate]);
    expect(CIR_MESSAGES.currentYield).toBe("With the CIR model the current yield must be 0% or more, because CIR rates cannot go below 0%.");
    expect(sukukCirErrors({ ...DEFAULT_SUKUK_RISK_TEXT, currentYield: "0", longRunRate: "0" }, "5")).toEqual([]);
    expect(floatingCirErrors({ ...DEFAULT_FLOATING_RISK_TEXT, startingKibor: "-0.5", longRunKibor: "-1" }, "abc"))
      .toEqual([CIR_MESSAGES.startingKibor, CIR_MESSAGES.longRunKibor, CIR_MESSAGES.volatility]);
    expect(floatingCirErrors(DEFAULT_FLOATING_RISK_TEXT, "5")).toEqual([]);
    // The simulations refuse them too, even if called directly.
    expect(() => simulateSukukRiskCir(su({ currentYield: "-1" }), 5)).toThrow(CIR_MESSAGES.currentYield);
    expect(() => simulateFloatingRiskCir(fl({ startingKibor: "-1" }), 5)).toThrow(CIR_MESSAGES.startingKibor);
    expect(() => simulateFloatingRiskCir(fl({ longRunKibor: "-1" }), 5)).toThrow(CIR_MESSAGES.longRunKibor);
  });

  it("the Sukuk tab uses the same rate convention as Vasicek: 5% semiannual is 4.938% continuous", () => {
    const model = sukukCirModel(su(), 5);
    near(model.r0, 2 * Math.log(1.025), 1e-15);
    expect([model.params.a, model.params.sigma]).toEqual([0.1, 0.05]);
    near(model.params.b, 2 * Math.log(1.025), 1e-15);
  });
});

describe("Sukuk rate risk with CIR (defaults, sigma 5%, seed 12345, 5,000 paths, 1 year, monthly steps)", () => {
  it("base 1,085.41, mean 1,139.86, VaR 38.72, ES 64.83, P5 / P50 / P95 1,046.63 / 1,141.00 / 1,226.83", () => {
    expect(toCents(SUKUK.baseValue)).toBe(1085.41);
    expect(toCents(SUKUK.meanValue)).toBe(1139.86);
    expect(toCents(SUKUK.valueAtRisk)).toBe(38.72);
    expect(toCents(SUKUK.expectedShortfall)).toBe(64.83);
    expect([SUKUK.p5, SUKUK.p50, SUKUK.p95].map(toCents)).toEqual([1046.63, 1141, 1226.83]);
    expect(SUKUK.tailCount).toBe(250);
    expect(SUKUK.fellerHolds).toBe(true);
    expect(SUKUK.steps).toBe(12);
  });

  it("monthly fan of the short rate: 13 points, today 5%, at 1 year 3.3222% / 4.9358% / 6.8975%, never below 0%", () => {
    expect(SUKUK.fan.months).toEqual(Array.from({ length: 13 }, (_, k) => k));
    expect([SUKUK.fan.p5[0], SUKUK.fan.p50[0], SUKUK.fan.p95[0]].map((v) => Math.round(v * 1e10) / 1e10)).toEqual([5, 5, 5]);
    near(last(SUKUK.fan.p5), 3.3222, 5e-5);
    near(last(SUKUK.fan.p50), 4.9358, 5e-5);
    near(last(SUKUK.fan.p95), 6.8975, 5e-5);
    expect(Math.min(...SUKUK.fan.p5)).toBeGreaterThan(0);
  });

  it("99%: VaR 76.49, ES 102.26, 50 results in the tail", () => {
    const result = simulateSukukRiskCir(su({ confidence: "99" }), 5);
    expect([result.valueAtRisk, result.expectedShortfall].map(toCents)).toEqual([76.49, 102.26]);
    expect(result.tailCount).toBe(50);
  });

  it("sigma 0 gives exactly the Vasicek sigma-0 answers: base 1,077.95 (the Bond & Sukuk price), VaR -53.82 (a gain)", () => {
    const cir = simulateSukukRiskCir(su(), 0);
    const vasicek = simulateSukukRisk(su({ volatility: "0" }));
    expect(toCents(cir.baseValue)).toBe(1077.95);
    expect(toCents(cir.valueAtRisk)).toBe(-53.82);
    near(cir.baseValue, vasicek.baseValue, 1e-9);
    near(cir.valueAtRisk, vasicek.valueAtRisk, 1e-9);
    expect(cir.histogram.counts).toEqual([5000]);
  });

  it("a current yield and b of 0%: rates stay at 0%, base = the sum of the cash flows (1,600.00), no loss", () => {
    const result = simulateSukukRiskCir(su({ currentYield: "0", longRunRate: "0" }), 5);
    expect(toCents(result.baseValue)).toBe(1600);
    expect(result.valueAtRisk).toBe(0);
    expect([last(result.fan.p5), last(result.fan.p95)]).toEqual([0, 0]);
    expect(result.fellerHolds).toBe(false);
  });

  it("a failing Feller condition (yield and b 1%, sigma 10%) still runs: rates touch 0%, VaR 110.04", () => {
    const result = simulateSukukRiskCir(su({ currentYield: "1", longRunRate: "1" }), 10);
    expect(result.fellerHolds).toBe(false);
    expect(last(result.fan.p5)).toBe(0);
    expect(toCents(result.baseValue)).toBe(1482.8);
    expect(toCents(result.valueAtRisk)).toBe(110.04);
  });

  it("1-month and 3-month horizons: 1 and 3 monthly steps, VaR 23.63 and 35.99", () => {
    const one = simulateSukukRiskCir(su({ horizonMonths: "1" }), 5);
    const three = simulateSukukRiskCir(su({ horizonMonths: "3" }), 5);
    expect(one.fan.months).toEqual([0, 1]);
    expect(three.fan.months).toEqual([0, 1, 2, 3]);
    expect([toCents(one.valueAtRisk), toCents(three.valueAtRisk)]).toEqual([23.63, 35.99]);
  });

  it("the same seed repeats exactly; another seed differs", () => {
    expect(simulateSukukRiskCir(su(), 5)).toEqual(SUKUK);
    expect(simulateSukukRiskCir(su({ seed: "1" }), 5).valueAtRisk).not.toBe(SUKUK.valueAtRisk);
  });

  it("the largest inputs stay finite and showable (1e12, 50%, 50 years monthly, a 0, sigma 10%, 10,000 paths)", () => {
    const result = simulateSukukRiskCir(su({
      face: "1000000000000", rentalRate: "50", currentYield: "50", longRunRate: "50", years: "50", frequency: "12", meanReversion: "0", paths: "10000",
    }), 10);
    const numbers = [result.baseValue, result.meanValue, result.valueAtRisk, result.expectedShortfall, ...result.fan.p95, ...result.histogram.centers];
    expect(numbers.every((value) => Number.isFinite(value) && Math.abs(value) <= 1e15)).toBe(true);
    expect(toCents(result.baseValue) / 1e12).toBeCloseTo(1.071, 3);
  });
});

describe("Floating rent risk with CIR (defaults, sigma 5%, seed 12345, 1,000 paths)", () => {
  it("mean 149,842.37, P5 / P50 / P95 108,236.66 / 144,804.81 / 211,240.69, VaR 60,740.69, ES 81,030.12; base case unchanged", () => {
    expect(toCents(FLOATING.base.totalRent)).toBe(150500);
    expect(toCents(FLOATING.meanTotalRent)).toBe(149842.37);
    expect([FLOATING.totalRent.p5, FLOATING.totalRent.p50, FLOATING.totalRent.p95].map(toCents)).toEqual([108236.66, 144804.81, 211240.69]);
    expect(toCents(FLOATING.valueAtRisk)).toBe(60740.69);
    expect(toCents(FLOATING.expectedShortfall)).toBe(81030.12);
    expect([FLOATING.highestPayment.p5, FLOATING.highestPayment.p50, FLOATING.highestPayment.p95].map(toCents)).toEqual([1800, 1848.11, 2267.86]);
    expect(FLOATING.tailCount).toBe(50);
    expect(FLOATING.fellerHolds).toBe(true);
  });

  it("KIBOR by year: year 1 the starting 3%, never below 0%; year 6 P5 / P50 / P95 0.9120 / 2.7335 / 5.6701", () => {
    expect([FLOATING.fan.p5[0], FLOATING.fan.p50[0], FLOATING.fan.p95[0]]).toEqual([3, 3, 3]);
    near(FLOATING.fan.p5[5], 0.912, 5e-5);
    near(FLOATING.fan.p50[5], 2.7335, 5e-5);
    near(FLOATING.fan.p95[5], 5.6701, 5e-5);
    expect(Math.min(...FLOATING.fan.p5)).toBeGreaterThanOrEqual(0);
  });

  it("starting KIBOR 3%, b 5%, 2,000 paths: year 6 (after 5 years) is near the exact CIR distribution, mean 3.7869%, sd 1.6606%", () => {
    const result = simulateFloatingRiskCir(fl({ longRunKibor: "5", paths: "2000" }), 5);
    const exact = cirMoments(0.03, { a: 0.1, b: 0.05, sigma: 0.05 }, 5);
    near(exact.mean * 100, 3.78693868, 1e-8);
    // The median of a right-skewed distribution sits below its mean; the 5th to 95th spread is
    // close to 2 x 1.645 sd. Snapshot to 5e-5 and a loose shape check.
    near(result.fan.p5[5], 1.5114, 5e-5);
    near(result.fan.p50[5], 3.566, 5e-5);
    near(result.fan.p95[5], 6.7652, 5e-5);
    expect(result.fan.p50[5]).toBeLessThan(exact.mean * 100);
    near(result.fan.p95[5] - result.fan.p5[5], 2 * 1.645 * exact.sd * 100, 0.5);
  });

  it("sigma 0 keeps the fixed 5% anchors: Equal 150,500.00 and Level 180,903.62 on every path", () => {
    const equal = simulateFloatingRiskCir(fl(), 0);
    expect([equal.meanTotalRent, equal.totalRent.p95].map(toCents)).toEqual([150500, 150500]);
    expect(equal.valueAtRisk).toBe(0);
    const level = simulateFloatingRiskCir(fl({ paymentMethod: "level" }), 0);
    expect([level.base.totalRent, level.totalRent.p5, level.totalRent.p95].map(toCents)).toEqual([180903.62, 180903.62, 180903.62]);
  });

  it("Level with sigma 5%: mean 181,379.65, VaR 91,169.46, ES 127,217.29", () => {
    const result = simulateFloatingRiskCir(fl({ paymentMethod: "level" }), 5);
    expect(toCents(result.meanTotalRent)).toBe(181379.65);
    expect(toCents(result.valueAtRisk)).toBe(91169.46);
    expect(toCents(result.expectedShortfall)).toBe(127217.29);
  });

  it("income 4,500: payment as % of income 40 / 41.07 / 50.4, 58.8% of paths above 40%", () => {
    const result = simulateFloatingRiskCir(fl({ income: "4500" }), 5);
    near(result.income!.p5, 40, 1e-9);
    near(result.income!.p50, 41.07, 1e-9);
    near(result.income!.p95, 50.4, 1e-9);
    near(result.income!.shareAbovePercent, 58.8, 1e-9);
  });

  it("starting KIBOR and b of 0%: rent at the 2% margin only, 60,200.00 on every path", () => {
    const result = simulateFloatingRiskCir(fl({ startingKibor: "0", longRunKibor: "0" }), 5);
    expect([result.base.totalRent, result.meanTotalRent, result.totalRent.p95].map(toCents)).toEqual([60200, 60200, 60200]);
    expect(result.valueAtRisk).toBe(0);
  });

  it("the same seed repeats; the extreme inputs stay finite; the work limit still applies", () => {
    expect(simulateFloatingRiskCir(fl(), 5)).toEqual(FLOATING);
    const extreme = simulateFloatingRiskCir(fl({
      propertyPrice: "1000000000000", downPaymentPercent: "0", tenureYears: "40", paymentMethod: "level", startingKibor: "50", longRunKibor: "50",
      margin: "50", meanReversion: "0", paths: "2000",
    }), 10);
    expect([extreme.meanTotalRent, extreme.valueAtRisk, ...extreme.fan.p95].every((value) => Number.isFinite(value) && value <= 1e15)).toBe(true);
    expect(toCents(extreme.meanTotalRent) / 1e13).toBeCloseTo(3.8968, 4);
    expect(() => simulateFloatingRiskCir({ ...fl({ tenureYears: "40" }), paths: 2100 }, 5)).toThrow("Paths times months must be at most 1,000,000.");
  });
});

describe("Vasicek is unchanged (1A and 1C reference values)", () => {
  it("Sukuk: base 1,084.16, VaR 26.57, ES 45.76; Floating rent: mean 150,230.06, VaR 55,445.82", () => {
    const sukuk = simulateSukukRisk(su());
    expect([sukuk.baseValue, sukuk.valueAtRisk, sukuk.expectedShortfall].map(toCents)).toEqual([1084.16, 26.57, 45.76]);
    const floating = simulateFloatingRisk(fl());
    expect([floating.meanTotalRent, floating.valueAtRisk].map(toCents)).toEqual([150230.06, 55445.82]);
    expect("fellerHolds" in sukuk).toBe(false);
  });
});
