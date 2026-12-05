/**
 * QUANT-1A: seeded random numbers, so every simulation can be repeated exactly and tested.
 *
 * - createRng(seed): mulberry32, a small 32-bit generator. Uniform numbers in [0, 1).
 * - createNormal(rng): standard normal numbers by Box-Muller (two normals per pair of uniforms).
 *
 * There is no global state: every run makes its own generator from its own seed, so two runs
 * (or two tests) never share a sequence. The same seed always gives the same sequence in the
 * same JavaScript engine. Different browsers may differ in the last digits, because Math.log,
 * Math.sin and Math.cos are not required to be bit-identical across engines.
 */

/** The largest seed (seeds are unsigned 32-bit integers). */
export const SEED_MAX = 4294967295;

/** mulberry32: returns a function giving uniform numbers in [0, 1). */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller: standard normal numbers from a uniform generator. Keeps the second of each pair. */
export function createNormal(rng: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    let u1 = rng();
    while (u1 === 0) u1 = rng(); // log(0) is -Infinity
    const u2 = rng();
    const radius = Math.sqrt(-2 * Math.log(u1));
    const angle = 2 * Math.PI * u2;
    spare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  };
}
