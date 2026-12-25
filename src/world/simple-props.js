// Procedural houses, flags, signs and other props.
import { lerp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { buildPerson, personLowDetail, SKINS } from './people.js';

const WALL = [
  [0.35, 0.62, 0.62],
  [0.86, 0.72, 0.38],
  [0.56, 0.42, 0.3],
  [0.42, 0.55, 0.36],
  [0.8, 0.52, 0.44],
  [0.62, 0.56, 0.5],
];
const ROOF = [
  [0.62, 0.3, 0.22],
  [0.55, 0.56, 0.56],
  [0.48, 0.33, 0.26],
  [0.4, 0.46, 0.5],
  [0.6, 0.38, 0.26],
  [0.66, 0.62, 0.58],
];

export function buildHouse(v) {
  return (builder, rr, hiq) => {
    builder.highDetail = hiq;
    const w = WALL[v];
    const rf = ROOF[v];
    const tr = [0.93, 0.92, 0.86];
    const wd = [0.42, 0.32, 0.24];
    const floor = 1.25;

    for (const x of [-2.7, -0.9, 0.9, 2.7]) {
      for (const z of [-1.8, 0, 1.8, 3]) {
        builder.box(x, floor / 2 - 0.5, z, 0.16, floor + 1, 0.16, wd, [0, 0]);
      }
    }

    builder.box(0, floor, 0.5, 6.2, 0.14, 5.2, wd, [0, 0]);
    builder.box(0, floor + 1.25, -0.3, 5.6, 2.4, 3.5, w, [0, 0]);

    for (const x of [-2.8, 2.8]) {
      for (const z of [-2.05, 1.45]) {
        builder.box(x, floor + 1.25, z, 0.12, 2.42, 0.12, tr, [3, 0]);
      }
    }

    builder.box(0.1, floor + 1.05, 1.47, 0.95, 1.95, 0.08, [0.36, 0.24, 0.16], [0, 0]);
    builder.box(0.1, floor + 1.05, 1.45, 1.13, 2.1, 0.06, tr, [3, 0]);

    for (const x of [-1.75, 1.85]) {
      builder.box(x, floor + 1.35, 1.46, 1.12, 1.12, 0.07, tr, [3, 0]);
      builder.box(x, floor + 1.35, 1.49, 0.94, 0.94, 0.06, [0.1, 0.13, 0.15], [3, 0]);
      builder.box(x, floor + 1.35, 1.53, 0.06, 0.94, 0.04, tr, [3, 0]);
      builder.box(
        x - 0.78,
        floor + 1.35,
        1.5,
        0.36,
        1.05,
        0.06,
        w.map(c => c * 0.6),
        [0, 0]
      );
      builder.box(
        x + 0.78,
        floor + 1.35,
        1.5,
        0.36,
        1.05,
        0.06,
        w.map(c => c * 0.6),
        [0, 0]
      );
    }

    for (const s of [-1, 1]) {
      builder.box(s * 2.81, floor + 1.4, -0.4, 0.06, 0.9, 1.1, tr, [3, 0]);
      builder.box(s * 2.84, floor + 1.4, -0.4, 0.05, 0.74, 0.92, [0.1, 0.13, 0.15], [3, 0]);
    }

    for (const x of [-3, -1.2, 1.2, 3]) {
      builder.box(x, floor + 1.1, 3, 0.1, 2.2, 0.1, tr, [3, 0]);
    }

    for (const x of [-2.1, 2.1]) {
      builder.box(x, floor + 0.8, 3, 1.8, 0.07, 0.07, tr, [3, 0]);
      for (let k = -3; k < 4; k++) {
        builder.box(x + k * 0.26, floor + 0.42, 3, 0.05, 0.75, 0.05, tr, [3, 0]);
      }
    }

    for (let k = 0; k < 5; k++) {
      builder.box(0, floor - 0.15 - k * 0.26, 3.3 + k * 0.27, 1.5, 0.08, 0.3, wd, [0, 0]);
    }

    // Corrugated gable roof.
    const A = (x, y, z) => vec3(x, y, z);
    const e = 3.45;
    const h0 = floor + 2.35;
    const h1 = floor + 4.05;

    for (const s of [1, -1]) {
      const q = [A(-e, h0, s > 0 ? 2 : -2.6), A(e, h0, s > 0 ? 2 : -2.6), A(e, h1, -0.3), A(-e, h1, -0.3)];
      if (s < 0) {
        q.reverse();
      }

      builder.poly(q, rf, 1, [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]);
      builder.poly(
        [...q].reverse(),
        rf.map(c => c * 0.35),
        1,
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]
      );
    }

    const q = [A(-e, h0 - 0.42, 3.5), A(e, h0 - 0.42, 3.5), A(e, h0 + 0.12, 1.6), A(-e, h0 + 0.12, 1.6)];
    builder.poly(
      q,
      rf.map(c => c * 0.92),
      1,
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]
    );
    builder.poly(
      [...q].reverse(),
      rf.map(c => c * 0.35),
      1,
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]
    );

    for (const s of [-1, 1]) {
      const t = [A(s * 2.8, h0 - 0.1, 1.5), A(s * 2.8, h0 - 0.1, -2.1), A(s * 2.8, h1 - 0.1, -0.3)];
      if (s < 0) {
        t.reverse();
      }

      builder.poly(
        t,
        w.map(c => c * 0.82),
        0,
        [
          [0, 0],
          [1, 0],
          [0.5, 1],
        ]
      );
    }

    builder.box(
      0,
      h1 + 0.02,
      -0.3,
      e * 2,
      0.1,
      0.3,
      rf.map(c => c * 0.8),
      [3, 0]
    );

    // Rafters under the roof.
    for (const s of [1, -1]) {
      for (const x of [-3.2, -1.6, 0, 1.6, 3.2]) {
        const z0 = s > 0 ? 1.95 : -2.55;
        for (let k = 0; k < 5; k++) {
          const t = (k + 0.5) / 5;
          builder.box(
            x,
            lerp(h0, h1, t) - 0.12,
            lerp(z0, -0.3, t),
            0.07,
            0.09,
            0.52,
            wd.map(c => c * 0.8),
            [0, 0]
          );
        }
      }
    }

    for (const x of [-1.75, 1.85]) {
      builder.box(x, floor + 0.74, 1.56, 1.28, 0.06, 0.16, tr, [3, 0]);
      builder.box(
        x - 0.25,
        floor + 1.42,
        1.505,
        0.4,
        0.78,
        0.02,
        [0.62, 0.3, 0.24].map((c, i) => (v % 2 ? [0.75, 0.7, 0.58][i] : c)),
        [3, 0]
      );
      builder.box(x, floor + 1.35, 1.54, 0.94, 0.045, 0.035, tr, [3, 0]);
    }

    builder.box(0.42, floor + 1.0, 1.52, 0.05, 0.06, 0.06, [0.7, 0.6, 0.3], [3, 0]);
    builder.box(0.1, floor + 1.35, 1.52, 0.7, 0.8, 0.02, [0.28, 0.19, 0.12], [0, 0]);

    // Bench.
    if (builder.highDetail !== 0) {
      builder.box(-2.3, floor + 0.42, 2.35, 1.1, 0.06, 0.42, [0.36, 0.24, 0.15], [0, 0]);
      for (const x of [-2.75, -1.85]) {
        builder.box(x, floor + 0.22, 2.35, 0.06, 0.36, 0.38, [0.3, 0.2, 0.13], [0, 0]);
      }

      for (const [x, z, k] of [
        [2.5, 2.75, 1],
        [1.7, 2.8, 0.8],
        [-2.7, 3.9, 1.3],
      ]) {
        const y0 = z > 3.2 ? 0 : floor + 0.07;
        builder.tube(
          [vec3(x, y0, z), vec3(x, y0 + 0.24 * k, z)],
          [0.11 * k, 0.15 * k],
          9,
          [0.62, 0.28, 0.17],
          0
        );

        for (let i = 0; i < 9; i++) {
          const a = i * 2.4;
          builder.tube(
            [
              vec3(x, y0 + 0.24 * k, z),
              vec3(x + Math.cos(a) * 0.16 * k, y0 + 0.5 * k, z + Math.sin(a) * 0.16 * k),
              vec3(x + Math.cos(a) * 0.34 * k, y0 + 0.46 * k, z + Math.sin(a) * 0.34 * k),
            ],
            [0.012, 0.03 * k, 0.004],
            4,
            [0.16, 0.3, 0.09],
            0
          );
        }
      }

      // Water barrel.
      builder.tube([vec3(3.7, -0.2, -1.4), vec3(3.7, 0.92, -1.4)], [0.36, 0.36], 14, [0.08, 0.22, 0.42], 0);
      builder.tube([vec3(3.7, 0.92, -1.4), vec3(3.7, 0.93, -1.4)], [0.36, 0.01], 14, [0.05, 0.09, 0.12], 0);

      // Clothes line.
      const A1 = vec3(-4.4, 1.85, 2.6);
      const B1 = vec3(-4.4, 1.85, -2.4);

      for (const p of [A1, B1]) {
        builder.tube([vec3(p.x, -0.2, p.z), p], [0.035, 0.03], 5, [0.42, 0.33, 0.2], 0);
      }

      builder.tube([A1, B1], [0.006, 0.006], 3, [0.1, 0.1, 0.1], 0);
      [
        [0.7, 0.1, 0.1],
        [0.9, 0.88, 0.82],
        [0.12, 0.26, 0.52],
        [0.86, 0.66, 0.16],
        [0.25, 0.45, 0.33],
      ].forEach((c, i) => {
        const z = 2.1 - i * 0.92;
        for (const q of [1, -1]) {
          builder.poly(
            q > 0
              ? [
                  vec3(-4.4, 1.02, z),
                  vec3(-4.4, 1.02, z - 0.66),
                  vec3(-4.4, 1.84, z - 0.66),
                  vec3(-4.4, 1.84, z),
                ]
              : [
                  vec3(-4.4, 1.84, z),
                  vec3(-4.4, 1.84, z - 0.66),
                  vec3(-4.4, 1.02, z - 0.66),
                  vec3(-4.4, 1.02, z),
                ],
            c,
            3,
            [
              [0.5, 0.5],
              [0.5, 0.5],
              [0.5, 0.5],
              [0.5, 0.5],
            ]
          );
        }
      });

      // Aerial.
      builder.tube(
        [vec3(2.4, h1 - 0.3, -0.9), vec3(2.4, h1 + 1.5, -0.9)],
        [0.02, 0.02],
        5,
        [0.6, 0.6, 0.6],
        0
      );
      for (let i = 0; i < 6; i++) {
        builder.box(
          2.4,
          h1 + 1.4 - i * 0.02,
          -1.3 + i * 0.16,
          0.5 - i * 0.05,
          0.015,
          0.015,
          [0.7, 0.7, 0.7],
          [3, 0]
        );
      }
    }
  };
}

