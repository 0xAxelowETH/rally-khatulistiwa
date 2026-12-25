// Flight of the camera helicopter, its rotor wash and its searchlight.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, wrapAngle } from '../core/math.js';
import { renderOptions } from '../core/render-options.js';
import { vec3 } from '../core/vec3.js';
import { state } from '../game/state.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';
import { CELL_SIZE } from '../track/constants.js';
import {
  addGlint,
  createBeamMaterial,
  createDiscGeometry,
  createDiscMaterial,
  createLightPointMaterial,
  createRig,
  createSearchlight,
  helicopterData,
  TWO_PI,
} from './helicopter-assets.js';

const G0 = 9.81;

function decay(r, dt) {
  return 1 - Math.exp(-r * dt);
}

const Q1 = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();
const E1 = new THREE.Euler(0, 0, 0, 'YXZ');
const A1 = vec3();
const A2 = vec3();
const A3 = vec3();
const A4 = vec3();
const Y1 = vec3(0, 1, 0);
const X1 = vec3(1, 0, 0);

export class Helicopter {
  constructor(scene, T, Q) {
    this.track = T;
    this.quality = Q;
    this.scene = scene;
    const I = helicopterData.i;
    const low = Q.shadow === 0;
    this.info = I;
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    scene.add(this.group);
    this.fogDensity = scene.fog
      ? {
          get value() {
            return scene.fog.density;
          },
        }
      : { value: 0.002 };
    this.bg = Array.from({ length: 9 }, () => new THREE.Matrix4());
    this.ny = { value: new Float32Array(8) };
    this.uniforms = { uMaterialTable: { value: this.bg }, uGlowTable: this.ny };

    this.mb = patchMaterial(
      new THREE.MeshStandardMaterial({
        map: helicopterData.texture,
        roughness: 0.5,
        metalness: 0,
        envMapIntensity: 0.95,
      }),
      shader => {
        createRig(shader);
        replaceInShader(
          shader,
          'vertexShader',
          '#include <common>',
          /* glsl */ `
            #include <common>
            attribute vec4 aC;
            uniform float uGlowTable[8];
            varying vec4 vK, vC;
          `
        );
        replaceInShader(
          shader,
          'vertexShader',
          '#include <beginnormal_vertex>',
          /* glsl */ `
            #include <beginnormal_vertex>
            objectNormal = mat3(uMaterialTable[int(aK.x + 0.5)]) * objectNormal;
            vC = aC;
            vK = vec4(uGlowTable[int(aK.w + 0.5)], aK.y / 255.0, aK.z / 255.0, step(0.5, aK.w) * step(aK.w, 6.5));
          `
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <common>',
          '#include <common>\nvarying vec4 vK, vC;'
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <map_fragment>',
          'vec3 tx = texture2D(map, vMapUv).rgb; diffuseColor.rgb = mix(tx, vC.rgb * vC.rgb, vK.w);'
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = vK.y;'
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <metalnessmap_fragment>',
          'float metalnessFactor = vK.z;'
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += diffuseColor.rgb * vK.x;'
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <aomap_fragment>',
          /* glsl */ `
            #include <aomap_fragment>
            {
              float ao = smoothstep(0.05, 0.85, vC.a);
              reflectedLight.indirectSpecular *= ao;
              reflectedLight.directSpecular *= smoothstep(0.1, 0.6, vC.a);
            }
          `
        );
      },
      'helicopter-body',
      this.uniforms
    );

    this.mk = patchMaterial(
      new THREE.MeshStandardMaterial({
        color: '#0a1214',
        roughness: 0.03,
        metalness: 0,
        envMapIntensity: 1.5,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
      addGlint,
      'helicopter-glass'
    );
    this.md = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
    this.body = new THREE.Mesh(helicopterData.near, this.mb);
    this.glass = new THREE.Mesh(helicopterData.glassNear, this.mk);
    this.glass.renderOrder = 3;
    this.shadow = new THREE.Mesh(helicopterData.shadow, this.md);
    this.shadow.castShadow = !low;
    this.shadow.visible = !low;
    this.shadow.renderOrder = -5;
    const dm = (this.shadow.customDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      side: THREE.DoubleSide,
    }));

    dm.onBeforeCompile = shader => {
      shader.uniforms.uMaterialTable = this.uniforms.uMaterialTable;
      createRig(shader);
    };

    dm.customProgramCacheKey = () => 'helicopter-shadow';
    this.discUniforms = {
      ...uniforms,
      fogDensity: this.fogDensity,
      uRotor: { value: new THREE.Vector4(0, 0.4, 0, 2) },
      uTl: { value: new THREE.Vector2() },
      uSunTransmitted: { value: vec3(0.5, 0.5, 0.5) },
      uSunLocal: { value: vec3(0.5, 0.5, 0.5) },
    };

    this.mc = createDiscMaterial(this.discUniforms);
    this.disc = new THREE.Mesh((this.gc = createDiscGeometry()), this.mc);
    this.disc.renderOrder = 4;

    // Lamps: red, green, white tail, beacon, two strobes, landing light, searchlight.
    const W = [
      [1, 0.1, 0.05, 0.9],
      [0.08, 1, 0.35, 0.9],
      [0.95, 0.97, 1, 0.8],
      [1, 0.1, 0.06, 1.6],
      [0.92, 0.96, 1, 2.6],
      [1, 0.95, 0.84, 2.2],
      [0.86, 0.94, 1, 7],
    ];
    const g = (this.gt = new THREE.BufferGeometry());
    const n = W.length;
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(W.flat(), 4));
    g.setAttribute(
      'aI',
      new THREE.Float32BufferAttribute(
        W.map((_, i) => i),
        1
      )
    );
    this.lampPoints = [
      I.red,
      I.green,
      I.white,
      I.beacon,
      [0, I.searchlight[1] + 0.2, -3.75],
      I.landing,
      I.searchlight,
    ].map(p => new THREE.Vector4(p[0], p[1], p[2], 0));
    this.lampPoints[4].set(0, I.white[1] + 1.3, -7.5, 0);
    this.pointUniforms = {
      ...uniforms,
      fogDensity: this.fogDensity,
      uPoints: { value: this.lampPoints },
      uH: { value: 800 },
    };
    this.mt = createLightPointMaterial(this.pointUniforms);
    this.points = new THREE.Points(g, this.mt);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.group.add(this.body, this.glass, this.shadow, this.disc, this.points);

