// Barrier tape, catch fences and guard rails.
import * as THREE from 'three';
import { lerp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { GeometryBuilder } from './geometry-builder.js';
import { propAssets, propsMaterial } from './prop-assets.js';

/** Builds long strips using cells of the new atlas. */
class StripBuilder extends GeometryBuilder {
  cells(n, u, v) {
    const [a, b, c, d] = propAssets.r[n];
    return [lerp(a, c, 0.01 + u * 0.98), lerp(b, d, 0.03 + v * 0.94)];
  }

  block(x, y, z, w, h, d, col, n = 'white', ry = 0) {
    const k = this.uvs.length;
    const [a, b, c, e] = propAssets.r[n];
    this.box(x, y, z, w, h, d, col, [3, 0], ry);
    const P = this.positions.length / 3 - 24;

    for (let i = 0; i < 24; i++) {
      const q =
        n === 'white'
          ? [0.5, 0.5]
          : [(i & 3) === 1 || (i & 3) === 2 ? 0.12 : 0.02, (i & 3) > 1 ? 0.55 : 0.05];
      this.uvs[k + i * 2] = lerp(a, c, q[0]);
      this.uvs[k + i * 2 + 1] = lerp(b, e, q[1]);

      if (this.positions[(P + i) * 3 + 1] < y) {
        for (let j = 0; j < 3; j++) {
          this.colors[(P + i) * 3 + j] *= 0.6;
        }
      }
    }
  }
}

/** Red-and-white barrier tape on wooden stakes, guard rails above drops. */
export function buildFences(world) {
  const track = world.track;
  const attach = g => {
    const mesh = new THREE.Mesh(g.build(), propsMaterial);
    mesh.castShadow = mesh.receiveShadow = true;
    world.group.add(mesh);
    world.disposables.push(mesh.geometry);
  };

  for (const [a, b, d] of track.tape || []) {
    const strip = new StripBuilder();
    let pr = null;
    let k = 0;

    for (let s = a; s <= b; s += 0.8, k++) {
      const point = track.pointAt(s, d);
      const y = track.grid(point.x, point.z);
      const post = k % 5 === 0;
      const sag = Math.sin(((k % 5) / 5) * Math.PI) * 0.13;

      if (track.near(point.x, point.z, track.halfWidth + 2.6)) {
        pr = null;
        continue;
      }

      if (post) {
        const t = 0.85 + ((k * 0.37) % 1) * 0.3;
        strip.block(
          point.x,
          y + 0.42,
          point.z,
          0.055,
          1.16,
          0.055,
          [t, t * 0.95, t * 0.88],
          'floor',
          point.heading + k
        );
        strip.block(point.x, y + 1.02, point.z, 0.062, 0.13, 0.062, [0.8, 0.16, 0.03]);
      }

      const n = vec3(Math.cos(point.heading), 0.15, -Math.sin(point.heading)).normalize();
      const at = h => [vec3(point.x, y + 0.84 - sag + h, point.z)];

      for (const e of [1, -1]) {
        const nn = n.clone().multiplyScalar(e);
        const id = [0, 0.1].map(h =>
          strip.vertex(at(h)[0].addScaledVector(nn, 0.032), nn, 0, 0, [1, 1, 1], post ? 0 : 234 / 255)
        );

        if (pr) {
          const q = pr[e];
          const u = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ].map(([x, z]) => strip.cells('tape', x, z));
          const P = i => vec3(strip.positions[i * 3], strip.positions[i * 3 + 1], strip.positions[i * 3 + 2]);
          const B = [q[0], id[0], id[1], q[1]].map((i, j) =>
            strip.vertex(P(i), nn, u[j][0], u[j][1], [1, 1, 1], strip.weights[i])
          );
          strip.quad(...(e > 0 ? B : B.reverse()));
        }

        (pr2 => pr2)(0);
        (strip._n = strip._n || {})[e] = id;
      }

      pr = strip._n;
      strip._n = null;
    }

    if (strip.indices.length) {
      attach(strip);
    }
  }

  if (track.flood) {
    const strip = new StripBuilder();
    const y0 = track.flood.y;

    for (let s = Math.ceil(track.flood.s0 / 8) * 8, k = 0; s < track.flood.s1; s += 8, k++) {
      for (const sg of [1, -1]) {
        const point = track.pointAt(s, sg * (track.halfWidth + 0.75));
        const y = track.grid(point.x, point.z);

        if (y > y0 - 0.12) {
          continue;
        }

        const c = sg > 0 ? [0.86, 0.07, 0.04] : [1.0, 0.66, 0.03];
        const t = 0.8 + ((k * 0.61) % 1) * 0.35;
        const h = 1.35 + ((k * 0.37) % 1) * 0.14;
        const cos = Math.cos(point.heading);
        const nz = -Math.sin(point.heading);
        strip.block(
          point.x,
          (y + y0 + h) / 2,
          point.z,
          0.055,
          y0 + h - y,
          0.055,
          [t * 0.92, t * 0.8, t * 0.48],
          'white',
          point.heading + k
        );
        strip.block(point.x, y0 + h - 0.06, point.z, 0.075, 0.14, 0.075, c, 'white', point.heading + k);
        const n = vec3(Math.sin(point.heading), 0, Math.cos(point.heading));
        const dr = -sg;
        const P = [
          vec3(point.x, y0 + h - 0.14, point.z),
          vec3(point.x + cos * dr * 0.52, y0 + h - 0.3, point.z + nz * dr * 0.52),
          vec3(point.x, y0 + h - 0.5, point.z),
        ];
        const m = [0.5, 0.5];

        for (const e of [1, -1]) {
          const u = strip.cells('white', ...m);
          const id = P.map((q, i) =>
            strip.vertex(
              q.clone().addScaledVector(n, e * 0.006),
              n.clone().multiplyScalar(e),
              u[0],
              u[1],
              c,
              i === 1 ? 252 / 255 : 0
            )
          );
          strip.indices.push(...(e > 0 === dr > 0 ? [id[0], id[2], id[1]] : [id[0], id[1], id[2]]));
        }
      }
    }

    if (strip.indices.length) {
      attach(strip);
    }
  }

  for (const [a, b, d] of track.rail || []) {
    const strip = new StripBuilder();
    const sg = Math.sign(d);

    const PF = [
      [0.36, -0.012, -0.5],
      [0.4, 0.03, 0.1],
      [0.455, 0.065, 0.35],
      [0.51, 0.03, -0.1],
      [0.545, -0.004, 0],
      [0.58, 0.03, 0.3],
      [0.635, 0.065, 0.45],
      [0.69, 0.03, 0.6],
      [0.73, -0.012, 0.9],
    ];

    let pr = null;
    let k = 0;

    for (let s = a; s <= b; s += 1, k++) {
      const point = track.pointAt(s, d);
      const y = track.grid(point.x, point.z);
      const nx = Math.cos(point.heading) * sg;
      const nz = -Math.sin(point.heading) * sg;
      const pos = (h, o) => vec3(point.x + nx * o, y + h, point.z + nz * o);

      if (k % 2 === 0) {
        strip.block(
          point.x - nx * 0.13,
          y + 0.22,
          point.z - nz * 0.13,
          0.1,
          1.02,
          0.16,
          [0.5, 0.51, 0.51],
          'weatheredWood',
          point.heading
        );
        strip.block(
          point.x - nx * 0.05,
          y + 0.545,
          point.z - nz * 0.05,
          0.09,
          0.2,
          0.12,
          [0.4, 0.41, 0.41],
          'weatheredWood',
          point.heading
        );

        if (k % 8 === 0) {
          const c = k % 16 ? [0.95, 0.1, 0.05] : [0.95, 0.95, 0.92];
          strip.block(
            point.x + nx * 0.02,
            y + 0.8,
            point.z + nz * 0.02,
            0.05,
            0.1,
            0.1,
            c,
            'white',
            point.heading
          );
        }
      }

      const cur = PF.map(([h, o, ny]) => [pos(h, o), vec3(nx, ny, nz).normalize(), pos(h, o - 0.012)]);
      if (pr) {
        for (let q = 0; q < PF.length - 1; q++) {
          const u0 = ((k - 1) % 2) / 2;
          const u1 = u0 + 0.5;
          const v0 = q / 8;
          const v1 = (q + 1) / 8;
          const A = [
            [pr[q], u0, v0],
            [cur[q], u1, v0],
            [cur[q + 1], u1, v1],
            [pr[q + 1], u0, v1],
          ];
          const id = A.map(([c, u, v]) =>
            strip.vertex(c[0], c[1], ...strip.cells('rail', u, v), [1.05, 1.05, 1.05])
          );
          strip.quad(...(sg > 0 ? id : id.reverse()));
        }
      }

      pr = cur;
    }

    for (const s of [a, a + k - 1]) {
      const point = track.pointAt(s, d);
      const y = track.grid(point.x, point.z);
      const nx = Math.cos(point.heading) * sg;
      const nz = -Math.sin(point.heading) * sg;
      strip.block(
        point.x + nx * 0.03,
        y + 0.545,
        point.z + nz * 0.03,
        0.12,
        0.4,
        0.1,
        [0.85, 0.3, 0.04],
        'weatheredWood',
        point.heading
      );
    }

    attach(strip);
  }
}
