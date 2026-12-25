// Geometry and materials of the camera helicopter.
import * as THREE from 'three';
import { lerp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { GLSL_SKY } from '../render/glsl.js';
import { replaceInShader } from '../render/materials.js';

export const TWO_PI = Math.PI * 2;

// Flat materials: linear colour, roughness, metalness, glow (index into uGlow; 0 = uses the atlas, 1 =
// unlit).
const MATERIAL_TABLE = {
  paint: [1, 1, 1, 0.27, 0.02, 0],
  filter: [1, 1, 1, 0.7, 0, 0],
  exhaust_pipe: [1, 1, 1, 0.34, 0.85, 0],
  blade: [1, 1, 1, 0.5, 0, 0],
  tail_blade: [1, 1, 1, 0.4, 0, 0],
  ball: [1, 1, 1, 0.34, 0, 0],
  searchlight_lens: [1, 1, 1, 0.1, 0, 7],
  display: [0.25, 0.75, 1, 0.3, 0, 0],
  panel: [1, 1, 1, 0.7, 0, 0],
  shirt: [1, 1, 1, 0.85, 0, 0],
  shirt2: [1, 1, 1, 0.85, 0, 0],
  helm: [1, 1, 1, 0.25, 0, 0],
  helm2: [1, 1, 1, 0.25, 0, 0],
  rubber: [0.018, 0.018, 0.019, 0.7, 0, 1],
  black: [0.022, 0.022, 0.024, 0.42, 0, 1],
  soot: [0.01, 0.009, 0.008, 0.95, 0, 1],
  aluminium: [0.5, 0.51, 0.52, 0.36, 0.85, 1],
  steel: [0.38, 0.38, 0.39, 0.3, 0.9, 1],
  rotor_paint: [0.085, 0.086, 0.09, 0.42, 0, 1],
  skid_paint: [0.04, 0.046, 0.043, 0.34, 0, 1],
  foothold: [0.035, 0.035, 0.036, 0.85, 0, 1],
  white: [0.72, 0.72, 0.69, 0.32, 0, 1],
  interior: [0.075, 0.078, 0.08, 0.85, 0, 1],
  ceiling: [0.26, 0.26, 0.25, 0.9, 0, 1],
  seat: [0.04, 0.04, 0.044, 0.85, 0, 1],
  glove: [0.045, 0.05, 0.045, 0.8, 0, 1],
  visor: [0.01, 0.01, 0.012, 0.05, 0, 1],
  skin: [0.33, 0.18, 0.1, 0.6, 0, 1],
  belt_strap: [0.55, 0.11, 0.03, 0.7, 0, 1],
  lens: [0.018, 0.014, 0.045, 0.04, 0, 1],
  mirror: [0.85, 0.86, 0.88, 0.08, 1, 1],
  gray: [0.3, 0.3, 0.3, 0.5, 0, 1],
  yellow: [0.9, 0.5, 0.05, 0.5, 0, 1],
  lamp_red: [0.75, 0.02, 0.015, 0.12, 0, 2],
  lamp_green: [0.02, 0.55, 0.13, 0.12, 0, 3],
  nav_white: [0.85, 0.88, 0.92, 0.1, 0, 4],
  beacon: [0.75, 0.025, 0.018, 0.12, 0, 5],
  lamp_white: [0.85, 0.88, 0.92, 0.1, 0, 6],
};
export let helicopterData = null;
let loading = null;

function decodeHelicopter(q) {
  const s = atob(q.d);
  const u = new Uint8Array(s.length);

  for (let i = 0; i < u.length; i++) {
    u[i] = s.charCodeAt(i);
  }

  const buf = u.buffer;
  const L = {};

  for (const k in q.l) {
    L[k] = q.l[k].map(([bg, bh, ul, nv, nf, at, o]) => {
      const take = (T, n) => {
        const r = new T(buf, o, n);
        o += (r.byteLength + 3) & ~3;
        return r;
      };

      const e = { bg, bh: q.bh[bh], ul, nv, nf, p: take(Int16Array, nv * 3) };

      if (k === 'shadow') {
        e.b = take(Uint8Array, nv);
        e.ix = take(Uint16Array, nf * 3);
        return e;
      }

      e.n = take(Int8Array, nv * 3);
      e.ao = take(Uint8Array, nv);
      e.uv = at ? take(Uint16Array, nv * 2) : null;
      e.ix = take(Uint16Array, nf * 3);

      return e;
    });
  }

  return { L, i: q.i, s: q.s };
}

/** Constant number of lights: one more at night. */
export function createSearchlight() {
  const light = new THREE.SpotLight(0xdfeaff, 0, 0, 0.17, 0.55, 0);
  light.visible = false;
  return light;
}

export function loadHelicopter() {
  return helicopterData
    ? Promise.resolve(true)
    : loading ||
        (loading = Promise.all([
          fetch('assets/models/helicopter.json').then(r => {
            if (!r.ok) {
              throw r.status;
            }

            return r.json();
          }),
          new Promise((ok, no) => {
            const image = new Image();
            image.onload = () => ok(image);
            image.onerror = no;
            image.src = 'assets/images/helicopter.jpg';
          }),
        ])
          .then(([q, im]) => {
            const texture = new THREE.Texture(im);
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.flipY = false;
            texture.anisotropy = 4;
            texture.needsUpdate = true;
            const d = decodeHelicopter(q);
            d.texture = texture;

            for (const k of ['near', 'far', 'glassNear', 'glassFar']) {
              d[k] = buildGeometry(d.L[k], d.s, d.i);
            }

            d.shadow = buildShadowGeometry(d.L.shadow[0], d.s);
            delete d.L;
            helicopterData = d;

            return true;
          })
          .catch(() => false)
          .then(v => {
            loading = null;
            return v;
          }));
}

/**
 * One geometry for all parts. Mirrored and rotated copies are made here; moving parts are rotated by
 * matrices in the shader.
 */
function buildGeometry(L, s, I) {
  const buildStream2 = q => (q.ul === 2 ? 3 : q.ul ? 2 : 1);
  let nv = 0;
  let nf = 0;

  for (const q of L) {
    nv += q.nv * buildStream2(q);
    nf += q.nf * buildStream2(q);
  }

  const P = new Float32Array(nv * 3);
  const N = new Float32Array(nv * 3);
  const T = new Uint16Array(nv * 2);
  const C = new Uint8Array(nv * 4);
  const K = new Uint8Array(nv * 4);
  const X = nv < 65536 ? new Uint16Array(nf * 3) : new Uint32Array(nf * 3);
  let v = 0;
  let f = 0;

  for (const q of L) {
    for (let j = 0; j < buildStream2(q); j++) {
      const b = MATERIAL_TABLE[q.bh] || MATERIAL_TABLE.black;
      const a = (TWO_PI * j) / 3;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const tail = I.tail;
      const noTexture = !q.uv;

      for (let i = 0; i < q.nv; i++) {
        let x = q.p[i * 3] / s;
        let y = q.p[i * 3 + 1] / s;
        let z = q.p[i * 3 + 2] / s;
        let nx = q.n[i * 3] / 127;
        let ny = q.n[i * 3 + 1] / 127;
        let nz = q.n[i * 3 + 2] / 127;

        if (j && q.ul === 1) {
          x = -x;
          nx = -nx;
        } else if (j && q.ul === 2) {
          [x, z] = [z * sin + x * cos, z * cos - x * sin];
          [nx, nz] = [nz * sin + nx * cos, nz * cos - nx * sin];
        } else if (j && q.ul === 3) {
          y = 2 * tail[1] - y;
          z = 2 * tail[2] - z;
          ny = -ny;
          nz = -nz;
        }

        const o = v + i;
        const ao = q.ao[i] / 255;
        P[o * 3] = x;
        P[o * 3 + 1] = y;
        P[o * 3 + 2] = z;
        N[o * 3] = nx;
        N[o * 3 + 1] = ny;
        N[o * 3 + 2] = nz;

        if (q.uv) {
          T[o * 2] = q.uv[i * 2];
          T[o * 2 + 1] = q.uv[i * 2 + 1];
        }

        const g = noTexture ? 0.25 + 0.75 * ao : 1;
        for (let k = 0; k < 3; k++) {
          C[o * 4 + k] = Math.sqrt(b[k] * g) * 255;
        }

        C[o * 4 + 3] = q.ao[i];
        K[o * 4] = q.bg;
        K[o * 4 + 1] = b[3] * 255;
        K[o * 4 + 2] = b[4] * 255;
        K[o * 4 + 3] = b[5];
      }

      const reversed = j && q.ul === 1;
      for (let i = 0; i < q.nf; i++) {
        X[f * 3] = q.ix[i * 3] + v;
        X[f * 3 + 1] = q.ix[i * 3 + (reversed ? 2 : 1)] + v;
        X[f * 3 + 2] = q.ix[i * 3 + (reversed ? 1 : 2)] + v;
        f++;
      }

      v += q.nv;
    }
  }

  const geometry = new THREE.BufferGeometry();
  const B = (A, n, u) => new THREE.BufferAttribute(A, n, u);
  geometry.setAttribute('position', B(P, 3));
  geometry.setAttribute('normal', B(N, 3));
  geometry.setAttribute('uv', B(T, 2, true));
  geometry.setAttribute('aC', B(C, 4, true));
  geometry.setAttribute('aK', B(K, 4));
  geometry.setIndex(B(X, 1));
  geometry.computeBoundingSphere();

  return geometry;
}

function buildShadowGeometry(q, s) {
  const geometry = new THREE.BufferGeometry();
  const K = new Uint8Array(q.nv * 4);

  for (let i = 0; i < q.nv; i++) {
    K[i * 4] = q.b[i];
  }

  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
      Float32Array.from(q.p, v => v / s),
      3
    )
  );
  geometry.setAttribute('aK', new THREE.BufferAttribute(K, 4));
  geometry.setIndex(new THREE.BufferAttribute(q.ix, 1));
  geometry.boundingSphere = new THREE.Sphere(vec3(), 8);

  return geometry;
}

