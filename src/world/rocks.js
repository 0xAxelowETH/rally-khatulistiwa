// Loose rocks, gravel and rubble mounds.
import * as THREE from 'three';
import { clamp, createRandom } from '../core/math.js';
import { noise2D } from '../core/noise.js';
import { vec3 } from '../core/vec3.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';
import { ROCK_COLORS, ROCK_TILE_GLSL, rockTileUniforms } from '../render/rock-material.js';
import { placeQuarryMachines } from './construction-sites.js';
import { pickPlantVariant } from './nature-assets.js';
import { objectTypes } from './vegetation.js';

function rockShard(seed, detail, sx, sy, sz) {
  const random = createRandom(seed);
  const B = [];

  for (let i = 0; i < 17; i++) {
    const y = 1 - (2 * (i + 0.5)) / 17;
    const a = i * 2.39996 + random() * 0.9;
    const l = Math.sqrt(1 - y * y);
    const n = vec3(Math.cos(a) * l, y + (random() - 0.5) * 0.3, Math.sin(a) * l).normalize();
    B.push([n, 0.62 + random() * 0.34]);
  }

  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const positions = geometry.attributes.position;
  const P = [];
  const N = [];
  const G = [];
  const index = [];
  const map = new Map();

  const jr = v => {
    let q = 0;
    for (const [n, d] of B) {
      const c = n.dot(v) / d;
      if (c > 0) {
        q += Math.pow(c, 16);
      }
    }

    return Math.pow(q, -1 / 16) * (1 + (noise2D(v.x * 3 + seed, v.y * 3 + v.z * 2.3) - 0.5) * 0.16);
  };

  const points = v => {
    const k = jr(v);
    return vec3(v.x * k * sx, v.y * k * sy, v.z * k * sz);
  };

  for (let i = 0; i < positions.count; i++) {
    const v = vec3(positions.getX(i), positions.getY(i), positions.getZ(i)).normalize();
    const k = v
      .toArray()
      .map(q => q.toFixed(3))
      .join();

    if (!map.has(k)) {
      map.set(k, P.length / 3);
      const q = points(v);
      const t = (Math.abs(v.y) < 0.8 ? vec3(0, 1, 0) : vec3(1, 0, 0)).cross(v).normalize();
      const b = v.clone().cross(t);
      const e = 0.05;
      const n = points(v.clone().addScaledVector(t, e).normalize())
        .sub(points(v.clone().addScaledVector(t, -e).normalize()))
        .cross(
          points(v.clone().addScaledVector(b, e).normalize()).sub(
            points(v.clone().addScaledVector(b, -e).normalize())
          )
        )
        .normalize();

      if (n.dot(v) < 0) {
        n.negate();
      }

      P.push(q.x, q.y + sy * 0.42, q.z);
      N.push(n.x, n.y, n.z);
      G.push(clamp(0.62 + 0.5 * (q.y / sy + 0.55), 0.5, 1.05));
    }

    index.push(map.get(k));
  }

  const o = new THREE.BufferGeometry();
  const F = (q, n) => new THREE.Float32BufferAttribute(q, n);
  o.setAttribute('position', F(P, 3));
  o.setAttribute('normal', F(N, 3));
  o.setAttribute('aO', F(G, 1));
  o.setIndex(index);
  o.computeBoundingSphere();

  return o;
}

