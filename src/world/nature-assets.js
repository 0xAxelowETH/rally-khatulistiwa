// Plants, rocks and wood modelled and photographed in Blender.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { loadImage } from '../core/load-image.js';
import { renderOptions } from '../core/render-options.js';
import { createAtlasLeafMaterial, objectTypes } from './vegetation.js';

export let natureAssets = null;

/** Colour (jpg) + opacity (jpg) -> one RGBA texture. */
async function mergeRgba(name, split, onProgress) {
  const [a, b] = await Promise.all([
    loadImage(`assets/images/${name}.jpg`),
    loadImage(`assets/images/${name}-alpha.jpg`),
  ]);
  onProgress();
  const w = (a.naturalWidth / split) | 0;
  const h = (a.naturalHeight / split) | 0;
  const [c, g] = createCanvas(w, h);

  const x = im => {
    g.drawImage(im, 0, 0, w, h);
    return g.getImageData(0, 0, w, h).data;
  };

  const D = new Uint8Array(x(a).buffer);
  const A = x(b);

  for (let i = 3; i < D.length; i += 4) {
    D[i] = A[i - 3];
  }

  c.width = c.height = 1;
  const texture = new THREE.DataTexture(D, w, h, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  return texture;
}

export function loadNature(small, onProgress = () => {}) {
  let n = 0;
  const p = () => onProgress(++n / 4);
  const k = small ? 2 : 1;
  return Promise.all([
    fetch('assets/models/nature.json')
      .then(r => {
        if (!r.ok) {
          throw r.status;
        }

        return r.json();
      })
      .then(q => {
        p();
        return q;
      }),
    mergeRgba('nature', k, p),
    mergeRgba('trees', k, p),
    mergeRgba('forest', k, p),
  ])
    .then(([q, nature, tree, jungle]) => {
      const s = atob(q.d);
      const u = new Uint8Array(s.length);

      for (let i = 0; i < u.length; i++) {
        u[i] = s.charCodeAt(i);
      }

      natureAssets = { m: q.m, buf: u.buffer, nature, tree, jungle };
      if (objectTypes) {
        renderOptions.assetsChanged = 1;
      }

      // Arrived late (slow network): used from the next stage onwards.
      return true;
    })
    .catch(error => {
      console.warn('Could not load the nature assets', error);
      return false;
    });
}

function buildGeometry([nv, nf, o0, sk]) {
  let o = o0;
  const buf = natureAssets.buf;

  const L = (T, n) => {
    const r = new T(buf, o, n);
    o += (r.byteLength + 3) & ~3;
    return r;
  };

  const p = L(Int16Array, nv * 3);
  const n = L(Int8Array, nv * 3);
  const t = L(Uint16Array, nv * 2);
  const c = L(Uint8Array, nv * 3);
  const w = L(Uint8Array, nv);
  const f = L(Uint16Array, nf * 3);
  const geometry = new THREE.BufferGeometry();
  const A = (a, k) => new THREE.BufferAttribute(a, k);
  geometry.setAttribute(
    'position',
    A(
      Float32Array.from(p, v => v * sk),
      3
    )
  );
  geometry.setAttribute(
    'normal',
    A(
      Float32Array.from(n, v => v / 127),
      3
    )
  );
  geometry.setAttribute(
    'uv',
    A(
      Float32Array.from(t, (v, i) => (i & 1 ? 1 - v / 65535 : v / 65535)),
      2
    )
  );
  geometry.setAttribute(
    'color',
    A(
      Float32Array.from(c, v => v / 170),
      3
    )
  );
  geometry.setAttribute(
    'aW',
    A(
      Float32Array.from(w, v => v / 255),
      1
    )
  );
  geometry.setIndex(A(f.slice(), 1));
  geometry.computeBoundingSphere();

  return geometry;
}

/**
 * Every image card is trimmed to its content: empty borders are no longer drawn (cheaper) and neighbouring
 * cells do not bleed in as white lines.
 */
function cardBounds(t, u0, v0, u1, v1) {
  const K = t.cells || (t.cells = new Map());
  const k = [u0, v0, u1, v1].map(v => v.toFixed(3)).join();

  if (K.has(k)) {
    return K.get(k);
  }

  const { data: D, width: w, height: h } = t.image;
  const x0 = Math.floor(u0 * w);
  const x1 = Math.ceil(u1 * w);
  const y0 = Math.floor(v0 * h);
  const y1 = Math.ceil(v1 * h);
  let a = x1;
  let b = y1;
  let c = x0;
  let d = y0;

  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      if (D[(y * w + x) * 4 + 3] > 40) {
        if (x < a) {
          a = x;
        }
        if (x > c) {
          c = x;
        }

        if (y < b) {
          b = y;
        }
        if (y > d) {
          d = y;
        }
      }
    }
  }

  const m = 5;
  const r =
    c > a && d > b
      ? [
          Math.max(u0, (a - m) / w),
          Math.max(v0, (b - m) / h),
          Math.min(u1, (c + m) / w),
          Math.min(v1, (d + m) / h),
        ]
      : null;
  K.set(k, r);

  return r;
}

