// Turns a track into meshes: terrain chunks, road, water, instanced vegetation and props.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { clamp, createRandom, lerp, smoothstep } from '../core/math.js';
import { noise2D } from '../core/noise.js';
import { sampleNoise } from '../core/noise-textures.js';
import { renderOptions } from '../core/render-options.js';
import { createCliffMaterial } from '../render/cliff-material.js';
import { FarShadows } from '../render/far-shadows.js';
import { patchMaterial } from '../render/materials.js';
import { createTerrainMaterial, loadRocks } from '../render/rock-material.js';
import { uniforms } from '../render/uniforms.js';
import { createWaterMaterial } from '../render/water-material.js';
import { CELL_SIZE, CHUNK_SIZE, SAMPLE_STEP } from '../track/constants.js';
import { decorateSites, placeConstructionSites } from './construction-sites.js';
import { decorateCoopBuildings, placeCoopBuildings } from './coop-building.js';
import { buildArches, buildBridges, buildMachines, placeEventProps } from './event-props.js';
import { buildFences } from './fences.js';
import { GeometryBuilder } from './geometry-builder.js';
import { getPropKind, propAssets, tintCloth } from './prop-assets.js';
import { buildRockWalls, updateRockWalls } from './rock-walls.js';
import { decorateTrack, initRocks, pickVariant } from './rocks.js';
import { buildStream } from './stream.js';
import { bakeForestBillboards, initVegetation, objectTypes, propMaterial } from './vegetation.js';

function nextFrame() {
  return new Promise(r => setTimeout(r, 0));
}

function setInstanceAttributes(a, n) {
  return new THREE.Float32BufferAttribute(a, n);
}

// Substitutes used when the nature assets failed to load.
const FALLBACK_TYPES = {
  giantTree: 'forest',
  giantTree2: 'forest2',
  bamboo: 'roundTree',
  bamboo2: 'roundTree2',
  treeFern: 'banana',
  rockMossy: 'rock',
  rockMossy2: 'rock2',
  rockMossy3: 'rock3',
  rockQuarry: 'rock',
  rockQuarry2: 'rock2',
  rockQuarry3: 'rock3',
  gravelQuarry: 'gravel',
  mound: 'rock',
  mound1: 'rock',
  forest2: 'forest',
  roundTree2: 'roundTree',
  rock2: 'rock',
  rock3: 'rock',
  taro: 'fern',
};

export class World {
  constructor(track, renderer, q) {
    this.track = track;
    this.renderer = renderer;
    this.quality = q;
    this.group = new THREE.Group();
    this.chunks = [];
    this.disposables = [];
    this.road = [];
    this.near = [];
  }

