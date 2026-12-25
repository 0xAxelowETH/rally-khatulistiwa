// Small maths helpers without dependencies.

export const clamp = (x, min, max) => (x < min ? min : x > max ? max : x);

export const lerp = (a, b, t) => a + (b - a) * t;

/** Smooth step from 0 at `a` to 1 at `b`; `a` may be larger than `b`. */
export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Brings an angle into the range -PI to PI. */
export function wrapAngle(angle) {
  while (angle > Math.PI) {
    angle -= 2 * Math.PI;
  }
  while (angle < -Math.PI) {
    angle += 2 * Math.PI;
  }
  return angle;
}

/** Seeded random numbers from 0 to 1 (mulberry32), so every visit shows the same world. */
export function createRandom(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
