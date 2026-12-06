/**
 * QUANT-1E: the Black-Scholes reference pricing section of the Asset value tab: inputs, limits,
 * messages and one run (exact prices, the put-call parity check and the Monte Carlo convergence).
 * Shown on screen only: it is not saved or exported (the saved deal is the Asset value simulation).
 *
 * SCHOLAR REVIEW: see gbm.ts. Black-Scholes prices conventional options, which are not Islamic
 * instruments and which many scholars do not permit; a reference tool only.
 */
import { SEED_MAX } from "./random";
import { BS_MC_CHECKPOINTS, blackScholes, blackScholesMonteCarlo, parityGap, type BlackScholesInput, type BlackScholesPrice, type MonteCarloPoint } from "./gbm";

export const BS_MONEY_MAX = 1e12;
export const BS_RATE_MIN = -5;
export const BS_RATE_MAX = 50;
export const BS_DIVIDEND_MAX = 50;
export const BS_VOLATILITY_MAX = 100;
export const BS_MATURITY_MAX = 50;
/** Monte Carlo numbers above this are not shown (the exact prices still are). */
export const BS_SHOWN_MAX = 1e15;
/** Put-call parity is reported as holding when the gap is within this share of the spot (or 1e-9). */
export const BS_PARITY_TOLERANCE = 1e-9;

export const BS_MESSAGES = {
  spot: "Spot price must be a number above 0 and at most 1,000,000,000,000.",
  strike: "Strike price must be a number from 0 to 1,000,000,000,000.",
  rate: "Rate must be between -5% and 50% a year.",
  dividend: "Dividend yield must be between 0% and 50% a year.",
  volatility: "Volatility must be between 0% and 100% a year.",
  maturity: "Maturity must be from 0 to 50 years.",
  seed: "Seed must be a whole number from 0 to 4,294,967,295.",
  tooLarge: "These inputs give a price too large to show. Try smaller values.",
} as const;

export type BlackScholesText = {
  spot: string;
  strike: string;
  rate: string;
  dividend: string;
  volatility: string;
  maturity: string;
  seed: string;
};

export const DEFAULT_BLACK_SCHOLES_TEXT: BlackScholesText = {
  spot: "100",
  strike: "100",
  rate: "5",
  dividend: "0",
  volatility: "20",
  maturity: "1",
  seed: "12345",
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

export function blackScholesInputErrors(text: BlackScholesText): string[] {
  const M = BS_MESSAGES;
  const errors: string[] = [];
  const spot = readNumber(text.spot);
  if (!(spot !== null && spot > 0 && spot <= BS_MONEY_MAX)) errors.push(M.spot);
  if (!between(readNumber(text.strike), 0, BS_MONEY_MAX)) errors.push(M.strike);
  if (!between(readNumber(text.rate), BS_RATE_MIN, BS_RATE_MAX)) errors.push(M.rate);
  if (!between(readNumber(text.dividend), 0, BS_DIVIDEND_MAX)) errors.push(M.dividend);
  if (!between(readNumber(text.volatility), 0, BS_VOLATILITY_MAX)) errors.push(M.volatility);
  if (!between(readNumber(text.maturity), 0, BS_MATURITY_MAX)) errors.push(M.maturity);
  const seed = readNumber(text.seed);
  if (!(seed !== null && Number.isInteger(seed) && seed >= 0 && seed <= SEED_MAX)) errors.push(M.seed);
  return errors;
}

export type BlackScholesRunInput = { option: BlackScholesInput; seed: number };

/** The run's inputs in decimals (rates and volatility typed in %). */
export function parseBlackScholesText(text: BlackScholesText): { input: BlackScholesRunInput; errors: [] } | { input: null; errors: string[] } {
  const errors = blackScholesInputErrors(text);
  if (errors.length) return { input: null, errors };
  const n = (value: string) => Number(value.trim());
  return {
    input: {
      option: {
        spot: n(text.spot),
        strike: n(text.strike),
        rate: n(text.rate) / 100,
        dividendYield: n(text.dividend) / 100,
        sigma: n(text.volatility) / 100,
        maturity: n(text.maturity),
      },
      seed: n(text.seed),
    },
    errors: [],
  };
}

/** Which exact edge case applies (for a note on screen), or null for the ordinary formula. */
export type BlackScholesEdge = "strikeZero" | "maturityZero" | "volatilityZero" | null;

export function blackScholesEdge(option: BlackScholesInput): BlackScholesEdge {
  if (option.strike === 0) return "strikeZero";
  if (option.maturity === 0) return "maturityZero";
  if (option.sigma === 0) return "volatilityZero";
  return null;
}

export type BlackScholesResult = {
  price: BlackScholesPrice;
  gap: number;
  parityHolds: boolean;
  edge: BlackScholesEdge;
  /** Null when its numbers are too large to show. */
  monteCarlo: MonteCarloPoint[] | null;
};

/** One run: exact prices (always), parity, and the Monte Carlo points (seeded). */
export function runBlackScholes(input: BlackScholesRunInput, checkpoints: readonly number[] = BS_MC_CHECKPOINTS): BlackScholesResult {
  const price = blackScholes(input.option);
  if (![price.call, price.put].every((value) => Number.isFinite(value) && Math.abs(value) <= BS_SHOWN_MAX)) throw new Error(BS_MESSAGES.tooLarge);
  const gap = parityGap(price);
  const points = blackScholesMonteCarlo(input.option, input.seed, checkpoints);
  const shown = points.every((point) =>
    [point.call, point.put, point.callError, point.putError].every((value) => Number.isFinite(value) && Math.abs(value) <= BS_SHOWN_MAX),
  );
  return {
    price,
    gap,
    parityHolds: Math.abs(gap) <= BS_PARITY_TOLERANCE * Math.max(1, input.option.spot, input.option.strike),
    edge: blackScholesEdge(input.option),
    monteCarlo: shown ? points : null,
  };
}
