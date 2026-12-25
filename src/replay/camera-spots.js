// Finds good places for roadside cameras.
import { clamp, lerp } from '../core/math.js';
import { SAMPLE_STEP } from '../track/constants.js';

// Objects that can block the view: [radius, height] at scale 1 (tall trees only count their trunk).
const OBSTACLE_SIZES = {
  person: [0.45, 2],
  flag: [1.2, 5],
  tallGrass: [1, 1.6],
  bush: [1.45, 2.1],
  fern: [1.1, 0.65],
  pandanus: [1.4, 1.65],
  taro: [1, 1.1],
  banana: [1.6, 4.9],
  tea: [1.1, 1.2],
  rock: [0.85, 0.95],
  wood: [2.4, 2.3],
  fallenLog: [3, 3.3],
  stump: [1, 1],
  twig: [1.3, 0.6],
  grass: [0.55, 0.7],
  palmFruit: [0.9, 1.1],
  span: [1.2, 1.15],
  tent: [1.9, 3.2],
  planks: [0.6, 1.6],
  clock: [0.6, 2],
  tyres: [0.6, 0.7],
  arrow: [0.9, 1.65],
  truck: [4, 3.8],
  excavator: [4.5, 5],
  digger: [4.5, 5],
  boat: [2.2, 0.8],
  house: [5, 6],
  coop: [17, 6],
  oilPalm: [0.9, 9],
  coconut: [0.5, 12],
  forest: [0.8, 16],
  roundTree: [0.8, 8],
  pine: [1.3, 14],
  charred: [0.7, 13],
  bamboo: [2, 9],
};

function obstacleSize(t) {
  return OBSTACLE_SIZES[t] || OBSTACLE_SIZES[t.replace(/\d+$/, '')] || null;
}

