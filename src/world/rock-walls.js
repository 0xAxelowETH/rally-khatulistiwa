// Rock faces that follow the road, displaced by the relief of the rock tiles.
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { noise2D } from '../core/noise.js';
import { createRockMaterial, sampleRelief } from '../render/rock-material.js';

export function buildRockWalls(world) {
  const track = world.track;
  if (!track.rockWalls || !track.rockWalls.length) {
    return;
  }

  const lap = track.def.ground === 'rock' ? 1 : 0;
  const material = createRockMaterial(track.def);
  world.disposables.push(material);
  const EDGE_STEPS = [0.06, 0.16, 0.32, 0.55, 0.78, 1];

  track.rockWalls.forEach((b, nb) => {
    const columns = b.columns;
    const NK = columns.length;
    const uo = nb * 7.31;
    const POT = 40;
    const hasUpperWall = columns.some(k => k.hb > 0.6);

    for (let c0 = 0; c0 < NK - 1; c0 += POT) {
      const c1 = Math.min(NK - 1, c0 + POT);
      const P = [];
      const G = [];
      const S = [];
      const I = [];
      const J = [];
      let hm = 0;
      let hn = 0;

      for (let c = c0; c <= c1; c++) {
        hm = Math.max(hm, columns[c].h);
        hn = Math.max(hn, columns[c].hb);
      }

      if (hm < 0.5) {
        continue;
      }

      const NR = Math.max(3, Math.min(18, Math.ceil(hm / 0.95)));
      const NB = hasUpperWall ? Math.max(2, Math.min(12, Math.ceil(hn / 1.05))) : 0;
      let mx = 0;
      let mz = 0;
      let M = 0;

      const points = (x, y, z, h, ao, v, front, k, uu) => {
        P.push(x, y, z);
        G.push(h, ao, lap, -k.nx);
        S.push(uu, v, front, k.nz);
      };

      for (let c = c0; c <= c1; c++) {
        const k = columns[c];
        const uu = k.u + uo;
        const ed = smoothstep(0, 5, Math.min(c, NK - 1 - c));
        mx += k.x;
        mz += k.z;
        const n0 = P.length;
        const ao0 = 1 / (1 + world.shade(k.x, k.z) * 0.35);
        let ax, ay, az;

        const front = (N, h, reverse, y0, uv) => {
          const e2 = ed * smoothstep(0.3, 2.2, h);
          for (let r = 0; r <= N; r++) {
            const f = r / N;
            const v = h * f;
            const z1 = sampleRelief(lap, uv, v);
            const z2 = sampleRelief(lap, uv + 7.44, v + 12 - h);
            const z = lerp(z1, z2, h < 11.5 ? smoothstep(0.38, 0.62, f) : 0);
            const d =
              (z * (lap ? 0.66 : 0.74) + 0.25) * e2 * lerp(1, 0.55, smoothstep(0.8, 1, f)) -
              (lap ? 0.1 : 0.07) * v +
              (r ? 0 : 0.3) -
              reverse;
            ax = k.x + k.nx * d;
            ay = y0 + v;
            az = k.z + k.nz * d;
            points(
              ax,
              ay,
              az,
              h,
              ao0 * lerp(0.62, 1, smoothstep(0, 0.22, f)) * clamp(1 + z * 0.16, 0.72, 1.12),
              v,
              1,
              k,
              uv
            );
          }
        };

        front(NR, k.h, 0, k.y, uu);
        const y1 = k.y + k.h;

        if (hasUpperWall) {
          const bx = ax;
          const bz = az;
          const L = Math.max(0.3, k.b - 0.4);
          points(bx - k.nx * 0.3, y1 + 0.08, bz - k.nz * 0.3, k.h, ao0, k.h + 0.3, 0.5, k, uu);
          points(
            lerp(bx, k.x - k.nx * L, 0.55),
            y1 + 0.12 + (noise2D(k.x * 0.4, k.z * 0.4) - 0.5) * 0.35 * smoothstep(1, 4, L),
            lerp(bz, k.z - k.nz * L, 0.55),
            k.h,
            ao0,
            k.h + 2,
            0,
            k,
            uu
          );
          front(NB, k.hb, k.b, y1 + 0.02, uu + 11.3);
        }

        const ux = ax;
        const uy = ay;
        const uz = az;
        const ty = y1 + k.hb;

        for (const f of EDGE_STEPS) {
          const t = k.t * f;
          const x = ux - k.nx * t;
          const z = uz - k.nz * t;
          const g = track.grid(x, z);
          const q = smoothstep(0.35, 1, f);
          points(
            x,
            lerp(
              uy + 0.03 * t + (noise2D(x * 0.5, z * 0.5) - 0.5) * 0.4 * smoothstep(0, 0.3, f),
              f === 1 ? Math.min(g, ty + 2) - 0.25 : Math.max(g + 0.06, uy - 0.4),
              q
            ),
            z,
            k.h,
            ao0,
            ty - k.y + t,
            f < 0.1 ? 0.55 : 0,
            k,
            uu
          );
        }

        M = (P.length - n0) / 3;
      }

      const n = c1 - c0;
      for (let c = 0; c < n; c++) {
        for (let r = 0; r < M - 1; r++) {
          const a = c * M + r;
          const d = a + M;
          I.push(a, d, a + 1, a + 1, d, d + 1);
        }
      }

      const R2 = [];
      const iB = NR + 1;
      const iC = hasUpperWall ? NR + 3 + NB + 1 : NR + 1;

      for (let r = 0; r < NR; r += 2) {
        R2.push(r);
      }

      R2.push(NR);
      if (hasUpperWall) {
        R2.push(iB + 1);
        for (let r = 0; r < NB; r += 2) {
          R2.push(iB + 2 + r);
        }

        R2.push(iB + 2 + NB);
      }

      R2.push(iC + 2, M - 1);
      for (let c = 0; c < n; c += 2) {
        const e = Math.min(n, c + 2);
        for (let q = 0; q < R2.length - 1; q++) {
          const a = c * M + R2[q];
          const a1 = c * M + R2[q + 1];
          const d = e * M + R2[q];
          const d1 = e * M + R2[q + 1];
          J.push(a, d, a1, a1, d, d1);
        }
      }

      // The face has to point outwards.
      const geometry = new THREE.BufferGeometry();
      const F = (q, k) => new THREE.Float32BufferAttribute(q, k);
      geometry.setAttribute('position', F(P, 3));
      geometry.setAttribute('aG', F(G, 4));
      geometry.setAttribute('aS', F(S, 4));
      geometry.setIndex(I);
      geometry.computeVertexNormals();
      const k = columns[c0 + (n >> 1)];
      const normals = geometry.attributes.normal;
      const o = ((n >> 1) * M + (NR >> 1)) * 3;

      if (normals.array[o] * k.nx + normals.array[o + 2] * k.nz < 0) {
        for (let i = 0; i < normals.array.length; i++) {
          normals.array[i] *= -1;
        }

        for (const L of [I, J]) {
          for (let i = 0; i < L.length; i += 3) {
            const t = L[i + 1];
            L[i + 1] = L[i + 2];
            L[i + 2] = t;
          }
        }
      }

      const full = I.length;
      geometry.setIndex(I.concat(J));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      world.group.add(mesh);
      world.disposables.push(geometry);
      (world.wall = world.wall || []).push({
        g: geometry,
        m: mesh,
        full,
        all: full + J.length,
        x: mx / (n + 1),
        z: mz / (n + 1),
      });
    }
  });
}

/** Distance: detailed up close, half density further away. */
export function updateRockWalls(world, cam) {
  for (const d of world.wall || []) {
    const distance = Math.hypot(d.x - cam.x, d.z - cam.z);
    const n = distance < 62 + world.quality.detailDistance;
    d.g.setDrawRange(n ? 0 : d.full, n ? d.full : d.all - d.full);
    d.m.castShadow = distance < 60;
  }
}
