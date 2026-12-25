// Mountain stream and waterfall.
import * as THREE from 'three';
import { lerp } from '../core/math.js';
import { createWaterMaterial } from '../render/water-material.js';

export function buildStream(world, river) {
  const track = world.track;
  const sin = Math.sin(river.heading);
  const cos = Math.cos(river.heading);
  const COLUMNS = [-1, -0.62, 0, 0.62, 1];
  const tj = river.tj;
  const bag = [[-river.L[1], river.L[0]]];

  if (tj) {
    const q = tj.v0 * tj.side;
    bag.length = 0;

    if (tj.side < 0) {
      bag.push([-river.L[1], q - 1.2], [q - 0.6, river.L[0]]);
    } else {
      bag.push([-river.L[1], q + 0.6], [q + 1.2, river.L[0]]);
    }
  }

  const material =
    world.waterMaterial || (world.waterMaterial = createWaterMaterial(track.def.col.water, false));
  material.side = THREE.DoubleSide;

  for (const [a, b] of bag) {
    const n = Math.ceil((b - a) / 1.5);
    const P = [];
    const N = [];
    const D = [];
    const K = [];
    const I = [];
    let jr = 0;
    let y0 = 0;

    for (let i = 0; i <= n; i++) {
      const v = lerp(a, b, i / n);
      let [y, hw, off] = track.flowAt(river, v);

      if (tj && Math.abs(v) > tj.v0 - 3.2 && Math.abs(v) <= tj.v0) {
        y = river.water;
      }
      if (tj && Math.abs(v) > tj.v0 && Math.abs(v) < tj.v0 + 3.2) {
        y = river.water + river.fall;
      }

      const d = i ? Math.abs(y - y0) : 0;
      jr += Math.hypot(d, (b - a) / n);
      y0 = y;
      const [y1] = track.flowAt(river, v + 1.5);
      const [y2] = track.flowAt(river, v - 1.5);
      const ms = Math.min(1, Math.abs(y1 - y2) / 3);
      const l = hw + 1.2;

      for (const k of COLUMNS) {
        const u = off + k * l;
        P.push(river.x - cos * v + sin * u, y - Math.abs(k) * 0.02, river.z + sin * v + cos * u);
        N.push(0, 1, 0);
        D.push(1);
        K.push(jr, k, ms, 0);
      }

      if (i) {
        for (let k = 0; k < 4; k++) {
          const e = i * 5 + k;
          I.push(e - 5, e - 4, e, e - 4, e + 1, e);
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    const F = (q, k) => new THREE.Float32BufferAttribute(q, k);
    geometry.setAttribute('position', F(P, 3));
    geometry.setAttribute('normal', F(N, 3));
    geometry.setAttribute('aD', F(D, 1));
    geometry.setAttribute('aK', F(K, 4));
    geometry.setIndex(I);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 1;
    mesh.receiveShadow = true;
    world.group.add(mesh);
    world.disposables.push(geometry);
  }
}
