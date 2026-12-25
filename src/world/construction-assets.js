// Models and materials of the construction machines.
import * as THREE from 'three';
import { inflate } from '../core/inflate.js';
import { loadImage } from '../core/load-image.js';
import { createTexture } from '../core/textures.js';
import { vec3 } from '../core/vec3.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';

export let constructionAssets = null;
export const PI = Math.PI;
export const DEGREES = PI / 180;
const F32 = Float32Array;

export function loadConstruction(small) {
  const k = small ? 2 : 1;
  return Promise.all([
    fetch('assets/models/construction.json').then(r => {
      if (!r.ok) {
        throw r.status;
      }

      return r.json();
    }),
    loadImage('assets/images/construction.jpg'),
    loadImage('assets/images/construction-data.jpg'),
  ]).then(([q, a, b]) => {
    const s = atob(q.d);
    const u = new Uint8Array(s.length);

    for (let i = 0; i < u.length; i++) {
      u[i] = s.charCodeAt(i);
    }

    constructionAssets = {
      q: q.m,
      u: inflate(u, q.n),
      color: createTexture(a, k),
      data: createTexture(b, k, { color: false }),
    };
    return true;
  });
}

function decodeMesh(u, [nv, nf, at, sk], isTrack) {
  const takeDeltas = (n, isWide) => {
    const lo = u.subarray(at, (at += n));
    const hi = isWide ? u.subarray(at, (at += n)) : null;
    const a = isWide ? new Uint16Array(n) : new Uint8Array(n);

    for (let i = 0, s = 0; i < n; i++) {
      s = (s + lo[i] + (hi ? hi[i] << 8 : 0)) & 65535;
      a[i] = s;
    }

    return a;
  };

  const takeBytes = () => u.subarray(at, (at += nv));
  const P = [0, 1, 2].map(() => new Int16Array(takeDeltas(nv, 1).buffer));
  const O = [0, 1].map(() => new Int8Array(takeDeltas(nv, 0).buffer));
  const T = [0, 1].map(() => takeDeltas(nv, 1));
  const C = [0, 1, 2].map(takeBytes);
  const b = takeBytes();
  const w = takeBytes();
  const f = takeDeltas(nf * 3, 1);
  const p = new F32(nv * 3);
  const n = new Int8Array(nv * 4);
  const t = new Uint16Array(nv * 2);
  const c = new F32(nv * 3);
  const x = new Uint8Array(nv * 4);
  const si = new Uint8Array(nv * 4);
  const sw = new Uint8Array(nv * 4);

  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < 3; k++) {
      p[i * 3 + k] = P[k][i] * sk;
      c[i * 3 + k] = (C[k][i] / 255) ** 2 * 1.5;
    }

    let a = O[0][i] / 127;
    let d = O[1][i] / 127;
    const e = 1 - Math.abs(a) - Math.abs(d);

    if (e < 0) {
      const q = a;
      a = (1 - Math.abs(d)) * (q < 0 ? -1 : 1);
      d = (1 - Math.abs(q)) * (d < 0 ? -1 : 1);
    }

    const l = 127 / Math.hypot(a, d, e);
    n[i * 4] = Math.round(a * l);
    n[i * 4 + 1] = Math.round(d * l);
    n[i * 4 + 2] = Math.round(e * l);
    t[i * 2] = T[0][i];
    t[i * 2 + 1] = T[1][i];
    x[i * 4] = b[i];
    x[i * 4 + 1] = w[i];
    si[i * 4] = b[i];
    sw[i * 4] = 255;
  }

  const geometry = new THREE.BufferGeometry();
  const A = (a, k, nm) => new THREE.BufferAttribute(a, k, !!nm);
  geometry.setAttribute('position', A(p, 3));
  geometry.setAttribute('normal', A(n, 4, 1));
  geometry.setAttribute('uv', A(t, 2, 1));
  geometry.setAttribute('color', A(c, 3));
  geometry.setAttribute('aX', A(x, 4));

  if (!isTrack) {
    geometry.setAttribute('skinIndex', A(si, 4));
    geometry.setAttribute('skinWeight', A(sw, 4, 1));
  }

  geometry.setIndex(A(f, 1));
  geometry.boundingSphere = new THREE.Sphere(vec3(0, 2.2, 0), 8.6);

  return geometry;
}