    // Searchlight: a single SpotLight without shadows (low quality: only the cone and a disc on the
    // ground).
    if (!low) {
      let s = scene.userData.searchlight;
      if (!s) {
        s = scene.userData.searchlight = createSearchlight();
        scene.add(s, s.target);
      }

      this.spotLight = s;
    }

    const kg = (this.kg = new THREE.BufferGeometry());
    const KP = [];
    const KX = [];
    const ns = 28;

    for (let i = 0; i <= ns; i++) {
      const a = (TWO_PI * i) / ns;
      KP.push(Math.cos(a), Math.sin(a), 0, Math.cos(a), Math.sin(a), 1);

      if (i) {
        const k = i * 2;
        KX.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    }

    const tb = KP.length / 3;
    KP.push(0, 0, 0, 0, 0, 1);

    for (let i = 1; i <= ns; i++) {
      KX.push(tb, i * 2, i * 2 - 2, tb + 1, i * 2 - 1, i * 2 + 1);
    }

    kg.setAttribute('position', new THREE.Float32BufferAttribute(KP, 3));
    kg.setIndex(KX);

    this.beamUniforms = {
      uTime: uniforms.uTime,
      uTexture: uniforms.uTexture,
      fogDensity: this.fogDensity,
      uA: { value: vec3() },
      uAxis: { value: vec3(0, -1, 0) },
      uBeamColor: { value: vec3() },
      uInsideCone: { value: 0 },
      uCone: { value: new THREE.Vector4(0.16, 34, 0, 0.8) },
    };

    this.ms = createBeamMaterial(this.beamUniforms, low ? 5 : Q.detailDistance > 40 ? 12 : 8);
    this.cone = new THREE.Mesh(kg, this.ms);
    this.cone.frustumCulled = false;
    this.cone.matrixAutoUpdate = false;
    this.cone.renderOrder = 7;
    this.cone.visible = false;
    scene.add(this.cone);

    if (low) {
      const N = 12;
      const P = [];
      const X = [];
      const u = [];

      for (let j = 0; j <= N; j++) {
        for (let i = 0; i <= N; i++) {
          P.push(0, 0, 0);
          u.push((i / N) * 2 - 1, (j / N) * 2 - 1);

          if (i && j) {
            const k = j * (N + 1) + i;
            X.push(k, k - N - 2, k - 1, k, k - N - 1, k - N - 2);
          }
        }
      }

      const lg = (this.lg = new THREE.BufferGeometry());
      lg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      lg.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      lg.setIndex(X);
      this.ml = new THREE.ShaderMaterial({
        uniforms: (this.ul = { uI: { value: 0 } }),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.OneFactor,
        vertexShader: /* glsl */ `
          varying vec2 vQ;
          void main() {
            vQ = uv;
            gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vQ;
          uniform float uI;
          void main() {
            float r = length(vQ);
            float k = (1.0 - smoothstep(0.45, 1.0, r)) * uI;
            gl_FragColor = vec4(vec3(0.9, 0.97, 1.0) * k, 1.0);
          }
        `,
      });
      this.pond = new THREE.Mesh(lg, this.ml);
      this.pond.frustumCulled = false;
      this.pond.renderOrder = 2;
      this.pond.visible = false;
      scene.add(this.pond);
    }

    this.position = vec3();
    this.velocity = vec3();
    this.a = vec3();
    this.targetVelocity = vec3();
    this.target = vec3();
    this.tp = vec3();
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.yawRate = 0;
    this.rotorAngle = 0;
    this.tailRotorAngle = 0;
    this.time = 0;
    this.ak = vec3();
    this.av = vec3();
    this.distance = 60;
    this.pan = 0;
    this.speed = 0;
    this.azimuth = 0;
    this.azimuthRate = 0;
    this.look = vec3();
    this.zoom = 34;
    this.bb = 0;
    this.bt = 0;
    this.of = vec3(0, 24, -20);
    this.altitude = 24;
    this.cameraBlend = 0;
    this.placed = false;
    this.buildCanopyMap();
  }