export function trimCards(g, t) {
  if (!t || !t.image || !t.image.data) {
    return g;
  }

  const U = g.attributes.uv.array;
  const A = ['position', 'normal', 'color', 'aW'].map(n => g.attributes[n]).filter(Boolean);
  const I = g.index.array;
  const n = U.length / 2;
  const p = Int32Array.from({ length: n }, (_, i) => i);

  const f = i => {
    while (p[i] !== i) {
      i = p[i] = p[p[i]];
    }

    return i;
  };

  for (let i = 0; i < I.length; i += 3) {
    p[f(I[i])] = f(I[i + 1]);
    p[f(I[i + 2])] = f(I[i + 1]);
  }

  const map = new Map();
  for (let i = 0; i < n; i++) {
    const r = f(i);
    (map.get(r) || map.set(r, []).get(r)).push(i);
  }

  for (const L of map.values()) {
    if (L.length !== 4) {
      continue;
    }

    const x = L.map(i => U[i * 2]);
    const y = L.map(i => U[i * 2 + 1]);
    const u0 = Math.min(...x);
    const u1 = Math.max(...x);
    const v0 = Math.min(...y);
    const v1 = Math.max(...y);

    if (u1 - u0 < 0.02 || v1 - v0 < 0.02) {
      continue;
    }

    const S = [-1, -1, -1, -1];
    L.forEach(i => {
      const a = (U[i * 2] - u0) / (u1 - u0);
      const b = (U[i * 2 + 1] - v0) / (v1 - v0);

      if (Math.min(a, 1 - a) < 0.02 && Math.min(b, 1 - b) < 0.02) {
        S[(a > 0.5 ? 1 : 0) + (b > 0.5 ? 2 : 0)] = i;
      }
    });

    if (S.includes(-1)) {
      continue;
    }

    const q = cardBounds(t, u0, v0, u1, v1);
    if (!q) {
      continue;
    }

    const V = A.map(at => S.map(i => [...at.array.subarray(i * at.itemSize, (i + 1) * at.itemSize)]));
    S.forEach((i, c) => {
      const u = c & 1 ? q[2] : q[0];
      const v = c & 2 ? q[3] : q[1];
      const a = (u - u0) / (u1 - u0);
      const b = (v - v0) / (v1 - v0);
      U[i * 2] = u;
      U[i * 2 + 1] = v;
      A.forEach((at, k) => {
        for (let j = 0; j < at.itemSize; j++) {
          at.array[i * at.itemSize + j] =
            (V[k][0][j] * (1 - a) + V[k][1][j] * a) * (1 - b) + (V[k][2][j] * (1 - a) + V[k][3][j] * a) * b;
        }
      });
    });
  }

  g.computeBoundingSphere();
  return g;
}

const DRAW_DISTANCES = {
  forest: 420,
  roundTree: 400,
  oilPalm: 420,
  coconut: 420,
  pine: 420,
  banana: 280,
  bush: 240,
  fern: 170,
  pandanus: 230,
  taro: 190,
  tallGrass: 200,
  grass: 120,
  tea: 380,
  rock: 260,
  gravel: 95,
  stump: 260,
  twig: 150,
  wood: 380,
  fallenLog: 260,
  charred: 380,
  palmFruit: 200,
};

export function initNature(Q) {
  const a = createAtlasLeafMaterial(natureAssets.nature, 'nature', 0.2);
  const b = createAtlasLeafMaterial(natureAssets.tree, 'tree', 0.18);

  for (const t in natureAssets.m) {
    const d = natureAssets.m[t];
    const j = t.replace(/\d$/, '');

    Q[t] = {
      geometry: trimCards(buildGeometry(d.hi), natureAssets.nature),
      lo: d.lo && trimCards(buildGeometry(d.lo), natureAssets.nature),
      card: d.card && trimCards(buildGeometry(d.card), natureAssets.tree),
      material: a,
      billboardMaterial: b,
      far: DRAW_DISTANCES[j] || 260,
      cast: !/grass|fern|tallGrass|twig|gravel|taro/.test(t),
      tint: /rock|gravel/.test(t) ? 0.1 : /wood|stump|palmFruit/.test(t) ? 0.08 : 0.15,
    };
  }
}

export function pickPlantVariant(t, k) {
  if (!natureAssets) {
    return t;
  }
  if ((t === 'forest' || t === 'roundTree') && (k * 7) % 1 > 0.5) {
    return t + '2';
  }

  if (t === 'rock') {
    return ['rock', 'rock2', 'rock3'][((k * 11) % 3) | 0];
  }
  if (t === 'fern' && (k * 13) % 1 < 0.28) {
    return 'taro';
  }

  return t;
}

export function getGroveTexture(name) {
  const i = ['grove', 'groveOilPalm', 'grovePine', 'groveCoconut'].indexOf(name);
  const c = i % 2;
  const r = i >> 1;
  return [
    natureAssets.jungle,
    [c / 2 + 0.001, 1 - (r + 1) / 2 + 0.001, (c + 1) / 2 - 0.001, 1 - r / 2 - 0.001],
  ];
}
