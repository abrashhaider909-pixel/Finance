/**
 * QUANT-1E: geometric Brownian motion (GBM) and the Black-Scholes formula, written by hand.
 *
 * GBM: dS = mu S dt + sigma S dW. Sampled exactly (no stepping error):
 *   S_T = S0 exp((mu - sigma^2 / 2) T + sigma sqrt(T) Z), Z standard normal.
 * Over several steps each step uses the same formula over its own dt; the product of the steps is
 * exactly that S_T (the sum of sqrt(dt) Z_k over the steps is sqrt(T) times a standard normal).
 * Exact facts used by the checks:
 *   E[S_T] = S0 e^(mu T); sd = S0 e^(mu T) sqrt(e^(sigma^2 T) - 1);
 *   quantile p: S0 exp((mu - sigma^2 / 2) T + sigma sqrt(T) z_p);
 *   E[S_T | S_T <= quantile p] = S0 e^(mu T) N(z_p - sigma sqrt(T)) / p.
 *
 * Black-Scholes (European options, continuous dividend yield q):
 *   d1 = [ln(S/K) + (r - q + sigma^2 / 2) T] / (sigma sqrt(T)), d2 = d1 - sigma sqrt(T)
 *   call = S e^(-qT) N(d1) - K e^(-rT) N(d2); put = K e^(-rT) N(-d2) - S e^(-qT) N(-d1).
 * Edge cases (exact limits, no division by 0): T = 0 gives the intrinsic values; sigma = 0 gives
 * max(S e^(-qT) - K e^(-rT), 0) for the call (and the mirror for the put); K = 0 gives a call of
 * S e^(-qT) and a put of 0. Put-call parity C - P = S e^(-qT) - K e^(-rT) holds in every case.
 *
 * SCHOLAR REVIEW: Black-Scholes prices conventional options, which are not Islamic instruments and
 * which many scholars do not permit. It is included only as a reference tool, to explain market
 * reference prices and the maths of risk, not as a product or a recommendation. Whether showing it
 * at all, and with which wording, is acceptable is for a scholar to confirm. (Kept out of the
 * app's text apart from the agreed note.)
 */
import { createNormal, createRng } from "./random";
import { normalCdf, normalInv } from "./normal";

/** One exact GBM step (or the whole horizon when t = T). sigma and mu are decimals a year. */
export function gbmTerminal(s0: number, mu: number, sigma: number, t: number, z: number): number {
  return s0 * Math.exp((mu - 0.5 * sigma * sigma) * t + sigma * Math.sqrt(t) * z);
}

export function gbmMean(s0: number, mu: number, t: number): number {
  return s0 * Math.exp(mu * t);
}

export function gbmSd(s0: number, mu: number, sigma: number, t: number): number {
  return gbmMean(s0, mu, t) * Math.sqrt(Math.expm1(sigma * sigma * t));
}

/** The exact quantile p (0 < p < 1) of S_T. */
export function gbmQuantile(s0: number, mu: number, sigma: number, t: number, p: number): number {
  return gbmTerminal(s0, mu, sigma, t, normalInv(p));
}

/** E[S_T | S_T <= its quantile p]: the mean of the lowest share p of outcomes. */
export function gbmLowerTailMean(s0: number, mu: number, sigma: number, t: number, p: number): number {
  const spread = sigma * Math.sqrt(t);
  if (spread === 0) return gbmMean(s0, mu, t);
  return (gbmMean(s0, mu, t) * normalCdf(normalInv(p) - spread)) / p;
}

/**
 * n draws of S_T with the one-step formula (seeded). With antithetic draws each Z is followed by
 * -Z, so the draws come in pairs.
 */
export function gbmSamples(s0: number, mu: number, sigma: number, t: number, n: number, seed: number, antithetic = false): Float64Array {
  const normal = createNormal(createRng(seed));
  const out = new Float64Array(n);
  let last = 0;
  for (let index = 0; index < n; index += 1) {
    const z = antithetic && index % 2 === 1 ? -last : normal();
    last = z;
    out[index] = gbmTerminal(s0, mu, sigma, t, z);
  }
  return out;
}