const MATERIAL_TABLE = [
  [0.34, 0, 1],
  [0.16, 1, 0.5],
  [0.85, 0, 1],
  [0.46, 0.75, 1],
  [0.05, 0, 0.55],
  [0.1, 0, 0.3],
  [0.18, 0, 0.3],
  [0.2, 0, 0.2],
  [0.95, 0, 0],
  [0.55, 0, 1],
  [0.46, 0.05, 1],
  [0.62, 0.35, 1],
  [0.42, 0, 0.8],
  [0.95, 0, 0.3],
].map(v => new THREE.Vector3(...v));
const CHAIN_GLSL = /* glsl */ `
  uniform vec3 uChainStep; // half length, radius, offset
  vec3 trackPrint(float s, out vec3 N, out vec3 T) {
    float L = uChainStep.x;
    float r = uChainStep.y;
    float a = 2.0 * L;
    float b = a + 3.14159265 * r;
    float c = b + a;
    s = mod(s, c + 3.14159265 * r);
    if (s <= a) {
      N = vec3(0.0, -1.0, 0.0);
      T = vec3(0.0, 0.0, -1.0);
      return vec3(0.0, 0.0, L - s);
    }
    if (s <= b) {
      float f = (s - a) / r;
      N = vec3(0.0, -cos(f), -sin(f));
      T = vec3(0.0, sin(f), -cos(f));
      return vec3(0.0, r - r * cos(f), -L - r * sin(f));
    }
    if (s <= c) {
      N = vec3(0.0, 1.0, 0.0);
      T = vec3(0.0, 0.0, 1.0);
      return vec3(0.0, 2.0 * r, s - b - L);
    }
    float f = (s - c) / r;
    N = vec3(0.0, cos(f), sin(f));
    T = vec3(0.0, -sin(f), cos(f));
    return vec3(0.0, r + r * cos(f), L + r * sin(f));
  }
`;