  async build(onProgress) {
    const track = this.track;
    const N = CHUNK_SIZE / CELL_SIZE;
    const halfWidth = track.halfWidth;
    uniforms.uRoadHalfWidth.value = halfWidth;
    const id = (track.def.source || track.def).id;
    uniforms.uVolcanic.value = id === 'tea' ? 1 : 0;

    if (!objectTypes || renderOptions.assetsChanged) {
      renderOptions.assetsChanged = 0;
      initVegetation();
    }

    onProgress(0.06);
    await nextFrame();
    bakeForestBillboards(this.renderer, 'grove', ['forest', 'roundTree', 'forest', 'bush']);

    if (id === 'palm' || id === 'red-earth') {
      bakeForestBillboards(this.renderer, 'groveOilPalm', ['oilPalm', 'oilPalm', 'oilPalm', 'bush']);
    }
    if (track.def.vegetation === 'tea') {
      bakeForestBillboards(this.renderer, 'grovePine', ['pine', 'pine', 'roundTree', 'bush']);
    }

    if (track.def.vegetation === 'coast') {
      bakeForestBillboards(this.renderer, 'groveCoconut', ['coconut', 'roundTree', 'coconut', 'bush']);
    }

    if (track.rockWalls.length || track.def.planting) {
      await loadRocks(this.quality.shadow === 0);
      initRocks(objectTypes);
    }

    const items = track.populate();
    if (propAssets) {
      placeEventProps(track, items);
    }

    if (track.sites.length) {
      decorateCoopBuildings(track, items);
    }
    if (track.sites.length) {
      decorateSites(track, items);
    }

    onProgress(0.14);
    await nextFrame();

    // Soft shade under the trees.
    const shade = new Float32Array(track.nx * track.nz);
    const big = {
      forest: 0.75,
      roundTree: 0.55,
      oilPalm: 0.6,
      coconut: 0.25,
      pine: 0.5,
      stump: 0.1,
      wood: 0.5,
      charred: 0.15,
      groveCoconut: 0.2,
      banana: 0.25,
      house: 0.8,
      grove: 0.5,
      grovePine: 0.4,
      bush: 0.16,
      tallGrass: 0.05,
    };

    for (const item of items) {
      const b = big[item.t];
      if (!b) {
        continue;
      }

      const i = Math.round((item.x - track.gx) / CELL_SIZE);
      const j = Math.round((item.z - track.gz) / CELL_SIZE);

      for (let a = -1; a < 2; a++) {
        for (let c = -1; c < 2; c++) {
          const k = (j + c) * track.nx + i + a;
          if (k >= 0 && k < shade.length) {
            shade[k] += b * (a || c ? 0.4 : 1);
          }
        }
      }
    }

    this.shade = (x, z) => {
      const i = clamp((x - track.gx) / CELL_SIZE, 0, track.nx - 2);
      const j = clamp((z - track.gz) / CELL_SIZE, 0, track.nz - 2);
      const a = i | 0;
      const b = j | 0;
      const f = i - a;
      const g = j - b;
      const s = (p, q) => shade[q * track.nx + p];

      return lerp(lerp(s(a, b), s(a + 1, b), f), lerp(s(a, b + 1), s(a + 1, b + 1), f), g);
    };

    // Terrain chunks
    const gm = (this.terrainMaterial = createTerrainMaterial(track.def, false));
    const rm = (this.roadMaterial = createTerrainMaterial(track.def, true));
    this.disposables.push(gm, rm);
    const cx = (track.nx - 1) / N;
    const cz = (track.nz - 1) / N;
    const map = new Map();
    let done = 0;
    let last = performance.now();

    for (let b = 0; b < cz; b++) {
      for (let a = 0; a < cx; a++) {
        done++;
        const mx = track.gx + (a + 0.5) * CHUNK_SIZE;
        const mz = track.gz + (b + 0.5) * CHUNK_SIZE;
        const nearest = track.near(mx, mz, 225);

        if (!nearest) {
          continue;
        }

        const pos = [];
        const nor = [];
        const ag = [];
        const index = [];
        const i0 = a * N;
        const j0 = b * N;
        let y0 = 1e9;
        let y1 = -1e9;

        for (let j = 0; j <= N; j++) {
          for (let i = 0; i <= N; i++) {
            const I = i0 + i;
            const J = j0 + j;
            const x = track.gx + I * CELL_SIZE;
            const z = track.gz + J * CELL_SIZE;
            const h = track.gv(I, J);
            const dx = track.gv(I + 1, J) - track.gv(I - 1, J);
            const dz = track.gv(I, J + 1) - track.gv(I, J - 1);
            const distance = Math.hypot(dx, 2 * CELL_SIZE, dz);
            pos.push(x, h, z);
            nor.push(-dx / distance, (2 * CELL_SIZE) / distance, -dz / distance);
            y0 = Math.min(y0, h);
            y1 = Math.max(y1, h);
            const w = nearest.d < 170 ? track.near(x, z, 16) : null;
            const ny = (2 * CELL_SIZE) / distance;
            let dirt =
              (w ? 0.5 * smoothstep(halfWidth + 5, halfWidth + 0.5, w.d) : 0) +
              smoothstep(0.93, 0.72, ny) * 0.8;
            const sea = track.def.sea ? smoothstep(2.6, 1, h) : 0;
            dirt = Math.max(dirt, sea);

            for (const river of track.rivers) {
              if (Math.hypot(x - river.x, z - river.z) < 150 && h < river.water + 1.1) {
                dirt = Math.max(dirt, 0.8);
              }
            }

            let burn = 0;
            if (track.def.zone) {
              const nz = track.near(x, z, 130);
              const zn = nz ? nz.i * SAMPLE_STEP + (noise2D(x * 0.05, z * 0.05) - 0.5) * 50 : -1;

              for (const [a0, b0, k0] of track.def.zone) {
                if (nz && zn > a0 && zn < b0) {
                  if (k0 === 'burnt') {
                    burn = smoothstep(125, 95, nz.d) * (0.75 + 0.25 * noise2D(x * 0.11, z * 0.11));
                  }
                  if (k0 === 'logged') {
                    dirt = Math.max(
                      dirt,
                      smoothstep(112, 70, nz.d) * (0.5 + 0.4 * noise2D(x * 0.07, z * 0.07))
                    );
                  }
                }
              }
            }

            for (const site of track.sites) {
              if (site.t === 'construction') {
                const [u, v] = track.siteOffset(site, x, z);
                const e = Math.max(Math.abs(u) - site.L2 - 2, Math.abs(v - 1) - site.D2 - 3);

                if (e < 9) {
                  dirt = Math.max(dirt, smoothstep(5, -3, e + (noise2D(x * 0.16, z * 0.16) - 0.5) * 6));
                }
              }
            }

            if (track.def.ground === 'rock') {
              dirt = Math.max(dirt * 0.6, track.bareGround(x, z));
            }

            ag.push(dirt, (1 / (1 + shade[J * track.nx + I] * 0.62)) * (sea > 0.5 ? 1.25 : 1), burn, 0);
          }
        }

        for (let j = 0; j < N; j++) {
          for (let i = 0; i < N; i++) {
            const p = j * (N + 1) + i;
            index.push(p, p + N + 1, p + 1, p + 1, p + N + 1, p + N + 2);
          }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', setInstanceAttributes(pos, 3));
        geometry.setAttribute('normal', setInstanceAttributes(nor, 3));
        geometry.setAttribute('aG', setInstanceAttributes(ag, 4));
        geometry.setIndex(index);
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, gm);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        const ck = { x: mx, z: mz, y: (y0 + y1) / 2, m: mesh, inst: [] };
        this.chunks.push(ck);
        map.set(a + '_' + b, ck);
        this.disposables.push(geometry);

        if (performance.now() - last > 28) {
          onProgress(0.14 + (0.5 * done) / (cx * cz));
          await nextFrame();
          last = performance.now();
        }
      }
    }

    // Road strip
    const bz = ((track.def.zone || []).find(q => q[2] === 'burnt') || [0, 0]).slice(0, 2);
    const fine = this.quality.detailDistance > 5;
    const ST = fine ? 1 : 2;
    const half = fine
      ? [
          0.16,
          0.34,
          0.52,
          0.7,
          0.88,
          1.08,
          1.28,
          1.5,
          1.75,
          2.05,
          2.45,
          2.95,
          3.5,
          halfWidth - 0.15,
          halfWidth + 0.5,
          halfWidth + 1.3,
          halfWidth + 2.4,
        ]
      : [0.3, 0.62, 0.92, 1.25, 1.6, 2.2, 3, halfWidth, halfWidth + 1.2, halfWidth + 2.4];
    const cols = [...half.map(v => -v).reverse(), 0, ...half];
    const K = cols.length;
    const NR = Math.floor(((track.n - 2) * SAMPLE_STEP) / ST);
    const P0 = new Float32Array(NR * K * 3);
    const A0 = new Float32Array(NR * K * 4);
    const S0 = new Float32Array(NR * K * 4);

    for (let r = 0; r < NR; r++) {
      const s = r * ST;
      const f = s / SAMPLE_STEP;
      const i = f | 0;
      const k = f - i;
      const L = A => A[i] + (A[i + 1] - A[i]) * k;
      const th = L(track.heading);
      const cos = Math.cos(th);
      const sin = Math.sin(th);
      const cx = L(track.x);
      const cz = L(track.z);
      const h = L(track.h);
      const bk = L(track.bank);
      const md = L(track.mud);
      const lv = L(track.crossLevel);
      const br = track.bridgeBlend[k > 0.5 ? i + 1 : i];
      const zb =
        track.def.zone && s > bz[0] && s < bz[1]
          ? 0.5 * smoothstep(0, 28, Math.min(s - bz[0], bz[1] - s))
          : 0;

      for (let q = 0; q < K; q++) {
        let d = cols[q];
        const o = r * K + q;
        let y;

        if (br) {
          if (Math.abs(d) > halfWidth) {
            d = Math.sign(d) * halfWidth;
          }

          y = h - (Math.abs(cols[q]) > halfWidth + 0.1 ? 0.02 : 0);
        } else {
          y = track.roadHeight(d, h, bk);
          if (Math.abs(d) < halfWidth + 0.4) {
            y += track.displacement(track.micro(s, d, md), d, md);
          }
        }

        const x = cx - cos * d;
        const z = cz + sin * d;
        P0[o * 3] = x;
        P0[o * 3 + 1] = y;
        P0[o * 3 + 2] = z;
        A0.set([md, lv, br || zb, 1 / (1 + this.shade(x, z) * 0.5)], o * 4);
        S0.set([s, cols[q], -cos, sin], o * 4);
      }

      if (performance.now() - last > 28) {
        onProgress(0.64 + (0.04 * r) / NR);
        await nextFrame();
        last = performance.now();
      }
    }

    const N0 = new Float32Array(NR * K * 3);
    for (let r = 0; r < NR; r++) {
      for (let q = 0; q < K; q++) {
        const o = r * K + q;
        const a = (Math.max(0, r - 1) * K + q) * 3;
        const b = (Math.min(NR - 1, r + 1) * K + q) * 3;
        const l = (r * K + Math.max(0, q - 1)) * 3;
        const g = (r * K + Math.min(K - 1, q + 1)) * 3;
        const ax = P0[b] - P0[a];
        const ay = P0[b + 1] - P0[a + 1];
        const az = P0[b + 2] - P0[a + 2];
        const bx = P0[g] - P0[l];
        const by = P0[g + 1] - P0[l + 1];
        const bz2 = P0[g + 2] - P0[l + 2];
        const nx = by * az - bz2 * ay;
        const ny = bz2 * ax - bx * az;
        const nz = bx * ay - by * ax;
        const m = Math.hypot(nx, ny, nz) * (ny < 0 ? -1 : 1) || 1;
        N0[o * 3] = nx / m;
        N0[o * 3 + 1] = ny / m;
        N0[o * 3 + 2] = nz / m;
      }
    }

    const sr = Math.round(80 / ST);
    for (let r0 = 0; r0 < NR - 1; r0 += sr) {
      const e = Math.min(NR - 1, r0 + sr);
      const n = e - r0;
      const index = [];
      const cut = (A, w) => A.slice(r0 * K * w, (e + 1) * K * w);

      for (let i = 0; i < n; i++) {
        for (let k = 0; k < K - 1; k++) {
          const p = i * K + k;
          index.push(p, p + 1, p + K, p + 1, p + K + 1, p + K);
        }
      }

      const full = index.length;
      if (fine) {
        const cl = [0, 1, 3, 5, 8, 11, 14, 17, 20, 23, 26, 29, 31, 33, 34];

        for (let i = 0; i < n; i += 4) {
          const j = Math.min(n, i + 4);
          for (let q = 0; q < cl.length - 1; q++) {
            const a = i * K + cl[q];
            const b = i * K + cl[q + 1];
            const c = j * K + cl[q];
            const d = j * K + cl[q + 1];
            index.push(a, b, c, b, d, c);
          }
        }
      }

      const geometry = new THREE.BufferGeometry();
      const B = (A, w) => new THREE.BufferAttribute(A, w);
      geometry.setAttribute('position', B(cut(P0, 3), 3));
      geometry.setAttribute('normal', B(cut(N0, 3), 3));
      geometry.setAttribute('aG', B(cut(A0, 4), 4));
      geometry.setAttribute('aS', B(cut(S0, 4), 4));
      geometry.setIndex(index);
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, rm);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.disposables.push(geometry);

      if (fine) {
        const point = track.at(Math.min(track.length, (r0 + n / 2) * ST), 0);
        this.road.push({ g: geometry, full, all: index.length, x: point.x, z: point.z });
      }
    }

