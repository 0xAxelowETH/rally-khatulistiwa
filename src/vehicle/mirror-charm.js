// Mascot that swings below the interior mirror.
import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';
import { cockpitShared } from './wipers.js';

let charmData = null;
let loading = null;

export function loadCharm() {
  return charmData
    ? Promise.resolve(true)
    : loading ||
        (loading = Promise.all([
          fetch('assets/models/charm.json').then(r => {
            if (!r.ok) {
              throw r.status;
            }

            return r.json();
          }),
          ...['charm', 'charm-normal'].map(
            f =>
              new Promise((ok, no) => {
                const image = new Image();
                image.onload = () => ok(image);
                image.onerror = no;
                image.src = `assets/images/${f}.jpg`;
              })
          ),
        ])
          .then(([q, a, n]) => {
            const s = atob(q.d);
            const u = new Uint8Array(s.length);

            for (let i = 0; i < u.length; i++) {
              u[i] = s.charCodeAt(i);
            }

            const B = {};
            for (const k in q.b) {
              const [nv, nf, o0] = q.b[k];
              let o = o0;

              const am = (T, m) => {
                const r = new T(u.buffer, o, m);
                o += (r.byteLength + 3) & ~3;
                return r;
              };

              B[k] = {
                nv,
                p: am(Int16Array, nv * 3),
                u: am(Uint16Array, nv * 2),
                ix: am(Uint16Array, nf * 3),
                n: am(Int8Array, nv * 3),
                k: am(Uint8Array, nv),
              };
            }

            const tk = (im, w) => {
              const texture = new THREE.Texture(im);
              if (w) {
                texture.colorSpace = THREE.SRGBColorSpace;
              }

              texture.anisotropy = 4;
              texture.needsUpdate = true;

              return texture;
            };

            charmData = { i: q.i, b: B, a: tk(a, 1), n: tk(n) };
            return true;
          })
          .catch(() => false)
          .then(v => {
            loading = null;
            return v;
          }));
}

// Roughness and metalness per material: cloth, knit, helmet, rubber, eyes, metal, wood, string, thread,
// beak.
const ROUGHNESS = [0.92, 0.94, 0.2, 0.55, 0.07, 0.24, 0.42, 0.85, 0.8, 0.72];

const METALNESS = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0];

const KN = [1, 1, 0, 0, 0, 0, 0, 0.8, 0.8, 0.35];

const VERTEX_COMMON = 'attribute vec4 aK; uniform mat4 uTg[4];';
const VERTEX_SEGMENTS = 'mat4 tl = uTg[int(aK.w * 255.0 + 0.5)];';

export class MirrorCharm {
  /**
   * cockpit = the owning cockpit; anchorA, anchorB = attachment points in car space for landscape and
   * portrait screens; scale = metres per model centimetre.
   */
  constructor(cockpit, points, points2, low, sk = 0.0064) {
    this.cockpit = cockpit;
    this.scale = sk;
    this.A = vec3(...points);
    this.ik = [points, points2];
    this.tg = false;
    const i = charmData.i;
    const T = (this.T = Array.from({ length: 4 }, () => new THREE.Matrix4()));

    const geometry = q => {
      const g = new THREE.BufferGeometry();
      const k = new Uint8Array(q.nv * 4);

      for (let j = 0; j < q.nv; j++) {
        const b = q.k[j] & 15;
        k[j * 4] = ROUGHNESS[b] * 255;
        k[j * 4 + 1] = METALNESS[b] * 255;
        k[j * 4 + 2] = KN[b] * 255;
        k[j * 4 + 3] = q.k[j] >> 4;
      }

      g.setAttribute(
        'position',
        new THREE.BufferAttribute(
          Float32Array.from(q.p, v => v / i.sk),
          3
        )
      );
      g.setAttribute('normal', new THREE.BufferAttribute(q.n, 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(q.u, 2, true));
      g.setAttribute('aK', new THREE.BufferAttribute(k, 4, true));
      g.setIndex(new THREE.BufferAttribute(q.ix, 1));

      return g;
    };

    this.uniforms = { ...cockpit.uniforms, uTg: { value: T } };
    const vs = shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          ${VERTEX_COMMON}
          varying vec3 vCr, vNc;
          varying vec4 vK;
        `
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <beginnormal_vertex>',
        `${VERTEX_SEGMENTS} vec3 objectNormal = normalize(mat3(tl) * normal);`
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        /* glsl */ `
          vec3 transformed = (tl * vec4(position, 1.0)).xyz;
          vCr = transformed;
          vNc = objectNormal;
          vK = aK;
        `
      );
    };

    const patch = shader => {
      vs(shader);
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          varying vec3 vCr, vNc;
          varying vec4 vK;
          uniform vec3 uDisplayRow, uLc;
          ${cockpitShared.WINDOWS}
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <color_fragment>',
        'vec4 mN = texture2D(normalMap, vNormalMapUv); float aG = pow(mN.b, 1.6);'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = vK.x;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <metalnessmap_fragment>',
        'float metalnessFactor = vK.y;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_maps>',
        /* glsl */ `
          mN.xy = mN.xy * 2.0 - 1.0;
          normal = normalize(tbn * vec3(mN.xy, sqrt(max(0.0, 1.0 - dot(mN.xy, mN.xy)))));
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <lights_fragment_end>',
        /* glsl */ `
          #include <lights_fragment_end>
          {
            vec3 w0 = max(diffuseColor.rgb, vec3(0.003));
            vec3 e0 = reflectedLight.indirectDiffuse / w0;
            reflectedLight.indirectDiffuse = w0 * mix(e0, dot(e0, vec3(0.3, 0.55, 0.15)) * vec3(1.0, 1.01, 1.03),
              0.6);
            float s = sunIn(vCr);
            float tp = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5) * vK.z;
            reflectedLight.directDiffuse *= s * (0.35 + 0.65 * aG);
            reflectedLight.directSpecular *= s;
            float q = 0.34 + 0.34 * max(vNc.z, 0.0) + 0.1 * vNc.y;
            reflectedLight.indirectDiffuse *= q * aG * (1.0 + 1.1 * tp) * 1.9;
            reflectedLight.indirectSpecular *= 0.55 * aG;
            vec3 g = uDisplayRow - vCr;
            reflectedLight.directDiffuse += diffuseColor.rgb * uLc * max(-vNc.z, 0.0) * 0.1 / (dot(g, g) + 0.05);
          }
        `
      );
    };

