// Seeded random numbers. A run keeps its seed, so anything generated from it (a procedural map,
// a wave's event roll) can be rebuilt from the seed alone, which a mid-run save needs.
// Combat randomness also comes from the run's generator, but frame timing still varies, so a
// replay isn't exact; only generation that runs before play starts is reproducible.

/** mulberry32: a small, fast generator returning floats in [0, 1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.seed = seed >>> 0;
  return rng;
}

/** A fresh 32-bit seed. */
export const newSeed = () => (Math.random() * 4294967296) >>> 0;

/** A separate stream for one purpose ("map", "waves"), so adding rolls elsewhere doesn't change it. */
export function subRng(seed, label) {
  let h = seed >>> 0;
  for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x9E3779B1) >>> 0;
  return makeRng(h);
}