  /** Coarse map of terrain height + trees, for flight clearance and line of sight. */
  buildCanopyMap() {
    const track = this.track;
    const C = (this.ac = 6);
    this.originX = track.gx;
    this.originZ = track.gz;
    const nx = (this.canopyNx = Math.ceil(((track.nx - 1) * CELL_SIZE) / C) + 1);
    const nz = (this.canopyNz = Math.ceil(((track.nz - 1) * CELL_SIZE) / C) + 1);
    const H = (this.roof = new Float32Array(nx * nz).fill(-1e4));

    const TG = {
      forest: [15, 4.6],
      roundTree: [8, 3],
      oilPalm: [9.5, 4.4],
      coconut: [12.5, 3],
      pine: [14, 2.6],
      charred: [12, 1.2],
      bamboo: [9.5, 2.8],
      grove: [15, 8],
      groveOilPalm: [13, 8],
      grovePine: [15, 8],
      groveCoconut: [13, 8],
      house: [6.5, 5],
      coop: [8, 13],
      flag: [5.5, 1],
      tent: [3.5, 2],
    };

    const climb = (x, z, r, y) => {
      const i0 = Math.floor((x - r - this.originX) / C + 0.5);
      const i1 = Math.floor((x + r - this.originX) / C + 0.5);
      const j0 = Math.floor((z - r - this.originZ) / C + 0.5);
      const j1 = Math.floor((z + r - this.originZ) / C + 0.5);

      for (let j = Math.max(0, j0); j <= Math.min(nz - 1, j1); j++) {
        for (let i = Math.max(0, i0); i <= Math.min(nx - 1, i1); i++) {
          const k = j * nx + i;
          if (y > H[k]) {
            H[k] = y;
          }
        }
      }
    };

    for (const it of track.items || []) {
      const q = TG[it.t] || TG[it.t.replace(/\d+$/, '')];
      if (!q) {
        continue;
      }

      const y = it.y + q[0] * it.scale * 1.12;
      const r = q[1] * it.scale;
      climb(it.x, it.z, r, y);
    }

    // The co-op building and its large sign.
    for (const g of track.sites || []) {
      if (g.t === 'coop') {
        const cos = Math.cos(g.rotation);
        const sin = Math.sin(g.rotation);

        for (const [x, z, r, h] of [
          [-0.8, 0, 9, 8],
          [12.2, 9.2, 7, 16.5],
        ]) {
          climb(g.x + x * cos + z * sin, g.z - x * sin + z * cos, r, g.y + h);
        }
      }
    }
  }

  crest(x, z) {
    const i = Math.round((x - this.originX) / this.ac);
    const j = Math.round((z - this.originZ) / this.ac);
    return Math.max(
      this.track.grid(x, z),
      i >= 0 && j >= 0 && i < this.canopyNx && j < this.canopyNz ? this.roof[j * this.canopyNx + i] : -1e4
    );
  }

  /** How much the line of sight from (x, y, z) to the car at (cx, cy, cz) is blocked. */
  closing(x, y, z, cx, cy, cz) {
    let n = 0;
    const distance = Math.hypot(x - cx, z - cz);

    for (let i = 1; i <= 7; i++) {
      const u = (i / 8) * Math.min(1, 26 / Math.max(distance, 1));
      const h = lerp(cy + 0.8, y, u) - this.crest(lerp(cx, x, u), lerp(cz, z, u));

      if (h < 0) {
        n += Math.min(1, -h / 3) + 0.3;
      }
    }

    return n;
  }

  /** Average road direction between two distances. */
  roadDirection(s0, s1) {
    let x = 0;
    let z = 0;

    for (let i = 0; i < 6; i++) {
      const heading = this.track.pointAt(clamp(lerp(s0, s1, i / 5), 2, this.track.length - 4), 0).heading;
      x += Math.sin(heading);
      z += Math.cos(heading);
    }

    return Math.atan2(x, z);
  }

  setVisible(v) {
    this.group.visible = v;
  }