const FLAG_COLORS = [
  [0.82, 0.1, 0.1],
  [0.97, 0.78, 0.12],
  [0.95, 0.95, 0.92],
  [0.12, 0.5, 0.34],
  [0.1, 0.35, 0.66],
];

export function buildFlag(v) {
  return builder => {
    const c = FLAG_COLORS[v];
    const pts = [];

    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      pts.push(vec3(t * t * t * 0.75, -0.3 + t * 5, 0));
    }

    let pr = null;
    pts.forEach(p => {
      const id = [0, 1, 2, 3].map(k => {
        const a = (k / 4) * 6.283;
        return builder.vertex(
          vec3(p.x + Math.cos(a) * 0.035, p.y, Math.sin(a) * 0.035),
          vec3(Math.cos(a), 0, Math.sin(a)),
          0.995,
          0.5,
          [0.78, 0.68, 0.42]
        );
      });

      if (pr) {
        for (let k = 0; k < 4; k++) {
          builder.quad(pr[k], id[k], id[(k + 1) % 4], pr[(k + 1) % 4]);
        }
      }

      pr = id;
    });

    let q = null;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const y = 1 + t * 3.55;
      const x0 = ((y + 0.3) / 5) ** 3 * 0.75;
      const w = 0.62 * (1 - 0.15 * t) * (i === 0 ? 0.75 : 1);
      const cc = i % 8 < 1 ? c.map(k => k * 0.7) : c;
      const id = [
        builder.vertex(vec3(x0 + 0.02, y, 0), vec3(0, 0.3, 1), 0.995, 0.5, cc, 0),
        builder.vertex(vec3(x0 + w, y - (i ? 0 : 0.25), 0), vec3(0, 0.3, 1), 0.995, 0.5, cc, 1.3),
      ];

      if (q) {
        builder.quad(q[0], q[1], id[1], id[0]);
      }

      q = id;
    }
  };
}