    this.m = patchMaterial(
      new THREE.MeshStandardMaterial({ map: charmData.a, normalMap: charmData.n, envMapIntensity: 0.9 }),
      patch,
      'charm-body',
      this.uniforms
    );
    this.mk = patchMaterial(
      new THREE.MeshStandardMaterial({
        color: '#120c0a',
        roughness: 0.05,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        envMapIntensity: 1,
      }),
      shader => {
        vs(shader);
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <common>',
          '#include <common>\nvarying vec3 vCr, vNc; varying vec4 vK;'
        );
      },
      'charm-glass',
      this.uniforms
    );

    this.md = patchMaterial(
      new THREE.MeshBasicMaterial({ colorWrite: false }),
      shader => {
        replaceInShader(
          shader,
          'vertexShader',
          '#include <common>',
          `#include <common>
${VERTEX_COMMON}`
        );
        replaceInShader(
          shader,
          'vertexShader',
          '#include <begin_vertex>',
          `${VERTEX_SEGMENTS} vec3 transformed = (tl * vec4(position, 1.0)).xyz;`
        );
      },
      'charm-d',
      this.uniforms
    );

    this.e = new THREE.Mesh(geometry(charmData.b[low ? 'r' : 'k']), this.m);
    this.v = new THREE.Mesh(geometry(charmData.b[low ? 'rk' : 'cockpit']), this.mk);
    this.v.renderOrder = 3;

    for (const e of [this.e, this.v]) {
      e.frustumCulled = false;
      cockpit.group.add(e);
    }

    // Pendulum points (car space, metres): end of the string, centre of the doll, end of the tassel, end
    // of the scarf.
    this.L = [i.lt * sk, 5.2 * sk, 2.6 * sk, 2.2 * sk];
    this.P = [vec3(), vec3(), vec3(), vec3()];
    this.v3 = [vec3(), vec3(), vec3(), vec3()];
    this.fi = 0;
    this.vf = 0;
    this.f0 = 2.62;
    this.gravity = vec3(0, -9.81, 0);
    this.va = vec3();
    this.active = false;
    this.t = [vec3(), vec3(), vec3(), vec3(), vec3(), vec3()];
    this.rotation = new THREE.Quaternion();
    this.straight();
    this.compose();
  }

  straight() {
    const [a, b, c, d] = this.P;
    const L = this.L;
    a.copy(this.A).y -= L[0];
    b.copy(a).y -= L[1];
    c.copy(b).y -= L[2] + this.scale * 1.9;
    d.set(this.A.x, a.y - 5.4 * this.scale, this.A.z - 1.3 * this.scale);
    this.v3.forEach(v => v.set(0, 0, 0));
    this.fi = this.vf = 0;
  }

  update(dt, c, tg = false) {
    if (tg !== this.tg) {
      this.tg = tg;
      this.A.set(...this.ik[tg ? 1 : 0]);
      this.straight();
      this.compose();
    }

    if (!(dt > 0)) {
      return;
    }

    const gravity = this.gravity;
    const w = this.t[0].set(c.vx, c.vy, c.vz);
    const q = this.rotation.copy(this.cockpit.chassis.quaternion).invert();

    if (!this.active) {
      this.va.copy(w);
      this.active = true;
    }

    // Car acceleration from the change in velocity; large jumps (car was moved) are ignored.
    const a = this.t[1].copy(w).sub(this.va).divideScalar(Math.max(dt, 0.004));
    this.va.copy(w);

    if (a.length() > 160) {
      a.set(0, 0, 0);
      this.straight();
    }

    a.clampLength(0, 34);
    const k = 1 - Math.exp(-dt * 26);
    gravity.lerp(this.t[2].set(0, -9.81, 0).addScaledVector(a, -0.72).applyQuaternion(q), k);
    const G = Math.min(1, Math.hypot(c.vx, c.vz) / 24);

    // One segment: push it, keep its length, remove the velocity along it.
    const n = Math.min(8, Math.max(1, Math.ceil(dt / 0.007)));
    const h = Math.min(dt, 0.06) / n;
    const [p1, p2, p3, p4] = this.P;
    const [v1, v2, v3, v4] = this.v3;
    const L = this.L;
    const u = this.t[3];
    const o = this.t[4];

    const ik = (p, v, from, l, red, mx) => {
      o.copy(p);
      v.addScaledVector(gravity, h).multiplyScalar(Math.exp(-red * h));
      p.addScaledVector(v, h);
      u.copy(p).sub(from);
      const m = u.length() || 1;
      u.divideScalar(m);

      if (u.y > mx) {
        const r = Math.hypot(u.x, u.z) || 1;
        const y = Math.sqrt(1 - mx * mx);
        u.set((u.x / r) * y, mx, (u.z / r) * y);
      }

      p.copy(from).addScaledVector(u, l);
      v.copy(p).sub(o).divideScalar(h);
    };

    for (let j = 0; j < n; j++) {
      const gt = G * 5;
      p1.x += (Math.random() - 0.5) * gt * h * 0.02;
      ik(p1, v1, this.A, L[0], 3.6, -0.5);
      ik(p2, v2, p1, L[1], 3.0, -0.42);
      this.updateFrame();
      ik(p3, v3, this.t[5].copy(p1).addScaledVector(this.down, 7.12 * this.scale), L[2], 5.5, 0.3);
      ik(
        p4,
        v4,
        this.t[5]
          .copy(p1)
          .addScaledVector(this.down, 4.46 * this.scale)
          .addScaledVector(this.facing, 1.26 * this.scale)
          .addScaledVector(this.side, -1.2 * this.scale),
        L[3],
        7,
        0.2
      );
      this.vf += (-this.fi * 26 - this.vf * 2.1 + (v2.x * 1.0 - v2.z * 0.55) * 14) * h;
      this.fi = clamp(this.fi + this.vf * h, -0.95, 0.95);
    }

    if (!isFinite(p1.x + p2.y + p3.z + p4.x + this.fi)) {
      this.straight();
      gravity.set(0, -9.81, 0);
    }

    this.compose();
  }

  /** Frame of the doll: down, facing (towards the driver, twisting on its string) and the doll's left. */
  updateFrame() {
    // Model y = -down.
    const dn = this.down || (this.down = vec3());
    const mk = this.facing || (this.facing = vec3());
    const kr = this.side || (this.side = vec3());
    dn.copy(this.P[1]).sub(this.P[0]).normalize();
    const f = this.f0 + this.fi;
    mk.set(-Math.sin(f), 0, Math.cos(f));
    mk.addScaledVector(dn, -mk.dot(dn)).normalize();
    kr.crossVectors(mk, dn);
  }

  compose() {
    // String
    this.updateFrame();
    const T = this.T;
    const scale = this.scale;
    const [p1, , p3, p4] = this.P;
    const y = this.t[5];
    const x = this.t[4];
    const z = this.t[3];
    y.copy(this.A).sub(p1).normalize();
    x.copy(this.side).addScaledVector(y, -this.side.dot(y)).normalize();
    z.crossVectors(x, y);
    T[0].makeBasis(x, y, z).scale(this.t[2].setScalar(scale)).setPosition(this.A);

    // Doll
    y.copy(this.down).negate();
    x.crossVectors(y, this.facing).normalize();
    T[1].makeBasis(x, y, this.facing).scale(this.t[2]).setPosition(p1);

    const kp = (e, px, py, pz, p) => {
      const elements = T[1].elements;
      const o = this.t[0].set(px, py, pz).applyMatrix4(T[1]);
      const Y = this.t[1].copy(o).sub(p).normalize();
      const X = this.t[3].set(elements[0], elements[1], elements[2]).normalize();
      X.addScaledVector(Y, -X.dot(Y)).normalize();
      const Z = this.t[4].crossVectors(X, Y);
      e.makeBasis(X, Y, Z).scale(this.t[2]).setPosition(o);

      return e;
    };

    kp(T[2], 0, -7.12, -0.1, p3);
    const S = charmData.i.sy;
    const M = this.matrix || (this.matrix = new THREE.Matrix4());
    kp(T[3], S[0], S[1], S[2], p4);
    T[3].multiply(M.makeTranslation(-S[0], -S[1], -S[2]));
  }

  setInterior(v) {
    this.e.material = v ? this.md : this.m;
  }

  dispose() {
    for (const e of [this.e, this.v]) {
      e.geometry.dispose();
      e.removeFromParent();
    }

    this.m.dispose();
    this.mk.dispose();
    this.md.dispose();
  }
}
