/**
 * QUANT-1A: the Vasicek short-rate model, dr = a(b - r) dt + sigma dW.
 *
 * Rates here are decimals with continuous compounding (0.05 = 5%). The model allows rates
 * below zero.
 *
 * - Exact sampling: over a step dt,
 *     r(t + dt) = r(t) e^(-a dt) + b (1 - e^(-a dt)) + sigma sqrt((1 - e^(-2a dt)) / 2a) Z,
 *   so there is no time-step error at any step size.
 * - Zero-coupon price for a remaining time tau:
 *     B = (1 - e^(-a tau)) / a
 *     ln A = (b - sigma^2 / 2a^2)(B - tau) - sigma^2 B^2 / 4a
 *     P = A e^(-B r)
 *   When a tau is tiny the sigma terms cancel badly, so a series is used:
 *     sigma part of ln A = sigma^2 tau^3 (1/6 - x/8 + 7x^2/120 - x^3/48), x = a tau
 *   (a = 0 gives B = tau and ln A = sigma^2 tau^3 / 6).
 */

export type VasicekParams = {
  /** Mean reversion speed a (per year), 0 or more. */
  a: number;
  /** Long-run rate b (decimal, continuous). */
  b: number;
  /** Rate volatility sigma (decimal, absolute, per square-root year). */
  sigma: number;
};

// Below this a * tau the series is used (its error is about x^4, far under 1e-12).
const SERIES_LIMIT = 1e-3;

export function vasicekB(a: number, tau: number): number {
  return a === 0 ? tau : -Math.expm1(-a * tau) / a;
}

export function vasicekLnA(params: VasicekParams, tau: number): number {
  const { a, b, sigma } = params;
  const bigB = vasicekB(a, tau);
  const x = a * tau;
  const s2 = sigma * sigma;
  if (x < SERIES_LIMIT) {
    return b * (bigB - tau) + s2 * tau * tau * tau * (1 / 6 - x / 8 + (7 * x * x) / 120 - (x * x * x) / 48);
  }
  return (b - s2 / (2 * a * a)) * (bigB - tau) - (s2 * bigB * bigB) / (4 * a);
}

/** Price at time t of 1 paid at t + tau, when the short rate at t is r. */
export function vasicekZeroPrice(r: number, params: VasicekParams, tau: number): number {
  return Math.exp(vasicekLnA(params, tau) - vasicekB(params.a, tau) * r);
}

export type VasicekStep = {
  /** e^(-a dt): weight on the current rate. */
  decay: number;
  /** 1 - e^(-a dt): weight on the long-run rate b. */
  pull: number;
  /** Standard deviation of the step's random part. */
  sd: number;
};

export function vasicekStep(params: VasicekParams, dt: number): VasicekStep {
  const { a, sigma } = params;
  const pull = a === 0 ? 0 : -Math.expm1(-a * dt);
  const variance = a === 0 ? dt : -Math.expm1(-2 * a * dt) / (2 * a);
  return { decay: 1 - pull, pull, sd: sigma * Math.sqrt(variance) };
}

/** Exact mean and standard deviation of r(t), starting from r0 at time 0. */
export function vasicekMoments(r0: number, params: VasicekParams, t: number): { mean: number; sd: number } {
  const step = vasicekStep(params, t);
  return { mean: r0 * step.decay + params.b * step.pull, sd: step.sd };
}
