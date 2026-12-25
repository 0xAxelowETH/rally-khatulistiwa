// Profiles of the procedural cars that are used while the modelled cars are still loading.
import { lerp, smoothstep } from '../../core/math.js';

/** Profile: [z, height] from back to front, in metres; y = 0 at the ground, +z = front. */
export const BODY_SHAPES = {
  rimba: {
    zf: 2.02,
    zr: -1.9,
    w: 0.835,
    sill: 0.235,
    belt: [
      [-1.9, 1.0],
      [-1.2, 0.985],
      [0.2, 0.925],
      [1.2, 0.86],
      [2.02, 0.74],
    ],
    cowl: 1.0,
    wt: 0.16,
    rt: -1.38,
    rb: -1.78,
    roof: 1.43,
    rw: 0.6,
    hood: [
      [1.0, 0.985],
      [1.5, 0.905],
      [1.85, 0.82],
      [2.02, 0.755],
    ],
    tail: [
      [-1.9, 1.02],
      [-1.78, 1.05],
    ],
    arch: 0.405,
    flare: 0.105,
    wing: 'rally',
    style: 'modern',
    scoop: 1,
    sweep: 0.23,
    clad: 1,
  },
  elang: {
    zf: 2.16,
    zr: -2.12,
    w: 0.84,
    sill: 0.235,
    belt: [
      [-2.12, 0.985],
      [-1.2, 0.955],
      [0.2, 0.905],
      [1.2, 0.85],
      [2.16, 0.72],
    ],
    cowl: 1.04,
    wt: 0.24,
    rt: -0.92,
    rb: -1.56,
    roof: 1.385,
    rw: 0.585,
    hood: [
      [1.04, 0.965],
      [1.6, 0.885],
      [1.98, 0.8],
      [2.16, 0.735],
    ],
    tail: [
      [-2.12, 1.0],
      [-1.56, 1.03],
    ],
    arch: 0.41,
    flare: 0.1,
    wing: 'rally',
    style: 'modern',
    scoop: 1,
    sweep: 0.25,
    sedan: 1,
    clad: 1,
  },
  badak: {
    zf: 1.96,
    zr: -1.92,
    w: 0.845,
    sill: 0.46,
    belt: [
      [-1.92, 1.15],
      [1.0, 1.12],
      [1.96, 1.07],
    ],
    cowl: 0.82,
    wt: 0.48,
    rt: -1.74,
    rb: -1.87,
    roof: 1.84,
    rw: 0.71,
    hood: [
      [0.82, 1.19],
      [1.5, 1.16],
      [1.96, 1.09],
    ],
    tail: [
      [-1.92, 1.17],
      [-1.87, 1.17],
    ],
    arch: 0.52,
    flare: 0.13,
    wing: 'rack',
    style: 'jeep',
    scoop: 0,
    sweep: 0.06,
    box: 1,
    clad: 1,
  },
  kancil: {
    zf: 1.86,
    zr: -1.88,
    w: 0.765,
    sill: 0.24,
    belt: [
      [-1.88, 0.85],
      [0, 0.875],
      [1.86, 0.77],
    ],
    cowl: 0.84,
    wt: 0.28,
    rt: -0.8,
    rb: -1.36,
    roof: 1.31,
    rw: 0.545,
    hood: [
      [0.84, 0.925],
      [1.4, 0.885],
      [1.7, 0.845],
      [1.86, 0.79],
    ],
    tail: [
      [-1.88, 0.87],
      [-1.36, 0.93],
    ],
    arch: 0.375,
    flare: 0.075,
    wing: 'tail',
    style: 'classic',
    scoop: 0,
    sweep: 0.09,
    sedan: 1,
  },
  ajag: {
    zf: 2.21,
    zr: -2.1,
    w: 0.84,
    sill: 0.235,
    belt: [
      [-2.1, 0.99],
      [-1.2, 0.965],
      [0.2, 0.92],
      [1.2, 0.85],
      [2.21, 0.68],
    ],
    cowl: 0.94,
    wt: 0.18,
    rt: -0.86,
    rb: -1.56,
    roof: 1.345,
    rw: 0.6,
    hood: [
      [0.94, 0.9],
      [1.5, 0.81],
      [1.95, 0.71],
      [2.21, 0.65],
    ],
    tail: [
      [-2.1, 1.0],
      [-1.56, 0.985],
    ],
    arch: 0.41,
    flare: 0.105,
    wing: 'rally',
    style: 'modern',
    scoop: 1,
    sweep: 0.25,
    sedan: 1,
    clad: 1,
  },
};
export const FALLBACK_PAINTS = [
  ['#b30c09', '#f3f1ec', '#0c0c0d'],
  ['#0f4fa8', '#f3f1ec', '#f0b400'],
  ['#f1efe9', '#c9130f', '#0c0c0d'],
  ['#0f5a3c', '#f3f1ec', '#d9a514'],
  ['#e59a08', '#111214', '#f3f1ec'],
  ['#15171a', '#d8431f', '#e9e6df'],
];

function cubicInterpolate(l, z) {
  const a = l[0][0] < l[l.length - 1][0] ? l : [...l].reverse();
  if (z <= a[0][0]) {
    return a[0][1];
  }

  for (let i = 1; i < a.length; i++) {
    if (z <= a[i][0]) {
      return lerp(a[i - 1][1], a[i][1], (z - a[i - 1][0]) / (a[i][0] - a[i - 1][0]));
    }
  }

  return a[a.length - 1][1];
}

export function interpolateProfile(l, z) {
  return (
    (cubicInterpolate(l, z) * 2 +
      cubicInterpolate(l, z - 0.09) +
      cubicInterpolate(l, z + 0.09) +
      cubicInterpolate(l, z - 0.18) * 0.5 +
      cubicInterpolate(l, z + 0.18) * 0.5) /
    5
  );
}

/** Front and rear surface (shared by the shell and the lamps so that they fit). */
export function bulge(b, y) {
  return b.style === 'modern'
    ? 0.055 * smoothstep(0.2, 0.34, y) * smoothstep(0.66, 0.5, y) -
        Math.max(0, y - 0.56) * 0.3 -
        0.03 * smoothstep(0.28, 0.2, y)
    : b.style === 'classic'
      ? -0.05 * smoothstep(0.5, 0.3, y)
      : -0.03 * smoothstep(0.6, 0.45, y);
}

export function frontZ(b, x, y) {
  return b.zf - b.sweep * Math.pow(Math.min(1.12, Math.abs(x) / b.w), 2.7) + bulge(b, y);
}

export function rearBulge(b, y) {
  return b.box
    ? 0
    : -0.05 * smoothstep(0.72, 0.55, y) * smoothstep(0.2, 0.32, y) + Math.max(0, y - 0.8) * 0.16;
}

export function rearZ(b, x, y) {
  return b.zr + (b.box ? 0.03 : 0.15) * Math.pow(Math.min(1.12, Math.abs(x) / b.w), 3) + rearBulge(b, y);
}
