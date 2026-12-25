// Dents of the procedural cars.
import { clamp } from '../../core/math.js';
import { noise2D } from '../../core/noise.js';

/** Dents: used by both the built-in and the modelled cars. */
export function createDents(chassis, own) {
  return {
    dent(px, py, pz, nx, ny, nz, f) {
      const k = clamp((f - 2.2) / 11, 0, 1) * 0.34;
      if (k < 0.012) {
        return;
      }

      const H = own.uHit.value;
      let j = 0;

      for (let i = 1; i < 4; i++) {
        if (H[i].w < H[j].w) {
          j = i;
        }
      }

      H[j].set(px, py, pz, Math.min(1, H[j].w * 0.4 + k * 3));
      chassis.traverse(o => {
        if (!o.isMesh || o.userData.wheel || o.isSprite) {
          return;
        }

        const geometry = o.geometry;
        const positions = geometry.attributes.position;
        const normals = geometry.attributes.normal;

        if (!geometry.userData.p0) {
          geometry.userData.p0 = positions.array.slice();
          geometry.userData.n0 = normals.array.slice();
        }

        const a = positions.array;
        const b = geometry.userData.p0;
        const n = normals.array;
        let ch = false;

        for (let i = 0; i < a.length; i += 3) {
          const dx = a[i] - px;
          const dy = a[i + 1] - py;
          const dz = a[i + 2] - pz;
          const d2 = dx * dx + dy * dy * 1.3 + dz * dz;

          if (d2 > 1.1) {
            continue;
          }

          const w = Math.exp(-d2 * 3.4);
          const u = noise2D(b[i] * 7 + 9, b[i + 1] * 9 + b[i + 2] * 7);
          const v = noise2D(b[i + 2] * 13 + 3, b[i] * 11 - b[i + 1] * 9);
          const m = k * w * (0.55 + 0.9 * u);
          const mx = 0.42;
          const ox = a[i] + nx * m + (v - 0.5) * k * w * 0.5;
          const oy = a[i + 1] + (u - 0.62) * k * w * 0.75;
          const oz = a[i + 2] + nz * m + (u - 0.5) * k * w * 0.5;

          if (Math.hypot(ox - b[i], oy - b[i + 1], oz - b[i + 2]) > mx) {
            continue;
          }

          a[i] = ox;
          a[i + 1] = oy;
          a[i + 2] = oz;
          n[i] += (v - 0.5) * w * k * 7;
          n[i + 1] += (u - 0.5) * w * k * 7;
          n[i + 2] += (noise2D(b[i] * 9, b[i + 2] * 9 + 40) - 0.5) * w * k * 7;
          const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
          n[i] /= l;
          n[i + 1] /= l;
          n[i + 2] /= l;
          ch = true;
        }

        if (ch) {
          positions.needsUpdate = normals.needsUpdate = true;
        }
      });
    },
    repair() {
      own.uHit.value.forEach(v => v.set(0, 0, 0, 0));
      chassis.traverse(o => {
        const u = o.geometry && o.geometry.userData;
        if (u && u.p0) {
          o.geometry.attributes.position.array.set(u.p0);
          o.geometry.attributes.normal.array.set(u.n0);
          o.geometry.attributes.position.needsUpdate = o.geometry.attributes.normal.needsUpdate = true;
        }
      });
    },
  };
}
