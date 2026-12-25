// Wheels and small parts of the procedural cars.
import * as THREE from 'three';
import { vec3 } from '../../core/vec3.js';

export class Parts {
  constructor() {
    this.m = {};
  }

  add(material, g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    if (g.index) {
      g = g.toNonIndexed();
    } else {
      g = g.clone();
    }

    g.applyMatrix4(
      new THREE.Matrix4().compose(
        vec3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        vec3(sx, sy, sz)
      )
    );
    (this.m[material] || (this.m[material] = [])).push(g);
    return this;
  }

  build() {
    const o = {};
    for (const k in this.m) {
      const geometry = new THREE.BufferGeometry();
      for (const [n, s] of [
        ['position', 3],
        ['normal', 3],
        ['uv', 2],
      ]) {
        const l = this.m[k].map(g => g.attributes[n].array);
        const a = new Float32Array(l.reduce((p, q) => p + q.length, 0));
        let q = 0;

        for (const v of l) {
          a.set(v, q);
          q += v.length;
        }

        geometry.setAttribute(n, new THREE.BufferAttribute(a, s));
      }

      o[k] = geometry;
    }

    return o;
  }
}

export function B(w, h, d) {
  return new THREE.BoxGeometry(w, h, d);
}

export function CYLINDER(a, b, h, n = 14) {
  return new THREE.CylinderGeometry(a, b, h, n);
}

export function roundedBox(w, h, d, r = 0.03) {
  const s = new THREE.Shape();
  const a = w / 2 - r;
  const b = h / 2 - r;
  s.absarc(a, b, r, 0, Math.PI / 2);
  s.absarc(-a, b, r, Math.PI / 2, Math.PI);
  s.absarc(-a, -b, r, Math.PI, Math.PI * 1.5);
  s.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
  const geometry = new THREE.ExtrudeGeometry(s, {
    depth: d - 0.02,
    bevelEnabled: true,
    bevelSize: 0.01,
    bevelThickness: 0.01,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geometry.translate(0, 0, -d / 2 + 0.01);

  return geometry;
}

export function addBar(p, a, b, r, material = 'black', n = 6) {
  const d = b.clone().sub(a);
  const g = CYLINDER(r, r, d.length(), n);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(vec3(0, 1, 0), d.clone().normalize()));
  const m = a.clone().add(b).multiplyScalar(0.5);
  p.add(material, g, m.x, m.y, m.z);
}

/** Gravel tyre with block tread and a multi-spoke rim. */
export function buildWheelGeometry(sp) {
  const parts = new Parts();
  const isJeep = sp.id === 'badak';
  const r = sp.r;
  const w = isJeep ? 0.27 : 0.225;
  const ri = r * (isJeep ? 0.56 : 0.67);
  const pr = [
    [ri, -w * 0.4],
    [r * 0.8, -w * 0.52],
    [r * 0.92, -w * 0.5],
    [r * 0.975, -w * 0.42],
    [r * 0.985, -w * 0.3],
    [r * 0.985, w * 0.3],
    [r * 0.975, w * 0.42],
    [r * 0.92, w * 0.5],
    [r * 0.8, w * 0.52],
    [ri, w * 0.4],
  ].map(q => new THREE.Vector2(...q));
  parts.add('tyres', new THREE.LatheGeometry(pr, 36), 0, 0, 0, 0, 0, Math.PI / 2);
  const n = isJeep ? 20 : 30;

  for (let i = 0; i < n; i++) {
    for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / n) * 6.283;
      parts.add(
        'tyres',
        B(w * 0.27, 0.022, r * 0.12),
        s * w * 0.15,
        Math.cos(a) * r * 0.992,
        Math.sin(a) * r * 0.992,
        a,
        0,
        0
      );
      parts.add(
        'tyres',
        B(w * 0.2, 0.024, r * 0.1),
        s * w * 0.39,
        Math.cos(a + 0.1) * r * 0.984,
        Math.sin(a + 0.1) * r * 0.984,
        a + 0.1,
        0,
        s * -0.22
      );
    }
  }

  parts.add(
    'rim',
    new THREE.LatheGeometry(
      [
        [ri * 1.03, -w * 0.44],
        [ri * 0.95, -w * 0.38],
        [ri * 0.92, w * 0.1],
        [ri * 0.955, w * 0.36],
        [ri * 1.0, w * 0.42],
        [ri * 1.045, w * 0.455],
        [ri * 1.045, w * 0.4],
      ].map(q => new THREE.Vector2(...q)),
      36
    ),
    0,
    0,
    0,
    0,
    0,
    -Math.PI / 2
  );
  const k = sp.id === 'kancil' ? 8 : isJeep ? 8 : 12;

  for (let i = 0; i < k; i++) {
    const a = (i / k) * 6.283;
    const outline = new THREE.Shape();
    const w0 = ri * (k > 8 ? 0.075 : 0.13);
    const w1 = ri * (k > 8 ? 0.055 : 0.09);
    outline.moveTo(-w0, ri * 0.16);
    outline.lineTo(-w1, ri * 0.95);
    outline.lineTo(w1, ri * 0.95);
    outline.lineTo(w0, ri * 0.16);
    const geometry = new THREE.ExtrudeGeometry(outline, {
      depth: 0.022,
      bevelEnabled: true,
      bevelSize: 0.005,
      bevelThickness: 0.008,
      bevelSegments: 1,
    });
    geometry.rotateY(Math.PI / 2);
    geometry.rotateZ(-0.12);
    geometry.translate(w * 0.22, 0, 0);
    geometry.rotateX(a);
    parts.add('rim', geometry);
  }

  parts.add('rim', CYLINDER(ri * 0.24, ri * 0.28, 0.05, 18), w * 0.27, 0, 0, 0, 0, Math.PI / 2);
  parts.add('metal', CYLINDER(ri * 0.1, ri * 0.1, 0.07, 6), w * 0.3, 0, 0, 0, 0, Math.PI / 2);

  for (let i = 0; i < 5; i++) {
    const a = i * 1.257;
    parts.add(
      'metal',
      CYLINDER(0.011, 0.011, 0.06, 6),
      w * 0.29,
      Math.cos(a) * ri * 0.19,
      Math.sin(a) * ri * 0.19,
      0,
      0,
      Math.PI / 2
    );
  }

  parts.add('brake', CYLINDER(ri * 0.76, ri * 0.76, 0.022, 28), -w * 0.06, 0, 0, 0, 0, Math.PI / 2);
  parts.add('black', CYLINDER(ri * 0.93, ri * 0.93, 0.01, 22), -w * 0.22, 0, 0, 0, 0, Math.PI / 2);

  return parts.build();
}