    onProgress(0.68);
    await nextFrame();
    this.water();

    if (propAssets) {
      buildArches(this);
      placeCoopBuildings(this);
      placeConstructionSites(this);
      buildBridges(this);
      buildFences(this);
      buildMachines(this);
    } else {
      this.gates();
      this.bridges();
      this.fences();
      this.machines();
    }

    this.cliffs();
    buildRockWalls(this);
    decorateTrack(this);
    onProgress(0.74);
    await nextFrame();

    // Instances per chunk
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const vector = new THREE.Vector3();
    const P = new THREE.Vector3();
    const Y = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const vegetation = this.quality.vegetation;
    const random = createRandom(9);
    const order = {};
    let k = 0;

    const thin = {
      grass: 1,
      gravel: 1,
      tallGrass: 1,
      bush: 1,
      fern: 1,
      grove: 1,
      grovePine: 1,
      groveCoconut: 1,
      pandanus: 1,
    };

    for (const item of items) {
      if (thin[item.t] && random() > vegetation) {
        continue;
      }

      const a = Math.floor((item.x - track.gx) / CHUNK_SIZE);
      const b = Math.floor((item.z - track.gz) / CHUNK_SIZE);
      const ck = map.get(a + '_' + b);

      if (!ck) {
        continue;
      }

      let t = item.t;
      const nb = propAssets && getPropKind(item, (order[t] = (order[t] || 0) + 1));

      if (nb) {
        t = nb;
      } else if (t === 'house') {
        t += item.v % 6;
      } else if (t === 'person') {
        t += item.v > 0.985 ? 6 : (item.v * 6) | 0;
      } else if (t === 'flag' || t === 'arrow') {
        t += item.v;
      } else {
        t = pickVariant(t, item.rotation, track.def);
      }

      ((ck.by || (ck.by = {}))[t] || (ck.by[t] = [])).push(item);
    }

