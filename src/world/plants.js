// Procedural trees, bushes, grass, logs and rocks.
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { fractalNoise, noise2D } from '../core/noise.js';
import { vec3 } from '../core/vec3.js';
import { buildDisc, buildLog, GRAY } from './simple-props.js';

/** One clump of leaves: q = 1 near (dense), q = 0 far (a few large cards). */
function addLeafClump(builder, random, c, rad, n, size, tint, all, q, sway = 1, flat = 0.72, cell = 0) {
  const N = q ? n : Math.max(2, Math.round(n * 0.36));
  const Z = q ? size : size * 1.42;

  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N;
    const a = i * 2.4 + random() * 1.2;
    const k = Math.sqrt(1 - y * y);
    const d = 0.35 + random() * 0.5;
    const n0 = vec3(Math.cos(a) * k, y * 0.8 + 0.15, Math.sin(a) * k);
    const p = vec3(c.x + n0.x * rad * d, c.y + n0.y * rad * d * flat, c.z + n0.z * rad * d);
    const out = p.clone().sub(all).normalize();
    const ao = clamp(0.42 + 0.34 * (out.y + 0.35) + 0.34 * (n0.y + 0.4), 0.3, 1.12);
    builder.card(
      cell,
      p,
      n0
        .clone()
        .multiplyScalar(0.7)
        .add(vec3((random() - 0.5) * 1.1, 0.55 + random() * 0.4, (random() - 0.5) * 1.1)),
      Z * (0.82 + random() * 0.4),
      Z * (0.82 + random() * 0.4),
      random() * 6.28,
      tint.map(v => v * ao),
      sway,
      vec3(lerp(c.x, all.x, 0.45), lerp(c.y, all.y, 0.45) - 0.6, lerp(c.z, all.z, 0.45))
    );
  }
}

function addLimb(builder, a, b, r0, r1, col, sd = 5) {
  const m = a.clone().lerp(b, 0.55);
  m.y += a.distanceTo(b) * 0.1;
  builder.tube([a, m, b], [r0, (r0 + r1) * 0.5, r1], sd, col, 0.35);
}

