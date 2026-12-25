// Procedural car, shown when a modelled car cannot be loaded.
import * as THREE from 'three';
import { createCanvas } from '../../core/canvas.js';
import { clamp, lerp } from '../../core/math.js';
import { vec3 } from '../../core/vec3.js';
import { CARS } from '../../physics/cars.js';
import { patchMaterial } from '../../render/materials.js';
import { uniforms } from '../../render/uniforms.js';
import { applyCrackedGlass, createBodyMaterial } from '../body-material.js';
import { BODY_SHAPES, FALLBACK_PAINTS, frontZ, interpolateProfile, rearZ } from './body-shapes.js';
import { buildShell } from './body-shell.js';
import { createDents } from './dents.js';
import { paintLivery } from './livery.js';
import { addBar, B, buildWheelGeometry, CYLINDER, Parts, roundedBox } from './parts.js';

export function buildFallbackCar(id, paint, number = '88') {
  const sp = CARS.find(q => q.id === id);
  const b = BODY_SHAPES[id];
  const pal = FALLBACK_PAINTS[paint % FALLBACK_PAINTS.length];
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);
  const own = {
    uHit: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) },
    uDirt: { value: 0 },
    uDirtColor: { value: new THREE.Color('#5a2f1c') },
  };
  const texture = paintLivery(id, pal, number);
  const M = {};
  M.paint = createBodyMaterial(
    new THREE.MeshPhysicalMaterial({
      map: texture,
      roughness: 0.42,
      metalness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      envMapIntensity: 0.72,
    }),
    'paintpearl',
    own
  );
  M.plain = createBodyMaterial(
    new THREE.MeshPhysicalMaterial({
      color: pal[0],
      roughness: 0.42,
      metalness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      envMapIntensity: 0.72,
    }),
    'paintmetal',
    own
  );
  M.black = createBodyMaterial(
    new THREE.MeshStandardMaterial({
      color: '#101112',
      roughness: 0.5,
      metalness: 0.1,
      side: THREE.DoubleSide,
    }),
    'paint',
    own,
    0.8
  );
  M.glass = patchMaterial(
    new THREE.MeshStandardMaterial({
      color: '#06090b',
      roughness: 0.04,
      metalness: 0.2,
      envMapIntensity: 1.9,
      transparent: true,
      opacity: 0.7,
    }),
    applyCrackedGlass,
    'glass-cracks',
    own
  );
  M.metal = patchMaterial(
    new THREE.MeshStandardMaterial({ color: '#c3c7ca', roughness: 0.28, metalness: 0.85 }),
    null,
    'glass'
  );
  M.interior = patchMaterial(new THREE.MeshLambertMaterial({ color: '#26282b' }), null, 'glass');
  M.helm = patchMaterial(new THREE.MeshStandardMaterial({ color: '#f1efe9', roughness: 0.3 }), null, 'glass');
  M.rubber = createBodyMaterial(
    new THREE.MeshLambertMaterial({ color: '#a3180f', side: THREE.DoubleSide }),
    'paint',
    own
  );
  M.tyres = createBodyMaterial(new THREE.MeshLambertMaterial({ color: '#1b1b1c' }), 'paint', own, 1.5);
  M.rim = createBodyMaterial(
    new THREE.MeshStandardMaterial({
      color:
        id === 'kancil' ? '#c09a45' : id === 'elang' ? '#b98f2f' : id === 'badak' ? '#2b2d30' : '#a9aaab',
      roughness: 0.36,
      metalness: 0.55,
    }),
    'paint',
    own,
    1.2
  );
  M.brake = patchMaterial(
    new THREE.MeshStandardMaterial({ color: '#8b8f93', roughness: 0.4, metalness: 0.7 }),
    null,
    'glass'
  );
  const glow = (c, i) =>
    patchMaterial(
      new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.2 }),
      null,
      'glass'
    );
  M.lamps = glow('#fdf6e0', 0.5);
  M.rear = glow('#c3150c', 0.25);
  M.indicator = glow('#f08a18', 0.15);
  M.carbon = createBodyMaterial(
    new THREE.MeshPhysicalMaterial({
      color: '#141517',
      roughness: 0.45,
      metalness: 0.2,
      clearcoat: 0.8,
      clearcoatRoughness: 0.12,
      side: THREE.DoubleSide,
    }),
    'paint3',
    own,
    0.7
  );
  M.tintedGlass = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: '#0a0c0e',
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.8,
      side: THREE.DoubleSide,
    }),
    null,
    'glass'
  );
  M.reverse = glow('#efefef', 0.1);

  const put = (g, m) => {
    const e = new THREE.Mesh(g, M[m]);
    e.castShadow = m !== 'glass';
    chassis.add(e);
    return e;
  };

  const S = buildShell(id, sp.axleZ);
  for (const m of ['paint', 'black', 'glass']) {
    const e = put(S[m], m);
    if (m === 'glass') {
      e.renderOrder = 2;
    }
  }

  const parts = new Parts();
  const W = b.w;
  const zf = b.zf;
  const zr = b.zr;
  const ry = interpolateProfile(b.belt, zr);
  const xb = W * 0.92;
  const isModern = b.style === 'modern';
  const TW = W + b.flare;
  const hb = z => (z > b.cowl ? interpolateProfile(b.hood, z) : interpolateProfile(b.tail, z));

  // Decal that follows the curvature of the front or rear: four corners (x, y).
  const patch = (material, q, off = 0.006, back = false, nx = 8, ny = 3) => {
    for (const s of [1, -1]) {
      const P = [];
      const N = [];
      const U = [];

      const at = (u, v) => {
        const x = s * lerp(lerp(q[0][0], q[1][0], u), lerp(q[3][0], q[2][0], u), v);
        const y = lerp(lerp(q[0][1], q[1][1], u), lerp(q[3][1], q[2][1], u), v);
        const f = (X, Y) => (back ? rearZ(b, X, Y) - off : frontZ(b, X, Y) + off);
        const e = 0.01;
        const dx = (f(x + e, y) - f(x - e, y)) / 0.02;
        const dy = (f(x, y + e) - f(x, y - e)) / 0.02;
        const n = vec3(-dx, -dy, 1)
          .multiplyScalar(back ? -1 : 1)
          .normalize();

        return [vec3(x, y, f(x, y)), n];
      };

      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < ny; j++) {
          const l = [
            at(i / nx, j / ny),
            at((i + 1) / nx, j / ny),
            at((i + 1) / nx, (j + 1) / ny),
            at(i / nx, (j + 1) / ny),
          ];
          const o = s > 0 !== back ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];

          for (const k of o) {
            P.push(...l[k][0].toArray());
            N.push(...l[k][1].toArray());
            U.push(0, 0);
          }
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      parts.add(material, geometry);
    }
  };
  parts.add('black', B(W * 1.44, 0.46, zf - zr - 0.55), 0, b.sill + 0.27, 0.02);

  for (const z of sp.axleZ) {
    parts.add('black', CYLINDER(0.035, 0.035, TW * 1.7, 8), 0, sp.r, z, 0, 0, Math.PI / 2);
  }

  // Pillars follow the glass.
  for (const s of [1, -1]) {
    addBar(
      parts,
      vec3(s * xb * 0.87, hb(b.cowl) - 0.005, b.cowl + 0.01),
      vec3(s * (b.rw + 0.005), b.roof - 0.05, b.wt + 0.01),
      0.021,
      'black',
      8
    );
    if (b.sedan || b.box) {
      addBar(
        parts,
        vec3(s * b.rw, b.roof - 0.055, b.rt),
        vec3(s * xb * 0.86, interpolateProfile(b.tail, b.rb), b.rb),
        0.022,
        'plain',
        8
      );
    }
  }

  // Cabin: bucket seats, helmeted crew, steering wheel and roll cage.
  const sy = b.sill + 0.22;
  const dz = b.wt - 0.55;

  for (const s of [1, -1]) {
    parts.add('cockpit', roundedBox(0.5, 0.78, 0.12, 0.1), s * 0.33, sy + 0.46, dz - 0.17, -0.2);
    parts.add('cockpit', roundedBox(0.5, 0.2, 0.1, 0.06), s * 0.33, sy + 0.8, dz - 0.2, -0.15);
    parts.add('cockpit', B(0.46, 0.14, 0.5), s * 0.33, sy + 0.12, dz + 0.05);
    parts.add(
      s > 0 ? 'rubber' : 'cockpit',
      roundedBox(0.42, 0.46, 0.24, 0.1),
      s * 0.33,
      sy + 0.42,
      dz - 0.03
    );
    const hy = Math.min(b.roof - 0.22, sy + 0.86);
    parts.add(
      'helm',
      new THREE.SphereGeometry(0.14, 16, 12),
      s * 0.33,
      hy,
      dz - 0.02,
      0,
      0,
      0,
      1,
      1.06,
      1.12
    );
    parts.add(
      'tintedGlass',
      new THREE.SphereGeometry(0.143, 14, 8, 0, Math.PI, 1.2, 0.62),
      s * 0.33,
      hy,
      dz - 0.018,
      0,
      0,
      0,
      1,
      1.06,
      1.12
    );
    addBar(
      parts,
      vec3(s * 0.33 - 0.12, sy + 0.62, dz + 0.08),
      vec3(s * 0.33 - 0.05, sy + 0.2, dz + 0.12),
      0.02,
      'rubber'
    );
    addBar(
      parts,
      vec3(s * 0.33 + 0.12, sy + 0.62, dz + 0.08),
      vec3(s * 0.33 + 0.05, sy + 0.2, dz + 0.12),
      0.02,
      'rubber'
    );
  }

  parts.add('cockpit', new THREE.TorusGeometry(0.155, 0.017, 8, 22), 0.33, sy + 0.46, b.wt - 0.02, -0.35);
  parts.add('cockpit', B(xb * 1.7, 0.16, 0.36), 0, sy + 0.46, b.wt + 0.28);

  for (const s of [1, -1]) {
    addBar(
      parts,
      vec3(s * (b.rw - 0.02), sy, dz - 0.36),
      vec3(s * (b.rw - 0.07), b.roof - 0.08, dz - 0.36),
      0.021,
      'metal'
    );
    addBar(
      parts,
      vec3(s * (b.rw - 0.07), b.roof - 0.085, dz - 0.36),
      vec3(s * (b.rw - 0.08), b.roof - 0.085, b.wt - 0.02),
      0.021,
      'metal'
    );
    addBar(
      parts,
      vec3(s * (b.rw - 0.07), b.roof - 0.09, dz - 0.36),
      vec3(s * 0.5, sy + 0.1, b.rt - 0.1),
      0.02,
      'metal'
    );
  }

  addBar(
    parts,
    vec3(b.rw - 0.07, b.roof - 0.085, dz - 0.36),
    vec3(-b.rw + 0.07, b.roof - 0.085, dz - 0.36),
    0.021,
    'metal'
  );
  addBar(
    parts,
    vec3(b.rw - 0.06, sy + 0.05, dz - 0.38),
    vec3(-b.rw + 0.07, b.roof - 0.1, dz - 0.38),
    0.018,
    'metal'
  );

  // Front
  const lm = [];
  if (isModern) {
    patch(
      'tintedGlass',
      [
        [0.4, 0.632],
        [0.845, 0.652],
        [0.85, 0.752],
        [0.44, 0.705],
      ],
      0.01
    );
    patch(
      'lamps',
      [
        [0.455, 0.648],
        [0.845, 0.668],
        [0.846, 0.682],
        [0.458, 0.66],
      ],
      0.016,
      false,
      10,
      1
    );

    for (const s of [1, -1]) {
      for (const [x, r] of [
        [0.56, 0.026],
        [0.67, 0.031],
      ]) {
        const y = 0.686;
        const z = frontZ(b, x, y);
        parts.add(
          'metal',
          CYLINDER(r + 0.008, r + 0.008, 0.02, 18),
          s * x,
          y,
          z + 0.004,
          Math.PI / 2,
          0,
          s * 0.1
        );
        parts.add('lamps', new THREE.SphereGeometry(r, 14, 10), s * x, y, z + 0.002, 0, 0, 0, 1, 1, 0.55);

        if (r > 0.03) {
          lm.push([s * x, y, z]);
        }
      }
    }

    {
      const outline = new THREE.Shape();
      const n = 14;

      for (let i = 0; i <= n; i++) {
        const x = lerp(-W * 0.97, W * 0.97, i / n);
        const z = frontZ(b, x, 0.3) + 0.035;

        if (i) {
          outline.lineTo(x, z);
        } else {
          outline.moveTo(x, z);
        }
      }

      for (let i = n; i >= 0; i--) {
        const x = lerp(-W * 0.97, W * 0.97, i / n);
        outline.lineTo(x, frontZ(b, x, 0.3) - 0.26);
      }

      const geometry = new THREE.ExtrudeGeometry(outline, { depth: 0.016, bevelEnabled: false });
      geometry.rotateX(Math.PI / 2);
      parts.add('carbon', geometry, 0, 0.222, 0);
    }

    for (const s of [1, -1]) {
      parts.add(
        'carbon',
        roundedBox(0.2, 0.012, 0.13, 0.005),
        s * (W * 0.99),
        0.475,
        zf - 0.24,
        0.25,
        s * -0.28,
        s * -0.2
      );
      parts.add(
        'black',
        roundedBox(0.1, 0.05, 0.09, 0.02),
        s * (TW + 0.01),
        0.3,
        sp.axleZ[0] + b.arch + 0.1,
        0,
        s * -0.15
      );
    }

    parts.add(
      'rubber',
      new THREE.TorusGeometry(0.042, 0.013, 8, 16),
      0.36,
      0.285,
      frontZ(b, 0.36, 0.285) + 0.03
    );
    parts.add(
      'rubber',
      new THREE.TorusGeometry(0.042, 0.013, 8, 16),
      -0.36,
      0.285,
      frontZ(b, 0.36, 0.285) + 0.03
    );

    // Rear: slim lamps, slatted fender vents, diffuser and exhaust.
    const ty = ry - 0.115;
    patch(
      'tintedGlass',
      [
        [0.43, ty - 0.052],
        [0.875, ty - 0.035],
        [0.875, ty + 0.062],
        [0.46, ty + 0.042],
      ],
      0.01,
      true
    );
    patch(
      'rear',
      [
        [0.5, ty - 0.036],
        [0.87, ty - 0.018],
        [0.87, ty + 0.012],
        [0.51, ty - 0.006],
      ],
      0.016,
      true,
      10,
      1
    );
    patch(
      'rear',
      [
        [0.68, ty + 0.018],
        [0.87, ty + 0.028],
        [0.87, ty + 0.048],
        [0.7, ty + 0.036],
      ],
      0.016,
      true,
      8,
      1
    );
    patch(
      'reverse',
      [
        [0.47, ty - 0.004],
        [0.6, ty + 0.004],
        [0.6, ty + 0.028],
        [0.48, ty + 0.02],
      ],
      0.015,
      true,
      4,
      1
    );

    for (const s of [1, -1]) {
      for (let i = 0; i < 7; i++) {
        parts.add(
          'black',
          B(0.15, 0.01, 0.05),
          s * (W + 0.02),
          0.4 + i * 0.052,
          sp.axleZ[1] - b.arch - 0.1 - i * 0.004,
          -0.5,
          s * -0.12
        );
      }

      parts.add('plain', B(0.02, 0.4, 0.1), s * (TW - 0.015), 0.56, sp.axleZ[1] - b.arch - 0.06, 0, s * -0.1);
    }

    parts.add('carbon', roundedBox(W * 1.66, 0.018, 0.34, 0.008), 0, 0.262, zr + 0.19, -0.2);
    for (let i = -4; i <= 4; i++) {
      parts.add('carbon', B(0.012, 0.12, 0.3), i * 0.16, 0.25, zr + 0.17, -0.16);
    }

    parts.add('metal', CYLINDER(0.052, 0.05, 0.16, 20), 0, 0.37, zr + 0.02, Math.PI / 2, 0, 0, 1.45);
    parts.add('black', CYLINDER(0.042, 0.042, 0.165, 18), 0, 0.37, zr + 0.015, Math.PI / 2, 0, 0, 1.45);
  } else {
    const isJeep = b.style === 'jeep';
    const r = isJeep ? 0.105 : 0.092;
    const y = isJeep ? 0.92 : 0.672;
    const x = isJeep ? 0.7 : 0.6;

    for (const s of [1, -1]) {
      const z = frontZ(b, x, y);
      parts.add('metal', new THREE.TorusGeometry(r + 0.008, 0.014, 8, 28), s * x, y, z + 0.02);
      parts.add('metal', CYLINDER(r, r * 0.5, 0.05, 24), s * x, y, z - 0.005, -Math.PI / 2);
      parts.add(
        'lamps',
        new THREE.SphereGeometry(r * 0.97, 20, 10),
        s * x,
        y,
        z + 0.004,
        0,
        0,
        0,
        1,
        1,
        0.28
      );
      lm.push([s * x, y, z]);
      parts.add(
        'indicator',
        roundedBox(0.1, 0.045, 0.03, 0.01),
        s * (isJeep ? 0.74 : 0.62),
        y - (isJeep ? 0.17 : 0.15),
        frontZ(b, 0.7, y) + 0.012,
        0,
        s * 0.15
      );
      const ty = ry - (isJeep ? 0.22 : 0.12);
      const zb = rearZ(b, 0.66, ty);

      if (isJeep) {
        parts.add('rear', roundedBox(0.11, 0.2, 0.04, 0.02), s * 0.74, ty, zb - 0.015);
        parts.add('reverse', roundedBox(0.11, 0.06, 0.04, 0.015), s * 0.74, ty - 0.15, zb - 0.015);
      } else {
        parts.add('rear', roundedBox(0.24, 0.1, 0.035, 0.02), s * 0.57, ty, zb - 0.01, 0, s * -0.1);
        parts.add('reverse', roundedBox(0.08, 0.08, 0.036, 0.015), s * 0.37, ty, zb - 0.005);
      }
    }

    parts.add(
      isJeep ? 'black' : 'metal',
      roundedBox(W * 1.94, isJeep ? 0.15 : 0.085, isJeep ? 0.18 : 0.09, 0.03),
      0,
      isJeep ? 0.62 : 0.43,
      zf + (isJeep ? 0.04 : 0.0)
    );
    parts.add(
      isJeep ? 'black' : 'metal',
      roundedBox(W * 1.94, isJeep ? 0.15 : 0.085, isJeep ? 0.16 : 0.09, 0.03),
      0,
      isJeep ? 0.62 : 0.45,
      zr - (isJeep ? 0.02 : 0.0)
    );
    parts.add('metal', CYLINDER(0.032, 0.032, 0.2, 14), -0.38, b.sill + 0.04, zr + 0.0, Math.PI / 2);
    parts.add('black', CYLINDER(0.024, 0.024, 0.205, 12), -0.38, b.sill + 0.04, zr - 0.005, Math.PI / 2);
    parts.add('helm', B(0.4, 0.1, 0.008), 0, isJeep ? 0.72 : 0.54, zf + (isJeep ? 0.06 : 0.03));
    parts.add('helm', B(0.4, 0.1, 0.008), 0, isJeep ? 0.8 : 0.6, zr - 0.02);
  }

  for (const s of [1, -1]) {
    const z = b.cowl - 0.2;
    const y = interpolateProfile(b.belt, z) + 0.085;
    parts.add(
      isModern ? 'carbon' : 'plain',
      roundedBox(0.19, 0.11, 0.09, 0.035),
      s * (W + 0.1),
      y + 0.01,
      z,
      0,
      s * 0.12,
      s * 0.05
    );
    parts.add('metal', B(0.15, 0.08, 0.006), s * (W + 0.1), y + 0.01, z - 0.047, 0, s * 0.12);
    addBar(parts, vec3(s * (W - 0.05), y - 0.07, z + 0.02), vec3(s * (W + 0.06), y - 0.015, z), 0.012);

    for (const wz of isModern ? [sp.axleZ[0]] : sp.axleZ) {
      parts.add(
        isModern ? 'black' : 'rubber',
        B(0.23, b.sill * 0.72, 0.01),
        s * (sp.trackWidth + 0.02),
        b.sill * 0.74,
        wz - b.arch - 0.02,
        0.16
      );
    }
  }

  // Large two-element wing with end plates.
  if (b.wing === 'rally') {
    const z = zr + (b.sedan ? 0.12 : 0.02);
    const y = b.sedan ? 1.36 : 1.475;

    const foil = (w, c, th) => {
      const s = new THREE.Shape();
      s.moveTo(-c / 2, 0);
      s.quadraticCurveTo(-c * 0.3, -th, c * 0.1, -th * 0.7);
      s.lineTo(c / 2, 0.0);
      s.quadraticCurveTo(0, th * 0.35, -c / 2, 0);
      const geometry = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 6 });
      geometry.translate(0, 0, -w / 2);
      geometry.rotateY(Math.PI / 2);

      return geometry;
    };

    parts.add('carbon', foil(1.66, 0.3, 0.045), 0, y, z, 0.16);
    parts.add('carbon', foil(1.6, 0.22, 0.032), 0, y - 0.155, z + 0.06, 0.1);
    parts.add('carbon', foil(1.64, 0.1, 0.014), 0, y + 0.055, z - 0.165, 0.55);

    for (const s of [1, -1]) {
      const outline = new THREE.Shape();
      [
        [-0.24, -0.24],
        [0.16, -0.27],
        [0.24, -0.1],
        [0.22, 0.06],
        [-0.16, 0.115],
        [-0.24, 0.09],
      ].forEach((q, i) => (i ? outline.lineTo(...q) : outline.moveTo(...q)));
      const geometry = new THREE.ExtrudeGeometry(outline, { depth: 0.012, bevelEnabled: false });
      geometry.rotateY(-Math.PI / 2);
      parts.add('plain', geometry, s * 0.835 + 0.006, y - 0.01, z);

      if (b.sedan) {
        parts.add('carbon', B(0.018, 0.34, 0.15), s * 0.42, y - 0.2, z + 0.13, -0.25);
      } else {
        parts.add('carbon', B(0.018, 0.2, 0.3), s * 0.44, y - 0.12, z + 0.19, -0.55);
        parts.add('plain', roundedBox(0.03, 0.05, 0.34, 0.01), s * 0.6, b.roof - 0.02, b.rt - 0.04, 0.2);
      }
    }

    if (!b.sedan) {
      parts.add('plain', roundedBox(b.rw * 1.95, 0.028, 0.2, 0.01), 0, b.roof + 0.0, b.rt - 0.08, 0.12);
    }
  }

  if (b.wing === 'tail') {
    parts.add('plain', roundedBox(W * 1.62, 0.1, 0.035, 0.015), 0, 0.945, zr + 0.1, 0.45);
  }

  if (b.wing === 'rack') {
    const Y = b.roof + 0.1;
    for (const s of [1, -1]) {
      addBar(parts, vec3(s * 0.62, Y, b.wt - 0.12), vec3(s * 0.62, Y, b.rt + 0.1), 0.018);
      for (const z of [b.wt - 0.12, (b.wt + b.rt) / 2, b.rt + 0.1]) {
        addBar(parts, vec3(s * 0.62, b.roof - 0.01, z), vec3(s * 0.62, Y, z), 0.014);
      }
    }

    for (let i = 0; i < 7; i++) {
      const z = lerp(b.wt - 0.12, b.rt + 0.1, i / 6);
      addBar(parts, vec3(-0.62, Y, z), vec3(0.62, Y, z), 0.012);
    }

    parts.add('plain', roundedBox(0.46, 0.24, 0.32, 0.04), 0.24, Y + 0.14, -0.75);
    parts.add('cockpit', roundedBox(0.5, 0.16, 0.6, 0.06), -0.26, Y + 0.1, -0.9);

    for (const x of [-0.48, -0.16, 0.16, 0.48]) {
      parts.add('black', CYLINDER(0.088, 0.07, 0.08, 18), x, Y + 0.08, b.wt - 0.06, Math.PI / 2);
      parts.add(
        'lamps',
        new THREE.SphereGeometry(0.078, 14, 8),
        x,
        Y + 0.08,
        b.wt - 0.02,
        0,
        0,
        0,
        1,
        1,
        0.3
      );
    }

    addBar(
      parts,
      vec3(TW * 0.93, 0.8, b.cowl + 0.42),
      vec3(TW * 0.93, b.roof - 0.02, b.cowl - 0.24),
      0.03,
      'black',
      10
    );
    parts.add('black', CYLINDER(0.05, 0.05, 0.13, 12), TW * 0.93, b.roof + 0.04, b.cowl - 0.24);
    const f = zf + 0.1;
    addBar(parts, vec3(-W * 0.82, 0.52, f), vec3(W * 0.82, 0.52, f), 0.032, 'black', 10);

    for (const s of [1, -1]) {
      addBar(parts, vec3(s * 0.44, 0.5, f), vec3(s * 0.44, 1.06, f - 0.02), 0.028, 'black', 10);
    }

    addBar(parts, vec3(-0.44, 1.06, f - 0.02), vec3(0.44, 1.06, f - 0.02), 0.028, 'black', 10);
    parts.add('metal', CYLINDER(0.05, 0.05, 0.34, 12), 0, 0.62, f + 0.02, 0, 0, Math.PI / 2);
    parts.add('tyres', new THREE.TorusGeometry(0.29, 0.115, 10, 28), 0, 1.0, zr - 0.14);
    parts.add('rim', CYLINDER(0.19, 0.19, 0.06, 18), 0, 1.0, zr - 0.15, Math.PI / 2);

    for (const s of [1, -1]) {
      parts.add('black', roundedBox(0.12, 0.04, 1.5, 0.015), s * (TW - 0.04), b.sill - 0.03, 0);
    }
  }

  if (b.scoop) {
    const z = b.wt - 0.3;
    parts.add('plain', roundedBox(0.36, 0.075, 0.3, 0.03), 0, b.roof + 0.045, z);
    parts.add('black', B(0.29, 0.042, 0.02), 0, b.roof + 0.052, z + 0.145);
  }

  addBar(parts, vec3(-0.25, b.roof, b.rt + 0.35), vec3(-0.27, b.roof + 0.42, b.rt + 0.15), 0.005);
  addBar(parts, vec3(0.18, b.roof, b.rt + 0.5), vec3(0.17, b.roof + 0.3, b.rt + 0.38), 0.005);

  for (const s of [1, -1]) {
    const h0 = hb(b.cowl);
    addBar(
      parts,
      vec3(s * 0.3 - 0.16, h0 + 0.03, b.cowl + 0.085),
      vec3(s * 0.3 + 0.16, lerp(h0, b.roof, 0.3) + 0.035, lerp(b.cowl, b.wt, 0.3) + 0.09),
      0.007
    );
  }

  // Night lamp pod.
  const pod = new THREE.Group();
  const pp = new Parts();

  if (id !== 'badak') {
    const z = zf - 0.3;
    const y = hb(z) + 0.08;
    pp.add('black', roundedBox(W * 1.06, 0.13, 0.2, 0.05), 0, y - 0.01, z - 0.05);

    for (const x of [-0.345, -0.115, 0.115, 0.345]) {
      pp.add('black', CYLINDER(0.1, 0.085, 0.1, 20), x, y + 0.02, z + 0.02, Math.PI / 2);
      pp.add('lamps', new THREE.SphereGeometry(0.088, 16, 8), x, y + 0.02, z + 0.06, 0, 0, 0, 1, 1, 0.3);
    }

    const g = pp.build();
    for (const m in g) {
      const e = new THREE.Mesh(g[m], M[m]);
      e.castShadow = true;
      pod.add(e);
    }
  }

  pod.visible = false;
  chassis.add(pod);
  const g = parts.build();

  for (const m in g) {
    put(g[m], m);
  }

  // Wheels
  const wg = buildWheelGeometry(sp);
  const wheels = [0, 1, 2, 3].map(i => {
    const st = new THREE.Group();
    const sg = new THREE.Group();
    st.add(sg);

    for (const m in wg) {
      const e = new THREE.Mesh(wg[m], M[m]);
      e.castShadow = true;
      e.userData.wheel = 1;
      sg.add(e);
    }

    if (i % 2) {
      sg.scale.x = -1;
    }

    st.position.set(i % 2 ? -sp.trackWidth : sp.trackWidth, sp.r, sp.axleZ[i >> 1]);
    chassis.add(st);

    return { steerGroup: st, spinGroup: sg };
  });

  // Lamp glow (sprites) and contact shadow.
  const [c, x] = createCanvas(64, 64);
  const gradient = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.2, 'rgba(255,255,255,.5)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,.12)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gradient;
  x.fillRect(0, 0, 64, 64);
  const gt = new THREE.CanvasTexture(c);

  const flare = (col, X, Y, Z, s) => {
    const material = new THREE.SpriteMaterial({
      map: gt,
      color: col,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0,
      fog: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.set(X, Y, Z);
    sprite.scale.setScalar(s);
    chassis.add(sprite);

    return sprite;
  };

  const fF = lm.map(([X, Y, Z]) => flare('#fff0cc', X, Y, Z + 0.1, 1.4));
  const fB = [1, -1].map(s => flare('#ff2a14', s * W * 0.8, ry - (isModern ? 0.115 : 0.15), zr - 0.06, 0.8));
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 3.5, (zf - zr) * 1.16),
    new THREE.MeshBasicMaterial({
      map: gt,
      color: 0,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  group.add(mesh);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const nU = vec3(0, 1, 0);

  return {
    group,
    chassis,
    wheels,
    M,
    uniforms: own,
    lampPod: pod,
    spec: sp,
    shape: b,
    blob: mesh,
    exhaust: vec3(isModern ? 0 : -0.38, isModern ? 0.37 : b.sill + 0.04, zr - 0.15),
    // Dents: body vertices near the impact are pushed in and crumpled; the original shape is kept for
    // repairs.
    ...createDents(chassis, own),
    setMud(v, col) {
      own.uDirt.value = v;
      if (col) {
        own.uDirtColor.value.set(col);
      }
    },
    lights(on, brake, rev) {
      M.lamps.emissiveIntensity = on ? 3 : 0.35;
      M.rear.emissiveIntensity = brake ? 3.2 : on ? 1 : 0.22;
      M.reverse.emissiveIntensity = rev ? 2.5 : 0.08;

      fF.forEach(s => {
        s.material.opacity = on ? 0.85 : 0;
        s.visible = on;
      });

      fB.forEach(s => {
        s.visible = brake || on;
        s.material.opacity = brake ? 0.85 : 0.3;
      });
    },
    // Copy the physics state to the model.
    sync(c, x = c.x, y = c.y, z = c.z) {
      const left = c.left;
      const u = c.up;
      const forward = c.forward;
      matrix.set(
        left[0],
        u[0],
        forward[0],
        0,
        left[1],
        u[1],
        forward[1],
        0,
        left[2],
        u[2],
        forward[2],
        0,
        0,
        0,
        0,
        1
      );
      chassis.quaternion.setFromRotationMatrix(matrix);
      group.position.set(x, y, z);

      wheels.forEach((w, i) => {
        const k = c.wheels[i];
        w.steerGroup.position.y = sp.r + clamp(k.compression - c.staticCompression, -0.13, 0.2);
        w.steerGroup.rotation.y = i < 2 ? c.steer : 0;
        w.spinGroup.rotation.x = (i % 2 ? 1 : 1) * k.rotation;
      });

      const h = (c.wheels[0].y + c.wheels[1].y + c.wheels[2].y + c.wheels[3].y) / 4 - y;
      mesh.position.y = h + 0.03;
      nU.set(c.nx || 0, 1, c.nz || 0).normalize();
      quaternion.setFromUnitVectors(vec3(0, 1, 0), nU);
      mesh.quaternion
        .setFromAxisAngle(vec3(1, 0, 0), -Math.PI / 2)
        .premultiply(new THREE.Quaternion().setFromAxisAngle(vec3(0, 1, 0), c.yaw))
        .premultiply(quaternion);
      mesh.material.opacity = 0.62 * clamp(1 + h * 1.2, 0.1, 1) * (1 - 0.35 * uniforms.uNight.value);
    },
    dispose() {
      group.traverse(o => {
        if (o.geometry) {
          o.geometry.dispose();
        }
      });
      for (const k in M) {
        M[k].dispose();
      }

      texture.dispose();
      gt.dispose();
      group.removeFromParent();
    },
  };
}
