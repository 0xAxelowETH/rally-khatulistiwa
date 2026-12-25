// Collects vertices, normals, UVs and colours into one buffer geometry.
import * as THREE from 'three';
import { vec3 } from '../core/vec3.js';

export class GeometryBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.colors = [];
    this.weights = [];
    this.indices = [];
  }

  vertex(p, n, u, v, c, w = 0) {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.uvs.push(u, v);
    this.colors.push(c[0], c[1], c[2]);
    this.weights.push(w);

    return this.positions.length / 3 - 1;
  }

  triangle(a, b, c) {
    this.indices.push(a, b, c);
  }

  quad(a, b, c, d) {
    this.indices.push(a, b, c, a, c, d);
  }

  uv(cell, u, v) {
    return [((cell % 4) + 0.012 + u * 0.976) / 4, 1 - ((cell >> 2) + 1 - (0.012 + v * 0.976)) / 3];
  }

  /** Leaf card whose normals spread from the centre of the canopy. */
  card(cell, center, nor, w, h, rotation, col, sway, from) {
    const z = nor.clone().normalize();
    const x = vec3(z.z, 0, -z.x);

    if (x.lengthSq() < 0.01) {
      x.set(1, 0, 0);
    }

    x.normalize();
    const y = z.clone().cross(x);
    const cosRotation = Math.cos(rotation);
    const sinRotation = Math.sin(rotation);
    const X = x.clone().multiplyScalar(cosRotation).addScaledVector(y, sinRotation);
    const Y = y.clone().multiplyScalar(cosRotation).addScaledVector(x, -sinRotation);
    const id = [];

    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const p = center
        .clone()
        .addScaledVector(X, (a * w) / 2)
        .addScaledVector(Y, (b * h) / 2);
      const n = from
        ? p
            .clone()
            .sub(from)
            .normalize()
            .lerp(vec3(0, 1, 0), 0.25)
            .normalize()
        : z;
      const [u, v] = this.uv(cell, (a + 1) / 2, (b + 1) / 2);
      id.push(this.vertex(p, n, u, v, col, sway));
    }

    this.quad(...id);
  }

  /** Curved frond. */
  strip(cell, base, dir, len, w, droop, col, sway, seg = 4, fold = 0.18) {
    const h = vec3(dir.x, 0, dir.z).normalize();
    const sd = vec3(h.z, 0, -h.x);
    let pr = null;
    let p = base.clone();
    let a = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));

    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      const ww = w / 2;
      const up = vec3(-h.x * Math.sin(a), Math.cos(a), -h.z * Math.sin(a));

      const id = [-1, 0, 1].map(q => {
        const v = p
          .clone()
          .addScaledVector(sd, q * ww)
          .addScaledVector(up, -Math.abs(q) * ww * fold * 2);
        const [u, vv] = this.uv(cell, (q + 1) / 2, t);
        const k = 0.72 + 0.42 * t;
        return this.vertex(
          v,
          up
            .clone()
            .addScaledVector(sd, q * 0.5)
            .lerp(vec3(0, 1, 0), 0.3)
            .normalize(),
          u,
          vv,
          col.map(c => c * k),
          sway * t * t
        );
      });

      if (pr) {
        this.quad(pr[0], pr[1], id[1], id[0]);
        this.quad(pr[1], pr[2], id[2], id[1]);
      }

      pr = id;
      const st = len / seg;
      p = p
        .clone()
        .addScaledVector(h, Math.cos(a) * st)
        .add(vec3(0, Math.sin(a) * st, 0));
      a -= droop / seg;
    }
  }

  tube(pts, rad, sides, col, sway = 0, cell = 5, vs = 1) {
    let pr = null;
    pts.forEach((p, i) => {
      const id = [];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * 6.2832;
        const n = vec3(Math.cos(a), 0, Math.sin(a));
        const [u, v] = this.uv(cell, k / sides, ((i / Math.max(1, pts.length - 1)) * vs) % 1.0001);
        const s = 0.78 + 0.22 * Math.cos(a * 2 + i);
        id.push(
          this.vertex(
            p.clone().addScaledVector(n, rad[i]),
            n,
            u,
            v,
            col.map(c => c * s),
            (sway * i) / pts.length
          )
        );
      }

      if (pr) {
        for (let k = 0; k < sides; k++) {
          this.quad(pr[k], id[k], id[k + 1], pr[k + 1]);
        }
      }

      pr = id;
    });
  }

  /** Prop atlas cell: 0 planks, 1 corrugated iron, 2 arrow, 3 white. */
  box(x, y, z, w, h, d, col, uv = [2, 0], ry = 0, sway = 0) {
    const cos = Math.cos(ry);
    const sin = Math.sin(ry);
    const P = (a, b, e) =>
      vec3(x + (a * w * cos + e * d * sin) / 2, y + (b * h) / 2, z + (-a * w * sin + e * d * cos) / 2);
    const N = (a, b, e) => vec3(a * cos + e * sin, b, -a * sin + e * cos);

    for (const [n, q, W, H] of [
      [
        [0, 0, 1],
        [
          [-1, -1, 1],
          [1, -1, 1],
          [1, 1, 1],
          [-1, 1, 1],
        ],
        w,
        h,
      ],
      [
        [0, 0, -1],
        [
          [1, -1, -1],
          [-1, -1, -1],
          [-1, 1, -1],
          [1, 1, -1],
        ],
        w,
        h,
      ],
      [
        [1, 0, 0],
        [
          [1, -1, 1],
          [1, -1, -1],
          [1, 1, -1],
          [1, 1, 1],
        ],
        d,
        h,
      ],
      [
        [-1, 0, 0],
        [
          [-1, -1, -1],
          [-1, -1, 1],
          [-1, 1, 1],
          [-1, 1, -1],
        ],
        d,
        h,
      ],
      [
        [0, 1, 0],
        [
          [-1, 1, 1],
          [1, 1, 1],
          [1, 1, -1],
          [-1, 1, -1],
        ],
        w,
        d,
      ],
      [
        [0, -1, 0],
        [
          [-1, -1, -1],
          [1, -1, -1],
          [1, -1, 1],
          [-1, -1, 1],
        ],
        w,
        d,
      ],
    ]) {
      const nn = N(...n);
      const id = q.map((v, k) => {
        const a = k === 1 || k === 2 ? 1 : 0;
        const b = k > 1 ? 1 : 0;
        const full = uv[1];
        const u = full ? a : uv[0] === 3 ? 0.5 : Math.min(1, W / 2.6) * a;
        const vv = full ? b : uv[0] === 3 ? 0.5 : Math.min(1, H / 2.6) * b;

        return this.vertex(P(...v), nn, (uv[0] + 0.01 + u * 0.98) / 4, 0.01 + vv * 0.98, col, sway);
      });

      this.quad(...id);
    }
  }

  poly(pts, col, cell, uvs) {
    const n = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0])).normalize();
    const id = pts.map((p, i) =>
      this.vertex(p, n, (cell + 0.01 + uvs[i][0] * 0.98) / 4, 0.01 + uvs[i][1] * 0.98, col)
    );

    for (let i = 1; i < id.length - 1; i++) {
      this.triangle(id[0], id[i], id[i + 1]);
    }
  }

  ball(x, y, z, r, col, seg = 6, sy = 1, uv = [0.995, 0.5]) {
    const id = [];
    for (let i = 0; i <= 4; i++) {
      for (let k = 0; k <= seg; k++) {
        const a = (i / 4) * Math.PI;
        const b = (k / seg) * 6.2832;
        const n = vec3(Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b));
        id.push(this.vertex(vec3(x + n.x * r, y + n.y * r * sy, z + n.z * r), n, ...uv, col));
      }
    }

    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < seg; k++) {
        const a = i * (seg + 1) + k;
        const b = a + seg + 1;
        this.quad(id[a], id[a + 1], id[b + 1], id[b]);
      }
    }
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    const F = (a, n) => new THREE.Float32BufferAttribute(a, n);
    geometry.setAttribute('position', F(this.positions, 3));
    geometry.setAttribute('normal', F(this.normals, 3));
    geometry.setAttribute('uv', F(this.uvs, 2));
    geometry.setAttribute('color', F(this.colors, 3));
    geometry.setAttribute('aW', F(this.weights, 1));
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();

    return geometry;
  }
}
