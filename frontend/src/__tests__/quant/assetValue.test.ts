/**
 * QUANT-1E: the Asset value simulation (lib/quant/assetValue.ts) and the Black-Scholes reference
 * section (lib/quant/blackScholesReference.ts): limits, messages, seeded results, the exact GBM
 * VaR and ES references, sigma 0, antithetic draws and extreme inputs. The seed-12345 numbers were
 * matched outside the repo by an independent simulation to about 1e-14.
 * Tolerances: seeded snapshots to 1e-4; Monte Carlo against exact answers within stated multiples
 * of the standard error (or a few % for VaR and ES, whose sampling error is larger).
 */
import { describe, expect, it } from "vitest";
import {
  ASSET_MESSAGES as M,
  DEFAULT_ASSET_VALUE_TEXT,
  assetFanSteps,
  assetValueInputErrors,
  exactAssetRisk,
  parseAssetValueText,
  simulateAssetValue,
  type AssetValueInput,
  type AssetValueText,
} from "../../lib/quant/assetValue";
import {
  BS_MESSAGES as BM,
  DEFAULT_BLACK_SCHOLES_TEXT,
  blackScholesInputErrors,
  parseBlackScholesText,
  runBlackScholes,
} from "../../lib/quant/blackScholesReference";
import { gbmSd } from "../../lib/quant/gbm";