  /** Flight plan: fills this.targetPosition and this.targetVelocity. */
  updateTarget(dt, c, o) {
    const track = this.track;
    const distance = Math.hypot(c.vx, c.vz);
    const s = c.s || 0;
    const asCamera = !!o.camera;
    this.cameraBlend = asCamera ? 1 : 0;

    // Behind and above the car, following the road ahead.
    if (asCamera) {
      let a = this.roadDirection(s - 5, s + 16 + distance * 0.85);
      if (distance > 5) {
        const angle = Math.atan2(c.vx, c.vz);
        a += clamp(wrapAngle(angle - a), -0.6, 0.6) * 0.18;
      }

      const e = wrapAngle(a - this.azimuth);
      const w = 1.55;
      this.azimuthRate += (e * w * w - 2 * w * this.azimuthRate) * dt;
      this.azimuthRate = clamp(this.azimuthRate, -1.15, 1.15);
      this.azimuth = wrapAngle(this.azimuth + this.azimuthRate * dt);
      this.checkTimer = (this.checkTimer || 0) - dt;

      if (this.checkTimer <= 0) {
        this.checkTimer = 0.35;
        let b = null;
        let bn = 1e9;
        const px = c.x + c.vx * 0.5;
        const pz = c.z + c.vz * 0.5;

        for (const [h, d] of [
          [21, 25],
          [25, 22],
          [30, 17],
          [34, 12],
        ]) {
          for (const q of [0, 0.28, -0.28, 0.55, -0.55]) {
            const A = this.azimuth + q;
            const n =
              this.closing(px - Math.sin(A) * d, c.y + h, pz - Math.cos(A) * d, px, c.y, pz) * 1.1 +
              Math.abs(q) * 0.9 +
              (h - 21) * 0.055 +
              Math.abs(q - (this.kq || 0)) * 0.5 +
              Math.abs(h - (this.kh || 21)) * 0.02;

            if (n < bn) {
              bn = n;
              b = [h, d, q];
            }
          }
        }

        [this.kh, this.kd, this.kq] = b;
      }

      this.fh = lerp(this.fh ?? 21, this.kh, decay(0.9, dt));
      this.fd = lerp(this.fd ?? 25, this.kd, decay(0.9, dt));
      this.fq = lerp(this.fq ?? 0, this.kq, decay(0.8, dt));
      const A = this.azimuth + this.fq;
      const D0 = this.fd + distance * 0.05;
      this.target.set(c.x - Math.sin(A) * D0, c.y + this.fh, c.z - Math.cos(A) * D0);
      this.targetVelocity.set(c.vx, 0, c.vz);
    } else {
      // Side shot: flies past, overtakes, then looks back.
      this.bt -= dt;
      const BB = [
        [-17, 13, 23, 8],
        [-5, -12, 27, 7],
        [40, 13, 20, 9],
        [58, -9, 23, 7],
        [-22, -9, 25, 8],
        [34, 3, 21, 7],
        [6, 17, 24, 8],
      ];

      if (o.menu) {
        const a = this.time * 0.09;
        this.target.set(c.x + Math.sin(a) * 62, c.y + 25, c.z + Math.cos(a) * 62);
        this.targetVelocity.set(Math.cos(a) * 62 * 0.09, 0, -Math.sin(a) * 62 * 0.09);
      } else {
        if (c.locked) {
          this.bb = 2;
          this.bt = 3.5;
        } else if (this.bt <= 0) {
          this.bb = (this.bb + 1) % BB.length;
          this.bt = BB[this.bb][3];
        }

        let [flow, sd, h] = BB[this.bb];
        if (c.locked) {
          flow = 40;
          sd = 7;
          h = 13.5;
        }

        const f = this.of;
        const k = decay(0.55, dt);
        f.x += (sd - f.x) * k;
        f.y += (h - f.y) * k;
        f.z += (flow - f.z) * k;
        const u = clamp(s + f.z + distance * 0.15, 4, track.length - 6);
        const a = this.roadDirection(u - 14, u + 14);
        const point = track.pointAt(clamp(u - 9, 2, track.length - 4), 0);
        const P2 = track.pointAt(clamp(u + 9, 2, track.length - 4), 0);
        const x = (point.x + P2.x) / 2 - Math.cos(a) * f.x;
        const z = (point.z + P2.z) / 2 + Math.sin(a) * f.x;
        this.target.set(x, c.y + f.y, z);
        const r = this.roadDirection(u - 8, u + 8);
        this.targetVelocity.set(Math.sin(r) * distance, 0, Math.cos(r) * distance);
      }
    }

    // Avoids hills and trees: the altitude follows the highest point below and ahead.
    let y = -1e4;
    for (let i = 0; i < 5; i++) {
      const t = i * 0.45;
      const x = this.position.x + this.velocity.x * t;
      const z = this.position.z + this.velocity.z * t;
      y = Math.max(y, this.crest(x, z) + (c.locked && !asCamera ? 5 : 7));
    }

    this.target.y = Math.max(this.target.y, y);
  }

