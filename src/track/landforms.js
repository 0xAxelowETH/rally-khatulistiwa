// Large-scale terrain for stages that bring their own landscape.
import { clamp, lerp, smoothstep } from '../core/math.js';
import { fractalNoise, noise2D } from '../core/noise.js';

export function poseBetween(T, s) {
  if (s <= T[0][0]) {
    return T[0][1];
  }

  for (let i = 1; i < T.length; i++) {
    if (s <= T[i][0]) {
      return lerp(T[i - 1][1], T[i][1], (s - T[i - 1][0]) / (T[i][0] - T[i - 1][0]));
    }
  }

  return T[T.length - 1][1];
}

/**
 * Free-standing rock wall (does not follow the road): the polyline is smoothed into one column per metre,
 * with the rock face on the left of the line.
 */
export function followRidge(t) {
  const P = t.p;
  const n = P.length;
  const C = (a, b, c, d, u) =>
    0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
  const T = [];

  for (let i = 0; i < n - 1; i++) {
    const g = k => P[clamp(k, 0, n - 1)];
    const m = Math.max(2, Math.round(Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])));

    for (let j = 0; j < m; j++) {
      T.push([0, 1].map(q => C(g(i - 1)[q], g(i)[q], g(i + 1)[q], g(i + 2)[q], j / m)));
    }
  }

  T.push(P[n - 1]);
  const L = T.length;

  const columns = T.map(([x, z], i) => {
    const a = T[Math.max(0, i - 2)];
    const b = T[Math.min(L - 1, i + 2)];
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = smoothstep(0, 18, i) * smoothstep(L - 1, L - 19, i);

    return {
      x,
      z,
      nx: -(b[1] - a[1]) / distance,
      nz: (b[0] - a[0]) / distance,
      y: t.y - 0.35,
      h: t.h * k * (0.8 + 0.28 * noise2D(i * 0.06, t.y) + 0.12 * noise2D(i * 0.31, t.y)) + 0.35,
      b: 0,
      hb: 0,
      t: 10.5,
      u: i,
    };
  });

  const X = columns.map(k => k.x);
  const Z = columns.map(k => k.z);

  return {
    columns,
    x0: Math.min(...X) - 46,
    x1: Math.max(...X) + 46,
    z0: Math.min(...Z) - 46,
    z1: Math.max(...Z) + 46,
  };
}

/** Zero, then rising 1:1, with a rounded knee of width w. */
function gentleSlope(v, w) {
  return w * Math.log(1 + Math.exp(clamp(v / w, -30, 30)));
}

/** Large-scale terrain for stages with their own landscape. Small hills are added on top by the track. */
export const LANDFORMS = {
  // Limestone mountainside: climbs towards -z with small ridges and gullies running downhill; another
  // slope rises across the valley. The large notch at x = -374 is the waterfall channel.
  jungle(x, z, s) {
    x = -x;
    z = -z;
    const v = z + 48 * (noise2D(x / 170 + s, 1.3) - 0.5);
    const c = (x - 374 - 16 * (noise2D(z / 46 + s, 7.7) - 0.5)) / 36;

    return (
      0.29 * gentleSlope(v - 14, 26) -
      0.12 * gentleSlope(v - 330, 40) +
      (fractalNoise(x / 150 + s, z / 560, 2) - 0.5) * 34 * smoothstep(10, 150, v) -
      23 * Math.exp(-c * c) * smoothstep(40, 170, z) * (1 - 0.92 * smoothstep(258, 276, z)) +
      0.4 * gentleSlope(-v - 105, 26)
    );
  },
  // Foothills: a plain in the south and hills in the north that wrap around the west side of the quarry.
  // The quarry floor is flat, with a low hill behind the old mine pond.
  quarry(x, z, s) {
    const e = z + 1.7 * Math.max(0, x - 62) + 34 * (noise2D(x / 120 + s, 4.1) - 0.5);
    const distance = Math.hypot(x + 10, z - 590);
    const b =
      62 * smoothstep(520, 850, e) + 0.1 * gentleSlope(e - 860, 40) - 0.16 * gentleSlope(e - 1010, 30);
    return (
      6 +
      b * smoothstep(58, 120, distance) +
      24 *
        smoothstep(-466, -520, x + 14 * (noise2D(z / 40, s) - 0.5)) *
        smoothstep(380, 470, z) *
        smoothstep(760, 650, z)
    );
  },
};