export type BlackScholesInput = {
  spot: number;
  strike: number;
  /** Decimals a year (0.05 = 5%). */
  rate: number;
  dividendYield: number;
  sigma: number;
  /** Years. */
  maturity: number;
};

export type BlackScholesPrice = {
  call: number;
  put: number;
  /** Null when the formula's d1 and d2 are not defined (T = 0, sigma = 0 or K = 0). */
  d1: number | null;
  d2: number | null;
  /** S e^(-qT) and K e^(-rT). */
  discountedSpot: number;
  discountedStrike: number;
};

export function blackScholes({ spot, strike, rate, dividendYield, sigma, maturity }: BlackScholesInput): BlackScholesPrice {
  const discountedSpot = spot * Math.exp(-dividendYield * maturity);
  const discountedStrike = strike * Math.exp(-rate * maturity);
  const spread = sigma * Math.sqrt(maturity);
  if (strike === 0) return { call: discountedSpot, put: 0, d1: null, d2: null, discountedSpot, discountedStrike };
  if (spread === 0) {
    // T = 0 (then both discounts are 1: the intrinsic values) or sigma = 0 (the certain forward).
    return {
      call: Math.max(discountedSpot - discountedStrike, 0),
      put: Math.max(discountedStrike - discountedSpot, 0),
      d1: null,
      d2: null,
      discountedSpot,
      discountedStrike,
    };
  }
  const d1 = (Math.log(spot / strike) + (rate - dividendYield + 0.5 * sigma * sigma) * maturity) / spread;
  const d2 = d1 - spread;
  return {
    call: discountedSpot * normalCdf(d1) - discountedStrike * normalCdf(d2),
    put: discountedStrike * normalCdf(-d2) - discountedSpot * normalCdf(-d1),
    d1,
    d2,
    discountedSpot,
    discountedStrike,
  };
}

/** Put-call parity gap: (C - P) - (S e^(-qT) - K e^(-rT)). 0 up to rounding. */
export function parityGap(price: BlackScholesPrice): number {
  return price.call - price.put - (price.discountedSpot - price.discountedStrike);
}

/** The sample sizes at which the Monte Carlo price is read (one stream of draws). */
export const BS_MC_CHECKPOINTS = [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000] as const;

export type MonteCarloPoint = {
  draws: number;
  call: number;
  put: number;
  /** Standard errors of the two estimates. */
  callError: number;
  putError: number;
};

/**
 * Monte Carlo prices from one seeded stream of draws, read at each checkpoint (each point uses the
 * first n draws): S_T = S exp((r - q - sigma^2 / 2) T + sigma sqrt(T) Z), payoffs discounted at r.
 */
export function blackScholesMonteCarlo(input: BlackScholesInput, seed: number, checkpoints: readonly number[] = BS_MC_CHECKPOINTS): MonteCarloPoint[] {
  const { spot, strike, rate, dividendYield, sigma, maturity } = input;
  const normal = createNormal(createRng(seed));
  const discount = Math.exp(-rate * maturity);
  const mu = rate - dividendYield;
  const sorted = [...checkpoints].sort((a, b) => a - b);
  const last = sorted[sorted.length - 1] ?? 0;
  const points: MonteCarloPoint[] = [];
  // Running means and sums of squared deviations (Welford), so equal payoffs give an error of exactly 0.
  let callMean = 0;
  let callSpread = 0;
  let putMean = 0;
  let putSpread = 0;
  let next = 0;
  for (let draw = 1; draw <= last; draw += 1) {
    const end = gbmTerminal(spot, mu, sigma, maturity, normal());
    const call = Math.max(end - strike, 0);
    const put = Math.max(strike - end, 0);
    const callStep = call - callMean;
    callMean += callStep / draw;
    callSpread += callStep * (call - callMean);
    const putStep = put - putMean;
    putMean += putStep / draw;
    putSpread += putStep * (put - putMean);
    if (draw === sorted[next]) {
      const error = (spread: number) => (draw < 2 ? 0 : discount * Math.sqrt(Math.max(0, spread / (draw - 1)) / draw));
      points.push({
        draws: draw,
        call: discount * callMean,
        put: discount * putMean,
        callError: error(callSpread),
        putError: error(putSpread),
      });
      next += 1;
    }
  }
  return points;
}