  step(dt, c, o) {
    this.updateTarget(dt, c, o);
    const w = o.camera ? 1.75 : 1.05;
    const position = this.position;
    const velocity = this.velocity;
    const A = this.ak;
    const m = o.camera ? 17 : 10.5;
    A1.set(
      (this.target.x - position.x) * w * w + (this.targetVelocity.x - velocity.x) * 2 * w,
      (this.target.y - position.y) * 1.3 - velocity.y * 2.2,
      (this.target.z - position.z) * w * w + (this.targetVelocity.z - velocity.z) * 2 * w
    );
    const distance = Math.hypot(A1.x, A1.z);

    if (distance > m) {
      A1.x *= m / distance;
      A1.z *= m / distance;
    }

    A1.y = clamp(A1.y, -4.5, 7);
    A.lerp(A1, decay(o.camera ? 6 : 3.4, dt));
    velocity.addScaledVector(A, dt);
    position.addScaledVector(velocity, dt);
    const gy = this.crest(position.x, position.z) + 3;

    if (position.y < gy) {
      position.y = lerp(position.y, gy, decay(3, dt));
      velocity.y = Math.max(velocity.y, 0);
    }

    // Nose direction: follows the velocity and turns to the car as far as is plausible at that speed.
    const v = Math.hypot(velocity.x, velocity.z);
    const angle = Math.atan2(c.x - position.x, c.z - position.z);
    const av = v > 4 ? Math.atan2(velocity.x, velocity.z) : angle;
    const bt = lerp(2.2, 0.55, smoothstep(6, 34, v));
    const ty = av + clamp(wrapAngle(angle - av), -bt, bt) * smoothstep(0, 1, v > 4 ? 1 : 0);
    const e = wrapAngle(ty - this.yaw);
    this.yawRate += (e * 2.2 - this.yawRate * 2.9) * dt;
    this.yawRate = clamp(this.yawRate, -1.1, 1.1);
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const af = A.x * sin + A.z * cos;
    const flow = A.x * cos - A.z * sin;
    const vf = velocity.x * sin + velocity.z * cos;
    const vl = velocity.x * cos - velocity.z * sin;
    const time = this.time;
    this.pitch = lerp(
      this.pitch,
      clamp(Math.atan(af / G0) * 0.92 + vf * 0.003, -0.34, 0.44) + Math.sin(time * 1.1) * 0.008,
      decay(3.6, dt)
    );
    this.roll = lerp(
      this.roll,
      -clamp(Math.atan(flow / G0) * 0.92 + vl * 0.003, -0.5, 0.5) + Math.sin(time * 0.83 + 1) * 0.01,
      decay(3.6, dt)
    );
    this.time += dt;
    this.rotorAngle = (this.rotorAngle + dt * 41) % TWO_PI;
    this.tailRotorAngle = (this.tailRotorAngle + dt * 238) % TWO_PI;
  }

  /** Jump straight to a sensible position (race start, respawn, seeking in a replay). */
  jump(c) {
    if (!c) {
      return;
    }

    const o = this.o || {};
    const asCamera = o.camera;
    this.placed = true;
    this.azimuth = this.roadDirection((c.s || 0) - 5, (c.s || 0) + 22);
    this.azimuthRate = 0;
    this.fh = 21;
    this.fd = 25;
    this.fq = 0;
    this.checkTimer = 0;

    if (c.locked) {
      this.of.set(7, 13.5, 40);
    } else {
      this.bb = 0;
      this.bt = 6;
      this.of.set(-12, 24, -18);
    }

    this.velocity.set(c.vx || 0, 0, c.vz || 0);
    this.ak.set(0, 0, 0);
    this.position.set(c.x, c.y + 30, c.z);

    for (let i = 0; i < 3; i++) {
      this.updateTarget(1e-4, c, { ...o, camera: asCamera });
    }

    this.position.copy(this.target);
    if (o.menu || c.locked) {
      this.velocity.set(0, 0, 0);
    }

    this.yaw =
      Math.hypot(this.velocity.x, this.velocity.z) > 4
        ? Math.atan2(this.velocity.x, this.velocity.z)
        : Math.atan2(c.x - this.position.x, c.z - this.position.z);
    this.yawRate = 0;
    this.pitch = this.roll = 0;
    this.av.set(0, 0, 0);
    this.sr = null;
    this.kb = 1;
  }

  prepareCamera(c) {
    this.o = { ...(this.o || {}), camera: true };
    this.kb = 1;

    if (this.placed && c && Math.hypot(this.position.x - c.x, this.position.z - c.z) > 70) {
      this.jump(c);
    }
  }

