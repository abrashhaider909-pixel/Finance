/**
 * QUANT-1D: the CIR (Cox-Ingersoll-Ross) short-rate model, dr = a(b - r)dt + sigma sqrt(r) dW,
 * in decimals a year (0.05 = 5%).
 *
 * - Simulation: full-truncation Euler on monthly steps. The state x may go below 0 between steps,
 *   but the drift and the volatility use x+ = max(x, 0), and the rate used anywhere is x+, so a
 *   simulated rate is never below 0.
 * - Zero-coupon price, closed form: gamma = sqrt(a^2 + 2 sigma^2),
 *   B = 2(e^(gamma tau) - 1) / ((gamma + a)(e^(gamma tau) - 1) + 2 gamma),
 *   A = [2 gamma e^((a + gamma) tau / 2) / (same denominator)]^(2ab / sigma^2), P = A e^(-B r).
 *   With sigma near 0 the rate path is certain, r(t) = b + (r - b)e^(-at), and P = exp(-integral).
 * - Feller condition 2ab >= sigma^2: when it holds the exact model never reaches 0. When it fails
 *   the model still runs; the rate can touch 0 (the page says so).
 */
import { createNormal, createRng } from "./random";

export type CirParams = { a: number; b: number; sigma: number };

/** Below this sigma the closed form loses precision, and the certain path is used instead. */
export const CIR_SIGMA_TINY = 1e-4;
/** One month, the simulation step (years). */
export const CIR_DT = 1 / 12;

/** (1 - e^(-a t)) / a, with its limit t when a is 0. */
function decayIntegral(a: number, t: number): number {
  return a > 1e-12 ? -Math.expm1(-a * t) / a : t * (1 - (a * t) / 2);
}

/** ln A(tau) and B(tau) of the CIR zero-coupon price. */
export function cirAB(params: CirParams, tau: number): { lnA: number; B: number } {
  const { a, b, sigma } = params;
  if (tau <= 0) return { lnA: 0, B: 0 };
  if (sigma < CIR_SIGMA_TINY) {
    const B = decayIntegral(a, tau);
    // P = exp(-b tau - (r - b) B) = exp(-b (tau - B) - B r).
    return { lnA: -b * (tau - B), B };
  }
  const gamma = Math.sqrt(a * a + 2 * sigma * sigma);
  const growth = Math.expm1(gamma * tau);
  const denominator = (gamma + a) * growth + 2 * gamma;
  const B = (2 * growth) / denominator;
  const lnA = ((2 * a * b) / (sigma * sigma)) * (Math.log(2 * gamma) + ((a + gamma) * tau) / 2 - Math.log(denominator));
  return { lnA, B };
}

/** P(t, t + tau) at the short rate r. */
export function cirZeroPrice(params: CirParams, r: number, tau: number): number {
  const { lnA, B } = cirAB(params, tau);
  return Math.exp(lnA - B * r);
}

/** Exact mean and variance of the rate after t years (the exact model, not the Euler steps). */
export function cirMoments(r0: number, params: CirParams, t: number): { mean: number; variance: number; sd: number } {
  const { a, b, sigma } = params;
  const decay = Math.exp(-a * t);
  const integral = decayIntegral(a, t);
  const mean = b + (r0 - b) * decay;
  // r0 s^2 (e^(-at) - e^(-2at)) / a + b s^2 (1 - e^(-at))^2 / 2a, written with (1 - e^(-at)) / a.
  const variance = r0 * sigma * sigma * decay * integral + (b * sigma * sigma * a * integral * integral) / 2;
  return { mean, variance, sd: Math.sqrt(Math.max(0, variance)) };
}

/** True when 2ab >= sigma^2. */
export function fellerHolds(params: CirParams): boolean {
  return 2 * params.a * params.b >= params.sigma * params.sigma;
}

/**
 * One full-truncation Euler step of length dt: x' = x + a(b - x+)dt + sigma sqrt(x+ dt) z.
 * Returns the new state; the rate is max(state, 0).
 */
export function cirEulerStep(params: CirParams, x: number, dt: number, z: number): number {
  const positive = x > 0 ? x : 0;
  return x + params.a * (params.b - positive) * dt + params.sigma * Math.sqrt(positive * dt) * z;
}

/**
 * A Monte Carlo zero-coupon price (a check for the tests): the mean over paths of
 * exp(-sum of rate x dt), with the trapezoid rule on monthly steps.
 */
export function cirMonteCarloZeroPrice(params: CirParams, r0: number, tau: number, paths: number, seed: number): number {
  const steps = Math.round(tau / CIR_DT);
  const dt = tau / steps;
  const normal = createNormal(createRng(seed));
  let total = 0;
  for (let path = 0; path < paths; path += 1) {
    let x = r0;
    let previous = Math.max(r0, 0);
    let integral = 0;
    for (let k = 0; k < steps; k += 1) {
      x = cirEulerStep(params, x, dt, normal());
      const rate = x > 0 ? x : 0;
      integral += ((previous + rate) / 2) * dt;
      previous = rate;
    }
    total += Math.exp(-integral);
  }
  return total / paths;
}