export function buildArrowBoard(v) {
  return builder => {
    for (const x of [-0.55, 0.55]) {
      builder.box(x, 0.55, -0.05, 0.07, 1.5, 0.07, [0.35, 0.3, 0.26], [3, 0]);
    }

    builder.box(0, 1.15, 0, 1.55, 0.78, 0.05, [1, 1, 1], [3, 0]);
    const a = v ? 1 : 0;
    const n = vec3(0, 0, 1);
    const id = [
      [-0.75, 0.8, a],
      [0.75, 0.8, 1 - a],
      [0.75, 1.5, 1 - a],
      [-0.75, 1.5, a],
    ].map(([x, y, u], i) =>
      builder.vertex(vec3(x, y, 0.035), n, (2 + 0.02 + u * 0.96) / 4, i > 1 ? 0.98 : 0.02, [1, 1, 1])
    );
    builder.quad(...id);
  };
}

export function GRAY(builder, u = 0.5, v = 0.5) {
  return builder.uv(5, u, v);
}

export function buildDisc(builder, c, r, ax, col, n = 9) {
  const z = ax.clone().normalize();
  const x = vec3(z.y, z.z, z.x).cross(z).normalize();
  const y = z.clone().cross(x);
  const m = builder.vertex(
    c,
    z,
    ...GRAY(builder),
    col.map(v => v * 0.8)
  );
  const id = [];

  for (let k = 0; k <= n; k++) {
    const a = (k / n) * 6.283;
    id.push(
      builder.vertex(
        c
          .clone()
          .addScaledVector(x, Math.cos(a) * r)
          .addScaledVector(y, Math.sin(a) * r),
        z,
        ...GRAY(builder, 0.5 + Math.cos(a) * 0.06, 0.5 + Math.sin(a) * 0.06),
        col
      )
    );
  }

  for (let k = 0; k < n; k++) {
    builder.triangle(m, id[k], id[k + 1]);
  }
}