export function createRig(shader) {
  replaceInShader(
    shader,
    'vertexShader',
    '#include <common>',
    '#include <common>\nattribute vec4 aK; uniform mat4 uMaterialTable[9];'
  );
  replaceInShader(
    shader,
    'vertexShader',
    '#include <begin_vertex>',
    /* glsl */ `
      #include <begin_vertex>
      transformed = (uMaterialTable[int(aK.x + 0.5)] * vec4(transformed, 1.0)).xyz;
    `
  );
}

export function addGlint(shader) {
  return replaceInShader(
    shader,
    'fragmentShader',
    '#include <opaque_fragment>',
    /* glsl */ `
      {
        vec3 sp = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        float s = clamp(max(sp.r, max(sp.g, sp.b)), 0.0, 1.0);
        float a = diffuseColor.a;
        float a2 = a + (1.0 - a) * s;
        outgoingLight = (max(outgoingLight - sp, vec3(0.0)) * a + sp) / max(a2, 0.001);
        diffuseColor.a = a2;
      }

      #include <opaque_fragment>
    `
  );
}

const FOG_GLSL = /* glsl */ `
  varying vec3 vFogDir;
  uniform float fogDensity;
  ${GLSL_SKY}
  float kbt() {
    return 1.0 - exp(-pow(fogDensity * length(vFogDir), 1.35));
  }
`;

