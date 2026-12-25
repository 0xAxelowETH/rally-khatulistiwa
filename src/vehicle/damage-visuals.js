// Visible damage: a dent field deforms the body, plus scratches, loose panels and broken lamps.
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { noise2D } from '../core/noise.js';
import { vec3 } from '../core/vec3.js';
import { DamageRecord } from '../physics/damage-record.js';
import { replaceInShader } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';

const NX = 24;
const NY = 16;
const NZ = 48;
const CELL_COUNT = NX * NY * NZ;
const FIELD_ORIGIN = [-1.12, 0, -2.36];
const FIELD_SIZE = [2.24, 1.6, 4.72];

function glslVec3(a) {
  return `vec3(${a.map(v => v.toFixed(3)).join(',')})`;
}

const FIELD_COORD = `(p-${glslVec3(FIELD_ORIGIN)})/${glslVec3(FIELD_SIZE)}`;

function singlePixelTexture(d, n = 1) {
  const texture = new THREE.DataTexture(new Uint8Array(d), n, n, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

uniforms.uFoldMap = { value: singlePixelTexture([128, 128, 128, 255]) };
uniforms.uScratchMap = { value: singlePixelTexture([0, 0, 0, 255]) };

// Metal-fold and scratch textures, loaded in the background.
let loaded = 0;

export function loadDamageTextures() {
  if (loaded++) {
    return;
  }

  for (const [k, u] of [
    ['dents', 'uFoldMap'],
    ['scratches', 'uScratchMap'],
  ]) {
    const image = new Image();
    image.onload = () => {
      const texture = new THREE.Texture(image);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      uniforms[u].value = texture;
    };

    image.src = `assets/images/${k}.jpg`;
  }
}

export function applyDentDeform(shader) {
  replaceInShader(
    shader,
    'vertexShader',
    '#include <common>',
    /* glsl */ `
      #include <common>
      #if __VERSION__ >= 300
      uniform highp sampler3D uDentField;
      uniform float uDamaged;
      vec3 dentOffset(vec3 p) {
        return texture(uDentField, ${FIELD_COORD}).xyz;
      }
      #endif
    `
  );
  replaceInShader(
    shader,
    'vertexShader',
    '#include <beginnormal_vertex>',
    /* glsl */ `
      #include <beginnormal_vertex>
      vec3 gsr = vec3(0.0);
      #if __VERSION__ >= 300
      if (uDamaged > 0.0) {
        vec3 a = position;
        vec3 n = objectNormal;
        const float e = 0.055;
        gsr = dentOffset(a);
        vec3 g = vec3(dot(dentOffset(a + vec3(e, 0.0, 0.0)) - dentOffset(a - vec3(e, 0.0, 0.0)), n),
          dot(dentOffset(a + vec3(0.0, e, 0.0)) - dentOffset(a - vec3(0.0, e, 0.0)), n),
            dot(dentOffset(a + vec3(0.0, 0.0, e)) - dentOffset(a - vec3(0.0, 0.0, e)), n)) / (2.0 * e);
        objectNormal = normalize(n - g);
      }
      #endif
    `
  );
  replaceInShader(
    shader,
    'vertexShader',
    '#include <begin_vertex>',
    '#include <begin_vertex>\ntransformed += gsr;'
  );
}

/**
 * Scratched paint: fine lines, grey primer, then metal (or plastic on the bumpers). Folded metal changes
 * the direction of the reflections.
 */
export const GLSL_DAMAGE = /* glsl */ `
  uniform mat3 normalMatrix;
  uniform float uDamaged;
  uniform sampler2D uFoldMap, uScratchMap;
  float rL = 0.0;
  float rP = 0.0;
  float rPl = 0.0;
  vec3 rN = vec3(0.0);
  #if __VERSION__ >= 300
  uniform mediump sampler3D uScarField;
  vec4 scarAt(vec3 p) {
    return texture(uScarField, ${FIELD_COORD});
  }

  #else
  vec4 scarAt(vec3 p) {
    return vec4(0.0);
  }
  #endif
`;
export const GLSL_SCRATCHES = /* glsl */ `
  if (uDamaged > 0.0) {
    vec3 oN = abs(cross(dFdx(vOb), dFdy(vOb)));
    vec4 lk = scarAt(vOb);
    bool ax = oN.x > max(oN.y, oN.z);
    bool ay = !ax && oN.y > oN.z;
    vec2 q = ax ? vOb.zy : ay ? vOb.zx : vOb.xy;
    vec3 k1 = texture2D(uFoldMap, q * 1.55 + vec2(0.37, 0.12)).rgb;
    vec3 k2 = texture2D(uFoldMap, mat2(0.8, 0.6, -0.6, 0.8) * q * 3.7).rgb;
    vec3 s1 = texture2D(uScratchMap, q * vec2(1.05, 1.3)).rgb;
    vec3 s2 = texture2D(uScratchMap, mat2(0.96, 0.28, -0.28, 0.96) * q * vec2(2.1, 2.6) + 0.41).rgb;
    vec2 kn = ((k1.rg - 0.5) * 2.0 + (k2.rg - 0.5) * 0.9) * lk.r * 1.25;
    rN = ax ? vec3(0.0, kn.y, kn.x) : ay ? vec3(kn.y, 0.0, kn.x) : vec3(kn, 0.0);
    rPl = max(step(1.66, vOb.z) * step(vOb.y, 0.7), step(vOb.z, -1.62) * step(vOb.y, 0.66));
    float g = lk.g + max(0.0, lk.r - 0.55) * 0.35 * k1.b;
    float kl = max(s1.g, s2.g * 0.8) * 0.72 + (s1.b * 0.6 + s2.b * 0.4) * 0.62;
    float tp = max(s1.r, s2.r * 0.8) * smoothstep(0.02, 0.34, g);
    rP = smoothstep(1.12 - g * 0.78, 1.18 - g * 0.78, kl);
    rL = smoothstep(1.21 - g * 0.78, 1.27 - g * 0.78, kl);
    float tr = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    diffuseColor.rgb = mix(diffuseColor.rgb,
      mix(vec3(0.5, 0.5, 0.48), diffuseColor.rgb * 0.4, step(0.45, tr)), tp * 0.62);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.3, 0.31, 0.31), vec3(0.09), rPl), rP);
    diffuseColor.rgb = mix(diffuseColor.rgb,
      mix(vec3(0.27, 0.27, 0.28) * (0.6 + 0.6 * s2.b), vec3(0.028) * (0.7 + s2.b), rPl), rL);
    diffuseColor.rgb *= 1.0 - 0.34 * lk.r * (1.0 - k1.b);
  }
`;

let jitterCache = null;

function getJitter() {
  if (jitterCache) {
    return jitterCache;
  }

  const a = (jitterCache = [0, 1, 2].map(() => new Float32Array(CELL_COUNT)));
  for (let iz = 0, i = 0; iz < NZ; iz++) {
    for (let iy = 0; iy < NY; iy++) {
      for (let ix = 0; ix < NX; ix++, i++) {
        const x = FIELD_ORIGIN[0] + (FIELD_SIZE[0] * (ix + 0.5)) / NX;
        const y = (FIELD_SIZE[1] * (iy + 0.5)) / NY;
        const z = FIELD_ORIGIN[2] + (FIELD_SIZE[2] * (iz + 0.5)) / NZ;
        a[0][i] = noise2D(x * 4.3 + 7, y * 4.9 + z * 3.7);
        a[1][i] = noise2D(z * 5.1 - 7, x * 4.1 + y * 5.3);
        a[2][i] = noise2D(y * 5.7 + 3.5, z * 4.4 - x * 3.9);
      }
    }
  }

  return a;
}

const PANELS = ['bonnet', 'frontBumper', 'rearBumper', 'wing', 'leftMirror', 'rightMirror'];

export class DamageVisuals {
  constructor(own, chassis, panel, I, sp) {
    this.uniforms = own;
    this.chassis = chassis;
    this.panels = panel;
    this.info = I;
    this.spec = sp;
    this.offsets = new Float32Array(CELL_COUNT * 3);
    this.offsetTexels = new Uint16Array(CELL_COUNT * 4);
    this.scarTexels = new Uint8Array(CELL_COUNT * 4);

    const T = (C, d, type) => {
      const t = new C(d, NX, NY, NZ);
      t.format = THREE.RGBAFormat;
      t.type = type;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
      t.unpackAlignment = 1;
      t.needsUpdate = true;

      return t;
    };

    this.dentTexture = own.uDentField.value = T(THREE.Data3DTexture, this.offsetTexels, THREE.HalfFloatType);
    this.scarTexture = own.uScarField.value = T(THREE.Data3DTexture, this.scarTexels, THREE.UnsignedByteType);
    this.damageRecord = new DamageRecord();
    this.debris = [];
    this.gt = 0;
    this.t = 0;
    this.panelState = {};

    for (const k of PANELS) {
      this.panelState[k] = { s: 0, a: 0, v: 0 };
    }

    this.prepare();
  }

  /** Hinge position of every panel. */
  prepare() {
    const info = this.info;
    const zf = info.zf;
    const zr = info.zr;

    const E = {
      bonnet: [0, info.bonnet ? info.bonnet[2] : 0.92, info.bonnet ? info.bonnet[1] : 0.92],
      frontBumper: [0, 0.45, zf - 0.34],
      rearBumper: [0, 0.5, zr + 0.34],
      wing: [0, 1.02, zr + 0.42],
      leftMirror: [0.76, 0.98, 0.66],
      rightMirror: [-0.76, 0.98, 0.66],
    };

    for (const k of PANELS) {
      const g = this.panels[k];
      if (!g) {
        continue;
      }

      g.userData.e = vec3(...E[k]);
      this.setHinge(k, E[k][0]);
    }
  }

  setHinge(k, x) {
    const g = this.panels[k];
    const e = g.userData.e;
    e.x = x;
    g.position.copy(e);
    g.rotation.set(0, 0, 0);

    for (const o of g.children) {
      o.position.copy(e).negate();
    }
  }

  repair() {
    this.offsets.fill(0);
    this.offsetTexels.fill(0);
    this.scarTexels.fill(0);
    this.dentTexture.needsUpdate = this.scarTexture.needsUpdate = true;
    this.uniforms.uDamaged.value = 0;
    this.uniforms.uHit.value.forEach(v => v.set(0, 0, 0, 0));
    this.uniforms.uLampHealth.value.set(1, 1, 1, 1);
    this.damageRecord.reset();
    this.clearDebris();

    for (const k of PANELS) {
      const g = this.panels[k];
      if (!g) {
        continue;
      }

      this.chassis.add(g);
      g.visible = true;
      this.panelState[k] = { s: 0, a: 0, v: 0 };
    }

    this.prepare();
    if (this.panels.innards) {
      this.panels.innards.visible = false;
    }
  }

  clearDebris() {
    for (const p of this.debris) {
      p.g.removeFromParent();
    }

    this.debris.length = 0;
  }

  /**
   * q: contact point (x, z) and push direction (nx, nz) in car space, f = impact speed in m/s, k = kind of
   * obstacle. quiet: only compute the dents; restore() uploads the texture later.
   */
  press(q, silence) {
    const { x: cx, z: cz, nx, nz, f, k } = q;
    this.damageRecord.hit(q);
    const D = clamp((f - 2) * 0.021, 0, 0.27);

    if (D < 0.006) {
      return;
    }

    const offsets = this.offsets;
    const scarTexels = this.scarTexels;
    const tx = -nz;
    const tz = nx;
    const tree = k === 'tree' || k === 'post' || !k;
    const isRail = k === 'rail' || k === 'fence';
    const rock = k === 'rock';
    const dp = Math.abs(nz) > 0.6;
    const w = tree ? 0.3 : rock ? 0.36 : isRail ? 0.8 : 0.62;
    const yc = rock ? 0.42 : isRail ? 0.52 : 0.66;
    const hs = rock ? 0.26 : isRail ? 0.28 : 0.46;
    const lim = dp ? 0.33 : 0.17;
    const ac = getJitter();
    const gs = ((this.damageRecord.n * 7) % NZ) * NX * NY + ((this.damageRecord.n * 5) % NX);
    const zk = (this.info.bonnet ? (this.info.bonnet[0] + this.info.bonnet[1]) / 2 : 1.4) + 0.08;
    const len = this.spec.axleZ;
    const front = dp && nz < 0;
    const mu = 1.35;

    for (let iz = 0, i = 0; iz < NZ; iz++) {
      const z = FIELD_ORIGIN[2] + (FIELD_SIZE[2] * (iz + 0.5)) / NZ;
      for (let iy = 0; iy < NY; iy++) {
        const y = FIELD_ORIGIN[1] + (FIELD_SIZE[1] * (iy + 0.5)) / NY;
        for (let ix = 0; ix < NX; ix++, i++) {
          const x = FIELD_ORIGIN[0] + (FIELD_SIZE[0] * (ix + 0.5)) / NX;
          const a = (x - cx) * tx + (z - cz) * tz;
          const b = (x - cx) * nx + (z - cz) * nz;
          const A = Math.abs(a) / w;
          const A2 = A * A;

          if (A2 > 15 || b > mu) {
            continue;
          }

          const hh = tree ? smoothstep(1.5, 0.98, y) : Math.exp(-(((y - yc) / hs) ** 2));
          const dl = b < 0 ? 1 : Math.exp(-((b / (dp ? 0.6 : 0.32)) ** 2));
          const s = (Math.exp(-A2 * 1.15) * 0.74 + 0.26 * Math.exp(-A2 * 0.2)) * hh * dl;
          const e = (i + gs) % CELL_COUNT;
          const n1 = ac[0][e];
          const n2 = ac[1][e];
          const n3 = ac[2][e];
          const j = i * 3;
          const m = D * s * (0.7 + 0.6 * n1);
          let ux = nx * m + tx * (n2 - 0.5) * D * s * 0.42;
          let uy = (n3 - 0.55) * D * s * 0.34;
          let uz = nz * m + tz * (n2 - 0.5) * D * s * 0.42;

          // The bonnet folds upwards.
          if (front) {
            const u = (z - zk) / 0.3;
            const l = Math.exp(-A2 * 0.16) * smoothstep(0.6, 0.8, y) * smoothstep(1.12, 0.98, y);
            uy += D * 0.72 * Math.exp(-u * u) * l;
          }

          for (const zl of len) {
            if (Math.abs(x) > 0.46 && Math.hypot(z - zl, y - 0.33) < 0.5) {
              ux *= 0.35;
              uy *= 0.35;
              uz *= 0.35;
            }
          }

          if (y > 0.98) {
            const q1 = lerp(1, 0.3, smoothstep(0.98, 1.2, y));
            ux *= q1;
            uy *= q1;
            uz *= q1;
          }

          let X = offsets[j] + ux;
          let Y = offsets[j + 1] + uy;
          let Z = offsets[j + 2] + uz;
          const distance = Math.hypot(X, Y, Z);

          if (distance > lim) {
            const q2 = Math.max(lim, Math.hypot(offsets[j], offsets[j + 1], offsets[j + 2])) / distance;
            X *= q2;
            Y *= q2;
            Z *= q2;
          }

          offsets[j] = X;
          offsets[j + 1] = Y;
          offsets[j + 2] = Z;
          const c = i * 4;
          scarTexels[c] = Math.min(255, scarTexels[c] + 255 * clamp(D * 6.5 * s * (0.5 + n1), 0, 1));
          const g =
            Math.exp(-A2 * 0.95) *
            hh *
            (b < 0.2 ? 1 : Math.exp(-(((b - 0.2) / 0.2) ** 2))) *
            clamp(0.14 + f * 0.05, 0, 1) *
            (0.55 + 0.9 * n2);
          scarTexels[c + 1] = Math.min(255, scarTexels[c + 1] + 255 * g);
        }
      }
    }

    // Cracked glass.
    if (!silence) {
      this.uploadDents();
    }

    const H = this.uniforms.uHit.value;
    const kd = this.info.kd;

    const placeAt = (X, Y, Z, W) => {
      let j = 0;
      for (let i = 1; i < 4; i++) {
        if (H[i].w < H[j].w) {
          j = i;
        }
      }

      H[j].set(X, Y, Z, Math.min(1, W));
    };

    if (kd && dp && f > 12.5) {
      const y = 1.06;
      const yy = clamp(cx * 0.7, -0.45, 0.45);
      placeAt(
        yy,
        y,
        kd[0] - (y - kd[1]) * kd[2] + this.info.l0 - kd[5] * (Math.abs(yy) / 0.65) ** 2.2,
        nz < 0 ? 0.1 + (f - 12.5) * 0.03 : 0.05
      );
    } else if (!dp && f > 7) {
      placeAt(Math.sign(cx) * 0.68, 1.06, clamp(cz, -0.9, 0.4), (f - 6) * 0.05);
    }

    if (!silence) {
      this.change();
    }
  }

  /**
   * Restores the state from the list of impacts [time, q, scrape]; `record` = the final damage record, if
   * any.
   */
  restore(kr, impacts, until = 1e9) {
    let n = 0;
    for (const [t, q, g] of impacts) {
      if (t > until) {
        break;
      }

      if (g) {
        this.scrape(q);
      } else {
        this.press(q, 1);
      }

      n++;
    }

    if (kr) {
      this.damageRecord.copies(kr);
    }

    if (n || kr) {
      this.uploadDents();
      this.change();

      for (const k of PANELS) {
        const s = this.panelState[k];
        if (s.pending === 2) {
          s.s = 2;
          s.pending = 0;

          if (this.panels[k]) {
            this.panels[k].visible = false;
          }
        }
      }
    }

    return n;
  }

  /** A long scrape along the side scratches the paint without denting much. */
  scrape(q) {
    const { x: cx, z: cz, nx, nz, v, k } = q;
    const scarTexels = this.scarTexels;
    const tx = -nz;
    const tz = nx;
    const isRail = k === 'rail' || k === 'fence';
    const yc = isRail ? 0.54 : 0.62;
    const hs = isRail ? 0.2 : 0.34;
    const ac = getJitter();
    const gs = (this.scrapeCount = (this.scrapeCount || 0) + 1) * 37;
    const g0 = clamp(v * 0.009, 0.02, 0.22);

    for (let iz = 0, i = 0; iz < NZ; iz++) {
      const z = FIELD_ORIGIN[2] + (FIELD_SIZE[2] * (iz + 0.5)) / NZ;
      if (Math.abs(z - cz) > 1) {
        i += NX * NY;
        continue;
      }

      for (let iy = 0; iy < NY; iy++) {
        const y = FIELD_ORIGIN[1] + (FIELD_SIZE[1] * (iy + 0.5)) / NY;
        for (let ix = 0; ix < NX; ix++, i++) {
          const x = FIELD_ORIGIN[0] + (FIELD_SIZE[0] * (ix + 0.5)) / NX;
          const a = (x - cx) * tx + (z - cz) * tz;
          const b = (x - cx) * nx + (z - cz) * nz;

          if (b > 0.4) {
            continue;
          }

          const g =
            Math.exp(-((a / 0.42) ** 2) - ((y - yc) / hs) ** 2) *
            g0 *
            (0.3 + 1.3 * ac[1][(i + gs) % CELL_COUNT]);
          scarTexels[i * 4 + 1] = Math.min(235, scarTexels[i * 4 + 1] + 255 * g);
          scarTexels[i * 4] = Math.min(120, scarTexels[i * 4] + 60 * g);
        }
      }
    }

    this.uniforms.uDamaged.value = 1;
    this.scarTexture.needsUpdate = true;
  }

  uploadDents() {
    const offsets = this.offsets;
    const offsetTexels = this.offsetTexels;
    const toHalfFloat = THREE.DataUtils.toHalfFloat;

    for (let i = 0; i < CELL_COUNT; i++) {
      offsetTexels[i * 4] = toHalfFloat(offsets[i * 3]);
      offsetTexels[i * 4 + 1] = toHalfFloat(offsets[i * 3 + 1]);
      offsetTexels[i * 4 + 2] = toHalfFloat(offsets[i * 3 + 2]);
    }

    this.dentTexture.needsUpdate = this.scarTexture.needsUpdate = true;
    this.uniforms.uDamaged.value = 1;
  }

  slide(x, y, z, o) {
    const f = (v, a) =>
      clamp((((v - FIELD_ORIGIN[a]) / FIELD_SIZE[a]) * [NX, NY, NZ][a] - 0.5) | 0, 0, [NX, NY, NZ][a] - 1);
    const i = ((f(z, 2) * NY + f(y, 1)) * NX + f(x, 0)) * 3;
    return o.set(this.offsets[i], this.offsets[i + 1], this.offsets[i + 2]);
  }

  /** Panels and lamps follow the damage record. */
  change() {
    const damageRecord = this.damageRecord;
    const panelState = this.panelState;
    this.uniforms.uLampHealth.value.set(...damageRecord.lamps);
    let unlocked = 0;

    for (const k of PANELS) {
      const s = panelState[k];
      if (damageRecord[k] > s.s && this.panels[k]) {
        s.pending = damageRecord[k];
        if (damageRecord[k] === 1) {
          s.s = 1;
          if (k === 'frontBumper') {
            this.setHinge(k, -damageRecord.frontSide * 0.6);
          }

          if (k === 'rearBumper') {
            this.setHinge(k, -damageRecord.rearSide * 0.6);
          }
          if (k === 'wing') {
            this.setHinge(k, -damageRecord.rearSide * 0.28);
          }
        }
      }

      if (damageRecord[k]) {
        unlocked = 1;
      }
    }

    if (
      this.panels.innards &&
      unlocked &&
      (damageRecord.bonnet || damageRecord.frontBumper || damageRecord.rearBumper)
    ) {
      this.panels.innards.visible = true;
    }
  }

  /** c = car (position, velocity), D = world: { scene, heightAt(x, z), onLand(p, v) }. */
  update(dt, c, D) {
    const panelState = this.panelState;
    const damageRecord = this.damageRecord;
    const distance = Math.hypot(c.vx, c.vz);
    this.t += dt;
    const t = this.t;
    const az = clamp((c.vy - (this.vy || 0)) / Math.max(dt, 0.004), -30, 30);
    this.vy = c.vy;

    for (const k of PANELS) {
      const s = panelState[k];
      const g = this.panels[k];

      if (!g || (!s.s && !s.pending)) {
        continue;
      }

      if (s.pending === 2 && s.s < 2) {
        s.s = 2;
        s.pending = 0;
        this.detach(k, c, D);
        continue;
      }

      if (s.s !== 1) {
        continue;
      }

      const wobble = (a, w) => a * (noise2D(t * w, k.length * 3.3 + k.charCodeAt(1)) - 0.5) * 2;
      const side = k === 'frontBumper' ? damageRecord.frontSide : damageRecord.rearSide;

      if (k === 'bonnet') {
        const target =
          0.035 +
          clamp(distance / 34, 0, 1) ** 2 * (0.16 + wobble(0.07, 9)) +
          clamp(-az * 0.004, -0.02, 0.08);
        s.v += ((target - s.a) * 90 - s.v * 9) * dt;
        s.a = clamp(s.a + s.v * dt, 0.012, 0.42);
        g.rotation.x = -s.a;
      } else if (k === 'frontBumper' || k === 'rearBumper') {
        const target = 0.105 + wobble(0.03, 7) * clamp(distance / 12, 0, 1) + clamp(az * 0.0035, -0.06, 0.05);
        s.v += ((target - s.a) * 140 - s.v * 10) * dt;
        s.a = clamp(s.a + s.v * dt, 0, 0.135);
        g.rotation.set(
          k === 'frontBumper' ? 0.05 : -0.05,
          side * (k === 'frontBumper' ? -0.075 : 0.075),
          -side * s.a
        );
        s.dragging = s.a > 0.098 && distance > 3;
      } else if (k === 'wing') {
        const target = 0.13 + wobble(0.035, 8) * clamp(distance / 25, 0, 1);
        s.v += ((target - s.a) * 120 - s.v * 9) * dt;
        s.a = clamp(s.a + s.v * dt, 0, 0.3);
        g.rotation.set(0.09 + s.a * 0.3, 0, -side * s.a);
      } else {
        const target = 1 + wobble(0.3, 9);
        s.v += ((target - s.a) * 60 - s.v * 5) * dt;
        s.a += s.v * dt;
        g.rotation.set(0.3 * s.a, 0, (k === 'leftMirror' ? -1 : 1) * s.a);
      }
    }

    for (const p of this.debris) {
      this.fall(p, dt, D);
    }
  }

  detach(k, c, D) {
    // Pivot of the debris = centre of the panel.
    const g = this.panels[k];
    if (!D || !D.scene) {
      g.visible = false;
      return;
    }

    g.updateWorldMatrix(true, false);
    const p = vec3(0, 0, 0);
    const quaternion = new THREE.Quaternion();
    const s = vec3(1, 1, 1);
    g.matrixWorld.decompose(p, quaternion, s);
    const info = this.info;
    const T = {
      bonnet: vec3(0, 0.8, (info.bonnet[0] + info.bonnet[1]) / 2),
      frontBumper: vec3(0, 0.44, info.zf - 0.22),
      rearBumper: vec3(0, 0.46, info.zr + 0.2),
      wing: vec3(0, 1.3, info.zr + 0.15),
      leftMirror: vec3(0.9, 1.02, 0.66),
      rightMirror: vec3(-0.9, 1.02, 0.66),
    }[k];
    const e = g.userData.e;
    const o = T.clone().sub(e).applyQuaternion(quaternion);
    p.add(o);

    for (const m of g.children) {
      m.position.copy(T).negate();
    }

    D.scene.add(g);
    g.position.copy(p);
    g.quaternion.copy(quaternion);
    const l = c.left || [Math.cos(c.yaw), 0, -Math.sin(c.yaw)];
    const random = Math.random;
    const sm = k === 'leftMirror' ? 1 : k === 'rightMirror' ? -1 : random() - 0.5;
    const distance = Math.hypot(c.vx, c.vz);
    const climb =
      k === 'bonnet' ? 3.2 + distance * 0.1 : k === 'wing' ? 2.4 + distance * 0.05 : 1.2 + random();
    this.debris.push({
      k,
      g,
      r: {
        bonnet: 0.06,
        frontBumper: 0.24,
        rearBumper: 0.22,
        wing: 0.16,
        leftMirror: 0.07,
        rightMirror: 0.07,
      }[k],
      v: vec3(
        c.vx * (k === 'bonnet' ? 0.55 : 0.72) + l[0] * sm * 3,
        Math.max(0, c.vy || 0) + climb,
        c.vz * (k === 'bonnet' ? 0.55 : 0.72) + l[2] * sm * 3
      ),
      w: vec3(
        (k === 'bonnet' ? -5 : 2.5) * (0.6 + random() * 0.8),
        (random() - 0.5) * 5,
        (random() - 0.5) * 4
      ),
      restTime: 0,
    });

    if (D.onDetach) {
      D.onDetach(k, p);
    }
  }

  fall(p, dt, D) {
    if (p.restTime > 0.6) {
      return;
    }

    const g = p.g;
    const q = this.q1 || (this.q1 = new THREE.Quaternion());
    const a = this.v1 || (this.v1 = vec3(0, 0, 0));
    p.v.y -= 9.81 * dt;
    g.position.addScaledVector(p.v, dt);
    const l = p.w.length();

    if (l > 0.01) {
      a.copy(p.w).multiplyScalar(1 / l);
      g.quaternion.premultiply(q.setFromAxisAngle(a, l * dt));
    }

    // Settle along the ground.
    const y = D.heightAt(g.position.x, g.position.z) + p.r;
    if (g.position.y < y) {
      g.position.y = y;
      const h = -p.v.y;

      if (h > 0.9) {
        if (D.onLand) {
          D.onLand(p, h);
        }

        p.v.y = h * 0.28;
        p.w.multiplyScalar(0.62);
        p.w.x += (Math.random() - 0.5) * h * 0.8;
        p.w.z += (Math.random() - 0.5) * h * 0.8;
      } else {
        p.v.y = 0;
      }

      const gs = Math.exp(-dt * 5.5);
      p.v.x *= gs;
      p.v.z *= gs;
      p.w.multiplyScalar(Math.exp(-dt * 6));
      const e = a.set(0, 1, 0).applyQuaternion(g.quaternion);
      const b = 1 - Math.exp(-dt * 7);
      const up = this.v2 || (this.v2 = vec3(0, 1, 0));
      up.set(0, e.y >= 0 ? 1 : -1, 0);
      q.setFromUnitVectors(e, up);
      const id = this.q2 || (this.q2 = new THREE.Quaternion());
      id.identity().slerp(q, b);
      g.quaternion.premultiply(id);

      if (Math.hypot(p.v.x, p.v.z) < 0.25 && h < 0.9) {
        p.restTime += dt;
      } else {
        p.restTime = 0;
      }
    }
  }

  dispose() {
    this.clearDebris();
    this.dentTexture.dispose();
    this.scarTexture.dispose();
  }
}