const near = (actual: number, expected: number, tolerance: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
const BASE: AssetValueInput = parseAssetValueText(DEFAULT_ASSET_VALUE_TEXT).input!;
const text = (changes: Partial<AssetValueText>) => ({ ...DEFAULT_ASSET_VALUE_TEXT, ...changes });
const finite = (values: number[]) => values.every((value) => Number.isFinite(value));

describe("Asset value inputs", () => {
  it("the defaults parse: 300,000, 20%, drift 5%, volatility 10%, 5 years, 95%, 5,000 paths, seed 12345, no antithetic draws", () => {
    expect(BASE).toEqual({
      propertyValue: 300000, ownershipPercent: 20, driftPercent: 5, volatilityPercent: 10, horizonYears: 5,
      confidence: 95, paths: 5000, seed: 12345, antithetic: false,
    });
    expect(parseAssetValueText(text({ antithetic: "yes" })).input!.antithetic).toBe(true);
  });

  it("one message per broken rule, in form order", () => {
    expect(assetValueInputErrors(text({
      propertyValue: "0", ownershipPercent: "0", drift: "51", volatility: "100.01", horizonYears: "0", confidence: "90", paths: "2000", seed: "1.5",
    }))).toEqual([M.propertyValue, M.ownership, M.drift, M.volatility, M.horizon, M.confidence, M.paths, M.seed]);
    expect(assetValueInputErrors(text({ propertyValue: "1e13", ownershipPercent: "100.5", drift: "-51", volatility: "-1", horizonYears: "50.01", seed: "-1" })))
      .toEqual([M.propertyValue, M.ownership, M.drift, M.volatility, M.horizon, M.seed]);
    expect(assetValueInputErrors(text({ propertyValue: "", drift: "abc" }))).toEqual([M.propertyValue, M.drift]);
    expect(parseAssetValueText(text({ horizonYears: "" })).input).toBeNull();
  });

  it("the limits themselves are allowed: 1e12, 100%, drift -50% and 50%, volatility 0% and 100%, 50 years, every path choice", () => {
    for (const changes of [
      { propertyValue: "1000000000000", ownershipPercent: "100" }, { drift: "-50" }, { drift: "50" }, { volatility: "0" }, { volatility: "100" },
      { horizonYears: "50" }, { horizonYears: "0.01" }, { paths: "1000" }, { paths: "10000" }, { seed: "4294967295" }, { confidence: "99" },
    ]) {
      expect(assetValueInputErrors(text(changes))).toEqual([]);
    }
    expect(M.volatility).toBe("Volatility must be between 0% and 100%."); // QUANT-1F: "a year" dropped, as in the other tabs' messages
    expect(M.horizon).toBe("Horizon must be above 0 and at most 50 years.");
  });

  it("fan steps: monthly up to 5 years, then 60 equal steps, at least 1", () => {
    expect([assetFanSteps(0.01), assetFanSteps(0.25), assetFanSteps(1), assetFanSteps(5), assetFanSteps(10), assetFanSteps(50)]).toEqual([1, 3, 12, 60, 60, 60]);
  });
});

describe("Asset value simulation", () => {
  const result = simulateAssetValue(BASE);

  it("the defaults (seed 12345): property and share values, VaR 8,018.13 and ES 12,476.90 of the share", () => {
    expect(result.propertyToday).toBe(300000);
    expect(result.shareToday).toBe(60000);
    near(result.meanValue, 385349.826, 1e-3);
    near(result.value.p5, 259905.8257, 1e-4);
    near(result.value.p50, 373714.8507, 1e-4);
    near(result.value.p95, 543963.5468, 1e-4);
    near(result.meanShare, 77069.9652, 1e-4);
    near(result.share.p5, 51981.1651, 1e-4);
    near(result.share.p95, 108792.7094, 1e-4);
    near(result.valueAtRisk, 8018.1327, 1e-4);
    near(result.expectedShortfall, 12476.9028, 1e-4);
    expect(result.tailCount).toBe(250);
    expect(result.fewTail).toBe(false);
    expect(result.histogram.counts).toHaveLength(30);
    expect(result.histogram.counts.reduce((sum, value) => sum + value, 0)).toBe(5000);
    expect(result.fan.years).toHaveLength(61);
    expect([result.fan.years[0], result.fan.p5[0], result.fan.p50[0], result.fan.p95[0]]).toEqual([0, 300000, 300000, 300000]);
    expect(result.fan.years[60]).toBe(5);
    near(result.fan.p95[60], result.value.p95, 1e-6);
    near(result.fan.p5[60], result.value.p5, 1e-6);
  });

  it("agrees with the exact GBM answers: mean within 4 standard errors, VaR and ES within 2%", () => {
    const exact = exactAssetRisk(BASE);
    near(exact.mean, 385207.625, 1e-3);
    near(exact.valueAtRisk, 7984.3773, 1e-4);
    near(exact.expectedShortfall, 12466.9804, 1e-4);
    near(result.meanValue, exact.mean, (4 * gbmSd(300000, 0.05, 0.1, 5)) / Math.sqrt(5000));
    near(result.valueAtRisk / exact.valueAtRisk, 1, 0.02);
    near(result.expectedShortfall / exact.expectedShortfall, 1, 0.02);
    near(result.value.p5 / exact.p5, 1, 0.01);
    near(result.value.p50 / exact.p50, 1, 0.01);
    near(result.value.p95 / exact.p95, 1, 0.01);
  });

  it("the plan's check, S0 100, mu 5%, sigma 20%, T 1 (10,000 paths, all owned): mean 105.1271 within 4 standard errors", () => {
    const run = simulateAssetValue({ ...BASE, propertyValue: 100, ownershipPercent: 100, driftPercent: 5, volatilityPercent: 20, horizonYears: 1, paths: 10000 });
    near(run.meanValue, 105.1271, (4 * gbmSd(100, 0.05, 0.2, 1)) / Math.sqrt(10000));
    near(run.meanValue, 105.1855, 1e-4);
    const exact = exactAssetRisk({ ...BASE, propertyValue: 100, ownershipPercent: 100, driftPercent: 5, volatilityPercent: 20, horizonYears: 1 });
    near(exact.valueAtRisk, 25.8419, 1e-4);
    near(exact.expectedShortfall, 31.6055, 1e-4);
    near(run.valueAtRisk / exact.valueAtRisk, 1, 0.03);
    near(run.expectedShortfall / exact.expectedShortfall, 1, 0.03);
  });

  it("99%: the VaR moves to 15,583.46 and ES 18,686.57, with exactly 50 results beyond (no warning)", () => {
    const run = simulateAssetValue({ ...BASE, confidence: 99 });
    near(run.valueAtRisk, 15583.4554, 1e-4);
    near(run.expectedShortfall, 18686.5724, 1e-4);
    expect([run.tailCount, run.fewTail]).toEqual([50, false]);
    const few = simulateAssetValue({ ...BASE, confidence: 99, paths: 1000 });
    expect([few.tailCount, few.fewTail]).toEqual([10, true]);
  });

  it("the same seed gives the same result; another seed does not", () => {
    expect(simulateAssetValue(BASE)).toEqual(result);
    expect(simulateAssetValue({ ...BASE, seed: 1 }).meanValue).not.toBe(result.meanValue);
  });

  it("antithetic draws: their own seeded numbers, and the mean is still within 4 standard errors", () => {
    const run = simulateAssetValue({ ...BASE, antithetic: true });
    near(run.meanValue, 385321.7421, 1e-4);
    near(run.valueAtRisk, 7810.26, 1e-2);
    near(run.meanValue, exactAssetRisk(BASE).mean, (4 * gbmSd(300000, 0.05, 0.1, 5)) / Math.sqrt(5000));
    expect(run.meanValue).not.toBe(result.meanValue);
  });

  it("sigma 0: every path is the certain value 385,207.63; one histogram bar; the gain shows as a negative loss", () => {
    const run = simulateAssetValue({ ...BASE, volatilityPercent: 0 });
    for (const value of [run.meanValue, run.value.p5, run.value.p50, run.value.p95]) near(value, 300000 * Math.exp(0.25), 1e-6);
    near(run.valueAtRisk, 60000 - 0.2 * 300000 * Math.exp(0.25), 1e-6);
    near(run.expectedShortfall, run.valueAtRisk, 1e-9);
    expect(run.histogram.counts).toEqual([5000]);
    expect(run.histogram.width).toBe(0);
    const falling = simulateAssetValue({ ...BASE, volatilityPercent: 0, driftPercent: -5 });
    near(falling.valueAtRisk, 60000 - 60000 * Math.exp(-0.25), 1e-6);
  });

  it("extreme inputs: a result too large to show gives the message; the largest showable runs stay finite and quick", () => {
    expect(() => simulateAssetValue({ ...BASE, propertyValue: 1e12, ownershipPercent: 100, driftPercent: 50, volatilityPercent: 100, horizonYears: 50, paths: 1000 }))
      .toThrow(M.tooLarge);
    const started = Date.now();
    const big = simulateAssetValue({ ...BASE, propertyValue: 1e12, ownershipPercent: 100, driftPercent: 0, volatilityPercent: 100, horizonYears: 10, paths: 10000 });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(finite([big.meanValue, big.valueAtRisk, big.expectedShortfall, ...big.fan.p95, ...big.histogram.centers])).toBe(true);
    near(big.valueAtRisk / exactAssetRisk({ ...BASE, propertyValue: 1e12, ownershipPercent: 100, driftPercent: 0, volatilityPercent: 100, horizonYears: 10 }).valueAtRisk, 1, 1e-3);
    const tiny = simulateAssetValue({ ...BASE, propertyValue: 0.01, ownershipPercent: 0.01, driftPercent: -50, volatilityPercent: 100, horizonYears: 50, paths: 1000 });
    expect(finite([tiny.meanValue, tiny.valueAtRisk, tiny.expectedShortfall, ...tiny.fan.p5])).toBe(true);
    const short = simulateAssetValue({ ...BASE, horizonYears: 0.01 });
    expect(short.fan.years).toEqual([0, 0.01]);
    near(short.meanValue, 300142.8896, 1e-4);
  });
});

describe("Black-Scholes reference section", () => {
  it("defaults 100 / 100 / 5% / 0% / 20% / 1 year, seed 12345; messages in form order", () => {
    expect(parseBlackScholesText(DEFAULT_BLACK_SCHOLES_TEXT).input).toEqual({
      option: { spot: 100, strike: 100, rate: 0.05, dividendYield: 0, sigma: 0.2, maturity: 1 }, seed: 12345,
    });
    expect(blackScholesInputErrors({ spot: "0", strike: "-1", rate: "51", dividend: "-1", volatility: "101", maturity: "51", seed: "x" }))
      .toEqual([BM.spot, BM.strike, BM.rate, BM.dividend, BM.volatility, BM.maturity, BM.seed]);
    expect(blackScholesInputErrors({ ...DEFAULT_BLACK_SCHOLES_TEXT, strike: "0", maturity: "0", volatility: "0", rate: "-5", dividend: "50" })).toEqual([]);
    expect(blackScholesInputErrors({ ...DEFAULT_BLACK_SCHOLES_TEXT, spot: "1000000000001" })).toEqual([BM.spot]);
  });

  it("a run: exact prices, parity holds, and 10 Monte Carlo points ending at 100,000 draws within 4 standard errors", () => {
    const run = runBlackScholes(parseBlackScholesText(DEFAULT_BLACK_SCHOLES_TEXT).input!);
    near(run.price.call, 10.4506, 5e-5);
    near(run.price.put, 5.5735, 5e-5);
    expect(run.parityHolds).toBe(true);
    near(run.gap, 0, 1e-9);
    expect(run.edge).toBeNull();
    expect(run.monteCarlo).toHaveLength(10);
    const last = run.monteCarlo![9];
    expect(last.draws).toBe(100000);
    near(last.call, 10.46307, 1e-5);
    near(last.call, run.price.call, 4 * last.callError);
    near(last.put, run.price.put, 4 * last.putError);
  });

  it("the edge notes: strike 0, maturity 0 and volatility 0", () => {
    const parse = (changes: Partial<typeof DEFAULT_BLACK_SCHOLES_TEXT>) => parseBlackScholesText({ ...DEFAULT_BLACK_SCHOLES_TEXT, ...changes }).input!;
    expect(runBlackScholes(parse({ strike: "0" }), [100]).edge).toBe("strikeZero");
    expect(runBlackScholes(parse({ maturity: "0" }), [100]).edge).toBe("maturityZero");
    expect(runBlackScholes(parse({ volatility: "0" }), [100]).edge).toBe("volatilityZero");
    const expiry = runBlackScholes(parse({ spot: "105", maturity: "0" }), [100]);
    expect([expiry.price.call, expiry.price.put, expiry.parityHolds]).toEqual([5, 0, true]);
  });

  it("extreme inputs stay finite; parity holds relative to the size of the prices", () => {
    const run = runBlackScholes({ option: { spot: 1e12, strike: 1e12, rate: 0.5, dividendYield: 0, sigma: 1, maturity: 50 }, seed: 12345 }, [1000, 20000]);
    expect(finite([run.price.call, run.price.put, run.gap])).toBe(true);
    expect(run.parityHolds).toBe(true);
    expect(run.monteCarlo === null || finite(run.monteCarlo.flatMap((p) => [p.call, p.put, p.callError, p.putError]))).toBe(true);
  });
});
