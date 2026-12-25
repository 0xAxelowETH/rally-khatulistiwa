// Body shell of the procedural cars.
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../core/math.js';
import { vec3 } from '../../core/vec3.js';
import { CARS } from '../../physics/cars.js';
import { BODY_SHAPES, bulge, frontZ, interpolateProfile, rearBulge, rearZ } from './body-shapes.js';
import { S } from './livery.js';

export function buildShell(id, wheelZ) {
  const b = BODY_SHAPES[id];
  const sp = CARS.find(q => q.id === id);
  const L = b.zf - b.zr;
  const set = new Set();
  const arch = b.arch;
  const cy = sp.r + 0.02;
  const W = b.w;
  const mid = (b.wt + b.rt) / 2 + 0.02;

  const add = z => {
    if (z >= b.zr - 0.001 && z <= b.zf + 0.001) {
      set.add(+z.toFixed(4));
    }
  };

  [
    b.zf,
    b.zf - 0.03,
    b.zf - 0.08,
    b.zf - 0.15,
    b.zf - 0.24,
    b.cowl,
    b.cowl + 0.012,
    b.cowl + 0.06,
    b.wt,
    b.wt - 0.012,
    b.wt + 0.02,
    b.wt + 0.135,
    b.wt - 0.06,
    b.rt,
    b.rt + 0.012,
    b.rt + 0.07,
    b.rb,
    b.rb - 0.012,
    b.zr + 0.14,
    b.zr + 0.07,
    b.zr + 0.03,
    b.zr,
    mid + 0.04,
    mid - 0.04,
  ].forEach(add);
  if (id === 'badak' || id === 'elang') {
    add(b.rt + 0.6);
    add(b.rt + 0.53);
  }

  for (const w of wheelZ) {
    for (let i = 0; i <= 18; i++) {
      add(w + arch * Math.cos((Math.PI * i) / 18));
    }

    for (const d of [0.03, 0.08, 0.14, 0.2, 0.27]) {
      add(w + arch + d);
      add(w - arch - d);
    }
  }

  for (let z = b.zr; z < b.zf; z += 0.14) {
    add(z);
  }

  const zs = [...set].sort((p, q) => p - q).filter((z, i, l) => !i || z - l[i - 1] > 0.007);
  const base = z => (z > b.cowl ? interpolateProfile(b.hood, z) : interpolateProfile(b.tail, z));
  const hc = interpolateProfile(b.hood, b.cowl);
  const hr = interpolateProfile(b.tail, b.rb);

  const side = (z, y, bl) => {
    const t = clamp((y - b.sill) / (bl - b.sill), 0, 1.02);
    let x = W * (0.945 + 0.055 * smoothstep(0, 0.5, t) - (b.box ? 0.012 : 0.05) * smoothstep(0.62, 1, t));
    x +=
      0.01 * Math.exp(-Math.pow((t - 0.74) / 0.06, 2)) -
      0.012 *
        Math.exp(-Math.pow((t - 0.32) / 0.16, 2)) *
        smoothstep(arch + 0.3, arch + 0.5, Math.min(...wheelZ.map(c => Math.abs(z - c))));

    wheelZ.forEach((c, i) => {
      const dz = z - c;
      const a = Math.abs(dz);
      const env =
        dz * (i ? -1 : 1) < 0
          ? smoothstep(arch + 0.13, arch + 0.03, a)
          : smoothstep(arch + 0.34, arch - 0.05, a);
      const distance = Math.hypot(dz, y - cy);
      x +=
        b.flare *
          env *
          (1 - 0.92 * smoothstep(b.box ? 0.86 : 0.7, 1.0, t)) *
          (1 - 0.25 * smoothstep(0.35, 0, t)) +
        0.012 * Math.exp(-Math.pow((distance - arch - 0.012) / 0.022, 2));
    });

    return x * (1 - 0.05 * smoothstep(b.zr + 0.5, b.zr, z));
  };

  const TT = [0, 0.05, 0.14, 0.27, 0.42, 0.56, 0.68, 0.76, 0.86, 0.94, 1];

  const prof = z => {
    const bl = interpolateProfile(b.belt, z);
    let bot = b.sill + 0.05 * smoothstep(b.zr + 0.45, b.zr, z);

    for (const c of wheelZ) {
      const d = Math.abs(z - c);
      if (d < arch) {
        bot = Math.max(bot, cy + Math.sqrt(arch * arch - d * d));
      }
    }

    const o = [
      [0, bot + 0.02],
      [W * 0.8, bot],
    ];
    for (const t of TT) {
      const y = lerp(bot, bl, t);
      o.push([side(z, y, bl) - (t === 1 ? 0.006 : 0), y]);
    }

    const x1 = o[o.length - 1][0];
    const xb = x1 - (b.box ? 0.025 : 0.045);
    o.push([x1 - 0.016, bl + 0.011]);
    let f = 0;

    if (z <= b.cowl && z >= b.rb) {
      f = z > b.wt ? (b.cowl - z) / (b.cowl - b.wt) : z < b.rt ? (z - b.rb) / (b.rt - b.rb) : 1;
    }

    const inG = z <= b.cowl && z >= b.rb;
    const roof = b.roof - (b.box ? 0.008 : 0.028) * Math.pow((z - mid + 0.15) / 1, 2);

    if (inG) {
      const g0 = z > b.wt ? hc : hr;
      const ff = z > b.wt ? f + 0.1 * f * (1 - f) : f + 0.16 * f * (1 - f);
      const h = lerp(g0, roof, ff);
      const rx = lerp(xb * 0.9, b.rw + (b.box ? 0 : 0.02) * smoothstep(b.rt, b.wt, z), ff);
      const ry = h - lerp(0.008, b.box ? 0.03 : 0.045, f);
      const cr = lerp(0.022, b.box ? 0.018 : 0.034, f);
      o.push(
        [xb, bl + 0.016],
        [lerp(xb, rx, 0.5) + 0.018 * f, lerp(bl + 0.016, ry, 0.5)],
        [rx, ry],
        [rx - 0.022, ry + (h - ry) * 0.72],
        [rx * 0.82, h + cr * 0.33],
        [rx * 0.45, h + cr * 0.8],
        [0, h + cr]
      );
    } else {
      const h = base(z);
      const sc = b.style === 'modern' && z > b.cowl ? 0.016 : 0;
      const cr = b.box ? 0.012 : 0.026;

      for (const k of [1, 0.93, 0.86, 0.79, 0.6, 0.32, 0]) {
        const e = Math.pow(k, 3);
        o.push([xb * k, lerp(h + cr * (1 - k * k) + sc * smoothstep(0.66, 0.52, k), bl + 0.014, e)]);
      }
    }

    return o;
  };

  // NB = row of the window line.
  const P = zs.map(prof);
  const K = P[0].length;
  const NB = 2 + TT.length;

  const definition = (x, y, z, k) => {
    const ax = Math.min(1.12, Math.abs(x) / W);
    const fz = smoothstep(wheelZ[0] + arch + 0.01, b.zf, z);
    const rz = smoothstep(wheelZ[1] - arch - 0.01, b.zr, z);
    let o =
      z -
      fz * b.sweep * Math.pow(ax, 2.7) +
      rz * (b.box ? 0.03 : 0.15) * Math.pow(ax, 3) +
      bulge(b, y) * smoothstep(b.zf - 0.16, b.zf, z) +
      rearBulge(b, y) * smoothstep(b.zr + 0.13, b.zr, z);

    if (k > NB) {
      const q = 1 - Math.pow(x / (W * 0.9), 2);
      o +=
        (b.box ? 0.025 : 0.085) *
          q *
          smoothstep(b.wt - 0.3, b.wt + 0.1, z) *
          smoothstep(b.cowl + 0.4, b.cowl, z) -
        0.05 * q * smoothstep(b.rt + 0.3, b.rt, z) * smoothstep(b.rb - 0.2, b.rb, z) * (b.box ? 0.4 : 1);
    }

    return vec3(x, y, o);
  };

  const tri = { paint: [], glass: [], black: [] };
  const uvS = (s, y, z) => [(b.zf - z) / L, 1 - ((s > 0 ? 0 : 512) + 505 - ((y - 0.15) / 1.75) * 500) / S];
  const uvT = (x, z) => [(b.zf - z) / L, 1 - (1024 + 256 + (x / 1.9) * 512) / S];
  const uvE = (x, y, back) => [
    ((back ? 1024 : 0) + clamp(512 + ((back ? -x : x) / 2) * 1024, 4, 1020)) / S,
    1 - (1536 + clamp(500 - ((y - 0.15) / 1.15) * 488, 4, 508)) / S,
  ];

  const face = (m, l) => {
    for (const t of [
      [0, 1, 2],
      [0, 2, 3],
    ]) {
      const q = t.map(i => l[i]);
      if (q[1][0].clone().sub(q[0][0]).cross(q[2][0].clone().sub(q[0][0])).lengthSq() < 1e-11) {
        continue;
      }

      tri[m].push(...q);
    }
  };

  for (const s of [1, -1]) {
    for (let i = 0; i < zs.length - 1; i++) {
      for (let k = 0; k < K - 1; k++) {
        const z0 = zs[i];
        const z1 = zs[i + 1];
        const zm = (z0 + z1) / 2;
        const gh = zm < b.cowl && zm > b.rb;
        const top = k > NB + 2 || (!gh && k >= NB);
        let m = 'paint';
        const tp = top;

        if (k < 2) {
          m = 'black';
        }
        if (gh && k === NB) {
          m = 'black';
        }

        if (gh && (k === NB + 1 || k === NB + 2)) {
          const isPillar =
            (Math.abs(zm - mid) < 0.041 && !b.sedan) ||
            ((b.sedan || b.box) && zm < b.rt + 0.6 && zm > b.rt + 0.53);
          m =
            zm > b.wt
              ? 'glass'
              : zm < b.rt
                ? b.box || b.sedan
                  ? 'paint'
                  : 'black'
                : isPillar
                  ? 'black'
                  : 'glass';
        }

        if (gh && k === NB + 3) {
          m = zm < b.wt && zm > b.rt ? 'paint' : 'glass';
        }
        if (gh && k > NB + 3 && (zm > b.wt + 0.135 || zm < b.rt)) {
          m = 'glass';
        }

        if (gh && k > NB + 2 && zm > b.wt && zm < b.wt + 0.135) {
          m = 'paint';
        }

        const q = (ii, kk) => {
          const [x, y] = P[ii][kk];
          return [definition(x * s, y, zs[ii], kk), tp ? uvT(x * s, zs[ii]) : uvS(s, y, zs[ii])];
        };

        const l = [q(i, k), q(i, k + 1), q(i + 1, k + 1), q(i + 1, k)];
        face(m, s > 0 ? l : [l[0], l[3], l[2], l[1]]);
      }
    }
  }

  // Front and rear: a fine grid that follows the curvature.
  for (const [i, f] of [
    [0, -1],
    [zs.length - 1, 1],
  ]) {
    for (const s of [1, -1]) {
      for (let k = 1; k < K - 2; k++) {
        for (let j = 0; j < 8; j++) {
          const q = (kk, jj) => {
            const [x, y] = P[i][kk];
            const X = x * s * (1 - jj / 8);
            return [vec3(X, y, f > 0 ? frontZ(b, X, y) : rearZ(b, X, y)), uvE(X, y, f < 0)];
          };

          const l = [q(k, j), q(k, j + 1), q(k + 1, j + 1), q(k + 1, j)];
          face('paint', s * f > 0 ? [l[0], l[3], l[2], l[1]] : l);
        }
      }
    }
  }

  const out = {};
  for (const m in tri) {
    const t = tri[m];
    const p = [];
    const uv = [];
    const fn = [];
    const acc = new Map();
    const key = v => Math.round(v.x * 700) + '_' + Math.round(v.y * 700) + '_' + Math.round(v.z * 700);

    for (let i = 0; i < t.length; i += 3) {
      const n = t[i + 1][0]
        .clone()
        .sub(t[i][0])
        .cross(t[i + 2][0].clone().sub(t[i][0]));
      const nn = n.clone().normalize();
      fn.push(nn);

      for (let j = 0; j < 3; j++) {
        const kk = key(t[i + j][0]);
        (acc.get(kk) || acc.set(kk, []).get(kk)).push([n, nn]);
      }
    }

    const nor = [];
    t.forEach(([v, q], i) => {
      const f = fn[(i / 3) | 0];
      const s = vec3(0, 0, 0);

      for (const [n, nn] of acc.get(key(v))) {
        if (nn.dot(f) > 0.72) {
          s.add(n);
        }
      }

      s.normalize();
      p.push(v.x, v.y, v.z);
      nor.push(s.x, s.y, s.z);
      uv.push(...q);
    });

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out[m] = geometry;
  }

  return out;
}
