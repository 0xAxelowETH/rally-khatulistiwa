// Loads the cockpit models and textures.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { vec3 } from '../core/vec3.js';
import { loadCharm } from './mirror-charm.js';

export let charmReady = null;

export function vec3From(a) {
  return vec3(a[0], a[1], a[2]);
}

export const loadedCockpits = {};
export let cockpitTextures = null;
let texturesLoading = null;

function decodeCockpit(q) {
  const s = atob(q.d);
  const u = new Uint8Array(s.length);

  for (let i = 0; i < u.length; i++) {
    u[i] = s.charCodeAt(i);
  }

  const buf = u.buffer;
  const B = { i: q.i, bh: q.bh, b: {} };

  for (const k in q.b) {
    const [nv, nf, o0] = q.b[k].n;
    let o = o0;

    const am = (T, n) => {
      const r = new T(buf, o, n);
      o += (r.byteLength + 3) & ~3;
      return r;
    };

    B.b[k] = {
      nv,
      nf,
      copies: q.b[k].copies,
      p: am(Int16Array, nv * 3),
      u: am(Uint16Array, nv * 2),
      ix: am(Uint16Array, nf * 3),
      n: am(Int8Array, nv * 3),
      ao: am(Uint8Array, nv),
      b: am(Uint8Array, nv),
      t: am(Uint8Array, nv),
    };
  }

  return B;
}

function loadTexture(f) {
  return new Promise(ok => {
    const image = new Image();
    image.onload = () => ok(image);
    image.onerror = () => ok(null);
    image.src = `assets/images/${f}.jpg`;
  });
}

function loadCockpitTextures(low) {
  return cockpitTextures
    ? Promise.resolve(cockpitTextures)
    : texturesLoading ||
        (texturesLoading = Promise.all(['cockpit', 'cockpit-normal', 'cockpit-tiles'].map(loadTexture)).then(
          ([a, n, u]) => {
            texturesLoading = null;
            if (!a) {
              return null;
            }

            const kc = im => {
              if (!low || !im || im.width < 1500) {
                return im;
              }

              const [c, x] = createCanvas(1024, 1024);
              x.imageSmoothingQuality = 'high';
              x.drawImage(im, 0, 0, 1024, 1024);

              return c;
            };

            const tk = (im0, w) => {
              const im = kc(im0);
              let t;

              if (im) {
                t = new THREE.Texture(im);
              } else {
                t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
              }

              if (w) {
                t.colorSpace = THREE.SRGBColorSpace;
              }

              t.anisotropy = 8;
              t.needsUpdate = true;

              return t;
            };

            // Material tiles: eight 256 px cells become a texture array, so they can repeat without
            // bleeding into their neighbours.
            const S = u ? 256 : 1;
            const d = new Uint8Array(S * S * 32).fill(128);

            if (u) {
              const [, x] = createCanvas(1024, 512);
              x.drawImage(u, 0, 0, 1024, 512);

              for (let k = 0; k < 8; k++) {
                const q = x.getImageData((k & 3) * 256, (k >> 2) * 256, 256, 256).data;
                for (let y = 0; y < 256; y++) {
                  d.set(q.subarray((255 - y) * 1024, (256 - y) * 1024), (k * 256 + y) * 1024);
                }
              }
            }

            const texture = new THREE.DataArrayTexture(d, S, S, 8);
            texture.format = THREE.RGBAFormat;
            texture.type = THREE.UnsignedByteType;
            texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
            texture.magFilter = THREE.LinearFilter;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            texture.generateMipmaps = true;
            texture.anisotropy = 4;
            texture.needsUpdate = true;

            return (cockpitTextures = { a: tk(a, 1), n: tk(n), u: texture });
          }
        ));
}

export function isCockpitReady(id, low) {
  return !!(loadedCockpits[id + (low ? '-low' : '')] || {}).i && !!cockpitTextures;
}

export function loadCockpit(id, low) {
  const k = id + (low ? '-low' : '');
  if (!loadedCockpits[k]) {
    loadedCockpits[k] = fetch(`assets/models/cockpit-${k}.json`)
      .then(r => {
        if (!r.ok) {
          throw r.status;
        }

        return r.json();
      })
      .then(q => {
        loadedCockpits[k] = decodeCockpit(q);
      })
      .catch(() => {
        delete loadedCockpits[k];
      });
  }

  return Promise.all([
    loadedCockpits[k].i ? 1 : loadedCockpits[k],
    loadCockpitTextures(low),
    loadCharm().then(v => {
      charmReady = v;
    }),
  ]).then(() => isCockpitReady(id, low));
}