    for (const chunk of this.chunks) {
      for (const t in chunk.by || {}) {
        const T2 = objectTypes[t] || objectTypes[FALLBACK_TYPES[t]];
        const l = chunk.by[t];

        if (!T2) {
          continue;
        }

        const mesh = new THREE.InstancedMesh(T2.geometry, T2.material, l.length);
        l.forEach((it, i) => {
          P.set(it.x, it.y - (T2.isBillboard ? 0.6 : t === 'tea' ? 0 : 0.06), it.z);
          quaternion.setFromAxisAngle(Y, it.rotation);
          vector.setScalar(it.scale);

          if (T2.isBillboard) {
            quaternion.identity();
            if (it.rotation > 3.14 && /^grove/.test(t)) {
              vector.x *= -1;
            }
          } else if (/forest|roundTree|coconut|pine|charred/.test(t)) {
            vector.y *= 0.85 + ((it.rotation * 7) % 1) * 0.4;
          }

          matrix.compose(P, quaternion, vector);
          mesh.setMatrixAt(i, matrix);

          if (T2.tint) {
            const v = 1 + (((it.rotation * 13) % 1) - 0.5) * T2.tint * 2;
            const w = (((it.rotation * 29) % 1) - 0.5) * T2.tint;
            col.setRGB(v + w, v, v - w * 0.8);
            mesh.setColorAt(i, col);
          } else if (T2.cloth) {
            mesh.setColorAt(i, tintCloth(it, col, t));
          }
        });

        mesh.computeBoundingSphere();
        if (T2.isBillboard) {
          mesh.boundingSphere.radius += 20;
        }

        if (T2.material.transparent) {
          mesh.renderOrder = t === 'smoke' ? 4 : 3;
        }

        mesh.receiveShadow = !T2.isBillboard && !/grass|fern|tallGrass|gravel/.test(t);
        mesh.matrixAutoUpdate = false;

        mesh.userData = {
          name: t,
          far: T2.far,
          cast: T2.cast,
          hi: T2.geometry,
          lo: T2.lo,
          card: T2.card,
          material: T2.material,
          billboardMaterial: T2.billboardMaterial,
        };

        this.group.add(mesh);
        chunk.inst.push(mesh);

        if (
          T2.lo &&
          !T2.isBillboard &&
          (T2.geometry.index.count > 750 || T2.geometry.index.count * l.length > 40000)
        ) {
          const m2 = new THREE.InstancedMesh(T2.lo, T2.material, l.length);
          const userData = mesh.userData;

          if (mesh.instanceColor) {
            m2.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(l.length * 3), 3);
          }

          m2.count = 0;
          m2.visible = m2.matrixAutoUpdate = false;
          m2.boundingSphere = mesh.boundingSphere;
          m2.receiveShadow = mesh.receiveShadow;
          m2.renderOrder = mesh.renderOrder;
          userData.m2 = m2;
          userData.B = mesh.instanceMatrix.array.slice();
          userData.K = mesh.instanceColor && mesh.instanceColor.array.slice();
          userData.rd = clamp(T2.geometry.boundingSphere.radius / 5, 0.5, 1.1) * (/house/.test(t) ? 1.5 : 1);
          userData.lampPoints = 0;
          this.group.add(m2);
        }
      }

      delete chunk.by;
      if (performance.now() - last > 28) {
        onProgress(
          0.74 + ((0.24 * ++k) / this.chunks.length) * 3 > 0.98
            ? 0.98
            : 0.74 + (0.24 * k) / this.chunks.length
        );
        await nextFrame();
        last = performance.now();
      }