function moundGeometry(seed, K, J, lx) {
  const P = [];
  const N = [];
  const G = [];
  const I = [];

  const H = (x, z) => {
    let h = 0;
    for (let q = -1; q < 2; q++) {
      const r = Math.hypot((x - q * lx) / 1, z) + (noise2D(x * 0.9 + seed, z * 0.9) - 0.5) * 0.7;
      h = Math.max(h, (q ? 0.82 : 1) * 2.5 - Math.sqrt(r * r * 0.52 + 0.05) + 0.12);

      if (!lx) {
        break;
      }
    }

    return Math.max(-0.3, h + (noise2D(x * 2.7, z * 2.7 + seed) - 0.5) * 0.22);
  };

  const L = 4.2;
  for (let j = 0; j <= J; j++) {
    for (let i = 0; i <= K; i++) {
      const a = (i / K) * Math.PI * 2;
      const r = Math.pow(j / J, 0.85) * L;
      const x = Math.cos(a) * (r + lx * Math.min(1, r));
      const z = Math.sin(a) * r;
      const y = H(x, z);
      const e = 0.12;
      const n = vec3(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
      P.push(x, y, z);
      N.push(n.x, n.y, n.z);
      G.push(clamp(0.72 + y * 0.16, 0.6, 1));

      if (i && j) {
        const b = j * (K + 1) + i;
        I.push(b - K - 2, b - K - 1, b - 1, b - K - 1, b, b - 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  const F = (q, n) => new THREE.Float32BufferAttribute(q, n);
  geometry.setAttribute('position', F(P, 3));
  geometry.setAttribute('normal', F(N, 3));
  geometry.setAttribute('aO', F(G, 1));
  geometry.setIndex(I);
  geometry.computeBoundingSphere();

  return geometry;
}

function scatterLooseRocks(lap, sk, dust, moss, lock) {
  return patchMaterial(
    new THREE.MeshLambertMaterial(),
    shader => {
      const rr = ROCK_COLORS[0][lap].map(v => v.toFixed(3)).join(',');
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          attribute float aO;
          varying float vO;
          varying vec3 vL, vNl, vNw, vOf;
        `
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        /* glsl */ `
          #include <begin_vertex>
          #ifdef USE_INSTANCING
          float sk = length(instanceMatrix[0].xyz);
          vL = position * sk;
          vNw = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          vOf = vec3(instanceMatrix[3].xz * 0.137, instanceMatrix[3].x * 0.071 + instanceMatrix[3].z * 0.053);
          #else
          vL = position;
          vNw = normalize(mat3(modelMatrix) * normal);
          vOf = vec3(modelMatrix[3].xz * 0.137, 0.3);
          #endif
          vNl = normal;
          vO = aO;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          varying float vO;
          varying vec3 vL, vNl, vNw, vOf;
          uniform float uWet;
          vec3 bL = vec3(0.0);
          #ifndef HAS_T
          #define HAS_T
          uniform sampler2D uTexture;
          #endif
          ${ROCK_TILE_GLSL}
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <map_fragment>',
        /* glsl */ `
          vec3 an = pow(abs(vNl), vec3(5.0));
          an /= dot(an, vec3(1.0));
          vec2 qx = vL.zy * vec2(${sk[0]}, ${sk[1]}) + vOf.xy;
          vec2 qy = vL.xz * vec2(${sk[0]}, ${sk[1]}) + vOf.yz;
          vec2 qz = vL.xy * vec2(${sk[0]}, ${sk[1]}) + vOf.zx;
          vec3 bc = ub(qx, ${lap}.) * an.x + ub(qy, ${lap}.) * an.y + ub(qz, ${lap}.) * an.z;
          vec2 nx = un(qx, ${lap}.);
          vec2 ny = un(qy, ${lap}.);
          vec2 nz = un(qz, ${lap}.);
          bL = vec3(0.0, nx.y, nx.x) * an.x + vec3(ny.x, 0.0, ny.y) * an.y + vec3(nz.x, nz.y, 0.0) * an.z;
          float nb = texture2D(uTexture, (vL.xz + vL.y * 0.7) * 0.23 + vOf.xy).g;
          ${
            dust
              ? /* glsl */ `
          bc = mix(bc, vec3(${dust}) * (0.75 + 0.5 * nb) * dot(bc / vec3(${rr}), vec3(0.333)),
            smoothstep(0.45, 0.95, vNw.y + (nb - 0.5) * 0.5) * 0.75 * (1.0 - uWet * 0.6));
          `
              : ''
          }${
            moss
              ? /* glsl */ `
          bc = mix(bc, vec3(0.04, 0.066, 0.016) * (0.55 + 1.0 * nb),
            smoothstep(0.3, 0.75, vNw.y * 0.62 + nb * 0.62) * 0.88);
          `
              : ''
          }
          diffuseColor.rgb *= bc * vO * mix(1.0, 0.56, uWet);
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_maps>',
        'normal = normalize(normal + normalMatrixK * bL * 0.95);'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        'vec3 bL = vec3(0.0);',
        'vec3 bL = vec3(0.0); varying mat3 normalMatrixK;'
      );
      replaceInShader(
        shader,
        'vertexShader',
        'attribute float aO;',
        'attribute float aO; varying mat3 normalMatrixK;'
      );
      replaceInShader(
        shader,
        'vertexShader',
        'vNl = normal; vO = aO;',
        /* glsl */ `
          #ifdef USE_INSTANCING
          normalMatrixK = normalMatrix * mat3(normalize(instanceMatrix[0].xyz), normalize(instanceMatrix[1].xyz),
            normalize(instanceMatrix[2].xyz));
          #else
          normalMatrixK = normalMatrix;
          #endif
          vNl = normal;
          vO = aO;
        `
      );
    },
    'lift' + lock,
    rockTileUniforms
  );
}

export function initRocks(Q) {
  if (Q.rockMossy) {
    return;
  }

  const a = scatterLooseRocks(0, ['.105', '.21'], '', 1, 'k');
  const b = scatterLooseRocks(1, ['.085', '.17'], '.50,.485,.45', 0, 't');
  const c = scatterLooseRocks(2, ['.1667', '.3333'], '', 0, 'g');

  [
    [11, 1.15, 0.82, 0.95],
    [23, 0.9, 0.95, 1.05],
    [37, 1.3, 0.62, 0.9],
  ].forEach(([s, x, y, z], i) => {
    const hi = rockShard(s, 5, x, y, z);
    const lo = rockShard(s, 2, x, y, z);
    const k = i ? i + 1 : '';

    Q['rockMossy' + k] = { geometry: hi, lo, material: a, far: 260, cast: true, tint: 0.1 };

    Q['rockQuarry' + k] = { geometry: hi, lo, material: b, far: 300, cast: true, tint: 0.09 };
  });

  Q.gravelQuarry = {
    geometry: rockShard(51, 1, 0.105, 0.07, 0.09),
    material: b,
    far: 80,
    cast: false,
    tint: 0.12,
  };
  [
    [3, 0],
    [8, 1.7],
  ].forEach(([s, l], i) => {
    Q['mound' + (i || '')] = {
      geometry: moundGeometry(s, 44, 18, l),
      lo: moundGeometry(s, 18, 7, l),
      material: c,
      far: 420,
      cast: true,
      tint: 0.1,
    };
  });
}

export function pickVariant(t, k, d) {
  const n = ['', '2', '3'][((k * 11) % 3) | 0];
  if (d && d.ground === 'rock') {
    if (t === 'rock' || t === 'rockMossy') {
      return 'rockQuarry' + n;
    }
    if (t === 'gravel') {
      return 'gravelQuarry';
    }
  }

  if (t === 'rockMossy') {
    return t + n;
  }

  return pickPlantVariant(t, k);
}

export function decorateTrack(world) {
  const track = world.track;
  if (placeQuarryMachines(world)) {
    return;
  }

  for (const it of track.machinery || []) {
    const Q = objectTypes[it.t];
    if (!Q) {
      continue;
    }

    const mesh = new THREE.Mesh(Q.geometry, Q.material);
    mesh.position.set(it.x, it.y - 0.05, it.z);
    mesh.rotation.y = it.rotation;
    mesh.castShadow = mesh.receiveShadow = true;
    world.group.add(mesh);
    mesh.updateMatrixWorld();

    if (Q.lo) {
      world.near.push({ m: mesh, hi: Q.geometry, lo: Q.lo, x: it.x, z: it.z, extraDistance: 55 });
    }
  }
}
