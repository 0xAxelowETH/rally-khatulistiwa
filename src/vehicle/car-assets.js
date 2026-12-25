// Loads car models and paint textures.
import * as THREE from 'three';
import { CAR_SCHEMES } from './paint-schemes.js';

/**
 * Solid materials: linear colour, roughness, metalness, mud response (same order as the Blender export
 * script).
 */
export const SOLID_MATERIALS = [
  [[0.018, 0.018, 0.02], 0.5, 0.05, 0.8],
  [[0.012, 0.012, 0.013], 0.42, 0, 0.8],
  [[0.02, 0.021, 0.023], 0.3, 0.25, 0.7],
  [[0.36, 0.31, 0.28], 0.32, 0.9, 0.6],
  [[0.75, 0.02, 0.02], 0.5, 0, 0.8],
  [[0.8, 0.82, 0.84], 0.03, 1, 0.35],
  [[0.8, 0.84, 0.88], 0.08, 0.9, 0.3],
  [[0.022, 0.022, 0.024], 0.8, 0, 0],
  [[0.03, 0.03, 0.034], 0.85, 0, 0],
  [[0.75, 0.74, 0.7], 0.8, 0, 0],
  [[0.8, 0.8, 0.78], 0.25, 0, 0],
  [[0.7, 0.7, 0.69], 0.38, 0, 0],
  [[0.015, 0.018, 0.022], 0.07, 0.1, 0],
  null,
  [[0.4, 0.39, 0.38], 0.34, 0.9, 0.5],
  null,
  [[0.018, 0.018, 0.018], 0.86, 0, 1.35],
];
export const models = {};
export const paintTextures = {};
const pending = {};

function loadOnce(k, f) {
  return (
    pending[k] ||
    (pending[k] = f()
      .catch(() => null)
      .then(v => {
        delete pending[k];
        return v;
      }))
  );
}

function loadModel(f) {
  return models[f]
    ? Promise.resolve(models[f])
    : loadOnce('model:' + f, () =>
        fetch(`assets/models/car-${f}.json`)
          .then(r => {
            if (!r.ok) {
              throw r.status;
            }

            return r.json();
          })
          .then(q => {
            const s = atob(q.d);
            const u = new Uint8Array(s.length);

            for (let i = 0; i < u.length; i++) {
              u[i] = s.charCodeAt(i);
            }

            return (models[f] = decodeModel(q, u.buffer));
          })
      );
}

function loadPaintTexture(f) {
  return paintTextures[f]
    ? ((paintTextures[f].t = performance.now()), Promise.resolve(paintTextures[f]))
    : loadOnce('paint:' + f, () =>
        new Promise((ok, no) => {
          const image = new Image();
          image.onload = () => ok(image);
          image.onerror = no;
          image.src = `assets/images/paint-${f}.jpg`;
        }).then(im => {
          const texture = new THREE.Texture(im);
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = 8;
          texture.needsUpdate = true;

          for (const k of Object.keys(paintTextures)) {
            if (Object.keys(paintTextures).length > 3 && !paintTextures[k].n) {
              paintTextures[k].texture.dispose();
              delete paintTextures[k];
            }
          }

          return (paintTextures[f] = { texture: texture, n: 0 });
        })
      );
}

/** Bytes -> arrays per material group. */
function decodeModel(q, buf) {
  const B = { i: q.i };
  for (const b in q.parts) {
    B[b] = {};
    for (const g in q.parts[b]) {
      const [nv, nf, o0, uv] = q.parts[b][g];
      let o = o0;

      const take = (T, n) => {
        const r = new T(buf, o, n);
        o += (r.byteLength + 3) & ~3;
        return r;
      };

      const p = take(Int16Array, nv * 3);
      const n = take(Int8Array, nv * 3);
      const ao = take(Uint8Array, nv);
      const x = uv ? take(Uint16Array, nv * 2) : take(Uint8Array, nv);
      const ix = take(nv < 65536 ? Uint16Array : Uint32Array, nf * 3);

      B[b][g] = {
        p: Float32Array.from(p, v => v / 8000),
        n: Float32Array.from(n, v => v / 127),
        ao,
        x,
        uv,
        ix,
      };
    }
  }

  return B;
}

export function modelKey(id, low) {
  return id + (low ? '-low' : '');
}

export function paintKey(id, paint) {
  return id + '-' + CAR_SCHEMES[id][paint % CAR_SCHEMES[id].length];
}

export function isCarReady(id, paint, low) {
  return !CAR_SCHEMES[id] || !!(models[modelKey(id, low)] && paintTextures[paintKey(id, paint)]);
}

export function loadCar(id, paint, low) {
  return isCarReady(id, paint, low)
    ? Promise.resolve(true)
    : Promise.all([loadModel(modelKey(id, low)), loadPaintTexture(paintKey(id, paint))]).then(
        a => !!(a[0] && a[1])
      );
}
