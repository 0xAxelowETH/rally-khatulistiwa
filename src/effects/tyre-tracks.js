// Tyre marks on the road.
import * as THREE from 'three';
import { patchMaterial } from '../render/materials.js';
import { FADE_FRAGMENT } from './particles.js';

export class TyreTracks {
  constructor(scene, n = 260) {
    this.capacity = n;
    this.strips = [0, 1, 2, 3].map(() => {
      const geometry = new THREE.BufferGeometry();
      const I = [];

      for (let i = 0; i < n - 1; i++) {
        const a = i * 2;
        I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }

      const p = FADE_FRAGMENT(n * 2, 3);
      const c = FADE_FRAGMENT(n * 2, 4);
      geometry.setAttribute('position', p);
      geometry.setAttribute('color', c);
      geometry.setIndex(I);
      const m = patchMaterial(
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          forceSinglePass: true,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
        null,
        'trackPrint'
      );
      const mesh = new THREE.Mesh(geometry, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      scene.add(mesh);

      return { g: geometry, p, c, e: mesh, i: 0, lx: 0, lz: 0, on: 0 };
    });
  }

  /** px, pz: sideways direction. */
  push(k, x, y, z, px, pz, w, a, col) {
    const t = this.strips[k];
    const distance = Math.hypot(x - t.lx, z - t.lz);

    if (distance < 0.42) {
      return;
    }
    if (distance > 3) {
      a = 0;
    }

    const capacity = this.capacity;
    const i = t.i;
    const P = t.p.array;
    const C = t.c.array;
    const j = i * 6;
    P[j] = x - px * w;
    P[j + 1] = y;
    P[j + 2] = z - pz * w;
    P[j + 3] = x + px * w;
    P[j + 4] = y;
    P[j + 5] = z + pz * w;

    for (let q = 0; q < 2; q++) {
      const h = (i * 2 + q) * 4;
      C[h] = col[0];
      C[h + 1] = col[1];
      C[h + 2] = col[2];
      C[h + 3] = a;
    }

    // Continue from the start: copy the last point.
    t.lx = x;
    t.lz = z;
    t.i = i + 1;

    if (t.i >= capacity) {
      for (let q = 0; q < 6; q++) {
        P[q] = P[(capacity - 1) * 6 + q];
      }

      for (let q = 0; q < 8; q++) {
        C[q] = C[(capacity - 1) * 8 + q];
      }

      t.i = 1;
    }

    for (let q = 0; q < 2; q++) {
      C[(t.i * 2 + q) * 4 + 3] = 0;
    }

    if (t.i + 1 < capacity) {
      for (let q = 0; q < 2; q++) {
        C[((t.i + 1) * 2 + q) * 4 + 3] = 0;
      }
    }

    for (let q = 0; q < 2; q++) {
      P[t.i * 6 + q * 3] = x;
      P[t.i * 6 + q * 3 + 1] = y;
      P[t.i * 6 + q * 3 + 2] = z;
    }

    t.p.needsUpdate = t.c.needsUpdate = true;
  }

  clear() {
    for (const t of this.strips) {
      t.c.array.fill(0);
      t.p.array.fill(0);
      t.i = 0;
      t.c.needsUpdate = t.p.needsUpdate = true;
    }
  }
}