export const plantBuilders = {
  forest(builder, random, detailed) {
    const h = 10.5;
    const b = [0.66, 0.62, 0.55];
    builder.tube(
      [
        vec3(0, -0.5, 0),
        vec3(0, 0.5, 0),
        vec3(0.05, 1.6, 0),
        vec3(0.16, 5, 0.06),
        vec3(0.05, h - 1, 0.12),
        vec3(0, h + 3, 0),
      ],
      [0.95, 0.62, 0.44, 0.36, 0.29, 0.12],
      detailed ? 9 : 5,
      b,
      0.25,
      5,
      3
    );

    if (detailed) {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257 + 0.3;
        builder.tube(
          [
            vec3(Math.cos(a) * 1.15, -0.35, Math.sin(a) * 1.15),
            vec3(Math.cos(a) * 0.42, 0.75, Math.sin(a) * 0.42),
            vec3(Math.cos(a) * 0.22, 1.9, Math.sin(a) * 0.22),
          ],
          [0.16, 0.17, 0.08],
          4,
          b,
          0
        );
      }
    }

    const all = vec3(0, h + 1.4, 0);
    const P = [
      [0, h + 4, 0, 2.1],
      [2.7, h + 2.6, 0.6, 1.9],
      [-2.4, h + 2.9, 1.3, 1.9],
      [0.5, h + 2.4, -2.8, 1.9],
      [-1.2, h + 1.2, -2.2, 1.7],
      [1.5, h + 1.4, 2.6, 1.8],
      [-3.1, h + 0.8, -0.6, 1.6],
      [3.3, h + 0.6, -1.5, 1.6],
      [0.3, h + 0.2, 3.3, 1.4],
    ];

    P.forEach(([x, y, z, s], i) => {
      if (detailed && i) {
        addLimb(builder, vec3(0, h - 2.2 + i * 0.25, 0), vec3(x * 0.85, y - 0.5, z * 0.85), 0.14, 0.04, b, 4);
      }

      addLeafClump(
        builder,
        random,
        vec3(x, y, z),
        s,
        7,
        3,
        [0.98 + random() * 0.14, 1, 0.86 + random() * 0.1],
        all,
        detailed,
        1,
        0.72,
        i % 2 ? 10 : 0
      );
    });

    if (detailed) {
      for (let i = 0; i < 4; i++) {
        const a = random() * 6.28;
        const d = 1.6 + random();
        builder.tube(
          [
            vec3(Math.cos(a) * d, h + 1.5, Math.sin(a) * d),
            vec3(Math.cos(a) * d * 0.9, h - 3 - random() * 4, Math.sin(a) * d * 0.9),
          ],
          [0.025, 0.018],
          3,
          [0.4, 0.42, 0.25],
          1.6
        );
      }
    }
  },
  roundTree(builder, random, detailed) {
    const b = [0.72, 0.64, 0.54];
    builder.tube(
      [
        vec3(0, -0.4, 0),
        vec3(0.04, 0.35, 0),
        vec3(0.1, 1.2, 0.03),
        vec3(0.05, 2.4, 0.05),
        vec3(0.1, detailed ? 3.4 : 5.6, 0),
      ],
      [0.72, 0.44, 0.33, 0.29, detailed ? 0.2 : 0.1],
      detailed ? 8 : 5,
      b,
      0.1,
      5,
      2
    );
    const all = vec3(0, 4.4, 0);

    const P = [
      [0.1, 7.2, 0, 1.7],
      [1.7, 6.5, 0.9, 1.7],
      [-1.6, 6.6, 0.6, 1.7],
      [0.2, 6.4, -1.8, 1.7],
      [-0.4, 5.9, 2.2, 1.5],
      [2.9, 5.1, -0.3, 1.6],
      [-2.9, 5.2, -0.5, 1.6],
      [1.5, 4.9, -2.6, 1.5],
      [-1.7, 4.8, -2.4, 1.5],
      [1.9, 4.6, 2.5, 1.5],
      [-2.3, 4.5, 2.1, 1.5],
      [3.4, 3.8, 1.2, 1.2],
      [-3.4, 3.7, 0.9, 1.2],
      [0.2, 3.9, -3.2, 1.2],
    ];

    const L = detailed ? P : P.filter((_, i) => i !== 4 && i !== 8);
    for (const [x, y, z, s] of L) {
      if (detailed) {
        addLimb(
          builder,
          vec3(0.05, 2.2 + random() * 0.8, 0.05),
          vec3(x * 0.82, y - 0.35, z * 0.82),
          0.13,
          0.03,
          b,
          4
        );
      }

      addLeafClump(
        builder,
        random,
        vec3(x, y, z),
        s,
        6,
        2.3,
        [1.12 + random() * 0.2, 1.1, 0.82 + random() * 0.1],
        all,
        detailed,
        1,
        0.62,
        10
      );
    }
  },
  // Trunk covered in frond bases with ferns growing between them, and long arching fronds.
  oilPalm(builder, random, detailed) {
    const H = 4.7;
    const tr = [1.25, 1.1, 0.95];
    const prof = [
      [-0.4, 0.6],
      [0.35, 0.52],
      [1.6, 0.45],
      [3.2, 0.44],
      [H, 0.54],
    ];

    const rad = y => {
      for (let i = 1; i < prof.length; i++) {
        if (y <= prof[i][0]) {
          return lerp(prof[i - 1][1], prof[i][1], (y - prof[i - 1][0]) / (prof[i][0] - prof[i - 1][0]));
        }
      }

      return 0.54;
    };

    const n = detailed ? 10 : 6;
    let pr = null;

    prof.forEach(([y, R1], i) => {
      const id = [];
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * 6.2832;
        const N = vec3(Math.cos(a), 0, Math.sin(a));
        id.push(
          builder.vertex(
            vec3(N.x * R1 * 0.92, y, N.z * R1 * 0.92),
            N,
            ...builder.uv(8, k / n, clamp((y + 0.4) / (H + 0.4), 0, 1)),
            tr.map(c => c * (0.55 + 0.1 * i))
          )
        );
      }

      if (pr) {
        for (let k = 0; k < n; k++) {
          builder.quad(pr[k], id[k], id[k + 1], pr[k + 1]);
        }
      }

      pr = id;
    });

    if (detailed) {
      for (let row = 0; row < 11; row++) {
        for (let k = 0; k < 7; k++) {
          const a = ((k + (row & 1) * 0.5) / 7) * 6.2832 + (random() - 0.5) * 0.1;
          const y = 0.12 + row * 0.41;
          const R1 = rad(y);
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const tn = vec3(-sin, 0, cos);
          const out = 0.13 + random() * 0.07;
          const w = R1 * 0.48;
          const l = 0.8 + random() * 0.45;
          const P = (o, h, t) =>
            vec3(cos * (R1 * 0.9 + o), y + h, sin * (R1 * 0.9 + o)).addScaledVector(tn, t);
          const N = vec3(cos, 0.35, sin).normalize();
          const u0 = builder.uv(8, 0.15 + random() * 0.6, 0.2 + random() * 0.6);
          const A = builder.vertex(
            P(0, -0.06, -w),
            N.clone().addScaledVector(tn, -0.7).normalize(),
            u0[0],
            u0[1],
            tr.map(v => v * l * 0.55)
          );
          const B = builder.vertex(
            P(0, -0.06, w),
            N.clone().addScaledVector(tn, 0.7).normalize(),
            u0[0] + 0.03,
            u0[1],
            tr.map(v => v * l * 0.55)
          );
          const C = builder.vertex(
            P(out, 0.46, w * 0.34),
            vec3(cos, 0.8, sin).normalize(),
            u0[0] + 0.02,
            u0[1] + 0.05,
            tr.map(v => v * l * 1.25)
          );
          const D = builder.vertex(
            P(out, 0.46, -w * 0.34),
            vec3(cos, 0.8, sin).normalize(),
            u0[0] + 0.01,
            u0[1] + 0.05,
            tr.map(v => v * l * 1.25)
          );
          const E = builder.vertex(
            P(out * 0.72, 0.1, 0),
            N,
            u0[0] + 0.015,
            u0[1] + 0.02,
            tr.map(v => v * l)
          );
          builder.triangle(A, D, E);
          builder.triangle(A, E, B);
          builder.triangle(B, E, C);
          builder.triangle(D, C, E);
        }
      }
    }

    for (let i = 0; i < (detailed ? 10 : 4); i++) {
      const a = i * 2.4 + random();
      const y = 1.1 + (i / (detailed ? 10 : 4)) * 3.4;
      builder.strip(
        6,
        vec3(Math.cos(a) * 0.42, y, Math.sin(a) * 0.42),
        vec3(Math.cos(a), 0.75 + random() * 0.5, Math.sin(a)),
        0.62 + random() * 0.5,
        0.34,
        2.1,
        [1.2, 1.3, 0.8],
        0.4,
        detailed ? 3 : 2,
        0.2
      );
    }

    const m = detailed ? 23 : 13;
    for (let i = 0; i < m; i++) {
      const a = i * 2.4;
      const f = i / m;
      const e = f < 0.28 ? 2.4 : f < 0.62 ? 1.05 : f < 0.86 ? 0.42 : -0.35;
      const dead = f > 0.9;
      builder.strip(
        dead ? 9 : 1,
        vec3(Math.cos(a) * 0.26, H, Math.sin(a) * 0.26),
        vec3(Math.cos(a), e, Math.sin(a)),
        4.9 + random() * 1.1,
        detailed ? 2.1 : 2.5,
        (f < 0.28 ? 2 : 1.6) + random() * 0.4,
        dead ? [1.1, 1, 0.85] : [1.05 + random() * 0.16, 1.06, 0.82],
        0.8,
        detailed ? 5 : 2,
        0.34
      );
    }

    if (detailed) {
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + 0.4;
        builder.ball(
          Math.cos(a) * 0.5,
          H - 0.12,
          Math.sin(a) * 0.5,
          0.27,
          i % 2 ? [0.95, 0.26, 0.08] : [0.42, 0.1, 0.05],
          5,
          1.05,
          builder.uv(11, 0.3, 0.3)
        );
      }
    }
  },
  coconut(builder, random, detailed) {
    const t = vec3(1.5, 9.4, 0.3);
    builder.tube(
      [
        vec3(0, -0.4, 0),
        vec3(0.1, 0.4, 0),
        vec3(0.42, 2.6, 0.05),
        vec3(0.85, 5, 0.15),
        vec3(1.22, 7.3, 0.25),
        t,
      ],
      [0.42, 0.26, 0.19, 0.165, 0.15, 0.17],
      detailed ? 8 : 5,
      [0.78, 0.72, 0.64],
      0.3,
      5,
      3
    );
    const n = detailed ? 22 : 11;

    for (let i = 0; i < n; i++) {
      const a = i * 2.4;
      const f = i / n;
      const e = f < 0.3 ? 1.35 : f < 0.68 ? 0.6 : -0.05;
      builder.strip(
        1,
        t.clone(),
        vec3(Math.cos(a), e, Math.sin(a)),
        4.1 + random() * 1,
        detailed ? 1.45 : 1.95,
        1.8 + random() * 0.4,
        f > 0.84 ? [1.3, 0.95, 0.5] : [1.08, 1.06, 0.72],
        1.1,
        detailed ? 6 : 3,
        0.24
      );
    }

    if (detailed) {
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9;
        builder.ball(
          t.x + Math.cos(a) * 0.28,
          t.y - 0.24,
          t.z + Math.sin(a) * 0.28,
          0.14,
          i % 3 ? [0.42, 0.5, 0.2] : [0.5, 0.34, 0.14],
          6,
          1.18,
          builder.uv(5, 0.5, 0.5)
        );
      }
    }
  },
  banana(builder, random, detailed) {
    for (const [x, z, s] of [
      [0, 0, 1],
      [0.9, 0.4, 0.74],
      [-0.5, 0.8, 0.62],
    ]) {
      builder.tube(
        [vec3(x, -0.2, z), vec3(x, 1.3 * s, z), vec3(x, 2.2 * s, z)],
        [0.17 * s, 0.14 * s, 0.08 * s],
        detailed ? 6 : 4,
        [0.72, 0.74, 0.42],
        0.2
      );
      const n = detailed ? (s > 0.9 ? 9 : 6) : 4;

      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + x * 3;
        builder.strip(
          2,
          vec3(x, 2.1 * s, z),
          vec3(Math.cos(a), i < 3 ? 2 : 0.85, Math.sin(a)),
          (2.3 + random() * 0.7) * s,
          0.78 * s,
          1.8 + random() * 0.5,
          i < 2 ? [1.45, 1.4, 1] : i > n - 2 ? [1.3, 0.95, 0.55] : [1.12, 1.15, 0.95],
          0.8,
          detailed ? 5 : 2,
          0.3
        );
      }
    }
  },
  pine(builder, random, detailed) {
    builder.tube(
      [vec3(0, -0.4, 0), vec3(0, 0.6, 0), vec3(0.03, 4, 0), vec3(0.05, 8, 0), vec3(0, 12.6, 0)],
      [0.44, 0.3, 0.24, 0.16, 0.03],
      detailed ? 7 : 5,
      [0.62, 0.52, 0.45],
      0.25,
      5,
      3
    );
    const L = detailed ? 10 : 6;

    for (let l = 0; l < L; l++) {
      const f = l / L;
      const y = 3.1 + f * 9.2;
      const len = 3 * Math.pow(1 - f, 0.8) + 0.5;
      const m = detailed ? 6 : 4;

      for (let i = 0; i < m; i++) {
        const a = (i / m) * 6.283 + l * 0.7 + random() * 0.4;
        builder.strip(
          4,
          vec3(0, y + random() * 0.5, 0),
          vec3(Math.cos(a), 0.22 + random() * 0.2, Math.sin(a)),
          len * (0.8 + random() * 0.35),
          len * (detailed ? 0.62 : 0.95),
          0.5 + random() * 0.3,
          [0.86 + f * 0.3, 0.98 + f * 0.28, 0.86 + f * 0.2],
          0.5 * (0.4 + f),
          2,
          0.2
        );
      }
    }
  },
  bush(builder, random, detailed) {
    const all = vec3(0, 0.5, 0);
    for (const [x, y, z, s] of [
      [0, 1.15, 0, 0.85],
      [0.75, 0.7, 0.3, 0.7],
      [-0.6, 0.75, 0.5, 0.7],
      [0.1, 0.6, -0.75, 0.65],
    ]) {
      addLeafClump(
        builder,
        random,
        vec3(x, y, z),
        s,
        5,
        1.35,
        [1 + random() * 0.16, 1.03, 0.8 + random() * 0.12],
        all,
        detailed,
        0.5
      );
    }
  },
  fern(builder, random, detailed) {
    const n = detailed ? 11 : 6;
    for (let i = 0; i < n; i++) {
      const a = i * 2.4;
      builder.strip(
        6,
        vec3(0, 0, 0),
        vec3(Math.cos(a), 1.1 + random() * 1.1, Math.sin(a)),
        0.95 + random() * 0.6,
        detailed ? 0.44 : 0.6,
        1.9,
        [1.05, 1.1, 0.82],
        0.45,
        detailed ? 4 : 2,
        0.2
      );
    }
  },
  pandanus(builder, random, detailed) {
    const n = detailed ? 14 : 7;
    for (let i = 0; i < n; i++) {
      const a = i * 2.4;
      builder.strip(
        1,
        vec3(0, 0.1, 0),
        vec3(Math.cos(a), i < 5 ? 2.2 : 0.9, Math.sin(a)),
        1.4 + random() * 0.7,
        0.34,
        1.6,
        [1.05, 1.06, 0.86],
        0.3,
        3,
        0.3
      );
    }
  },
  tallGrass(builder, random, detailed) {
    grassy(builder, random, detailed ? 3 : 2, 1.75, 1.45, 0.8);
  },
  grass(builder, random) {
    grassy(builder, random, 2, 1.15, 0.62, 0.35);
  },
  tea(builder, random, detailed) {
    const nx = detailed ? 6 : 3;
    const nz = detailed ? 5 : 2;
    const id = [];
    const w = 1.72;
    const l = 2.15;

    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const u = (i / nx) * 2 - 1;
        const v = (j / nz) * 2 - 1;
        const e = Math.abs(u) > 0.99 || Math.abs(v) > 0.99;
        const h = e ? -0.12 : 0.84 + 0.16 * (random() - 0.4) * detailed - 0.12 * Math.pow(Math.abs(u), 3);
        const ex = e ? 0.98 : 1;
        const k = e ? 0.34 : 0.82 + random() * 0.3;
        id.push(
          builder.vertex(
            vec3(
              ((u * w) / 2) * ex + (e ? 0 : (random() - 0.5) * 0.1),
              h,
              ((v * l) / 2) * (Math.abs(v) > 0.99 ? 1.02 : 1)
            ),
            vec3(u * 0.75, 0.8, v * 0.5).normalize(),
            ...builder.uv(7, 0.02 + (i / nx) * 0.96, 0.02 + (j / nz) * 0.96),
            [1.12 * k, 1.22 * k, 0.8 * k],
            e ? 0 : 0.05
          )
        );
      }
    }

    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        builder.quad(id[a], id[a + nx + 1], id[a + nx + 2], id[a + 1]);
      }
    }

    if (detailed) {
      for (let i = 0; i < 7; i++) {
        builder.card(
          0,
          vec3((random() - 0.5) * w * 0.85, 0.86, (random() - 0.5) * l * 0.9),
          vec3((random() - 0.5) * 0.8, 1, (random() - 0.5) * 0.8),
          0.62,
          0.5,
          random() * 6,
          [1.15, 1.25, 0.85],
          0.12,
          vec3(0, -0.5, 0)
        );
      }
    }
  },
  rock(builder, random, detailed) {
    const geometry = new THREE.IcosahedronGeometry(1, detailed ? 3 : 1);
    const positions = geometry.attributes.position;
    const map = new Map();
    const nn = new Map();
    const F = [];

    for (let i = 0; i < positions.count; i += 3) {
      const K = [];
      const P = [0, 1, 2].map(k => {
        const v = vec3(positions.getX(i + k), positions.getY(i + k), positions.getZ(i + k));
        const key = v
          .toArray()
          .map(z => z.toFixed(2))
          .join();
        K.push(key);

        if (!map.has(key)) {
          const f = fractalNoise(v.x * 1.3 + 7, v.y * 1.3 + v.z * 1.7 + 3, 3);
          const c = noise2D(v.x * 5 + 2, v.z * 5 + v.y * 4);
          map.set(key, 0.52 + f * 0.8 + c * 0.12);
        }

        const s = map.get(key);
        return vec3(v.x * s * 1.15, v.y * s * 0.72 + 0.1, v.z * s);
      });

      const n = P[1].clone().sub(P[0]).cross(P[2].clone().sub(P[0]));
      K.forEach(k => (nn.get(k) || nn.set(k, vec3(0, 0, 0)).get(k)).add(n));
      F.push([P, K]);
    }

    for (const [P, K] of F) {
      builder.triangle(
        ...P.map((v, i) => {
          const n = nn.get(K[i]).clone().normalize();
          const c = 0.62 + 0.3 * n.y;
          return builder.vertex(v, n, ...builder.uv(5, 0.5 + v.x * 0.4, 0.5 + (v.z + v.y) * 0.3), [
            c,
            c * 0.97,
            c * 0.9,
          ]);
        })
      );
    }
  },
};