  update(dt, c, o = {}) {
    this.o = o;
    if (!c) {
      return;
    }

    if (!this.placed || Math.hypot(this.position.x - c.x, this.position.z - c.z) > 260) {
      this.jump(c);
    }

    if (dt > 0) {
      const n = Math.min(8, Math.ceil(dt / 0.021));
      for (let i = 0; i < n; i++) {
        this.step(dt / n, c, o);
      }
    }

    const group = this.group;
    const info = this.info;
    const cam = state.camera;
    const B = this.bg;
    const isNight = o.night > 0.5;
    const asCamera = !!o.camera;
    group.position.copy(this.position);
    E1.set(this.pitch, this.yaw, this.roll);
    group.quaternion.setFromEuler(E1);
    group.updateMatrixWorld(true);
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);

    for (const e of [this.body, this.glass, this.disc, this.points]) {
      e.visible = !asCamera;
    }

    const dc = cam ? cam.position.distanceTo(this.position) : 60;
    if (cam) {
      const elements = cam.matrixWorld.elements;
      this.distance = asCamera ? 2 : dc;
      this.pan = asCamera
        ? 0
        : ((this.position.x - cam.position.x) * elements[0] +
            (this.position.y - cam.position.y) * elements[1] +
            (this.position.z - cam.position.z) * elements[2]) /
          Math.max(dc, 3);
    }

    const isNear = this.quality.shadow > 0 && dc < 72;
    this.body.geometry = isNear ? helicopterData.near : helicopterData.far;
    this.glass.geometry = isNear ? helicopterData.glassNear : helicopterData.glassFar;

    // Rotors, camera ball and searchlight.
    const rotateAround = (i, p, q) =>
      B[i].makeRotationFromQuaternion(q).setPosition(A4.set(...p).sub(A3.set(...p).applyQuaternion(q)));
    Q1.setFromAxisAngle(Y1, this.rotorAngle);
    rotateAround(1, info.rotor, Q1);
    B[2].copy(B[1]);
    Q1.setFromAxisAngle(X1, -this.tailRotorAngle);
    rotateAround(3, info.tail, Q1);
    B[4].copy(B[3]);
    const lm = state.screen === 'replay' && state.replay ? clamp(state.replay.speed, 0.1, 1) : 1;
    const discUniforms = this.discUniforms;
    discUniforms.uRotor.value.set(this.rotorAngle, 0.46 * lm, this.tailRotorAngle, clamp(1.9 * lm, 0.3, 2.8));
    discUniforms.uTl.value.set(-this.pitch * 0.1, -this.roll * 0.1);

    const aim = (i, p, t) => {
      A1.copy(t).sub(A2.set(...p).applyMatrix4(group.matrixWorld));
      Q2.copy(group.quaternion).invert();
      A1.applyQuaternion(Q2).normalize();
      const angle = Math.atan2(A1.x, A1.z);
      const x = -Math.asin(clamp(A1.y, -1, 1));
      Q1.setFromAxisAngle(Y1, angle);
      rotateAround(i, p, Q1);
      Q1.multiply(Q2.setFromAxisAngle(X1, x));
      rotateAround(i + 1, p, Q1);

      return A1;
    };

    A4.set(c.x, c.y + 0.7, c.z);
    const target = this.t0 || (this.t0 = vec3());
    target.copy(A4);
    aim(5, info.ball, target);

    // Aim point: the operator chases the car, slightly late and unsteady.
    const time = this.time;
    if (!this.sr) {
      this.sr = vec3(c.x, c.y, c.z);
      this.srv = vec3(c.vx, c.vy, c.vz);
    }

    if (dt > 0) {
      const w = 4.6;
      const k = Math.min(dt, 0.05);
      A1.set(c.x + c.vx * 0.1, c.y, c.z + c.vz * 0.1);

      for (const q of ['x', 'y', 'z']) {
        this.srv[q] += ((A1[q] - this.sr[q]) * w * w + (c['v' + q] * 0.96 - this.srv[q]) * 2 * w * 0.72) * k;
        this.sr[q] += this.srv[q] * k;
      }
    }

    const so = this.so || (this.so = vec3());
    if (isNight) {
      so.set(
        this.sr.x + Math.sin(time * 1.31) * 0.42 + Math.sin(time * 2.9 + 1) * 0.16,
        this.sr.y,
        this.sr.z + Math.cos(time * 1.07) * 0.42 + Math.sin(time * 3.3) * 0.16
      );
    } else {
      so.set(0, -9, 14).applyQuaternion(group.quaternion).add(this.position);
    }

