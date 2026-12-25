// Wiper movement and the glass area they clean.
import * as THREE from 'three';
import { lerp } from '../core/math.js';

export const WINDOW_GLSL = /* glsl */ `
  uniform vec3 uSunLocal;
  uniform vec2 uWindowRect[3];
  uniform vec4 uSideWindow0, uSideWindow1;
  // the sun only enters through the windscreen and side windows, so the beam moves when the car turns
  float sunIn(vec3 p) {
    vec3 d = uSunLocal;
    float v = 0.0;
    vec2 A = uWindowRect[0];
    vec2 e = uWindowRect[1] - uWindowRect[0];
    float den = d.z * e.y - d.y * e.x;
    if (abs(den) > 1e-4) {
      float t = ((A.x - p.z) * e.y - (A.y - p.y) * e.x) / den;
      float h = dot(vec2(p.z + t * d.z, p.y + t * d.y) - A, e) / dot(e, e);
      float w = mix(uWindowRect[2].x, uWindowRect[2].y, h);
      float s = 0.012 + t * 0.012;
      if (t > 0.0) v = smoothstep(-s, s, w - abs(p.x + t * d.x)) * smoothstep(-s * 2.0, s * 2.0, h)
        * smoothstep(-s * 2.0, s * 2.0, 1.0 - h);
    }
    if (abs(d.x) > 1e-3) {
      float t = (sign(d.x) * uSideWindow0.x - p.x) / d.x;
      float h = (p.y + t * d.y - uSideWindow0.y) / (uSideWindow0.z - uSideWindow0.y);
      float z = p.z + t * d.z;
      float s = 0.012 + t * 0.012;
      if (t > 0.0) v = max(v, smoothstep(-s * 3.0, s * 3.0, h) * smoothstep(-s * 3.0, s * 3.0, 1.0 - h)
        * smoothstep(-s, s, mix(uSideWindow1.x, uSideWindow1.y, h) - z)
          * smoothstep(-s, s, z - mix(uSideWindow1.z, uSideWindow1.w, h)));
    }
    return v;
  }
`;
export const cockpitShared = { WINDOWS: WINDOW_GLSL };

/**
 * Wipers: two arms whose blades follow the curved glass, with the shape computed while moving. They run in
 * the rain, or for two strokes after mud hits the windscreen.
 */
export class Wipers {
  static halfWidth = [
    { x: -0.52, La: 0.34, Lb: 0.235 },
    { x: 0.16, La: 0.315, Lb: 0.2 },
  ];
  static T0 = 0.2;
  static T1 = 1.72;

  constructor(chassis, I) {
    const n = (this.n = 9);
    const geometry = new THREE.BufferGeometry();
    const N = 16 * n;
    const X = [];
    const kd = I.kd;
    this.kd = kd;
    this.fk = (x, y) =>
      kd[0] - (y - kd[1]) * kd[2] + kd[3] * (y - kd[4]) ** 2 - kd[5] * (Math.abs(x) / 0.65) ** 2.2 + I.l0;
    this.y0 = 0.955 + I.wz;
    this.pj = Math.sqrt(1 + kd[2] * kd[2]);
    this.positions = new Float32Array(N * 3);
    this.normals = new Float32Array(N * 3);

    for (let w = 0, b = 0; w < 4; w++, b += n * 4) {
      for (let i = 0; i < n - 1; i++) {
        for (let s = 0; s < 4; s++) {
          const a = b + i * 4 + s;
          const c = b + i * 4 + ((s + 1) % 4);
          X.push(a, c, a + 4, c, c + 4, a + 4);
        }
      }
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3));
    geometry.setIndex(X);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ color: '#0b0c0d', roughness: 0.5, side: THREE.DoubleSide })
    );
    this.mesh.frustumCulled = false;
    chassis.add(this.mesh);
    this.phase = 0;
    this.P = 1.3;
    this.stop = 99;
    this.lit = 0;
    this.draw();
  }

  draw() {
    const n = this.n;
    const positions = this.positions;
    const normals = this.normals;
    const pj = this.pj;
    const th = Wipers.T0 + (Wipers.T1 - Wipers.T0) * (0.5 - 0.5 * Math.cos(this.phase * 6.2832));
    let b = 0;

    for (const w of Wipers.halfWidth) {
      for (let k = 0; k < 2; k++) {
        const cos = Math.cos(th);
        const sin = Math.sin(th);
        const tx = w.x + cos * w.La;
        const ty = sin * w.La;
        const a2 = th - 0.16;
        const dx = Math.cos(a2);
        const dy = Math.sin(a2);
        const nx = k ? -dy : -sin;
        const ny = k ? dx : cos;

        for (let i = 0; i < n; i++) {
          const u = i / (n - 1);
          const v = (u * 2 - 1) * w.Lb;
          const x = k ? tx + dx * v : w.x + cos * w.La * u;
          const y = k ? ty + dy * v : sin * w.La * u;
          const h = k ? 0.008 : 0.012 + 0.022 * Math.sin(u * 3.14);
          const r = k ? 0.0055 : lerp(0.0065, 0.0035, u);
          const yy = this.y0 + y / pj;
          const zz = this.fk(x, yy) + h;

          for (let q = 0; q < 4; q++) {
            const sa = q === 0 || q === 3 ? -1 : 1;
            const sb = q < 2 ? -1 : 1;
            const j = (b + i * 4 + q) * 3;
            const Y = yy + (ny * r * sa) / pj;
            positions[j] = x + nx * r * sa;
            positions[j + 1] = Y;
            positions[j + 2] = zz - (Y - yy) * this.kd[2] + sb * r;
            normals[j] = nx * sa * 0.7;
            normals[j + 1] = ny * sa * 0.3 + 0.4 * sb;
            normals[j + 2] = 0.8 * sb;
          }
        }

        b += n * 4;
      }
    }

    const attributes = this.mesh.geometry.attributes;
    attributes.position.needsUpdate = attributes.normal.needsUpdate = true;
  }

  updateWipers(dt, rain) {
    this.lit = Math.max(0, this.lit - dt);
    this.P = rain > 0.55 ? 1.05 : 1.45;
    const wanted = rain > 0.06 || this.lit > 0;

    if (wanted || this.phase > 0) {
      const phase = this.phase;
      this.phase += dt / this.P;
      this.stop = 0;

      if (this.phase >= 1) {
        this.phase = wanted ? this.phase - 1 : 0;
        this.clicks = 1;
      }

      if (phase < 0.5 && this.phase >= 0.5) {
        this.clicks = 1;
      }

      this.draw();
    } else {
      this.stop = Math.min(99, this.stop + dt);
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}
