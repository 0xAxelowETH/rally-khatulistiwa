// Procedural spectators and marshals.
import { vec3 } from '../core/vec3.js';

function addTaperedLimb(builder, pts, rad, col, n = 7, uv = [0.995, 0.5]) {
  let pr = null;
  pts.forEach((p, i) => {
    const d = (pts[i + 1] || p)
      .clone()
      .sub(pts[i - 1] || p)
      .normalize();
    const x = Math.abs(d.y) > 0.9 ? vec3(0, 0, 1) : vec3(0, 1, 0).cross(d).normalize();
    const y = d.clone().cross(x).normalize();
    const id = [];
    const [ra, rb] = Array.isArray(rad[i]) ? rad[i] : [rad[i], rad[i]];

    for (let k = 0; k <= n; k++) {
      const t = (k / n) * 6.2832;
      const N = x.clone().multiplyScalar(Math.cos(t)).addScaledVector(y, Math.sin(t));
      id.push(
        builder.vertex(
          p
            .clone()
            .addScaledVector(x, Math.cos(t) * ra)
            .addScaledVector(y, Math.sin(t) * rb),
          N,
          ...uv,
          Array.isArray(col[0]) ? col[Math.min(i, col.length - 1)] : col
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
}

/** o: shirt, trousers, skin, hair, pose, headwear. */
export function buildPerson(builder, outfit) {
  const {
    s,
    pants,
    skin,
    pose,
    head,
    hair = [0.045, 0.035, 0.03],
    shoe = [0.07, 0.06, 0.055],
    sleeve = 1,
  } = outfit;
  const n0 = builder.weights.length;
  const st = pose === 'photo' ? 0.05 : 0;
  const dk = s.map(c => c * 0.72);

  for (const q of [-1, 1]) {
    addTaperedLimb(
      builder,
      [vec3(q * 0.095, 0.9, 0), vec3(q * 0.115, 0.5, 0.03 + st * q), vec3(q * 0.12, 0.1, -0.01)],
      [
        [0.095, 0.085],
        [0.068, 0.066],
        [0.058, 0.056],
      ],
      [pants, pants.map(c => c * 0.9), pants.map(c => c * 0.72)],
      7
    );
    addTaperedLimb(
      builder,
      [vec3(q * 0.12, 0.11, -0.03), vec3(q * 0.125, 0.055, 0.03), vec3(q * 0.135, 0.035, 0.16)],
      [
        [0.05, 0.05],
        [0.05, 0.05],
        [0.035, 0.025],
      ],
      shoe,
      6
    );
  }

  addTaperedLimb(
    builder,
    [
      vec3(0, 0.84, 0),
      vec3(0, 0.98, 0),
      vec3(0, 1.16, 0.005),
      vec3(0, 1.34, 0),
      vec3(0, 1.43, -0.005),
      vec3(0, 1.47, -0.01),
    ],
    [
      [0.105, 0.15],
      [0.1, 0.148],
      [0.108, 0.162],
      [0.105, 0.182],
      [0.075, 0.13],
      [0.045, 0.055],
    ],
    [dk, s, s, s, s, dk],
    10
  );
  const arm = (q, el, ha) => {
    const shoulder = vec3(q * 0.185, 1.385, 0);
    const c2 = sleeve ? s : skin;
    addTaperedLimb(
      builder,
      [shoulder, shoulder.clone().lerp(el, 0.5), el],
      [0.056, 0.05, 0.042],
      [s, s, c2],
      6
    );
    addTaperedLimb(
      builder,
      [el, el.clone().lerp(ha, 0.6), ha],
      [0.04, 0.034, 0.026],
      sleeve > 1 ? s : skin,
      6
    );
    builder.ball(ha.x, ha.y - 0.01, ha.z, 0.04, skin, 5, 1.15);
  };

  if (pose === 'cheering') {
    arm(-1, vec3(-0.32, 1.6, 0.05), vec3(-0.24, 1.9, 0.1));
    arm(1, vec3(0.32, 1.58, 0.06), vec3(0.3, 1.88, 0.02));
  } else if (pose === 'waving') {
    arm(-1, vec3(-0.25, 1.12, 0.0), vec3(-0.22, 0.88, 0.08));
    arm(1, vec3(0.34, 1.52, 0.03), vec3(0.38, 1.8, 0.06));
  } else if (pose === 'photo') {
    arm(-1, vec3(-0.24, 1.2, 0.12), vec3(-0.06, 1.44, 0.3));
    arm(1, vec3(0.24, 1.2, 0.12), vec3(0.06, 1.44, 0.3));
    builder.box(0, 1.46, 0.32, 0.15, 0.08, 0.015, [0.03, 0.03, 0.035], [3, 0]);
  } else if (pose === 'crossed') {
    arm(-1, vec3(-0.25, 1.13, 0.08), vec3(0.1, 1.2, 0.17));
    arm(1, vec3(0.25, 1.13, 0.08), vec3(-0.1, 1.16, 0.18));
  } else {
    arm(-1, vec3(-0.24, 1.11, -0.02), vec3(-0.23, 0.86, 0.06));
    arm(1, vec3(0.24, 1.11, -0.02), vec3(0.23, 0.86, 0.06));
  }

  // Head: skull, chin, nose and ears.
  addTaperedLimb(
    builder,
    [vec3(0, 1.44, -0.005), vec3(0, 1.54, 0.005)],
    [0.048, 0.046],
    skin.map(c => c * 0.85),
    6
  );
  addTaperedLimb(
    builder,
    [
      vec3(0, 1.515, 0.035),
      vec3(0, 1.555, 0.022),
      vec3(0, 1.61, 0.008),
      vec3(0, 1.67, -0.002),
      vec3(0, 1.725, -0.012),
      vec3(0, 1.752, -0.015),
    ],
    [
      [0.028, 0.034],
      [0.075, 0.062],
      [0.092, 0.076],
      [0.095, 0.078],
      [0.068, 0.058],
      [0.012, 0.012],
    ],
    skin,
    10
  );
  builder.ball(
    0,
    1.605,
    0.096,
    0.014,
    skin.map(c => c * 1.05),
    5,
    1.3
  );

  for (const q of [-1, 1]) {
    builder.ball(
      q * 0.079,
      1.62,
      0,
      0.018,
      skin.map(c => c * 0.9),
      4,
      1.5
    );
    builder.ball(q * 0.03, 1.64, 0.083, 0.0105, [0.02, 0.015, 0.012], 4, 0.8);
    builder.box(q * 0.03, 1.664, 0.087, 0.032, 0.007, 0.008, hair, [3, 0]);
  }

  builder.box(0, 1.568, 0.091, 0.04, 0.008, 0.008, [0.3, 0.12, 0.1], [3, 0]);
  if (head === 'headscarf') {
    const hijab = outfit.hijab;
    addTaperedLimb(
      builder,
      [
        vec3(0, 1.3, 0.01),
        vec3(0, 1.42, 0.01),
        vec3(0, 1.52, -0.01),
        vec3(0, 1.62, -0.028),
        vec3(0, 1.71, -0.026),
        vec3(0, 1.768, -0.02),
      ],
      [
        [0.135, 0.185],
        [0.105, 0.135],
        [0.092, 0.094],
        [0.098, 0.096],
        [0.082, 0.08],
        [0.01, 0.01],
      ],
      [hijab.map(c => c * 0.8), hijab, hijab, hijab, hijab, hijab],
      12
    );
    addTaperedLimb(
      builder,
      [vec3(0, 1.53, 0.062), vec3(0, 1.6, 0.07), vec3(0, 1.67, 0.062)],
      [
        [0.028, 0.04],
        [0.03, 0.056],
        [0.026, 0.046],
      ],
      skin,
      8
    );
  } else if (head === 'cap') {
    const hat = outfit.hat;
    addTaperedLimb(
      builder,
      [vec3(0, 1.665, -0.005), vec3(0, 1.715, -0.01), vec3(0, 1.765, -0.012), vec3(0, 1.785, -0.012)],
      [
        [0.106, 0.09],
        [0.1, 0.086],
        [0.066, 0.058],
        [0.01, 0.01],
      ],
      hat,
      10
    );
    builder.box(
      0,
      1.675,
      0.125,
      0.15,
      0.012,
      0.12,
      hat.map(c => c * 0.8),
      [3, 0]
    );
  } else if (head === 'conical_hat') {
    const id = [];
    for (let k = 0; k <= 14; k++) {
      const a = (k / 14) * 6.2832;
      id.push([
        builder.vertex(
          vec3(Math.cos(a) * 0.3, 1.665, Math.sin(a) * 0.3),
          vec3(Math.cos(a) * 0.5, 0.8, Math.sin(a) * 0.5),
          0.995,
          0.5,
          [0.62, 0.5, 0.28]
        ),
        builder.vertex(
          vec3(Math.cos(a) * 0.15, 1.76, Math.sin(a) * 0.15),
          vec3(Math.cos(a) * 0.5, 0.8, Math.sin(a) * 0.5),
          0.995,
          0.5,
          [0.74, 0.6, 0.35]
        ),
      ]);
    }

    const t = builder.vertex(vec3(0, 1.85, 0), vec3(0, 1, 0), 0.995, 0.5, [0.8, 0.66, 0.4]);
    for (let k = 0; k < 14; k++) {
      builder.quad(id[k + 1][0], id[k][0], id[k][1], id[k + 1][1]);
      builder.triangle(id[k + 1][1], id[k][1], t);
    }
  } else {
    addTaperedLimb(
      builder,
      [
        vec3(0, 1.6, -0.028),
        vec3(0, 1.665, -0.02),
        vec3(0, 1.725, -0.012),
        vec3(0, 1.768, -0.014),
        vec3(0, 1.78, -0.014),
      ],
      [
        [0.082, 0.08],
        [0.096, 0.086],
        [0.088, 0.078],
        [0.045, 0.042],
        [0.01, 0.01],
      ],
      hair,
      10
    );
  }

  if (outfit.vest) {
    for (const y of [1.04, 1.2]) {
      addTaperedLimb(
        builder,
        [vec3(0, y, 0.004), vec3(0, y + 0.045, 0.004)],
        [
          [0.113, 0.166],
          [0.113, 0.168],
        ],
        [0.78, 0.8, 0.72],
        10
      );
    }
  }

  if (outfit.umbrella) {
    addTaperedLimb(
      builder,
      [vec3(0.3, 1.8, 0.04), vec3(0.3, 2.42, 0.04)],
      [0.011, 0.011],
      [0.2, 0.2, 0.2],
      5
    );
    const cc = [
      [0.62, 0.07, 0.06],
      [0.9, 0.87, 0.82],
    ];
    const C2 = vec3(0.3, 2.46, 0.04);
    const R1 = 0.62;

    for (let k = 0; k < 10; k++) {
      const a = k * 0.62832;
      const b2 = a + 0.62832;
      const m = [
        [0.5, 2.4],
        [1, 2.22],
      ];
      const P = (t, [q, y]) => vec3(0.3 + Math.cos(t) * q * R1, y, 0.04 + Math.sin(t) * q * R1);
      const N = vec3(Math.cos(a + 0.3) * 0.45, 0.9, Math.sin(a + 0.3) * 0.45);
      const c = cc[k % 2];
      const w = v => builder.vertex(v, N, 0.995, 0.5, c);
      builder.triangle(w(P(b2, m[0])), w(P(a, m[0])), w(C2));
      builder.quad(w(P(b2, m[1])), w(P(a, m[1])), w(P(a, m[0])), w(P(b2, m[0])));
    }
  }

  for (let k = n0; k < builder.weights.length; k++) {
    builder.weights[k] = 0.3;
  }
}

export const SKINS = [
  [0.36, 0.2, 0.125],
  [0.44, 0.26, 0.165],
  [0.3, 0.165, 0.1],
];
const OUTFITS = [
  { s: [0.48, 0.07, 0.06], pants: [0.05, 0.06, 0.11], pose: 'cheering' },
  { s: [0.62, 0.44, 0.07], pants: [0.16, 0.12, 0.08], pose: 'waving', head: 'cap', hat: [0.05, 0.06, 0.08] },
  {
    s: [0.1, 0.24, 0.3],
    pants: [0.08, 0.07, 0.09],
    pose: 'photo',
    head: 'headscarf',
    hijab: [0.42, 0.3, 0.34],
    sleeve: 2,
  },
  { s: [0.55, 0.54, 0.5], pants: [0.07, 0.09, 0.16], pose: 'waving', umbrella: 1 },
  { s: [0.12, 0.27, 0.16], pants: [0.13, 0.11, 0.09], pose: 'crossed', head: 'conical_hat', sleeve: 2 },
  { s: [0.08, 0.15, 0.34], pants: [0.2, 0.17, 0.13], pose: 'cheering', head: 'cap', hat: [0.45, 0.06, 0.05] },
];

export function personVariant(v) {
  return (builder, random, detailed) => {
    const o = { ...OUTFITS[v], skin: SKINS[v % 3], hijab: OUTFITS[v].hijab };
    if (detailed) {
      buildPerson(builder, o);
    } else {
      personLowDetail(builder, o);
    }
  };
}

export function personLowDetail(builder, outfit) {
  const n0 = builder.weights.length;
  for (const q of [-0.1, 0.1]) {
    builder.box(q, 0.45, 0, 0.13, 0.9, 0.14, outfit.pants, [3, 0]);
  }

  builder.box(0, 1.14, 0, 0.36, 0.58, 0.2, outfit.s, [3, 0]);
  const up = /cheering|waving/.test(outfit.pose);
  builder.box(
    -0.25,
    outfit.pose === 'cheering' ? 1.62 : 1.12,
    0.03,
    0.08,
    0.56,
    0.09,
    outfit.pose === 'cheering' ? outfit.skin : outfit.s,
    [3, 0]
  );
  builder.box(0.27, up ? 1.62 : 1.12, 0.03, 0.08, 0.56, 0.09, up ? outfit.skin : outfit.s, [3, 0]);
  builder.ball(0, 1.63, 0, 0.1, outfit.skin, 6, 1.2);
  builder.ball(
    0,
    1.67,
    -0.02,
    0.105,
    outfit.head === 'headscarf'
      ? outfit.hijab
      : outfit.head === 'cap'
        ? outfit.hat
        : outfit.head === 'conical_hat'
          ? [0.72, 0.58, 0.34]
          : [0.045, 0.035, 0.03],
    6,
    0.95
  );

  if (outfit.umbrella) {
    for (let k = 0; k < 6; k++) {
      const a = k * 1.047;
      const b = a + 1.047;
      builder.triangle(
        builder.vertex(
          vec3(0.3 + Math.cos(b) * 0.62, 2.24, Math.sin(b) * 0.62),
          vec3(0, 1, 0),
          0.995,
          0.5,
          k % 2 ? [0.62, 0.07, 0.06] : [0.9, 0.87, 0.82]
        ),
        builder.vertex(
          vec3(0.3 + Math.cos(a) * 0.62, 2.24, Math.sin(a) * 0.62),
          vec3(0, 1, 0),
          0.995,
          0.5,
          k % 2 ? [0.62, 0.07, 0.06] : [0.9, 0.87, 0.82]
        ),
        builder.vertex(
          vec3(0.3, 2.46, 0),
          vec3(0, 1, 0),
          0.995,
          0.5,
          k % 2 ? [0.62, 0.07, 0.06] : [0.9, 0.87, 0.82]
        )
      );
    }
  }

  for (let k = n0; k < builder.weights.length; k++) {
    builder.weights[k] = 0.3;
  }
}