export function getCameraSpots(T) {
  if (T.cameraSpots) {
    return T.cameraSpots;
  }

  const halfWidth = T.halfWidth;
  const L = [];
  const cells = new Map();
  const key = (x, z) => (Math.floor(x / 8) + 5000) * 10000 + Math.floor(z / 8) + 5000;

  for (const it of T.items || []) {
    if (obstacleSize(it.t)) {
      const k = key(it.x, it.z);
      (cells.get(k) || cells.set(k, []).get(k)).push(it);
    }
  }

  const blockedAmount = (c, s0, s1) => {
    let n = 0;
    for (let j = 0; j < 7; j++) {
      const point = T.pointAt(lerp(s0, s1, j / 6), 0);
      const y = T.h[clamp(Math.round(lerp(s0, s1, j / 6) / SAMPLE_STEP), 0, T.n - 1)] + 0.8;

      for (let u = 0.04; u < 0.96; u += 0.07) {
        const x = lerp(c.x, point.x, u);
        const z = lerp(c.z, point.z, u);
        const h = lerp(c.y, y, u);

        if (T.grid(x, z) > h - 0.12) {
          n += 3;
        }

        const a = cells.get(key(x, z));
        if (a) {
          for (const it of a) {
            const distance = Math.hypot(it.x - x, it.z - z);
            const q = obstacleSize(it.t);

            if (distance < q[0] * it.scale && h < it.y + q[1] * it.scale) {
              n += (j === 3 ? 2 : 1) * (u < 0.3 ? 1.6 : 1);
            }
            if (u < 0.12 && distance < q[0] * it.scale + 0.35 && c.y < it.y + q[1] * it.scale + 0.15) {
              n += 3;
            }
          }
        }
      }
    }

    for (const k of T.cliffs || []) {
      if (k.side * c.d > 0 && c.s > k.s0 - 6 && c.s < k.s1 + 6) {
        n += 30;
      }
    }

    return n;
  };

  T.obstacles = blockedAmount;
  const propose = (s, sg, dd, h, s0, s1, kind) => {
    if (s < 6 || s > T.length - 6) {
      return;
    }

    let B = null;
    for (const a of [sg, -sg]) {
      for (const d of dd) {
        for (const hh of [h, h + 0.7]) {
          for (const o of [0, 5, -5]) {
            const point = T.pointAt(s + o, a * (halfWidth + d));
            const nearest = T.near(point.x, point.z, halfWidth + 1.4);

            if (nearest) {
              continue;
            }

            let y = T.grid(point.x, point.z) + hh;
            for (const river of T.rivers) {
              if (Math.hypot(point.x - river.x, point.z - river.z) < 60) {
                y = Math.max(y, river.water + 0.7);
              }
            }

            if (T.flood && s > T.flood.s0 - 40 && s < T.flood.s1 + 40) {
              y = Math.max(y, T.flood.y + 0.8);
            }
            if (T.def.sea && y < 1.6) {
              continue;
            }

            const c = { x: point.x, y, z: point.z, s: s + o, d: a * (halfWidth + d), s0, s1, kind };

            const k =
              blockedAmount(c, s0, s1) + (a !== sg ? 1.5 : 0) + (hh !== h ? 0.5 : 0) + Math.abs(o) * 0.1;
            if (!B || k < B.k) {
              B = { ...c, k };
            }
          }
        }
      }
    }

    if (B && B.k < 14) {
      L.push(B);
    }
  };

  for (const note of T.notes) {
    if (note.dir) {
      const o = note.dir === 'left' ? 1 : -1;
      const m = lerp(note.s, note.e, 0.72);
      propose(
        m,
        o,
        [1.9, 2.7, 4.2, 6],
        1.1,
        Math.max(note.s - 26, m - 62),
        Math.min(note.e + 12, m + 26),
        'corner'
      );
    } else if (note.ex === 'jump') {
      propose(note.s + 36, 1, [2.2, 3.6], 0.55, note.s - 24, note.s + 58, 'jump');
    } else if (note.ex === 'water') {
      propose(note.e + 7, -1, [2.4, 4], 0.8, note.s - 26, note.e + 22, 'water');
    } else if (note.ex === 'flood') {
      for (const q of [0.22, 0.72]) {
        const s = lerp(note.s, note.e, q);
        propose(s, q < 0.5 ? 1 : -1, [2.2, 4], 0.7, s - 48, s + 26, 'flood');
      }
    } else if (note.ex === 'bridge') {
      propose((note.s + note.e) / 2 + 15, 1, [3.2, 6, 9], 1, note.s - 30, note.e + 26, 'bridge');
    }
  }

  propose(T.startS + 26, -1, [1.9, 3.7, 5.2], 1.2, T.startS - 6, T.startS + 52, 'start');
  propose(T.finishS + 20, 1, [1.9, 3.7, 5.2], 1.2, T.finishS - 52, T.finishS + 40, 'finish');
  L.sort((a, b) => a.s - b.s);
  const O = [];

  for (const c of L) {
    const p = O[O.length - 1];
    if (p && c.s0 < p.s1 - 12) {
      if ((/jump|water|flood|finish|start|bridge/.test(c.kind) && p.kind === 'corner') || c.k + 3 < p.k) {
        if (c.s - p.s < 34) {
          O.pop();
        } else {
          p.s1 = c.s0;
        }
      } else if (c.s - p.s < 30) {
        continue;
      } else {
        c.s0 = p.s1;
      }
    }

    O.push(c);
  }

  let ls = T.startS;
  const X = O.slice();

  for (const c of [...O, { s0: T.finishS - 60 }]) {
    while (c.s0 - ls > 150) {
      const m = ls + 92;
      L.length = 0;
      propose(m, ((m * 7) | 0) % 2 ? 1 : -1, [2, 3.6, 6, 8.5], 1.3, m - 55, m + 40, 'straight');

      if (L[0]) {
        X.push(L[0]);
      }

      ls = m + 42;
    }

    if (c.s1) {
      ls = Math.max(ls, c.s1);
    }
  }

  return (T.cameraSpots = X.sort((a, b) => a.s0 - b.s0));
}