export function buildLog(builder, a, b, r, col, n = 9) {
  const d = b.clone().sub(a).normalize();
  const x = Math.abs(d.y) > 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0).cross(d).normalize();
  const y = d.clone().cross(x);
  const A = [];
  const B = [];

  for (let k = 0; k <= n; k++) {
    const t = (k / n) * 6.283;
    const q = x.clone().multiplyScalar(Math.cos(t)).addScaledVector(y, Math.sin(t));
    const s = 0.75 + 0.25 * q.y;
    A.push(
      builder.vertex(
        a.clone().addScaledVector(q, r),
        q,
        ...GRAY(builder, 0.1 + (k / n) * 0.8, 0.05),
        col.map(c => c * s)
      )
    );
    B.push(
      builder.vertex(
        b.clone().addScaledVector(q, r * 0.94),
        q,
        ...GRAY(builder, 0.1 + (k / n) * 0.8, 0.95),
        col.map(c => c * s)
      )
    );
  }

  for (let k = 0; k < n; k++) {
    builder.quad(A[k], A[k + 1], B[k + 1], B[k]);
  }

  buildDisc(builder, a, r, d.clone().negate(), [1.75, 1.35, 0.9], n);
  buildDisc(builder, b, r * 0.94, d, [1.75, 1.35, 0.9], n);
}

const PROP_CELLS = {
  s: [0.85, 0.3, 0.05],
  pants: [0.05, 0.055, 0.09],
  skin: SKINS[1],
  pose: 'crossed',
  head: 'cap',
  hat: [0.05, 0.07, 0.17],
  vest: 1,
  sleeve: 2,
};

export function vest(builder, random, detailed) {
  return detailed ? buildPerson(builder, PROP_CELLS) : personLowDetail(builder, PROP_CELLS);
}