      k++;
    }

    if (renderOptions.farShadows && this.quality.shadow && FarShadows) {
      this.farShadows = new FarShadows(this, this.renderer, this.quality);
    }

    onProgress(1);
  }

  /**
   * Detailed versions only for objects that are really close and in front of the camera; the rest of the
   * chunk uses the light version.
   */
  splitByDistance(m, cam, dir) {
    const userData = m.userData;
    const B = userData.B;
    const K = userData.K;
    const a = m.instanceMatrix.array;
    const b = userData.m2.instanceMatrix.array;
    const colors = K && m.instanceColor.array;
    const kb = K && userData.m2.instanceColor.array;
    const R2 = (this.quality.nearDistance * userData.rd) ** 2;
    let i = 0;
    let j = 0;

    for (let k = 0, n = B.length / 16; k < n; k++) {
      const o = k * 16;
      const x = B[o + 12] - cam.x;
      const z = B[o + 14] - cam.z;
      const dk = x * x + z * z < R2 && (!dir || x * dir.x + z * dir.z > -13);
      const t = dk ? i++ : j++;
      const A = dk ? a : b;

      for (let q = 0; q < 16; q++) {
        A[t * 16 + q] = B[o + q];
      }

      if (K) {
        const C = dk ? colors : kb;
        C[t * 3] = K[k * 3];
        C[t * 3 + 1] = K[k * 3 + 1];
        C[t * 3 + 2] = K[k * 3 + 2];
      }
    }

    m.count = i;
    userData.m2.count = j;
    m.instanceMatrix.needsUpdate = userData.m2.instanceMatrix.needsUpdate = true;

    if (K) {
      m.instanceColor.needsUpdate = userData.m2.instanceColor.needsUpdate = true;
    }
  }

  drawAll(m) {
    const userData = m.userData;
    m.instanceMatrix.array.set(userData.B);
    m.instanceMatrix.needsUpdate = true;

    if (userData.K) {
      m.instanceColor.array.set(userData.K);
      m.instanceColor.needsUpdate = true;
    }

    m.count = userData.B.length / 16;
    userData.m2.count = 0;
    userData.m2.visible = false;
    userData.lampPoints = 0;
  }

  update(cam, shadow, dir) {
    for (const section of this.road) {
      const near = Math.hypot(section.x - cam.x, section.z - cam.z) < 62 + this.quality.detailDistance;
      section.g.setDrawRange(near ? 0 : section.full, near ? section.full : section.all - section.full);
    }

    if (this.wall) {
      updateRockWalls(this, cam);
    }

    for (const entry of this.near) {
      entry.m.geometry =
        Math.hypot(entry.x - cam.x, entry.z - cam.z) < this.quality.detailDistance + entry.extraDistance
          ? entry.hi
          : entry.lo;
    }

    const L = this.lampSlot || (this.lampSlot = { lampPoints: 1, x: 1e9, z: 0, a: 0 });
    const a = dir ? Math.atan2(dir.x, dir.z) : 9;

    if (
      Math.hypot(cam.x - L.x, cam.z - L.z) > 4 ||
      (dir ? L.a > 5 || Math.abs(Math.atan2(Math.sin(a - L.a), Math.cos(a - L.a))) > 0.25 : L.a < 5)
    ) {
      L.x = cam.x;
      L.z = cam.z;
      L.a = a;
      L.lampPoints++;
    }

    // Cull by distance per kind; only recomputed after the camera moved more than a metre.
    const G = this.grassCell || (this.grassCell = { x: 1e9 });
    const quality =
      this.quality.detailDistance + this.quality.drawDistance * 1e3 + this.quality.nearDistance * 1e6;

    if (
      Math.abs(cam.x - G.x) + Math.abs(cam.z - G.z) < 1.2 &&
      G.s === shadow &&
      G.t === L.lampPoints &&
      G.q === quality
    ) {
      return;
    }

    G.x = cam.x;
    G.z = cam.z;
    G.s = shadow;
    G.t = L.lampPoints;
    G.q = quality;

    for (const chunk of this.chunks) {
      const d = Math.hypot(chunk.x - cam.x, chunk.z - cam.z) - 58;
      chunk.m.visible = d < 560;

      for (const m of chunk.inst) {
        const userData = m.userData;
        const bay = shadow && userData.cast && d < (this.quality.detailDistance > 20 ? 26 : 5);
        m.visible = d < userData.far * this.quality.drawDistance;
        m.castShadow = bay;

        if (!userData.lo) {
          continue;
        }

        if (userData.m2) {
          if (m.visible && d - 10 < this.quality.nearDistance * userData.rd) {
            if (userData.lampPoints !== L.lampPoints) {
              this.splitByDistance(m, cam, dir);
              userData.lampPoints = L.lampPoints;
            }

            m.geometry = userData.hi;
            m.material = userData.material;
            m.visible = m.count > 0;
            userData.m2.visible = userData.m2.count > 0;
            userData.m2.castShadow = bay;
            continue;
          }

          if (userData.lampPoints) {
            this.drawAll(m);
          }
        }

        const far = userData.card && d > this.quality.detailDistance + 40;
        m.geometry =
          d < this.quality.detailDistance && !userData.m2 ? userData.hi : far ? userData.card : userData.lo;

        if (userData.card) {
          m.material = far ? userData.billboardMaterial : userData.material;
        }
      }
    }
  }

  water() {
    const track = this.track;
    const riverMaterial = createWaterMaterial(track.def.col.water, false);
    this.disposables.push(riverMaterial);

    for (const river of track.rivers) {
      if (river.flow) {
        buildStream(this, river);
        continue;
      }

      const w = river.halfWidth + 1.9;
      const P = [];
      const D = [];
      const I = [];
      const N = [];
      const sin = Math.sin(river.heading);
      const cos = Math.cos(river.heading);

      for (let q = 0; q <= 30; q++) {
        const v = lerp(-river.L[1], river.L[0], q / 30);
        for (const u of [-w, w]) {
          P.push(river.x - cos * v + sin * u, river.water, river.z + sin * v + cos * u);
          D.push(1);
          N.push(0, 1, 0);
        }

        if (q) {
          const b = q * 2;
          I.push(b - 2, b - 1, b, b - 1, b + 1, b);
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', setInstanceAttributes(P, 3));
      geometry.setAttribute('normal', setInstanceAttributes(N, 3));
      geometry.setAttribute('aD', setInstanceAttributes(D, 1));
      geometry.setIndex(I);
      const mesh = new THREE.Mesh(geometry, riverMaterial);
      riverMaterial.side = THREE.DoubleSide;
      mesh.renderOrder = 1;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.disposables.push(geometry);
    }

    // Flood: only cells that really are below the water surface.
    if (track.flood) {
      const y = track.flood.y;
      const point = track.at((track.flood.s0 + track.flood.s1) / 2, 0);
      const S = 210;
      const C2 = 7;
      const P = [];
      const N = [];
      const D = [];
      const I = [];
      const map = new Map();

      const v = (i, j) => {
        const k = i * 1000 + j;
        if (!map.has(k)) {
          map.set(k, P.length / 3);
          P.push(point.x + i * C2, y, point.z + j * C2);
          N.push(0, 1, 0);
          D.push(1);
        }

        return map.get(k);
      };

      for (let i = (-S / C2) | 0; i < S / C2; i++) {
        for (let j = (-S / C2) | 0; j < S / C2; j++) {
          const x = point.x + (i + 0.5) * C2;
          const z = point.z + (j + 0.5) * C2;
          const nearest = track.near(x, z, 130);

          if (!nearest || nearest.i < track.flood.a - 38 || nearest.i > track.flood.b + 38) {
            continue;
          }
          if (
            Math.min(
              track.grid(x, z),
              track.grid(x - 3.4, z - 3.4),
              track.grid(x + 3.4, z + 3.4),
              track.grid(x - 3.4, z + 3.4),
              track.grid(x + 3.4, z - 3.4),
              nearest.d < 6 ? track.h[nearest.i] : 99
            ) >
            y + 0.05
          ) {
            continue;
          }

          const a = v(i, j);
          const b = v(i + 1, j);
          const c = v(i, j + 1);
          const d = v(i + 1, j + 1);
          I.push(a, c, b, b, c, d);
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', setInstanceAttributes(P, 3));
      geometry.setAttribute('normal', setInstanceAttributes(N, 3));
      geometry.setAttribute('aD', setInstanceAttributes(D, 1));
      geometry.setIndex(I);
      const mesh = new THREE.Mesh(geometry, riverMaterial);
      riverMaterial.side = THREE.DoubleSide;
      mesh.renderOrder = 1;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.disposables.push(geometry);
    }

    if (track.pond) {
      const pond = track.pond;
      const C2 = 5;
      const P = [];
      const N = [];
      const D = [];
      const I = [];
      const map = new Map();

      const v = (i, j) => {
        const q = i * 1000 + j;
        if (!map.has(q)) {
          map.set(q, P.length / 3);
          P.push(pond.x + i * C2, pond.y, pond.z + j * C2);
          N.push(0, 1, 0);
          D.push(1);
        }

        return map.get(q);
      };

      const nx = Math.ceil((pond.rx * 1.25) / C2);
      const nz = Math.ceil((pond.rz * 1.25) / C2);

      for (let i = -nx; i < nx; i++) {
        for (let j = -nz; j < nz; j++) {
          const x = pond.x + (i + 0.5) * C2;
          const z = pond.z + (j + 0.5) * C2;

          if (track.pondFactor(x, z) > 1.24) {
            continue;
          }

          let r = 9;
          for (const a of [-2.5, 0, 2.5]) {
            for (const b of [-2.5, 0, 2.5]) {
              r = Math.min(r, track.grid(x + a, z + b));
            }
          }

          const nearest = track.near(x, z, 9);
          if (nearest) {
            r = Math.min(r, track.h[nearest.i] - 0.1);
          }

          if (r > pond.y + 0.05) {
            continue;
          }

          const a = v(i, j);
          const b = v(i + 1, j);
          const c = v(i, j + 1);
          const d = v(i + 1, j + 1);
          I.push(a, c, b, b, c, d);
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', setInstanceAttributes(P, 3));
      geometry.setAttribute('normal', setInstanceAttributes(N, 3));
      geometry.setAttribute('aD', setInstanceAttributes(D, 1));
      geometry.setIndex(I);
      const mesh = new THREE.Mesh(geometry, riverMaterial);
      riverMaterial.side = THREE.DoubleSide;
      mesh.renderOrder = 1;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.disposables.push(geometry);
    }

    // Sea: depth from the terrain height, so there is foam along the shore.
    if (track.def.sea) {
      const x0 = track.gx - 200;
      const x1 = track.box[0] + 30;
      const z0 = track.gz - 200;
      const z1 = track.gz + track.nz * 4 + 200;
      const nx = Math.ceil((x1 - x0) / 9);
      const nz = Math.ceil((z1 - z0) / 14);
      const P = [];
      const D = [];
      const N = [];
      const I = [];

      for (let j = 0; j <= nz; j++) {
        for (let i = 0; i <= nx; i++) {
          const x = lerp(x0, x1, i / nx);
          const z = lerp(z0, z1, j / nz);
          P.push(i === 0 ? x - 1400 : x, 0.0, z);
          N.push(0, 1, 0);
          D.push(x > track.gx && z > track.gz && z < track.gz + (track.nz - 1) * 4 ? -track.grid(x, z) : 7);

          if (i && j) {
            const b = j * (nx + 1) + i;
            I.push(b - nx - 2, b - 1, b - nx - 1, b - nx - 1, b - 1, b);
          }
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', setInstanceAttributes(P, 3));
      geometry.setAttribute('normal', setInstanceAttributes(N, 3));
      geometry.setAttribute('aD', setInstanceAttributes(D, 1));
      geometry.setIndex(I);
      const material = createWaterMaterial('#1f5a66', true);
      material.side = THREE.DoubleSide;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = 1;
      this.group.add(mesh);
      this.disposables.push(geometry, material);
    }
  }

  banner(text, sub, bg, fg) {
    const [c, g] = createCanvas(1024, 192);
    g.fillStyle = bg;
    g.fillRect(0, 0, 1024, 192);
    g.fillStyle = 'rgba(255,255,255,.16)';

    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.moveTo(i * 130, 0);
      g.lineTo(i * 130 + 50, 0);
      g.lineTo(i * 130 - 10, 192);
      g.lineTo(i * 130 - 60, 192);
      g.fill();
    }

    for (let i = 0; i < 26; i++) {
      for (let j = 0; j < 4; j++) {
        for (const x of [0, 1024 - 96]) {
          if (i < 4) {
            g.fillStyle = (i + j) & 1 ? '#111' : '#fff';
            g.fillRect(x + i * 24, j * 48, 24, 48);
          }
        }
      }
    }

    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'italic 800 118px "Saira Extra Condensed", "Arial Narrow", sans-serif';
    g.fillText(text, 512, 84);
    g.font = '600 38px "Saira Extra Condensed", "Arial Narrow", sans-serif';
    g.fillText(sub, 512, 162);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    this.disposables.push(texture);

    return texture;
  }

  /** Inflatable start and finish arches. */
  gates() {
    const track = this.track;
    const halfWidth = track.halfWidth;

    for (const [s, tx, bg] of [
      [track.startS + 7, 'START', '#b3271b'],
      [track.finishS, 'FINISH', '#14201c'],
    ]) {
      const point = track.at(s, 0);
      const group = new THREE.Group();
      group.position.set(point.x, point.h, point.z);
      group.rotation.y = point.heading;
      const w = halfWidth + 1.7;
      const pts = [
        [-w, -1],
        [-w, 3.4],
        [-w + 0.9, 4.9],
        [-w + 2.4, 5.5],
        [w - 2.4, 5.5],
        [w - 0.9, 4.9],
        [w, 3.4],
        [w, -1],
      ].map(q => new THREE.Vector3(q[0], q[1], 0));
      const geometry = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.2),
        48,
        0.52,
        10
      );
      const cc = [];
      const positions = geometry.attributes.position;
      const color = new THREE.Color(bg);
      const B = new THREE.Color('#f2efe8');

      for (let i = 0; i < positions.count; i++) {
        const k = ((i / 11) | 0) % 12 < 6 ? color : B;
        cc.push(k.r, k.g, k.b);
      }

      geometry.setAttribute('color', setInstanceAttributes(cc, 3));
      const mt = patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }));
      const mesh = new THREE.Mesh(geometry, mt);
      mesh.castShadow = true;
      group.add(mesh);
      const bt = this.banner(tx, 'RALLY KHATULISTIWA', bg, '#fff');
      const bm = patchMaterial(new THREE.MeshLambertMaterial({ map: bt, side: THREE.FrontSide }));
      const pg = new THREE.PlaneGeometry(halfWidth * 1.62, halfWidth * 0.3);

      for (const f of [0, Math.PI]) {
        const b = new THREE.Mesh(pg, bm);
        b.position.set(0, 5.45, f ? 0.56 : -0.56);
        b.rotation.y = f ? 0 : Math.PI;
        group.add(b);
      }

      this.group.add(group);
      this.disposables.push(geometry, mt, bm, pg);
      track.addCollider(track.at(s, w).x, track.at(s, w).z, 0.5, 'arch');
      track.addCollider(track.at(s, -w).x, track.at(s, -w).z, 0.5, 'arch');
    }
  }

  /** Red tape on stakes, and guard rails. */
  fences() {
    const track = this.track;
    const add = (g, material) => {
      const mesh = new THREE.Mesh(g.build(), material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      this.disposables.push(mesh.geometry);
    };

    for (const [a, b, d] of track.tape || []) {
      const builder = new GeometryBuilder();
      let pr = null;
      let k = 0;

      for (let s = a; s <= b; s += 0.8, k++) {
        const point = track.pointAt(s, d);
        const y = track.grid(point.x, point.z);
        const post = k % 5 === 0;
        const sag = Math.sin(((k % 5) / 5) * Math.PI) * 0.14;

        if (post) {
          builder.box(point.x, y + 0.42, point.z, 0.035, 1.1, 0.035, [0.12, 0.12, 0.13], [3, 0]);
        }

        if (track.near(point.x, point.z, track.halfWidth + 2.6)) {
          pr = null;
          continue;
        }

        const c = [0.92, 0.11, 0.05];
        const vector = new THREE.Vector3(Math.cos(point.heading), 0.2, -Math.sin(point.heading));
        const id = [0, 0.085].map(h =>
          builder.vertex(
            new THREE.Vector3(point.x, y + 0.8 - sag + h, point.z),
            vector,
            0.995,
            0.5,
            c,
            post ? 0 : 0.5
          )
        );

        if (pr) {
          builder.quad(pr[0], id[0], id[1], pr[1]);
        }

        pr = id;
      }

      add(builder, propMaterial);
    }

    for (const [a, b, d] of track.rail || []) {
      const builder = new GeometryBuilder();
      let pr = null;
      let k = 0;
      const sg = Math.sign(d);

      for (let s = a; s <= b; s += 1, k++) {
        const point = track.pointAt(s, d);
        const y = track.grid(point.x, point.z);
        const nx = Math.cos(point.heading) * sg;
        const nz = -Math.sin(point.heading) * sg;

        if (k % 3 === 0) {
          builder.box(
            point.x - nx * 0.14,
            y + 0.28,
            point.z - nz * 0.14,
            0.12,
            0.95,
            0.12,
            [0.3, 0.24, 0.2],
            [3, 0],
            point.heading
          );
        }

        const rs = (k * 0.37) % 1 < 0.3 ? 0.78 : 1;
        const id = [
          [0.4, 0, -0.3],
          [0.47, 0.055, 0.2],
          [0.55, 0.01, -0.1],
          [0.63, 0.055, 0.3],
          [0.7, 0, 0.7],
        ].map(([h, o, ny]) =>
          builder.vertex(
            new THREE.Vector3(point.x + nx * o, y + h, point.z + nz * o),
            new THREE.Vector3(nx, ny, nz).normalize(),
            0.995,
            0.5,
            [0.62 * rs, 0.6 * rs, 0.57 * rs]
          )
        );

        if (pr) {
          for (let q = 0; q < 4; q++) {
            builder.quad(pr[q], id[q], id[q + 1], pr[q + 1]);
          }
        }

        pr = id;
      }

      add(builder, propMaterial);
    }
  }

  cliffs() {
    const track = this.track;
    const halfWidth = track.halfWidth;

    if (!track.cliffs || !track.cliffs.length) {
      return;
    }

    const material = createCliffMaterial(track.def);
    this.disposables.push(material);
    const D = [2.05, 2.3, 2.5, 2.68, 2.84, 3.0, 3.16, 3.34, 3.6, 4.1, 5.2, 7, 9, 11.4].map(
      v => halfWidth + v
    );
    const K = D.length;

    for (const cliff of track.cliffs) {
      const P = [];
      const A = [];
      const S = [];
      const I = [];
      const st = 0.5;
      const n = Math.floor((cliff.s1 - cliff.s0) / st);

      for (let r = 0; r <= n; r++) {
        const s = cliff.s0 + r * st;
        const ed = smoothstep(0, 9, Math.min(s - cliff.s0, cliff.s1 - s));

        D.forEach((d0, q) => {
          const f = q > 0 && q < 9 ? 1 : 0;
          const gr =
            sampleNoise(s * 0.085, 0.02 * q, 1) * 0.55 + sampleNoise(s * 0.31, 0.3 + q * 0.01, 1) * 0.45;
          const d =
            d0 +
            f * ed * (smoothstep(0.62, 0.34, gr) * 0.42 - 0.12 + (noise2D(s * 1.7, q * 0.8) - 0.5) * 0.14);
          const point = track.pointAt(s, cliff.side * d);
          const y =
            track.cliffY(cliff, s, d0) -
            (q === 0 ? 0.35 : 0) +
            (f ? (noise2D(s * 2.3 + 9, q) - 0.5) * 0.12 * ed : 0);
          const y0 = track.h[clamp(Math.round(s / SAMPLE_STEP), 0, track.n - 1)];
          const heading = point.heading;
          P.push(point.x, y, point.z);
          A.push(
            0.4,
            (1 / (1 + this.shade(point.x, point.z) * 0.35)) * (q < 3 ? 0.8 : 1),
            0,
            Math.cos(heading)
          );
          S.push(s, y - y0, q < 8 ? 1 : q === 8 ? 0.55 : 0, Math.sin(heading));
        });

        if (r) {
          for (let q = 0; q < K - 1; q++) {
            const a = (r - 1) * K + q;
            const b = r * K + q;
            I.push(a, a + 1, b, a + 1, b + 1, b);
          }
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', setInstanceAttributes(P, 3));
      geometry.setAttribute('aG', setInstanceAttributes(A, 4));
      geometry.setAttribute('aS', setInstanceAttributes(S, 4));
      geometry.setIndex(I);
      geometry.computeVertexNormals();
      const normals = geometry.attributes.normal;
      let up = 0;

      for (let i = 0; i < normals.count; i++) {
        up += normals.getY(i);
      }

      if (up < 0) {
        for (let i = 0; i < normals.array.length; i++) {
          normals.array[i] *= -1;
        }

        for (let i = 0; i < I.length; i += 3) {
          const t = I[i];
          I[i] = I[i + 1];
          I[i + 1] = t;
        }

        geometry.setIndex(I);
      }

      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      this.disposables.push(geometry);
    }
  }

  /** Heavy machinery on the logging site. */
  machines() {
    const track = this.track;
    const z = (track.def.zone || []).find(q => q[2] === 'logged');

    if (!z) {
      return;
    }

    for (const [t, f, d, r] of [
      ['excavator', 0.3, 15, 0.9],
      ['truck', 0.55, -(track.halfWidth + 4.6), 0.06],
      ['excavator', 0.78, -19, -2.2],
      ['truck', 0.16, 21, 1.2],
      ['digger2', 0.45, 8.4, Math.PI / 2],
      ['digger2', 0.45, -8.4, -Math.PI / 2],
    ]) {
      const point = track.at(lerp(z[0], z[1], f), d);
      const T2 = objectTypes[t];
      const mesh = new THREE.Mesh(T2.geometry, T2.material);
      mesh.position.set(point.x, track.grid(point.x, point.z) - 0.05, point.z);
      mesh.rotation.y = point.heading + r;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      mesh.updateMatrixWorld();
      const L = t === 'truck' ? [-3.5, -1.2, 1.2, 3.5] : [-1, 1];

      for (const o of L) {
        track.addCollider(
          point.x + Math.sin(mesh.rotation.y) * o,
          point.z + Math.cos(mesh.rotation.y) * o,
          1.35,
          t
        );
      }
    }
  }

  bridges() {
    const track = this.track;
    for (const river of track.rivers) {
      if (river.bridge) {
        const builder = new GeometryBuilder();
        const halfWidth = track.halfWidth;
        const wd = [0.42, 0.31, 0.22];
        const lt = [0.62, 0.48, 0.34];
        const L = 25;
        const top = 0;

        for (const s of [-1, 1]) {
          builder.box(s * (halfWidth + 0.12), top - 0.28, 0, 0.3, 0.5, L, wd, [0, 0]);
          builder.box(s * (halfWidth + 0.12), 1.02, 0, 0.12, 0.12, L, lt, [0, 0]);
          builder.box(s * (halfWidth + 0.12), 0.55, 0, 0.08, 0.1, L, lt, [0, 0]);

          for (let i = -6; i <= 6; i++) {
            builder.box(s * (halfWidth + 0.12), 0.42, i * 2.03, 0.15, 1.3, 0.15, wd, [0, 0]);
          }

          for (let i = -6; i < 6; i++) {
            builder.box(s * (halfWidth + 0.06), 0.55, i * 2.03 + 1, 0.05, 0.06, 2.05, lt, [0, 0]);
          }
        }

        for (const z of [-8, -2.7, 2.7, 8]) {
          for (const x of [-halfWidth + 0.5, 0, halfWidth - 0.5]) {
            builder.box(x, -2.6, z, 0.34, 4.6, 0.34, wd, [0, 0]);
          }

          builder.box(0, -0.62, z, halfWidth * 2, 0.3, 0.32, wd, [0, 0]);
          builder.box(0, -2, z, halfWidth * 2, 0.18, 0.14, wd, [0, 0], 0);
        }

        for (const s of [-1, 1]) {
          builder.box(0, -0.9, s * 12.2, halfWidth * 2 + 1.4, 1.9, 0.5, [0.5, 0.47, 0.42], [3, 0]);
        }

        const mesh = new THREE.Mesh(builder.build(), propMaterial);
        mesh.position.set(river.x, track.h[river.i], river.z);
        mesh.rotation.y = river.heading;
        mesh.castShadow = mesh.receiveShadow = true;
        this.group.add(mesh);
        this.disposables.push(mesh.geometry);
      }
    }
  }

  dispose() {
    if (this.farShadows) {
      this.farShadows.dispose();
      this.farShadows = null;
    }

    this.group.traverse(o => {
      if (o.isInstancedMesh) {
        o.dispose();
      }
      if (o.isSkinnedMesh) {
        o.skeleton.dispose();
      }
    });

    this.disposables.forEach(j => j.dispose());
    this.group.removeFromParent();
  }
}