/**
 * Main rotor disc (slightly coned) and tail rotor in one geometry: aR = (position on the disc, rotor
 * index).
 */
export function createDiscGeometry() {
  const I = helicopterData.i;
  const P = [];
  const A = [];
  const X = [];

  const addRing = (n, r0, r1, m, f, j) => {
    const b = P.length / 3;
    for (let q = 0; q <= m; q++) {
      const r = lerp(r0, r1, q / m);
      for (let i = 0; i <= n; i++) {
        const a = (TWO_PI * i) / n;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        P.push(...f(cos * r * 1.005, sin * r * 1.005, r));
        A.push(cos * r * 1.005, sin * r * 1.005, j);

        if (q && i) {
          const k = b + q * (n + 1) + i;
          X.push(k, k - 1, k - n - 2, k, k - n - 2, k - n - 1);
        }
      }
    }
  };

  addRing(44, 0.62, I.rr, 3, (u, w, r) => [w, I.rotor[1] + 0.26 * Math.pow(r / I.rr, 1.6), u], 0);
  addRing(26, 0.16, I.re, 1, (u, w) => [I.tail[0], I.tail[1] + w, I.tail[2] + u], 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geometry.setAttribute('aR', new THREE.Float32BufferAttribute(A, 3));
  geometry.setIndex(X);
  geometry.computeBoundingSphere();

  return geometry;
}

export function createDiscMaterial(u) {
  return new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aR;
      varying vec3 vR, vW, vFogDir;
      varying mat3 vM;
      uniform vec2 uTl;
      void main() {
        vR = aR;
        vec3 p = position;
        if (aR.z < 0.5) p.y += dot(aR.xy, uTl);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz;
        vM = mat3(modelMatrix);
        vec4 mv = viewMatrix * w;
        vFogDir = mv.xyz * mat3(viewMatrix);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vR, vW;
      varying mat3 vM;
      uniform vec4 uRotor;
      uniform vec3 uSunTransmitted, uSunLocal;
      ${FOG_GLSL}
      void main() {
        float r = length(vR.xy);
        float a = atan(vR.y, vR.x);
        float ek = step(0.5, vR.z);
        float sk = mix(2.0944, 3.14159, ek);
        float ph = mix(uRotor.x, uRotor.z, ek);
        float b = mix(uRotor.y, uRotor.w, ek);
        float ch = mix(mix(0.1, 0.342, smoothstep(0.84, 1.08, r)) * smoothstep(0.6, 0.72, r)
          * (1.0 - smoothstep(4.95, 5.25, r) * 0.55), 0.172 * smoothstep(0.16, 0.3, r), ek);
        float w = ch / max(r, 0.1);
        float x = mod(a - ph + sk * 0.5, sk) - sk * 0.5;
        float al = clamp(min(x + w * 0.5, b * 0.5) - max(x - w * 0.5, -b * 0.5), 0.0, b) / b
          * step(r, mix(5.24, 0.925, ek));
        if (al < 0.004) discard;
        vec3 al0 = vec3(0.05, 0.052, 0.056);
        al0 = mix(al0, vec3(0.7, 0.7, 0.68), step(4.93, r));
        al0 = mix(al0, vec3(0.9, 0.42, 0.03), step(5.05, r));
        vec3 al1 = mix(vec3(0.66, 0.65, 0.62), vec3(0.9, 0.13, 0.01), step(0.6, r) * step(r, 0.71)
          + step(0.82, r));
        vec3 c = mix(al0, al1, ek);
        vec3 v = normalize(cameraPosition - vW);
        vec3 sp = ek < 0.5 ? vM * vec3(sin(a), 0.0, cos(a)) : vM * vec3(0.0, sin(a), cos(a));
        vec3 nr = ek < 0.5 ? vM * vec3(0.0, 1.0, 0.0) : vM * vec3(1.0, 0.0, 0.0);
        nr *= sign(dot(nr, v) + 1e-4);
        vec3 h = normalize(v + uSunDirection);
        float g = pow(clamp(1.0 - dot(h, sp) * dot(h, sp), 0.0, 1.0), 220.0) * smoothstep(0.2, 0.8, dot(h, nr));
        vec3 L = mix(uSunTransmitted * 0.55, uSunTransmitted, 0.5 + 0.5 * nr.y)
          + uSunLocal * max(dot(nr, uSunDirection), 0.0);
        vec3 o = c * L + uSunLocal * g * (ek < 0.5 ? 0.55 : 0.8);
        o = pow(clamp(o, 0.0, 1.0), vec3(1.0 / 2.2));
        vec3 d = normalize(vFogDir);
        d.y = max(d.y, 0.0) * 0.5 + 0.015;
        gl_FragColor = vec4(mix(o, skyBase(normalize(d)) * uFogTint, kbt()), al * 0.96);
      }
    `,
  });
}

/** Navigation lights, beacon and searchlight glare: glowing points in one draw call. */
export function createLightPointMaterial(u) {
  return new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aW;
      attribute float aI;
      uniform vec4 uPoints[7];
      uniform float uH;
      varying vec4 vC;
      varying vec3 vFogDir;
      void main() {
        vec4 q = uPoints[int(aI + 0.5)];
        vec4 mv = viewMatrix * modelMatrix * vec4(q.xyz, 1.0);
        vFogDir = mv.xyz * mat3(viewMatrix);
        mv.xyz *= 1.0 - min(0.35 / max(-mv.z, 0.4), 0.5);
        vC = vec4(aW.rgb, q.w);
        gl_Position = projectionMatrix * mv;
        float s = aW.a * uH / max(-mv.z, 0.3);
        gl_PointSize = clamp(max(s, 5.0) * step(0.004, q.w), 0.0, 380.0);
        vC.a *= min(1.0, s / 5.0 + 0.25);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vC;
      ${FOG_GLSL}
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = length(q);
        if (r > 1.0) discard;
        float in1 = exp(-r * r * 34.0);
        float h = pow(1.0 - r, 3.0) * 0.34;
        float k = kbt();
        float s = max(0.0, 1.0 - abs(q.x * q.y) * 90.0) * pow(1.0 - r, 4.0) * 0.25;
        vec3 c = mix(vC.rgb, vec3(1.0), in1 * 0.85) * (in1 + h * (1.0 + k * 1.3) + s) * vC.a;
        gl_FragColor = vec4(c * (1.0 - k * 0.55), 1.0);
      }
    `,
  });
}