export function createMachineMaterial(assets, uJl) {
  return patchMaterial(
    new THREE.MeshStandardMaterial({
      map: assets.color,
      vertexColors: true,
      roughness: 1,
      metalness: 1,
      envMapIntensity: 0.95,
    }),
    shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          attribute vec4 aX;
          uniform vec3 uMaterials[14];
          uniform float uNight, uWet, uTime;
          varying vec4 vB;
          varying vec3 vLp, vG;
          ${uJl ? CHAIN_GLSL : ''}
        `
      );
      if (uJl) {
        replaceInShader(
          shader,
          'vertexShader',
          '#include <beginnormal_vertex>',
          /* glsl */ `
            vec3 jN;
            vec3 jT;
            vec3 jP = trackPrint(position.y + uChainStep.z, jN, jT);
            vec3 objectNormal = vec3(normal.x, 0.0, 0.0) + jT * normal.y + jN * normal.z;
          `
        );
        replaceInShader(
          shader,
          'vertexShader',
          '#include <begin_vertex>',
          'vec3 transformed = vec3(position.x, 0.0, 0.0) + jP + jN * position.z;'
        );
      }

      replaceInShader(
        shader,
        'vertexShader',
        '#include <skinning_vertex>',
        /* glsl */ `
          #include <skinning_vertex>
          vLp = transformed;
          vB = vec4(uMaterials[int(aX.y + 0.5)], aX.y);
          float kd = fract(uTime * 1.15 + modelMatrix[3].x * 0.13);
          vG = vec3(uNight, uWet, smoothstep(0.0, 0.05, kd) * smoothstep(0.22, 0.1, kd)
            + smoothstep(0.28, 0.33, kd) * smoothstep(0.5, 0.38, kd));
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          uniform sampler2D uDetailMap;
          uniform vec3 uDust;
          varying vec4 vB;
          varying vec3 vLp, vG;
          vec3 gT2;
          float gDb;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <color_fragment>',
        /* glsl */ `
          #include <color_fragment>
          {
            gT2 = texture2D(uDetailMap, vMapUv).rgb;
            float n = texture2D(uTexture, vLp.zy * vec2(0.21, 0.33) + vLp.x * 0.17).r * 0.6
              + texture2D(uTexture, vLp.zx * 0.83).g * 0.4;
            gDb = vB.z * (0.05 + 0.44 * smoothstep(1.45, 0.1, vLp.y + (n - 0.5) * 1.7) * smoothstep(0.22, 0.62, n)
              + 0.1 * smoothstep(0.45, 0.75, n)) * (1.0 - vG.y * 0.35);
            diffuseColor.rgb = mix(diffuseColor.rgb, uDust * (0.42 + 0.5 * n) * mix(1.0, 0.5, vG.y),
              clamp(gDb, 0.0, 0.8));
            diffuseColor.rgb *= mix(1.0, 0.72, vG.y * step(0.8, vB.x));
          }
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <roughnessmap_fragment>',
        /* glsl */ `
          float roughnessFactor = clamp(vB.x + (gT2.b - 0.5) * (vB.w > 9.5 && vB.w < 10.5 ? 0.9 : 0.55), 0.04, 1.0);
          roughnessFactor = mix(roughnessFactor, 0.92, clamp(gDb * 1.1, 0.0, 1.0));
          roughnessFactor = mix(roughnessFactor, 0.12, vG.y * 0.55 * step(vB.x, 0.8));
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <metalnessmap_fragment>',
        'float metalnessFactor = vB.y * (1.0 - gDb * 0.8);'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_maps>',
        /* glsl */ `
          {
            vec2 nt = gT2.xy * 2.0 - 1.0;
            if (dot(nt, nt) > 0.0012) {
              vec3 e0 = dFdx(-vViewPosition);
              vec3 e1 = dFdy(-vViewPosition);
              vec2 s0 = dFdx(vMapUv);
              vec2 s1 = dFdy(vMapUv);
              vec3 a1 = cross(e1, normal);
              vec3 a0 = cross(normal, e0);
              vec3 tx = a1 * s0.x + a0 * s1.x;
              vec3 ty = a1 * s0.y + a0 * s1.y;
              float dt = max(dot(tx, tx), dot(ty, ty));
              if (dt > 0.0) normal = normalize((tx * nt.x + ty * nt.y) * inversesqrt(dt)
                + normal * sqrt(max(1.0 - dot(nt, nt), 0.05)));
            }
          }
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        'vec3 gT2; float gDb;',
        'vec3 gT2; float gDb; uniform float uHeadlights;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <opaque_fragment>',
        /* glsl */ `
          {
            float l = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
            float e = max(l - 0.55, 0.0);
            outgoingLight *= mix(1.0, (min(l, 0.55) + e / (1.0 + e * 1.7)) / max(l, 0.001), uHeadlights);
          }

          #include <opaque_fragment>
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <emissivemap_fragment>',
        /* glsl */ `
          {
            vec3 k = texture2D(map, vMapUv).rgb;
            if (vB.w > 4.5 && vB.w < 5.5) totalEmissiveRadiance += k * k * vec3(1.0, 0.93, 0.78)
              * (0.1 + vG.x * 2.6);
            else if (vB.w > 5.5 && vB.w < 6.5) totalEmissiveRadiance += k * k * (0.12 + vG.x * 1.1);
            else if (vB.w > 6.5 && vB.w < 7.5) totalEmissiveRadiance += vec3(1.0, 0.42, 0.05)
              * (0.12 + vG.z * (1.6 + vG.x * 2.4));
          }
        `
      );
    },
    uJl ? 'proyekr' : 'construction',
    {
      uDetailMap: { value: assets.data },
      uMaterials: { value: MATERIAL_TABLE },
      uDust: assets.dust,
      ...(uJl && { uChainStep: uJl }),
    }
  );
}

export function initConstruction() {
  if (!constructionAssets || constructionAssets.m) {
    return;
  }

  try {
    constructionAssets.m = {};
    constructionAssets.dust = { value: new THREE.Color('#8a6a4c') };

    for (const n in constructionAssets.q) {
      const d = constructionAssets.q[n];
      const e = (constructionAssets.m[n] = { b: d.b, j: d.j });
      e.hi = decodeMesh(constructionAssets.u, d.hi);
      e.lo = decodeMesh(constructionAssets.u, d.lo);

      if (d.trackHigh) {
        e.trackHigh = decodeMesh(constructionAssets.u, d.trackHigh, 1);
        e.trackLow = decodeMesh(constructionAssets.u, d.trackLow, 1);
      }
    }

    constructionAssets.u = constructionAssets.q = null;
    // Jointed, static and instanced: separate materials so the shader program is not looked up again for
    // every draw.
    constructionAssets.material = createMachineMaterial(constructionAssets);
    constructionAssets.staticMaterial = createMachineMaterial(constructionAssets);
    constructionAssets.instancedMaterial = createMachineMaterial(constructionAssets);
  } catch (error) {
    console.warn('Corrupt machine mesh', error);
    constructionAssets = null;
  }
}