function grassy(builder, random, n, w, h, sway) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI + 0.4 + random() * 0.3;
    const d = vec3(Math.cos(a), 0, Math.sin(a));

    const id = [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ].map(([x, y]) => {
      const [u, v] = builder.uv(3, (x + 1) / 2, y);
      return builder.vertex(
        vec3((d.x * x * w) / 2, y * h - 0.04, (d.z * x * w) / 2),
        vec3(d.x * x * 0.25, 1, d.z * x * 0.25).normalize(),
        u,
        v,
        y ? [1.12, 1.1, 0.95] : [0.5, 0.5, 0.44],
        y ? sway : 0
      );
    });

    builder.quad(...id);
  }
}

const BARK = [0.75, 0.62, 0.5];
Object.assign(plantBuilders, {
  stump(builder, random, detailed) {
    const n = detailed ? 10 : 6;
    builder.tube(
      [vec3(0, -0.3, 0), vec3(0, 0.12, 0), vec3(0.02, 0.5, 0), vec3(0.03, 0.72, 0.02)],
      [0.72, 0.5, 0.42, 0.4],
      n,
      BARK,
      0
    );
    buildDisc(builder, vec3(0.03, 0.72, 0.02), 0.4, vec3(0.12, 1, 0.05), [1.9, 1.45, 0.95], n);

    if (detailed) {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.6;
        builder.tube(
          [
            vec3(Math.cos(a) * 0.95, -0.12, Math.sin(a) * 0.95),
            vec3(Math.cos(a) * 0.4, 0.22, Math.sin(a) * 0.4),
          ],
          [0.06, 0.15],
          4,
          BARK,
          0
        );
      }
    }
  },
  gravel(builder, random, detailed) {
    const n = detailed ? 7 : 2;
    for (let k = 0; k < n; k++) {
      const a = random() * 6.28;
      const d = k ? 0.12 + random() * 0.55 : 0;
      const R1 = k ? 0.035 + random() * 0.055 : 0.11;
      const cx = Math.cos(a) * d;
      const cz = Math.sin(a) * d;
      const tn = 0.55 + random() * 0.6;
      const cl = [tn, tn * 0.96, tn * 0.9];
      const P = [];
      const ph = random() * 6;

      for (let i = 0; i < 5; i++) {
        const t = i * 1.2566 + ph;
        const q2 = R1 * (0.75 + random() * 0.5);
        P.push(vec3(cx + Math.cos(t) * q2, -0.01, cz + Math.sin(t) * q2 * 0.8));
      }

      const T = P.map(p =>
        vec3(
          cx + (p.x - cx) * 0.55 + (random() - 0.5) * R1 * 0.2,
          R1 * (0.55 + random() * 0.35),
          cz + (p.z - cz) * 0.55
        )
      );
      const fc = (l, c) => {
        const N = l[1].clone().sub(l[0]).cross(l[2].clone().sub(l[0])).normalize();
        if (N.y < -0.1) {
          l.reverse();
          N.negate();
        }

        const id = l.map(v => builder.vertex(v, N, ...builder.uv(11, 0.5 + v.x * 0.4, 0.5 + v.z * 0.4), c));
        for (let i = 1; i < id.length - 1; i++) {
          builder.triangle(id[0], id[i], id[i + 1]);
        }
      };

      fc([...T].reverse(), cl);
      for (let i = 0; i < 5; i++) {
        const j = (i + 1) % 5;
        fc(
          [P[i], T[i], T[j], P[j]],
          cl.map(v => v * 0.78)
        );
      }
    }
  },
  twig(builder, random, detailed) {
    for (let i = 0; i < (detailed ? 7 : 3); i++) {
      const a = random() * 6.28;
      const l = 0.5 + random() * 0.9;
      const c = vec3((random() - 0.5) * 1.4, 0.05 + random() * 0.12, (random() - 0.5) * 1.4);
      const d = vec3(Math.cos(a) * l, random() * 0.35, Math.sin(a) * l);
      builder.tube(
        [c.clone().sub(d), c.clone().add(d)],
        [0.035 + random() * 0.04, 0.02],
        4,
        [0.7, 0.6, 0.48],
        0
      );
    }

    if (detailed) {
      for (let i = 0; i < 3; i++) {
        builder.card(
          0,
          vec3((random() - 0.5) * 1.3, 0.16, (random() - 0.5) * 1.3),
          vec3(random() - 0.5, 1, random() - 0.5),
          0.9,
          0.8,
          random() * 6,
          [1.15, 0.72, 0.42],
          0.05
        );
      }
    }
  },
  wood(builder, random, detailed) {
    const n = detailed ? 10 : 6;
    let y = 0.3;

    for (let row = 4, l = 0; row > 0; row--, l++) {
      for (let i = 0; i < row; i++) {
        const x = (i - (row - 1) / 2) * 0.68;
        const o = (random() - 0.5) * 0.5;
        const R1 = 0.3 + random() * 0.05;
        buildLog(
          builder,
          vec3(x, y, -3.6 + o),
          vec3(x, y, 3.6 + o * 0.7),
          R1,
          [0.8 + random() * 0.25, 0.66 + random() * 0.18, 0.52 + random() * 0.12],
          n
        );
      }

      y += 0.57;
    }

    for (const z of [-2.6, 2.6]) {
      for (const x of [-1.55, 1.55]) {
        builder.tube([vec3(x, -0.3, z), vec3(x * 0.97, 1.9, z)], [0.07, 0.06], 5, BARK, 0);
      }
    }
  },
  fallenLog(builder, random, detailed) {
    buildLog(builder, vec3(0, 0.38, -4), vec3(0.3, 0.5, 4), 0.36, BARK, detailed ? 9 : 6);
    for (let i = 0; i < (detailed ? 6 : 3); i++) {
      const z = 1 + i * 0.6;
      const a = i * 2.2;
      builder.tube(
        [vec3(0.2, 0.5, z), vec3(0.2 + Math.cos(a) * 1.4, 0.7 + Math.abs(Math.sin(a)) * 1.5, z + 0.9)],
        [0.1, 0.03],
        4,
        BARK,
        0.1
      );
      addLeafClump(
        builder,
        random,
        vec3(0.2 + Math.cos(a) * 1.5, 0.8 + Math.abs(Math.sin(a)) * 1.4, z + 1.1),
        0.8,
        4,
        1.5,
        [1.35, 0.85, 0.5],
        vec3(0.2, 0.5, 3),
        detailed,
        0.3
      );
    }
  },
  charred(builder, random, detailed) {
    const c = [0.16, 0.14, 0.13];
    builder.tube(
      [vec3(0, -0.4, 0), vec3(0.05, 1, 0), vec3(0.2, 3.8, 0.1), vec3(0.05, 6.6, 0.3)],
      [0.42, 0.26, 0.18, 0.05],
      detailed ? 7 : 5,
      c,
      0.05,
      5,
      2
    );

    for (let i = 0; i < (detailed ? 7 : 4); i++) {
      const a = i * 2.4;
      const y = 2.6 + i * 0.5;
      builder.tube(
        [
          vec3(0.12, y, 0.06),
          vec3(0.12 + Math.cos(a) * 0.8, y + 0.6, 0.06 + Math.sin(a) * 0.8),
          vec3(0.12 + Math.cos(a) * 1.5, y + 1.5, 0.06 + Math.sin(a) * 1.4),
        ],
        [0.09, 0.06, 0.015],
        4,
        c,
        0.15
      );
    }
  },
  palmFruit(builder, random, detailed) {
    for (let i = 0; i < (detailed ? 13 : 7); i++) {
      const l = i < 8 ? 0 : i < 12 ? 1 : 2;
      const a = i * 2.4;
      const d = l === 0 ? 0.62 : l === 1 ? 0.34 : 0;
      builder.ball(
        Math.cos(a) * d,
        0.2 + l * 0.3,
        Math.sin(a) * d,
        0.25,
        i % 3 ? [0.75, 0.24, 0.08] : [0.42, 0.12, 0.06],
        detailed ? 7 : 5,
        0.85,
        GRAY(builder)
      );
    }
  },
});
