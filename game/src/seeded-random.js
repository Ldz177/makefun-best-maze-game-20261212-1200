// seeded-random.js — deterministic randomness for Tideglass Atlas.
// Every chart is grown from one integer seed, so a seed always charts the
// same maze, the same seals and the same tide channels. That is what makes
// the ?shot= staging scenes reproducible frame for frame.

/** Hash any integer seed into a well-mixed 32-bit state. */
export function hashSeed(seed) {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * A mulberry32 generator: tiny, fast, and good enough for hedge mazes.
 * Returns a function yielding floats in [0, 1).
 */
export function makeRandom(seed) {
  let state = hashSeed(seed);
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [0, bound) from a generator made by makeRandom. */
export function randomInt(random, bound) {
  return Math.floor(random() * bound);
}

/** Pick one element of a non-empty array. */
export function randomPick(random, items) {
  return items[randomInt(random, items.length)];
}

/** Fisher–Yates shuffle in place, driven by the seeded generator. */
export function shuffleInPlace(random, items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = randomInt(random, i + 1);
    const held = items[i];
    items[i] = items[j];
    items[j] = held;
  }
  return items;
}

/** True with probability `chance` (0..1), from the seeded generator. */
export function randomChance(random, chance) {
  return random() < chance;
}

/** A fresh generator for one chart of one run: seed and chart mixed apart. */
export function chartRandom(runSeed, chartIndex) {
  return makeRandom((runSeed * 2654435761 + chartIndex * 40503 + 17) | 0);
}