    aim(7, info.searchlight, so);
    this.searchlight(dt, c, o, isNight, asCamera, cam);
    this.lamps(dt, o, isNight, cam);
  }

  /** Navigation lights, rotating beacon, strobes and brightness of the rotor disc. */
  lamps(dt, o, isNight, cam) {
    const time = this.time;
    const N = this.ny.value;
    const lampPoints = this.lampPoints;
    const dark = isNight ? 1 : clamp((o.rain || 0) * 0.5 + (uniforms.uHaze.value - 0.5), 0, 0.5);
    const f = (time * 0.95) % 1;
    const su = Math.pow(Math.max(0, Math.sin(time * 5.6)), 6);
    const kl = f < 0.05 || (f > 0.12 && f < 0.17) ? 1 : 0;
    N[2] = N[3] = lerp(1.2, 7, dark);
    N[4] = lerp(0.8, 5, dark);
    N[5] = 0.3 + su * lerp(5, 14, dark);
    N[6] = isNight || dark > 0.3 ? 9 : 1.2;
    N[7] = isNight ? 9 : 0;
    lampPoints[0].w = lampPoints[1].w = lerp(0.2, 0.85, dark);
    lampPoints[2].w = lerp(0.12, 0.6, dark);
    lampPoints[3].w = su * lerp(0.45, 1, dark);
    lampPoints[4].w = kl * lerp(0.6, 1.1, dark);
    lampPoints[5].w = 0;
    lampPoints[6].w = 0;

    if (cam) {
      this.pointUniforms.uH.value =
        (renderOptions.viewport ? renderOptions.viewport.h : 800) / Math.tan(cam.fov / 114.6) / 2;
      A1.set(0, 0, 1).applyQuaternion(this.group.quaternion);
      A2.copy(cam.position).sub(this.position).normalize();
      lampPoints[5].w = (isNight || dark > 0.3 ? 1 : 0.1) * Math.pow(Math.max(0, A1.dot(A2)), 5) * 0.8;

      if (isNight) {
        A1.copy(this.so)
          .sub(this.lampPosition || this.position)
          .normalize();
        lampPoints[6].w = 0.1 + 1.1 * Math.pow(Math.max(0, A1.dot(A2)), 26);
      }
    }

    const L = this.sceneLights || (this.sceneLights = {});
    if (!L.h) {
      for (const e of this.scene.children) {
        if (e.isHemisphereLight) {
          L.h = e;
        }
        if (e.isDirectionalLight) {
          L.m = e;
        }
      }
    }

    if (L.h) {
      const x = 1 / Math.PI;
      this.discUniforms.uSunTransmitted.value
        .set(L.h.color.r, L.h.color.g, L.h.color.b)
        .multiplyScalar(L.h.intensity * x);
      this.discUniforms.uSunLocal.value
        .set(L.m.color.r, L.m.color.g, L.m.color.b)
        .multiplyScalar(L.m.intensity * x);
    }
  }

  /** SpotLight, cone and disc on the ground. */
  searchlight(dt, c, o, isNight, asCamera, cam) {
    const spotLight = this.spotLight;
    const cone = this.cone;
    cone.visible = isNight;

    if (this.pond) {
      this.pond.visible = isNight;
    }

    if (!isNight) {
      if (spotLight) {
        spotLight.intensity = 0;
      }

      return;
    }

    const lp = this.lampPosition || (this.lampPosition = vec3());
    lp.set(...this.info.searchlight).applyMatrix4(this.group.matrixWorld);
    const X = this.beamUniforms.uAxis.value.copy(this.so).sub(lp);
    const L = X.length();
    X.divideScalar(L);
    lp.addScaledVector(X, 0.17);
    const jr = 5.5 + 0.5 * Math.sin(this.time * 0.37);
    const k = jr / L;
    const mist = this.fogDensity.value;
    const hj = o.rain || 0;

    if (spotLight) {
      spotLight.position.copy(lp);
      spotLight.target.position.copy(this.so);
      spotLight.target.updateMatrixWorld();
      spotLight.angle = Math.atan(k * 1.12);
      spotLight.penumbra = 0.5;
      spotLight.intensity = 9.5 * Math.exp(-Math.pow(mist * L, 1.35) * 0.5);
    }

    const beamUniforms = this.beamUniforms;
    beamUniforms.uA.value.copy(lp).addScaledVector(X, -0.13 / k);
    const La = L + 0.13 / k;
    beamUniforms.uCone.value.set(k, La + 6, this.so.y - 0.05, 0.13 / k + (asCamera ? 5 : 0.05));
    const strength = (0.062 + 0.2 * hj + clamp((mist - 0.003) * 26, 0, 0.34)) * (asCamera ? 0.3 : 1);
    beamUniforms.uBeamColor.value.set(0.84, 0.93, 1).multiplyScalar(strength);

    // The cone mesh is slightly larger; when the camera is inside it, the inner faces are drawn.
    const pj = La + 5;
    const r = pj * k * 1.27;
    A1.set(0, 1, 0);

    if (Math.abs(X.y) > 0.98) {
      A1.set(1, 0, 0);
    }

    A2.crossVectors(A1, X).normalize();
    A3.crossVectors(X, A2);
    const elements = cone.matrix.elements;
    const a = beamUniforms.uA.value;
    elements[0] = A2.x * r;
    elements[1] = A2.y * r;
    elements[2] = A2.z * r;
    elements[3] = 0;
    elements[4] = A3.x * r;
    elements[5] = A3.y * r;
    elements[6] = A3.z * r;
    elements[7] = 0;
    elements[8] = X.x * pj;
    elements[9] = X.y * pj;
    elements[10] = X.z * pj;
    elements[11] = 0;
    elements[12] = a.x;
    elements[13] = a.y;
    elements[14] = a.z;
    elements[15] = 1;
    cone.matrixWorldNeedsUpdate = true;
    const A = this.kg.attributes.position.array;

    if (!this.coneScale) {
      this.coneScale = 1;
      for (let i = 0; i < A.length - 6; i += 6) {
        A[i] = A[i + 1] = 0;
      }

      this.kg.attributes.position.needsUpdate = true;
    }

    if (cam) {
      A1.copy(cam.position).sub(a);
      const h = A1.dot(X);
      const q = A1.addScaledVector(X, -h).length();
      const cameraInside = h > 0 && h < pj + 0.6 && q < h * k * 1.27 + 0.5;
      this.beamUniforms.uInsideCone.value = cameraInside ? 1 : 0;
      this.ms.depthTest = !cameraInside;
    }

    if (this.pond) {
      const positions = this.lg.attributes.position;
      const U = this.lg.attributes.uv;
      const track = this.track;

      for (let i = 0; i < positions.count; i++) {
        const x = this.so.x + U.getX(i) * jr * 1.1;
        const z = this.so.z + U.getY(i) * jr * 1.1;
        positions.setXYZ(
          i,
          x,
          track.surfaceAt
            ? track.surfaceAt(x, z, c.roadIndex, this.surface || (this.surface = {})).y + 0.05
            : track.grid(x, z) + 0.05,
          z
        );
      }

      positions.needsUpdate = true;
      this.ul.uI.value = 1.6;
    }
  }

  /** Aerial camera */
  camera(cam, dt, c, portrait) {
    const distance = Math.hypot(c.vx, c.vz);
    if (!this.placed) {
      this.jump(c);
    }

    if (this.kb || Math.hypot(this.position.x - c.x, this.position.z - c.z) > 90) {
      this.kb = 0;
      this.o = { ...(this.o || {}), camera: true };
      const visible = this.group.visible;
      this.jump(c);
      this.kb = 0;
      this.lb = 1;
      this.group.visible = visible;
    }

    // Position: inside the camera ball under the nose; the stabiliser removes body shake.
    A1.set(0, this.info.ball[1] - 0.1, this.info.ball[2]);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    cam.position.set(this.position.x + sin * A1.z, this.position.y + A1.y, this.position.z + cos * A1.z);

    // Target: slightly ahead of the car, so more of the road ahead is visible.
    const pd = portrait ? 3.2 + distance * 0.09 : 4.6 + distance * 0.13;
    const azimuth = this.azimuth;
    A2.set(c.x + Math.sin(azimuth) * pd, c.y + 0.3, c.z + Math.cos(azimuth) * pd);

    if (this.lb || (!dt && !this.look.lengthSq())) {
      this.look.copy(A2);
    } else {
      this.look.x += c.vx * dt;
      this.look.z += c.vz * dt;
      this.look.lerp(A2, decay(4.2, dt));
    }

    const time = this.time;
    const g = 0.0011;
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
    cam.rotateY(Math.sin(time * 1.7) * g + Math.sin(time * 4.1) * g * 0.4);
    cam.rotateX(Math.sin(time * 2.1 + 1) * g);
    const d = cam.position.distanceTo(A2);
    const f = clamp(
      2 * Math.atan((portrait ? 11.6 + distance * 0.1 : 7.9 + distance * 0.06) / d) * 57.3,
      portrait ? 28 : 18,
      portrait ? 54 : 38
    );
    this.zoom = this.lb ? f : lerp(this.zoom, f, decay(1.6, dt));
    this.lb = 0;
    cam.fov = this.zoom;
  }

  dispose() {
    this.group.removeFromParent();
    this.cone.removeFromParent();

    if (this.pond) {
      this.pond.removeFromParent();
    }
    if (this.spotLight) {
      this.spotLight.intensity = 0;
    }

    for (const m of [
      this.mb,
      this.mk,
      this.md,
      this.mc,
      this.mt,
      this.ms,
      this.ml,
      this.shadow.customDepthMaterial,
    ]) {
      if (m) {
        m.dispose();
      }
    }

    for (const g of [this.gc, this.gt, this.kg, this.lg]) {
      if (g) {
        g.dispose();
      }
    }
  }
}
