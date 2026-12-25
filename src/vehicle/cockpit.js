// Interior view: dashboard, gauges, steering, gloves, mirrors and rain on the windscreen.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { translate } from '../core/i18n.js';
import { clamp, lerp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';
import { charmReady, cockpitTextures, loadedCockpits, vec3From } from './cockpit-assets.js';
import { MirrorCharm } from './mirror-charm.js';
import { WINDOW_GLSL, Wipers } from './wipers.js';

// Motion segment and material per vertex. aRm: roughness, metalness, tile index, segment index; aWr:
// square root of the colour + shading mode.
const VERTEX_COMMON = 'attribute vec4 aRm; uniform mat4 uTl[10];';
const VERTEX_SEGMENTS = 'mat4 tl = uTl[int(aRm.w * 255.0 + 0.5)];';
const FRAGMENT_COMMON = /* glsl */ `
  varying float vAo;
  varying vec4 vRm, vWr;
  varying vec3 vOb, vNo, vCr, vNc;
  uniform sampler2D uTexture;
  #define HAS_T
  uniform mediump sampler2DArray uMaterialTiles;
  uniform vec3 uDisplayRow, uLc;
  uniform float uDust;
  const float SK[9] = float[9](15.0, 33.0, 40.0, 2.4, 24.0, 7.0, 9.0, 42.0, 1.0);
  const float KN[9] = float[9](0.85, 1.0, 0.85, 0.8, 0.75, 0.95, 0.6, 1.0, 0.0);
  const float KW[9] = float[9](0.36, 1.1, 0.7, 0.75, 0.7, 0.8, 0.8, 1.0, 0.0);
  const float KR[9] = float[9](0.0, -0.25, 0.0, -0.5, -0.35, -0.2, 0.5, 0.0, 0.0);
  ${WINDOW_GLSL}
`;
const FRAGMENT_COLOR = /* glsl */ `
  vec3 mN = texture2D(normalMap, vNormalMapUv).xyz;
  vec3 uB = vec3(0.5);
  int ji = int(vRm.z * 255.0 + 0.5);
  vec3 oN = abs(vNo);
  vec3 dX = dFdx(vOb);
  vec3 dY = dFdy(vOb);
  vec2 q, qx, qy;
  if (oN.x > max(oN.y, oN.z)) {
    q = vOb.zy;
    qx = dX.zy;
    qy = dY.zy;
  } else if (oN.y > oN.z) {
    q = vOb.xz;
    qx = dX.xz;
    qy = dY.xz;
  } else {
    q = vOb.xy;
    qx = dX.xy;
    qy = dY.xy;
  }

  if (ji < 8) uB = textureGrad(uMaterialTiles, vec3(q * SK[ji], float(ji)), qx * SK[ji], qy * SK[ji]).xyz;
  {
    vec3 w = vWr.rgb * vWr.rgb;
    float cr = floor(vWr.a * 255.0 + 0.5);
    float l = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
    if (cr < 0.5) diffuseColor.rgb *= w;
    else if (cr < 1.5) diffuseColor.rgb *= mix(vec3(1.0), w, smoothstep(0.1, 0.28, l));
    else diffuseColor.rgb = mix(diffuseColor.rgb * 4.0 * w, diffuseColor.rgb, smoothstep(0.36, 0.6, l));
  }

  float n1 = texture2D(uTexture, q * 1.7 + 0.13).g;
  float n2 = texture2D(uTexture, q * 6.3 + 0.4).b;
  float db = clamp(smoothstep(0.35, 1.0, vNc.y) * (0.5 + 0.55 * n1) * (0.75 + 0.4 * n2) * uDust, 0.0, 0.42);
  diffuseColor.rgb *= max(0.0, 1.0 + (uB.z - 0.5) * 2.0 * KW[ji]) * (0.9 + 0.14 * n1 + 0.06 * n2);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.225, 0.155), db);
`;
const FRAGMENT_NORMAL = /* glsl */ `
  mN.xy = mN.xy * 2.0 - 1.0;
  normal = normalize(tbn * vec3(mN.xy, sqrt(max(0.0, 1.0 - dot(mN.xy, mN.xy)))));
  if (ji < 8) {
    vec3 p0 = dFdx(-vViewPosition);
    vec3 p1 = dFdy(-vViewPosition);
    vec3 a = cross(p1, normal);
    vec3 b = cross(normal, p0);
    vec3 T = a * qx.x + b * qy.x;
    vec3 B = a * qx.y + b * qy.y;
    float d = max(dot(T, T), dot(B, B));
    if (d > 0.0) normal = normalize(normal + (T * (uB.x * 2.0 - 1.0) + B * (uB.y * 2.0 - 1.0))
      * inversesqrt(d) * KN[ji]);
  }
`;
const FRAGMENT_LIGHT = /* glsl */ `
  {
    vec3 w0 = max(diffuseColor.rgb, vec3(0.003));
    vec3 e0 = reflectedLight.indirectDiffuse / w0;
    reflectedLight.indirectDiffuse = w0 * mix(e0, dot(e0, vec3(0.3, 0.55, 0.15)) * vec3(1.0, 1.01, 1.03),
      0.72);
    float s = sunIn(vCr);
    reflectedLight.directDiffuse *= s;
    reflectedLight.directSpecular *= s;
    float a = vAo;
    float tp = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
    if (ji == 0 || ji == 2) reflectedLight.indirectDiffuse *= 1.0 + 1.3 * tp;
    reflectedLight.indirectDiffuse *= 0.12 + a * 1.62;
    reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular,
      vec3(dot(reflectedLight.indirectSpecular, vec3(0.3, 0.55, 0.15))), 0.55)
        * clamp(0.02 + a * 1.7, 0.0, 1.0);
    vec3 g = uDisplayRow - vCr;
    reflectedLight.directDiffuse += diffuseColor.rgb * uLc * max(normal.z, 0.0) * 0.012
      / (dot(g, g) + 0.012);
  }
`;

// Rear-view mirror: looks back through the rear window; everything else is the dark cabin and the roll
// cage.
const FRAGMENT_MIRROR = /* glsl */ `
  {
    vec3 d = normalize(vCr - vCm);
    vec3 r = reflect(d, normalize(vNc));
    float t = (uRearWindow.x - vCr.z) / min(r.z, -0.02);
    vec3 h = vCr + r * t;
    vec2 c = vec2(0.0, (uRearWindow.y + uRearWindow.z) * 0.5);
    vec2 s = vec2(uRearWindow.w, (uRearWindow.z - uRearWindow.y) * 0.5);
    vec2 e = abs(h.xy - c) - s + 0.05;
    float dj = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 0.05;
    float w = smoothstep(0.012, -0.012, dj);
    float t2 = (uRearWindow.x * 0.35 - vCr.z) / min(r.z, -0.02);
    vec3 k = vCr + r * t2;
    float pl = min(abs(abs(k.x) - 0.5), min(abs(k.y - uRearWindow.z - 0.02),
      abs(k.y - uRearWindow.y + 0.12 - k.x * 0.3))) - 0.017;
    float pj = smoothstep(0.006, -0.004, pl);
    float jk = smoothstep(0.02, -0.02, max(abs(abs(k.x) - 0.34) - 0.155, k.y - uRearWindow.y - 0.05));
    float kt = texture2D(uTexture, vCr.xy * 3.1).g * 0.1
      + texture2D(uTexture, vCr.xy * vec2(31.0, 9.0)).b * 0.05;
    radiance = radiance * w * (1.0 - pj) * (1.0 - jk)
      + (vec3(0.1, 0.1, 0.105) * pj + vec3(0.012, 0.012, 0.014) * (1.0 - pj)) * (uTrg * 1.2)
        + vec3(0.3, 0.27, 0.23) * uTrg * kt * 0.35;
  }
`;

export class Cockpit {
  constructor(chassis, id, low, sk, wp) {
    const D = loadedCockpits[id + (low ? '-low' : '')];
    const i = (this.info = D.i);
    const group = (this.group = new THREE.Group());
    this.chassis = chassis;
    chassis.add(group);
    group.visible = false;
    const J = i.jk;
    const S = i.js;
    const T = (this.T = Array.from({ length: 10 }, () => new THREE.Matrix4()));

    this.uniforms = {
      uTl: { value: T },
      uMaterialTiles: { value: cockpitTextures.u },
      uDust: { value: 0.3 },
      uSunLocal: { value: vec3(0, 1, 0) },
      uWindowRect: {
        value: [new THREE.Vector2(J[0], J[1]), new THREE.Vector2(J[2], J[3]), new THREE.Vector2(J[4], J[5])],
      },
      uSideWindow0: { value: new THREE.Vector4(S[0], S[1], S[2], 0) },
      uSideWindow1: { value: new THREE.Vector4(S[3], S[4], S[5], S[6]) },
      uDisplayRow: { value: vec3From(i.display[0][0]) },
      uLc: { value: vec3(0, 0, 0) },
      uRearWindow: { value: new THREE.Vector4(...(i.blk || [-1.6, 1, 1.2, 0.5])) },
      uTrg: { value: vec3(1, 1, 1) },
    };

    const patch = shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          ${VERTEX_COMMON}
          attribute float aAo;
          attribute vec4 aWr;
          varying float vAo;
          varying vec4 vRm, vWr;
          varying vec3 vOb, vNo, vCr, vNc;
        `
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <beginnormal_vertex>',
        /* glsl */ `
          ${VERTEX_SEGMENTS}
          vec3 skT = vec3(length(tl[0].xyz), length(tl[1].xyz), length(tl[2].xyz));
          vec3 objectNormal = normalize(mat3(tl) * (normal / (skT * skT)));
        `
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        /* glsl */ `
          vec3 transformed = (tl * vec4(position, 1.0)).xyz;
          vAo = aAo;
          vRm = aRm;
          vWr = aWr;
          vOb = position * skT;
          vNo = normal;
          vCr = transformed;
          vNc = objectNormal;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        `#include <common>
${FRAGMENT_COMMON}`
      );
      replaceInShader(shader, 'fragmentShader', '#include <color_fragment>', FRAGMENT_COLOR);
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = clamp(vRm.x * mN.z * 2.0 + (uB.z - 0.5) * KR[ji] + db * 0.5, 0.04, 1.0);'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <metalnessmap_fragment>',
        'float metalnessFactor = vRm.y * (1.0 - db);'
      );
      replaceInShader(shader, 'fragmentShader', '#include <normal_fragment_maps>', FRAGMENT_NORMAL);
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
${FRAGMENT_LIGHT}`
      );
    };

    const patchS = shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        '#include <common>\nvarying vec3 vCr, vNc, vCm;'
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        /* glsl */ `
          #include <begin_vertex>
          vCr = position;
          vNc = normal;
          vCm = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          varying vec3 vCr, vNc, vCm;
          uniform sampler2D uTexture;
          #define HAS_T
          uniform vec4 uRearWindow;
          uniform vec3 uTrg;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
${FRAGMENT_MIRROR}`
      );
    };

    const M = (this.materials = {
      k: patchMaterial(
        new THREE.MeshStandardMaterial({
          map: cockpitTextures.a,
          normalMap: cockpitTextures.n,
          envMapIntensity: 0.9,
        }),
        patch,
        'cockpit-k2',
        this.uniforms
      ),
      mirror: patchMaterial(
        new THREE.MeshStandardMaterial({
          color: '#e4eaec',
          metalness: 1,
          roughness: 0.035,
          envMapIntensity: 1,
        }),
        patchS,
        'cockpit-mirror',
        this.uniforms
      ),
      d: patchMaterial(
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
        'cockpit-d',
        this.uniforms
      ),
    });
    this.body = new THREE.Mesh(this.assemble(D, sk), M.k);
    this.body.frustumCulled = false;
    group.add(this.body);

    {
      const mirror = D.b.mirror;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(
          Float32Array.from(mirror.p, v => v / 8000),
          3
        )
      );
      geometry.setAttribute('normal', new THREE.BufferAttribute(mirror.n, 3, true));
      geometry.setIndex(new THREE.BufferAttribute(mirror.ix, 1));
      const e = (this.rearView = new THREE.Mesh(geometry, M.mirror));
      e.frustumCulled = false;
      group.add(e);
    }

    this.B = new THREE.Matrix4()
      .makeBasis(vec3From(i.ms[0]), vec3From(i.ms[1]), vec3From(i.ms[2]))
      .setPosition(vec3From(i.pw));
    this.GR = new THREE.Matrix4()
      .makeBasis(vec3From(i.gr[1]), vec3From(i.gr[2]), vec3From(i.gr[3]))
      .setPosition(vec3From(i.gr[0]));
    this.handbrakePull = 0;
    this.fi = 0;
    this.kick = 0;
    this.lookTime = 0;
    this.brakePedal = 0;
    this.wipers = wp;
    this.display();
    this.buildWindscreen();

    if (charmReady && i.charm) {
      this.charm = new MirrorCharm(this, i.charm, i.charmPortrait || i.charm, low);
    }
  }

  /** Merges all groups into one mesh. The right hand and arm mirror the left. */
  assemble(D, sk) {
    const lin = h => {
      const color = new THREE.Color(h);
      return [color.r, color.g, color.b];
    };

    const gl = lin(sk[2]).map(v => v * 0.9 + 0.006);
    const ut = lin(sk[3]);

    const W = D.bh.map(w => {
      const c = w[7] === 1 ? gl : w[7] === 2 ? ut : w;
      return [
        ...[0, 1, 2].map(k => Math.round(Math.sqrt(clamp(c[k], 0, 1)) * 255)),
        w[6],
        w[3] * 255,
        w[4] * 255,
        w[5],
      ];
    });

    const L = [];
    let nv = 0;
    let nf = 0;

    for (const k in D.b) {
      if (k !== 'mirror') {
        for (const [t, c] of D.b[k].copies || [[-1, 0]]) {
          L.push([D.b[k], t, c]);
          nv += D.b[k].nv;
          nf += D.b[k].nf;
        }
      }
    }

    const p = new Float32Array(nv * 3);
    const n = new Int8Array(nv * 4);
    const u = new Uint16Array(nv * 2);
    const ao = new Uint8Array(nv);
    const rm = new Uint8Array(nv * 4);
    const wr = new Uint8Array(nv * 4);
    const ix = new (nv < 65536 ? Uint16Array : Uint32Array)(nf * 3);
    let o = 0;
    let f = 0;

    for (const [q, t, c] of L) {
      u.set(q.u, o * 2);
      ao.set(q.ao, o);

      for (let j = 0; j < q.nv; j++) {
        const a = o + j;
        const w = W[q.b[j]];

        for (let k = 0; k < 3; k++) {
          const s = c && k === 1 ? -1 : 1;
          p[a * 3 + k] = (q.p[j * 3 + k] / 8000) * s;
          n[a * 4 + k] = q.n[j * 3 + k] * s;
        }

        wr[a * 4] = w[0];
        wr[a * 4 + 1] = w[1];
        wr[a * 4 + 2] = w[2];
        wr[a * 4 + 3] = w[3];
        rm[a * 4] = w[4];
        rm[a * 4 + 1] = w[5];
        rm[a * 4 + 2] = w[6];
        rm[a * 4 + 3] = t < 0 ? q.t[j] : t;
      }

      for (let j = 0; j < q.nf * 3; j += 3) {
        ix[f + j] = q.ix[j] + o;
        ix[f + j + 1] = q.ix[j + (c ? 2 : 1)] + o;
        ix[f + j + 2] = q.ix[j + (c ? 1 : 2)] + o;
      }

      o += q.nv;
      f += q.nf * 3;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(n, 4, true));
    geometry.setAttribute('uv', new THREE.BufferAttribute(u, 2, true));
    geometry.setAttribute('aAo', new THREE.BufferAttribute(ao, 1, true));
    geometry.setAttribute('aRm', new THREE.BufferAttribute(rm, 4, true));
    geometry.setAttribute('aWr', new THREE.BufferAttribute(wr, 4, true));
    geometry.setIndex(new THREE.BufferAttribute(ix, 1));

    return geometry;
  }

  /** Digital display behind the wheel and the co-driver's stage computer */
  display() {
    const [c, x] = createCanvas(512, 256);
    this.x = x;
    this.displayTexture = new THREE.CanvasTexture(c);
    this.displayTexture.colorSpace = THREE.SRGBColorSpace;
    this.displayTexture.generateMipmaps = false;
    this.displayTexture.minFilter = THREE.LinearFilter;
    const m = (this.materials.l = new THREE.MeshBasicMaterial({ map: this.displayTexture, fog: false }));
    m.color.setScalar(0.95);
    const P = [];
    const U = [];
    const X = [];

    this.info.display.forEach(([p, u, v, w, h], k) => {
      X.push(...[0, 1, 2, 0, 2, 3].map(a => a + k * 4));
      U.push(
        ...(k
          ? [0, 4 / 256, 300 / 512, 4 / 256, 300 / 512, 124 / 256, 0, 124 / 256]
          : [0, 128 / 256, 388 / 512, 128 / 256, 388 / 512, 1, 0, 1])
      );
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].forEach(([a, b]) => P.push(...[0, 1, 2].map(j => p[j] + (u[j] * a * w) / 2 + (v[j] * b * h) / 2)));
    });

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geometry.setIndex(X);
    const e = (this.ly = new THREE.Mesh(geometry, m));
    e.frustumCulled = false;
    this.group.add(e);
  }

  drawDisplays(c, s) {
    // Driver display, 388 × 128.
    const x = this.x;
    const F = (n, w = 700) => {
      x.font = `${w} ${n}px "Saira Extra Condensed","Arial Narrow",sans-serif`;
    };

    const r = clamp(c.rpm / 8000, 0, 1);
    x.fillStyle = '#05080a';
    x.fillRect(0, 0, 512, 256);

    for (let i = 0; i < 12; i++) {
      const on = r > 0.52 + i * 0.032;
      const w = i < 5 ? '#29e06a' : i < 9 ? '#ffce1f' : '#ff3322';
      x.fillStyle = on && (r < 0.925 || ((s.t * 12) | 0) % 2) ? w : '#1a2024';
      x.fillRect(12 + i * 30.6, 8, 25, 11);
    }

    x.fillStyle = '#1b2328';
    x.fillRect(12, 25, 364, 9);
    x.fillStyle = r > 0.87 ? '#ff3b24' : '#3cc6ff';
    x.fillRect(12, 25, 364 * r, 9);
    x.textBaseline = 'alphabetic';
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    F(96, 800);
    x.fillText(s.neutral ? 'N' : c.gear < 0 ? 'R' : c.gear, 194, 120);
    x.textAlign = 'left';
    F(46, 800);
    x.fillText(Math.round(Math.abs(c.speed) * 3.6), 16, 88);
    F(18);
    x.fillStyle = '#8fa3ad';
    x.fillText(translate('KM/H'), 17, 112);
    x.textAlign = 'right';
    x.fillStyle = '#fff';
    F(34);
    x.fillText(s.time, 374, 82);
    F(18);
    x.fillStyle = s.delta ? (s.delta[0] === '+' ? '#ff8d78' : '#6df08f') : '#8fa3ad';
    x.fillText(s.delta || translate('TIME'), 374, 112);
    const damageRecord = c.damageRecord;

    if (
      damageRecord &&
      (damageRecord.engine > 0.3 || damageRecord.tyres.some(Boolean)) &&
      ((s.t * 2.4) | 0) % 2
    ) {
      x.fillStyle = '#d3200f';
      x.fillRect(92, 42, 204, 84);
      x.fillStyle = '#fff';
      x.textAlign = 'center';
      F(38, 800);
      x.fillText(translate(damageRecord.engine > 0.3 ? 'ENGINE HOT' : 'FLAT TYRE'), 194, 98);
    }

    // Stage computer, 300 × 120, starting at (0, 132).
    x.fillStyle = '#160e02';
    x.fillRect(0, 132, 300, 124);
    x.fillStyle = '#ffab2e';
    x.textAlign = 'left';
    F(26);
    x.fillText(translate('STAGE'), 12, 164);
    x.textAlign = 'right';
    x.fillText(s.total, 288, 164);
    F(66, 800);
    x.fillText(s.distance, 288, 226);
    x.textAlign = 'left';
    F(24);
    x.fillText(translate('LEFT'), 12, 226);
    x.fillText('KM', 12, 200);
    this.displayTexture.needsUpdate = true;
  }

  /** Windscreen: dust, cracks, water drops, and mud that the wipers remove */
  buildWindscreen() {
    const info = this.info;
    const [zk0, zk1] = info.zk;
    const kd = info.kd;
    const f = (this.fk = (x, y) =>
      kd[0] - (y - kd[1]) * kd[2] + kd[3] * (y - kd[4]) ** 2 - kd[5] * (Math.abs(x) / 0.65) ** 2.2 + info.l0);

    const w = y => {
      const h = (y - info.jk[1]) / (info.jk[3] - info.jk[1]);
      return lerp(info.jk[4], info.jk[5], h) + 0.015;
    };

    const NX = 26;
    const NY = 14;
    const P = [];
    const X = [];

    for (let b = 0; b <= NY; b++) {
      for (let a = 0; a <= NX; a++) {
        const y = lerp(zk0 - 0.004, zk1 + 0.004, b / NY);
        const x = lerp(-w(y), w(y), a / NX);
        P.push(x, y, f(x, y) - 0.006);
      }
    }

    for (let b = 0; b < NY; b++) {
      for (let a = 0; a < NX; a++) {
        const k = b * (NX + 1) + a;
        X.push(k, k + 1, k + NX + 2, k, k + NX + 2, k + NX + 1);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geometry.setIndex(X);
    const pj = Math.sqrt(1 + kd[2] * kd[2]);
    this.halfWidth = Wipers.halfWidth.map(q => ({ ...q, y: (0.955 + info.wz - zk0) * pj }));

    this.glassUniforms = {
      ...uniforms,
      uGlassBase: { value: new THREE.Vector2(zk0, pj) },
      uWiper1: {
        value: new THREE.Vector4(
          this.halfWidth[0].x,
          this.halfWidth[0].y,
          this.halfWidth[0].La,
          this.halfWidth[0].Lb
        ),
      },
      uWiper2: {
        value: new THREE.Vector4(
          this.halfWidth[1].x,
          this.halfWidth[1].y,
          this.halfWidth[1].La,
          this.halfWidth[1].Lb
        ),
      },
      uTh: { value: new THREE.Vector2(Wipers.T0, Wipers.T1) },
      uFarShadowMap: { value: new THREE.Vector4(0, 1.3, 99, 0) },
      uSplashes: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, -99)) },
      uHit: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) },
      uDirt: { value: 0 },
      uDirtColor: { value: new THREE.Color('#5a2f1c') },
      uLk: { value: vec3(1, 1, 1) },
      uWindscreen: { value: 0 },
    };

    const WIPER_GLSL = /* glsl */ `
      varying vec3 vP;
      uniform vec2 uGlassBase, uTh;
      uniform vec4 uWiper1, uWiper2, uFarShadowMap, uSplashes[8];
      uniform float uTime;
      uniform sampler2D uTexture;
      float age(vec2 g, vec4 w, out float interior) {
        vec2 d = g - w.xy;
        float r = length(d);
        float a = (atan(d.y, d.x) - uTh.x) / (uTh.y - uTh.x);
        interior = smoothstep(w.z - w.w - 0.012, w.z - w.w + 0.006, r)
          * smoothstep(w.z + w.w + 0.012, w.z + w.w - 0.006, r) * smoothstep(-0.03, 0.0, a)
            * smoothstep(1.03, 1.0, a);
        float p = acos(clamp(1.0 - 2.0 * clamp(a, 0.0, 1.0), -1.0, 1.0)) / 6.2832;
        return min(fract(uFarShadowMap.x - p), fract(uFarShadowMap.x - 1.0 + p)) * uFarShadowMap.y
          + uFarShadowMap.z;
      }

      vec2 ke(vec3 p) {
        return vec2(p.x, (p.y - uGlassBase.x) * uGlassBase.y);
      }

      float since(vec2 g) {
        float a, b;
        float t1 = age(g, uWiper1, a);
        float t2 = age(g, uWiper2, b);
        float t = 99.0;
        if (a > 0.5) t = t1;
        if (b > 0.5) t = min(t, t2);
        return t;
      }

      float mudAmount(vec2 g, float t) {
        float m = 0.0;
        for (int i = 0; i < 8; i++) {
          vec4 s = uSplashes[i];
          float u = uTime - s.w;
          if (s.z <= 0.0 || u > 30.0) continue;
          vec2 d = g - s.xy;
          float r = length(d) / s.z;
          if (r > 1.6) continue;
          vec2 dq = d / max(length(d), 0.0005);
          float n = texture2D(uTexture, dq * 0.055 + s.xy * 3.0).r;
          float e = 0.34 + 0.62 * smoothstep(0.25, 0.85, n);
          vec2 q = d / s.z * 3.3 + s.xy * 40.0;
          vec2 c = floor(q);
          float h = fract(sin(dot(c, vec2(12.9, 78.2))) * 43758.5);
          float a = smoothstep(e, e - 0.2, r) + smoothstep(0.28 * h, 0.28 * h - 0.1, length(fract(q) - 0.5))
            * step(0.6, h) * smoothstep(1.5, 0.7, r);
          if (t < u) a *= 0.1 + 0.22 * smoothstep(0.5, 0.62,
            texture2D(uTexture, vec2(length(g - uWiper1.xy) * 9.0, 0.3)).g);
          m = max(m, min(a, 1.0));
        }
        return m;
      }
    `;
    const vs = /* glsl */ `
      varying vec3 vP;
      void main() {
        vP = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

    // Thin layer in the main image: dust that glows against the sun, cracks and mud.
    this.glass = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: this.glassUniforms,
        vertexShader: vs,
        fragmentShader: /* glsl */ `
          ${WIPER_GLSL}
          uniform sampler2D uSoilDetail;
          uniform vec4 uHit[4];
          uniform float uDirt, uNight;
          uniform vec3 uDirtColor, uLk, uSun, uSunDirection;
          uniform float uWindscreen;
          void main() {
            vec2 g = ke(vP);
            float t = since(g);
            float wiped = step(t, 60.0);
            float n = texture2D(uTexture, g * 1.7).g;
            float k = texture2D(uTexture, g * vec2(14.0, 3.0)).b;
            float a = (0.014 + 0.05 * uDirt) * (0.6 + 0.8 * n) * (1.0 - 0.75 * wiped) + 0.006 * k;
            vec3 col = uDirtColor * 2.2 * uLk + uWindscreen * uSun * 0.8;
            a *= 1.0 + uWindscreen * 7.0;
            float edgeMask = smoothstep(0.1, 0.0, g.y);
            a += edgeMask * uDirt * 0.25;
            float cr = 0.0;
            for (int i = 0; i < 4; i++) if (uHit[i].w > 0.05) {
              vec2 d = vP.xy - uHit[i].xy;
              d.y *= uGlassBase.y * 0.75;
              float l = length(d);
              float an = atan(d.y + 0.0005, d.x);
              float jr = 0.18 + uHit[i].w * 1.1;
              float ring = smoothstep(0.05, 0.0, abs(fract(l * 7.0 + sin(an * 5.0) * 0.2) - 0.5))
                * step(0.35, texture2D(uTexture, vec2(an * 0.6, l * 2.0)).g);
              float ray = smoothstep(0.055, 0.0, abs(fract(an * 2.55 + sin(l * 13.0) * 0.07) - 0.5));
              float net = texture2D(uSoilDetail, vP.xy * 0.9).r * smoothstep(0.3, 0.0, l);
              cr = max(cr, (max(ring * 0.6, ray) * smoothstep(jr, jr * 0.2, l) + net) * min(1.0, uHit[i].w * 2.4));
            }
            col = mix(col, vec3(0.62, 0.68, 0.7) * (uLk * 0.8 + uWindscreen), clamp(cr, 0.0, 1.0));
            a = max(a, clamp(cr, 0.0, 1.0) * 0.62);
            float m = mudAmount(g, t);
            col = mix(col, uDirtColor * 1.5 * uLk, m);
            a = max(a, m * 0.93);
            gl_FragColor = vec4(col, a);
          }
        `,
      })
    );
    this.glass.renderOrder = 4;
    this.glass.frustumCulled = false;
    this.group.add(this.glass);

    // Water drops that refract the view, drawn into the lens layer of the post-processing.
    this.drops = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: this.glassUniforms,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneFactor,
        vertexShader: vs,
        fragmentShader: /* glsl */ `
          ${WIPER_GLSL}
          uniform float uRain, uRainLevel;
          vec3 layerDepth(vec2 g, float s, float t, float sd, float pj, float wetAmount) {
            vec2 q = g / vec2(s, s * pj);
            vec2 c = floor(q);
            vec2 f = fract(q) - 0.5;
            vec4 h = fract(sin(vec4(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)),
              dot(c, vec2(419.2, 371.9)), dot(c, vec2(77.7, 51.3))) + sd) * 43758.5453);
            float T = 0.75 + h.x * 1.4;
            float u = fract(uTime / T + h.y) * T;
            vec2 o = (h.zw - 0.5) * 0.46;
            float r = (0.17 + 0.21 * h.x * h.w) * smoothstep(0.0, 0.07, u) * step(h.z, wetAmount) * step(u, t);
            vec2 d = (f - o) * vec2(1.0, 1.0 - 0.16 * sin(q.x * 9.0 + h.x * 6.0));
            float l = length(d) / max(r, 0.001);
            float w = smoothstep(1.0, 0.62, l) * step(0.001, r);
            return vec3(d / max(r, 0.001) * (0.25 + 0.75 * l * l) * w, w);
          }

          void main() {
            vec2 g = ke(vP);
            float t = since(g);
            float b = 0.22 + uRain * 0.72;
            vec3 a = layerDepth(g, 0.03, t, 0.0, 1.05, b) + layerDepth(g + 0.31, 0.052, t, 3.1, 1.25, b * 0.8)
              + layerDepth(g + 0.77, 0.085, t, 7.7, 1.9, b * 0.6) * step(20.0, t);
            float w = min(a.z, 1.0);
            vec2 n = a.z > 0.0 ? a.xy / a.z : vec2(0.0);
            n *= 0.74;
            w *= smoothstep(-0.004, 0.03, g.y);
            gl_FragColor = vec4((n * 0.5 + 0.5) * w, w, 0.0);
          }
        `,
      })
    );
    this.drops.renderOrder = 9;
    this.drops.visible = false;
    this.drops.frustumCulled = false;
    this.group.add(this.drops);
    this.splashIndex = 0;
  }

  splashWindscreen(n) {
    for (let j = 0; j < Math.min(3, Math.ceil(n / 5)); j++) {
      const s = this.glassUniforms.uSplashes.value[(this.splashIndex = (this.splashIndex + 1) % 8)];
      s.set(
        Math.random() * 1.1 - 0.72,
        0.06 + Math.random() * 0.5,
        0.035 + Math.random() ** 2 * 0.1,
        uniforms.uTime.value
      );
    }

    this.wipers.lit = 3.2;
  }

  /** c = car; s = data for the displays. */
  update(dt, c, s) {
    if (this.charm) {
      this.charm.update(dt, c, s.portrait);
    }

    const info = this.info;
    const T = this.T;
    const I = c.input || {};
    const B = this.B;
    const m = this.m1 || (this.m1 = new THREE.Matrix4());
    const m2 = this.m2 || (this.m2 = new THREE.Matrix4());
    const t = (this.lookTime += dt);
    this.chassis.updateWorldMatrix(true, false);
    this.uniforms.uSunLocal.value
      .copy(uniforms.uSunDirection.value)
      .transformDirection(m.copy(this.chassis.matrixWorld).invert());
    const fi = 1.15 * Math.tanh(c.steer * 3.6);
    this.fi += (fi - this.fi) * (1 - Math.exp(-dt * 22));
    const shake = clamp(Math.hypot(c.vx, c.vz) / 40, 0, 1) * 0.012 * (Math.random() - 0.5);
    const f = this.fi + shake;
    m.makeRotationZ(f);
    T[1].multiplyMatrices(B, m);
    this.handbrakePull += ((I.handbrake ? 1 : 0) - this.handbrakePull) * (1 - Math.exp(-dt * 16));
    this.brakePedal +=
      ((I.handbrake && this.handbrakePull > 0.55 ? 1 : 0) - this.brakePedal) * (1 - Math.exp(-dt * 20));
    T[3].makeRotationX(-0.3 * this.brakePedal).setPosition(info.pr[0], info.pr[1], info.pr[2]);

    if (c.gear !== this.lastGear) {
      this.kick = c.gear > this.lastGear ? 1 : -1;
      this.lastGear = c.gear;
    }

    this.kick *= Math.exp(-dt * 9);
    T[2].makeRotationX(-this.kick * 0.16 + shake * 0.6).setPosition(info.pt[0], info.pt[1], info.pt[2]);
    const Q =
      this.q ||
      (this.q = [
        new THREE.Quaternion(),
        new THREE.Quaternion(),
        vec3(0, 0, 0),
        vec3(0, 0, 0),
        vec3(1, 1, 1),
        vec3(0, 0, 0),
        vec3(0, 0, 0),
        vec3(0, 0, 0),
      ]);
    const pg = info.gripOffset || [-0.002, 0.05, 0.072];

    // 0 left, 1 right.
    for (const k of [0, 1]) {
      // Grip frame: along the rim, outwards, towards the driver.
      const sg = k ? 1 : -1;
      const ph = sg * 1.396;
      const sin = Math.sin(ph);
      const cos = Math.cos(ph);
      const H = T[4 + k];
      m2.makeBasis(Q[5].set(-sg * cos, sg * sin, 0), Q[6].set(-sg * sin, -sg * cos, 0), Q[7].set(0, 0, 1));
      m2.setPosition(sin * 0.168, cos * 0.168, 0);
      H.multiplyMatrices(T[1], m2);

      if (!k && this.handbrakePull > 0.004) {
        m2.multiplyMatrices(T[3], this.GR);
        H.decompose(Q[2], Q[0], Q[4]);
        m2.decompose(Q[3], Q[1], Q[4]);
        const w = this.handbrakePull * this.handbrakePull * (3 - 2 * this.handbrakePull);
        Q[0].slerp(Q[1], w);
        Q[2].lerp(Q[3], w);
        Q[2].y += Math.sin(w * 3.14) * 0.03;
        Q[2].z -= Math.sin(w * 3.14) * 0.05;
        H.compose(Q[2], Q[0], Q[4].set(1, 1, 1));
      }

      // Two-segment arm: shoulder - elbow - wrist.
      const P = Q[5].set(pg[0], k ? -pg[1] : pg[1], pg[2]).applyMatrix4(H);
      const S = Q[6].fromArray(info.shoulder[k ? 'right' : 'left']);
      const d = Q[7].copy(P).sub(S);
      const a = 0.285;
      const bb = 0.272;
      const l = Math.min(d.length(), (a + bb) * 0.995);
      const u = d.normalize();
      const x = (a * a - bb * bb + l * l) / (2 * l);
      const h = Math.sqrt(Math.max(a * a - x * x, 0));
      const p = Q[2].set(k ? -0.5 : 0.5, -0.8, -0.2);
      p.addScaledVector(u, -p.dot(u)).normalize();
      const E = Q[3].copy(S).addScaledVector(u, x).addScaledVector(p, h);
      this.segmentAt(T[8 + k], S, E);
      this.segmentAt(T[6 + k], E, P);
    }

    const glassUniforms = this.glassUniforms;
    glassUniforms.uFarShadowMap.value.set(this.wipers.f, this.wipers.P, this.wipers.stop, 0);
    glassUniforms.uDirt.value = c.dirt || 0;
    glassUniforms.uDirtColor.value.set(s.mud);
    glassUniforms.uLk.value.copy(s.light);
    const lk = this.lookOffset || (this.lookOffset = vec3(0, 0, 0));
    lk.copy(uniforms.uSunDirection.value);
    glassUniforms.uWindscreen.value = s.glare;
    this.uniforms.uLc.value.set(0.25, 0.5, 0.7).multiplyScalar(0.5 + s.night);
    this.uniforms.uDust.value = 0.14 + 0.4 * clamp(c.dirt || 0, 0, 1);
    this.uniforms.uTrg.value.copy(s.light);

    if ((this.tl = (this.tl || 0) - dt) < 0) {
      this.tl = 0.075;
      this.drawDisplays(c, { ...s, t });
    }
  }

  segmentAt(e, A, B) {
    const w = this.v1 || (this.v1 = vec3(0, 0, 0));
    const u = this.v2 || (this.v2 = vec3(0, 0, 0));
    const v = this.v3 || (this.v3 = vec3(0, 0, 0));
    w.copy(B).sub(A);
    u.set(1, 0, 0).cross(w).normalize();
    v.copy(w).cross(u).normalize();
    e.makeBasis(u, v, w).setPosition(A);
  }

  setVisible(visible) {
    this.group.visible = visible;
  }

  /** Fills the lens layer: depth of the cabin first, then the water drops on the glass. */
  lens(r, cam) {
    if (uniforms.uRain.value < 0.02 && this.wipers.stop > 6) {
      return;
    }

    const children = this.group.children;
    const v0 = children.map(o => o.visible);
    const charm = this.charm;
    children.forEach(o => {
      o.visible = o === this.body || (!!charm && o === charm.e);
    });
    this.body.material = this.materials.d;

    if (charm) {
      charm.setInterior(1);
    }

    r.render(this.group, cam);
    this.body.material = this.materials.k;

    if (charm) {
      charm.setInterior(0);
      charm.e.visible = false;
    }

    this.body.visible = false;
    this.drops.visible = true;
    r.render(this.group, cam);
    children.forEach((o, j) => {
      o.visible = v0[j];
    });
    this.drops.visible = false;
  }

  /** Compile the shaders used by drawLens() ahead of time. */
  compileLensShaders(r, cam) {
    const W = [
      [this.body, this.materials.d],
      [this.drops, this.drops.material],
      ...(this.charm ? [[this.charm.e, this.charm.md]] : []),
    ].map(([o, material]) => ({ isMesh: true, material, geometry: o.geometry }));
    r.compile({ traverse: f => W.forEach(f), traverseVisible() {} }, cam, this.group);
  }

  dispose() {
    if (this.charm) {
      this.charm.dispose();
    }

    this.group.traverse(o => {
      if (o.geometry) {
        o.geometry.dispose();
      }
    });
    for (const k in this.materials) {
      this.materials[k].dispose();
    }

    this.glass.material.dispose();
    this.drops.material.dispose();
    this.displayTexture.dispose();
    this.group.removeFromParent();
  }
}