export const propBuilders = {
  tent(builder) {
    const w = 1.55;
    const c = [0.93, 0.93, 0.91];

    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        builder.box(x * w, 1.1, z * w, 0.05, 2.3, 0.05, [0.6, 0.62, 0.64], [3, 0]);
      }
    }

    const t = vec3(0, 3.05, 0);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      const b = a + Math.PI / 2;
      const R1 = 1.7 * 1.414;
      const A = vec3(Math.cos(a) * R1, 2.22, Math.sin(a) * R1);
      const B = vec3(Math.cos(b) * R1, 2.22, Math.sin(b) * R1);
      builder.poly([B, A, t], c, 3, [
        [0.5, 0.5],
        [0.5, 0.5],
        [0.5, 0.5],
      ]);
      builder.poly(
        [A, B, t],
        c.map(v => v * 0.6),
        3,
        [
          [0.5, 0.5],
          [0.5, 0.5],
          [0.5, 0.5],
        ]
      );
      const A2 = A.clone().setY(1.98);
      const B2 = B.clone().setY(1.98);
      builder.poly([B, B2, A2, A], [0.75, 0.12, 0.1], 3, [
        [0.5, 0.5],
        [0.5, 0.5],
        [0.5, 0.5],
        [0.5, 0.5],
      ]);
      builder.poly([A, A2, B2, B], [0.5, 0.1, 0.08], 3, [
        [0.5, 0.5],
        [0.5, 0.5],
        [0.5, 0.5],
        [0.5, 0.5],
      ]);
    }

    builder.box(0, 0.74, -0.7, 2, 0.05, 0.7, [0.9, 0.9, 0.88], [3, 0]);
    for (const x of [-0.9, 0.9]) {
      builder.box(x, 0.36, -0.7, 0.05, 0.74, 0.6, [0.5, 0.5, 0.5], [3, 0]);
    }

    builder.box(-0.4, 0.88, -0.7, 0.36, 0.24, 0.26, [0.08, 0.09, 0.1], [3, 0]);
  },
  planks(builder) {
    builder.box(0, 0.62, 0, 0.74, 0.74, 0.06, [0.05, 0.05, 0.055], [3, 0]);
    for (const x of [-0.28, 0.28]) {
      builder.box(x, 0.14, 0, 0.05, 0.3, 0.3, [0.3, 0.3, 0.3], [3, 0]);
    }

    const n = vec3(0, 0, 1);
    for (const [r0, r1, c] of [
      [0.31, 0.25, [0.85, 0.08, 0.05]],
      [0.15, 0, [0.85, 0.08, 0.05]],
    ]) {
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * 6.283;
        const b = ((k + 1) / 20) * 6.283;
        const P = (q, random) =>
          builder.vertex(vec3(Math.cos(q) * random, 0.62 + Math.sin(q) * random, 0.034), n, 0.995, 0.5, c);
        builder.quad(P(a, r1), P(a, r0), P(b, r0), P(b, r1));
      }
    }
  },
  tyres(builder) {
    for (let l = 0; l < 3; l++) {
      const c = l === 1 ? [0.8, 0.1, 0.08] : [0.86, 0.85, 0.82];
      const y = 0.12 + l * 0.24;
      let pr = null;

      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * 6.283;
        const n = vec3(Math.cos(a), 0, Math.sin(a));
        const id = [
          [0.4, -0.11, -0.6],
          [0.52, -0.06, 0],
          [0.52, 0.06, 0],
          [0.4, 0.11, 0.6],
          [0.24, 0.1, 0.9],
        ].map(([q, h, ny]) =>
          builder.vertex(
            vec3(n.x * q, y + h, n.z * q),
            vec3(n.x, ny, n.z).normalize(),
            0.995,
            0.5,
            q < 0.3 ? [0.06, 0.06, 0.06] : c
          )
        );

        if (pr) {
          for (let q = 0; q < 4; q++) {
            builder.quad(id[q], pr[q], pr[q + 1], id[q + 1]);
          }
        }

        pr = id;
      }
    }
  },
  excavator(builder, random, detailed, hi) {
    const y = [0.92, 0.58, 0.05];
    const k = [0.09, 0.09, 0.1];

    for (const x of [-1, 1]) {
      builder.box(x, 0.42, 0, 0.56, 0.72, 3.3, k, [3, 0]);
      for (let i = -4; i <= 4; i++) {
        builder.box(x, 0.8, i * 0.36, 0.6, 0.06, 0.2, [0.16, 0.16, 0.17], [3, 0]);
      }

      for (let i = -3; i <= 3; i++) {
        builder.box(x * 1.29, 0.38, i * 0.42, 0.04, 0.3, 0.3, [0.3, 0.3, 0.3], [3, 0]);
      }
    }

    builder.box(0, 0.95, 0, 1.5, 0.3, 1.8, k, [3, 0]);
    builder.box(0, 1.55, -0.7, 2.3, 0.95, 1.9, y, [3, 0]);
    builder.box(
      0,
      1.5,
      -1.68,
      2.2,
      0.75,
      0.3,
      y.map(v => v * 0.75),
      [3, 0]
    );
    builder.box(-0.62, 2.05, 0.65, 0.95, 1.75, 1.35, y, [3, 0]);
    builder.box(-0.62, 2.3, 1.34, 0.82, 0.95, 0.04, [0.06, 0.08, 0.1], [3, 0]);
    builder.box(-1.11, 2.3, 0.65, 0.04, 0.95, 1.05, [0.06, 0.08, 0.1], [3, 0]);

    const seg = (a, b, w, c) => {
      const d = b.clone().sub(a);
      const l = d.length();
      const n = 5;

      for (let i = 0; i < n; i++) {
        const p = a.clone().lerp(b, (i + 0.5) / n);
        builder.box(p.x, p.y, p.z, w, 0.42, (l / n) * 1.15, c, [3, 0]);
      }
    };

    const J = hi
      ? [
          [4.6, 2.4],
          [5.9, 5.0],
          [5.7, 6.6],
        ]
      : [
          [4.1, 2.6],
          [3.6, 4.6],
          [1.7, 5.5],
        ];
    seg(vec3(0.35, 1.6, 0.5), vec3(0.35, ...J[0]), 0.34, y);
    seg(vec3(0.35, ...J[0]), vec3(0.35, ...J[1]), 0.32, y);
    seg(vec3(0.35, ...J[1]), vec3(0.35, ...J[2]), 0.28, y);
    builder.tube(
      [vec3(0.55, J[0][0] - 1.4, J[0][1] - 1), vec3(0.55, J[0][0] + 0.1, J[0][1] + 0.1)],
      [0.07, 0.05],
      6,
      [0.7, 0.7, 0.7],
      0
    );
    const by = J[2][0] - 0.5;
    const bz = J[2][1] + (hi ? 0.25 : 0);
    builder.box(0.35, by, bz, 0.95, 0.85, 0.7, [0.25, 0.25, 0.26], [3, 0]);

    for (let i = -2; i <= 2; i++) {
      builder.box(0.35 + i * 0.2, by - 0.47, bz + 0.25, 0.08, 0.25, 0.1, [0.5, 0.5, 0.5], [3, 0]);
    }
  },
  digger2(builder, random) {
    propBuilders.excavator(builder, random, 1, true);
  },
  truck(builder) {
    const c = [0.16, 0.38, 0.22];
    const k = [0.08, 0.08, 0.09];
    builder.box(0, 1.55, 3.6, 2.2, 1.9, 1.7, c, [3, 0]);
    builder.box(0, 2.0, 4.47, 1.9, 0.8, 0.04, [0.05, 0.07, 0.09], [3, 0]);
    builder.box(0, 0.95, 4.5, 2.2, 0.5, 0.16, [0.7, 0.7, 0.7], [3, 0]);

    for (const x of [-0.8, 0.8]) {
      builder.ball(x, 1.15, 4.5, 0.13, [1, 0.95, 0.8], 8);
    }

    builder.box(0, 0.95, -0.6, 1.1, 0.3, 8, k, [3, 0]);
    for (const z of [3.4, -1.6, -3.1]) {
      for (const x of [-1, 1]) {
        let pr = null;
        for (let i = 0; i <= 14; i++) {
          const a = (i / 14) * 6.283;
          const id = [
            [0.0, 0.16],
            [0.5, 0.16],
            [0.5, -0.16],
          ].map(([q, w], j) =>
            builder.vertex(
              vec3(x * (0.98 + w), 0.5 + Math.sin(a) * q, z + Math.cos(a) * q),
              j ? vec3(x * 0.3, Math.sin(a), Math.cos(a)) : vec3(x, 0, 0),
              0.995,
              0.5,
              j ? k : [0.45, 0.45, 0.45]
            )
          );

          if (pr) {
            for (let q = 0; q < 2; q++) {
              builder.quad(pr[q], pr[q + 1], id[q + 1], id[q]);
            }
          }

          pr = id;
        }
      }
    }

    for (const z of [-4.2, -1.4, 1.6]) {
      for (const x of [-1.15, 1.15]) {
        builder.box(x, 1.95, z, 0.1, 1.9, 0.1, k, [3, 0]);
      }
    }

    let y = 1.42;
    for (let row = 3, l = 0; l < 3; l++) {
      for (let i = 0; i < row; i++) {
        const x = (i - (row - 1) / 2) * 0.7;
        const R1 = 0.32;
        const n = 9;
        const col = [0.4, 0.27, 0.17];
        let pr = null;

        for (let q = 0; q <= n; q++) {
          const a = (q / n) * 6.283;
          const nn = vec3(Math.cos(a), Math.sin(a), 0);
          const id = [-4.7, 2.4].map(z =>
            builder.vertex(
              vec3(x + nn.x * R1, y + nn.y * R1, z),
              nn,
              0.02 + (q / n) * 0.2,
              z > 0 ? 0.9 : 0.1,
              col
            )
          );

          if (pr) {
            builder.quad(pr[1], id[1], id[0], pr[0]);
          }

          pr = id;
        }

        for (const [z, s] of [
          [-4.7, -1],
          [2.4, 1],
        ]) {
          for (let q = 0; q < n; q++) {
            const a = (q / n) * 6.283;
            const b = ((q + 1) / n) * 6.283;
            const P = [
              vec3(x, y, z),
              vec3(x + Math.cos(a) * R1, y + Math.sin(a) * R1, z),
              vec3(x + Math.cos(b) * R1, y + Math.sin(b) * R1, z),
            ].map(v => builder.vertex(v, vec3(0, 0, s), 0.995, 0.5, [0.75, 0.54, 0.34]));

            if (s > 0) {
              builder.triangle(...P);
            } else {
              builder.triangle(P[0], P[2], P[1]);
            }
          }
        }
      }

      y += 0.58;
    }
  },
  boat(builder) {
    const w = [0.34, 0.24, 0.15];
    const n = 9;
    let pr = null;

    for (let i = 0; i <= n; i++) {
      const t = (i / n) * 2 - 1;
      const k = Math.sqrt(1 - t * t * 0.98);
      const z = t * 2.3;
      const h = 0.36 + 0.25 * t * t;
      const id = [
        [-0.55 * k, h],
        [-0.42 * k, 0.02],
        [0, -0.12],
        [0.42 * k, 0.02],
        [0.55 * k, h],
      ].map(([x, y], j) =>
        builder.vertex(vec3(x, y, z), vec3(x, -0.2, 0).normalize(), 0.02 + j * 0.05, i / n, w)
      );

      if (pr) {
        for (let j = 0; j < 4; j++) {
          builder.quad(pr[j], id[j], id[j + 1], pr[j + 1]);
        }
      }

      pr = id;
    }

    for (const z of [-0.9, 0.2, 1.1]) {
      builder.box(0, 0.26, z, 0.85, 0.05, 0.24, [0.5, 0.38, 0.24], [0, 0]);
    }
  },
  drift0(builder) {
    builder.box(0, 0.05, 0, 1.9, 0.07, 0.26, [0.5, 0.38, 0.26], [0, 0], 0.2);
    builder.box(0.3, 0.06, 0.35, 1.3, 0.07, 0.22, [0.45, 0.34, 0.24], [0, 0], -0.3);
  },
  drift1(builder) {
    builder.ball(0, 0.1, 0, 0.3, [0.12, 0.35, 0.65], 9, 0.8);
    builder.ball(0.5, 0.06, 0.3, 0.16, [0.8, 0.8, 0.78], 6, 0.8);
  },
  drift2(builder) {
    builder.box(0, 0.08, 0, 0.6, 0.3, 0.42, [0.78, 0.22, 0.12], [3, 0], 0.5);
    builder.box(0.7, 0.04, 0.2, 0.9, 0.08, 0.1, [0.35, 0.26, 0.18], [0, 0], 1);
  },
};