/** Light cone: the view ray is clipped against the cone and scattering is summed along that part. */
export function createBeamMaterial(u, n) {
  return new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    defines: { NS: n },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vW;
      uniform vec3 uA, uAxis, uBeamColor;
      uniform vec4 uCone;
      uniform float uTime, fogDensity, uInsideCone;
      uniform sampler2D uTexture;
      void main() {
        if (gl_FrontFacing == (uInsideCone > 0.5)) discard;
        vec3 o = cameraPosition;
        vec3 d = normalize(vW - o);
        vec3 w = o - uA;
        float K = uCone.x * 1.22;
        float dx = dot(d, uAxis);
        float wx = dot(w, uAxis);
        float c2 = 1.0 / (1.0 + K * K);
        float a = dx * dx - c2;
        float b = dx * wx - dot(d, w) * c2;
        float c = wx * wx - dot(w, w) * c2;
        float D = b * b - a * c;
        if (D < 0.0) discard;
        D = sqrt(D);
        float t0, t1;
        if (a < 0.0) {
          t0 = (b - D) / -a;
          t1 = (b + D) / -a;
        } else if (dx > 0.0) {
          t0 = (-b + D) / a;
          t1 = 400.0;
        } else {
          t0 = 0.0;
          t1 = (-b - D) / a;
        }
        if (dx > 1e-4) {
          t0 = max(t0, (uCone.w - wx) / dx);
          t1 = min(t1, (uCone.y - wx) / dx);
        } else if (dx < -1e-4) {
          t0 = max(t0, (uCone.y - wx) / dx);
          t1 = min(t1, (uCone.w - wx) / dx);
        }
        if (d.y < -1e-3) t1 = min(t1, (uCone.z - o.y) / d.y);
        t0 = max(t0, 0.0);
        if (t1 <= t0) discard;
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float L = (t1 - t0) / float(NS);
        float s = 0.0;
        for (int i = 0; i < NS; i++) {
          vec3 p = o + d * (t0 + (float(i) + j) * L);
          vec3 q = p - uA;
          float h = max(dot(q, uAxis), 0.1);
          float R0 = uCone.x * h;
          float r = length(q - uAxis * h) / R0;
          float n = texture2D(uTexture, p.xz * 0.045 + vec2(p.y * 0.05 - uTime * 0.035, uTime * 0.02)).g * 0.75
            + texture2D(uTexture, p.zy * 0.13 + vec2(uTime * 0.05, 0.0)).g * 0.5;
          s += (1.0 - smoothstep(0.45, 1.2, r)) * (0.35 + n) / (R0 * R0 + 0.06)
            * exp(-fogDensity * (t0 + h) * 0.55);
        }
        vec3 col = uBeamColor * s * L;
        col = col / (1.0 + col * 0.9);
        gl_FragColor = vec4(col + (j - 0.5) / 255.0, 1.0);
      }
    `,
  });
}
