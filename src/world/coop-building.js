// The village co-operative building next to the finish of Palm Trail.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { inflate } from '../core/inflate.js';
import { loadImage } from '../core/load-image.js';
import { createRandom, lerp, smoothstep } from '../core/math.js';
import { createTexture } from '../core/textures.js';
import { vec3 } from '../core/vec3.js';
import { settings } from '../game/settings.js';
import { GLSL_WATER } from '../render/glsl.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';

export let coopAssets = null;
const YARD_HEIGHT = 0.07;

export function loadCoopBuilding(small) {
  const k = small ? 2 : 1;
  return Promise.all([
    fetch('assets/models/coop-building.json').then(r => {
      if (!r.ok) {
        throw r.status;
      }

      return r.json();
    }),
    loadImage('assets/images/coop-building.jpg'),
    loadImage('assets/images/coop-building-normal.jpg'),
  ])
    .then(([q, a, b]) => {
      const s = atob(q.d);
      const u = new Uint8Array(s.length);

      for (let i = 0; i < u.length; i++) {
        u[i] = s.charCodeAt(i);
      }

      q.d = null;
      coopAssets = {
        q,
        u: inflate(u, q.n),
        color: createTexture(a, k, { flipY: false }),
        map: createTexture(b, k, { color: false, flipY: false }),
      };

      return true;
    })
    .catch(error => {
      console.warn('Could not load the co-op building', error);
      return false;
    });
}

function decodeMesh() {
  const { q, u } = coopAssets;
  const palette = q.palette;
  const o = {};
  let at = 0;
  const take = n => u.subarray(at, (at += n));

  const takeDeltas = (n, k, isWide, T) => {
    const a = new T(n * k);
    for (let c = 0; c < k; c++) {
      const lo = take(n);
      const hi = isWide ? take(n) : null;

      for (let i = 0, s = 0; i < n; i++) {
        s = (s + lo[i] + (hi ? hi[i] << 8 : 0)) & 65535;
        a[i * k + c] = s;
      }
    }

    return a;
  };

  for (const name of ['hi', 'glassHigh', 'lo', 'glassLow']) {
    const [nv, n1, nf] = q[name];
    const p = takeDeltas(nv, 3, 1, Int16Array);
    const n = takeDeltas(nv, 2, 0, Int8Array);
    const t = takeDeltas(nv, 2, 1, Uint16Array);
    const X = [0, 1, 2, 3].map(() => take(nv));
    const e = take(nv);
    const ip = take(nv);
    const f = takeDeltas(nf * 3, 1, 1, Uint16Array);
    const pos = Float32Array.from(p, v => v * q.sk);
    const nor = new Int8Array(nv * 4);
    const ub = new Uint16Array(nv * 2);
    const L = new Uint8Array(nv * 4);
    const C = new Uint8Array(nv * 4);
    const M = new Uint8Array(nv * 4);
    const road = [];

    for (let i = 0; i < nv; i++) {
      let x = n[i * 2] / 127;
      let y = n[i * 2 + 1] / 127;
      const z = 1 - Math.abs(x) - Math.abs(y);

      if (z < 0) {
        const a = x;
        x = (1 - Math.abs(y)) * (a < 0 ? -1 : 1);
        y = (1 - Math.abs(a)) * (y < 0 ? -1 : 1);
      }

      const l = 127 / Math.hypot(x, y, z);
      nor[i * 4] = Math.round(x * l);
      nor[i * 4 + 1] = Math.round(y * l);
      nor[i * 4 + 2] = Math.round(z * l);
      let g = 0;

      if (i < n1) {
        ub[i * 2] = X[0][i] | (X[1][i] << 8);
        ub[i * 2 + 1] = X[2][i] | (X[3][i] << 8);
        const v = e[i] === 9 ? 1 : e[i] / 200;

        if (e[i] === 9) {
          g = 9;
        }

        L.fill(Math.min(255, Math.round(255 * Math.sqrt(v / 1.3))), i * 4, i * 4 + 3);
      } else {
        ub[i * 2] = q.net[0];
        ub[i * 2 + 1] = q.net[1];

        for (let c = 0; c < 3; c++) {
          L[i * 4 + c] = Math.round(X[c][i] * 0.87706);
        }

        g = X[3][i];
      }

      if (g === 9 || g === 10) {
        road.push(i, g);
        g = 0;
      }

      L[i * 4 + 3] = g;
      for (let c = 0; c < 4; c++) {
        C[i * 4 + c] = palette[ip[i] * 8 + c];
        M[i * 4 + c] = c < 3 ? palette[ip[i] * 8 + 4 + c] : palette[ip[i] * 8 + 7] * 255;
      }
    }

    const geometry = new THREE.BufferGeometry();
    const A = (a, k, nm) => new THREE.BufferAttribute(a, k, !!nm);
    geometry.setAttribute('position', A(pos, 3));
    geometry.setAttribute('normal', A(nor, 4, 1));
    geometry.setAttribute('uv', A(t, 2, 1));
    geometry.setAttribute('aU', A(ub, 2, 1));
    geometry.setAttribute('aL', A(L, 4, 1));
    geometry.setAttribute('aC', A(C, 4, 1));
    geometry.setAttribute('aM', A(M, 4, 1));
    geometry.setIndex(A(f, 1));
    geometry.boundingSphere = new THREE.Sphere(vec3(1.6, 3, 4), 26);
    geometry.userData = {
      road,
      y0: Float32Array.from(
        road.filter((_, i) => i % 2 === 0),
        i => pos[i * 3 + 1]
      ),
    };
    o[name] = geometry;
  }

  return o;
}

const buildingUniforms = {
  uDetailMap: { value: null },
  uSunInBuilding: { value: vec3(0, 1, 0) },
  uLampGlow: { value: 0 },
  uGroundColor: { value: vec3(0.3, 0.22, 0.16) },
};

// Sun shadows are computed from the shape of the roof, canopy and walls, so they stay correct outside the
// range of the shadow map.
const BUILDING_SHADE_GLSL = /* glsl */ `
  float hitBox(vec3 p, vec3 d, vec3 a, vec3 b) {
    vec3 i = 1.0 / (d + vec3(1e-5));
    vec3 u = (a - p) * i;
    vec3 v = (b - p) * i;
    vec3 m = min(u, v);
    vec3 M = max(u, v);
    float n = max(max(m.x, m.y), m.z);
    float f = min(min(M.x, M.y), M.z);
    return smoothstep(0.0, 0.35, f - max(n, 0.0)) * step(0.02, f);
  }

  float hitPlane(float t, vec2 q, vec4 b, float h) {
    vec2 a = smoothstep(b.xy - h, b.xy + h, q) * (1.0 - smoothstep(b.zw - h, b.zw + h, q));
    return t > 0.06 ? a.x * a.y : 0.0;
  }

  float buildingShade(vec3 p, vec3 d) {
    if (d.y < 0.02) return 1.0;
    float g = 0.3969;
    float h;
    float s = 0.0;
    float t1 = (6.2203 - p.z * g - p.y) / max(d.y + d.z * g, 1e-3);
    h = 0.02 + t1 * 0.012;
    s = max(s, hitPlane(t1, p.xz + d.xz * t1, vec4(-9.19, 1.42, 7.19, 6.29), h));
    float t2 = (5.0297 + p.z * g - p.y) / max(d.y - d.z * g, 1e-3);
    s = max(s, hitPlane(t2, p.xz + d.xz * t2, vec4(-9.19, -3.29, 7.19, 1.58), h));
    float t3 = (3.22 - p.y) / d.y;
    s = max(s, hitPlane(t3, p.xz + d.xz * t3, vec4(-7.72, 5.55, 1.98, 6.46), 0.02 + t3 * 0.012));
    s = max(s, hitBox(p, d, vec3(-8.42, -1.0, -2.42), vec3(3.2, 3.7, 5.42)));
    s = max(s, hitBox(p, d, vec3(6.2, -1.0, -2.35), vec3(6.44, 3.9, 5.38)));
    return 1.0 - s;
  }
`;
const SURROUNDINGS_GLSL = /* glsl */ `
  vec3 surroundings(vec3 r, float b) {
    vec3 c = skyBase(normalize(vec3(r.x, max(r.y, 0.0), r.z)));
    float tl = 0.1 + 0.24 * texture2D(uTexture, vec2(atan(r.x, r.z) * 0.9549, 0.13)).r;
    c = mix(uTree * 1.15, c, smoothstep(tl - 0.05 - b, tl + 0.05 + b, r.y));
    return mix(uGroundColor * (0.35 + 0.65 * uLuminance), c, smoothstep(-0.05 - b, 0.02 + b, r.y));
  }
`;
const VERTEX_HEAD = /* glsl */ `
  #include <common>
  attribute vec2 aU;
  attribute vec4 aL, aC, aM;
  uniform float uTime, uWind;
  varying vec2 vU;
  varying vec3 vL, vWp, vLp;
  varying vec4 vC, vM;
`;
const VERTEX_BODY = /* glsl */ `
  #include <begin_vertex>
  vU = aU;
  vL = aL.rgb * aL.rgb * 1.3;
  vC = vec4(aC.rgb * aC.rgb * 1.45, aC.a);
  vM = aM;
  {
    float kd = floor(aL.w * 255.0 + 0.5);
    if (kd > 229.0) {
      float a = (kd - 229.0) / 26.0;
      vec3 dr = objectNormal * sign(dot(objectNormal, vec3(0.31, 0.05, 0.95)) + 0.0001);
      transformed += dr * a * (0.035 + 0.075 * uWind)
        * sin(dot(position, vec3(3.1, 1.3, 2.2)) - uTime * (3.6 + uWind * 2.4));
    }
  }

  vLp = transformed;
  vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

function createMaterial(S) {
  buildingUniforms.uDetailMap.value = S.map;
  const material = new THREE.MeshLambertMaterial({ map: S.color });

  patchMaterial(
    material,
    shader => {
      replaceInShader(shader, 'vertexShader', '#include <common>', VERTEX_HEAD);
      replaceInShader(shader, 'vertexShader', '#include <begin_vertex>', VERTEX_BODY);
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          uniform sampler2D uDetailMap;
          uniform float uWet, uNight, uLampGlow, uLuminance;
          uniform vec3 uSunInBuilding, uGroundColor;
          varying vec2 vU;
          varying vec3 vL, vWp, vLp;
          varying vec4 vC, vM;
          vec3 gLi, gSl, gAl;
          float gRo, gBs, gMet;
          ${BUILDING_SHADE_GLSL}
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <fog_pars_fragment>',
        `#include <fog_pars_fragment>
${GLSL_WATER.replace('vec2 rip(', 'vec2 yardRipple(')} ${SURROUNDINGS_GLSL}`
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <map_fragment>',
        /* glsl */ `
          vec3 t2 = texture2D(uDetailMap, vMapUv).rgb;
          gLi = texture2D(uDetailMap, vU).rgb;
          gLi *= gLi * vL * vec3(1.3, 1.0, 1.0);
          vec3 al = texture2D(map, vMapUv).rgb * texture2D(map, vU).rgb * 1.38889 * vC.rgb;
          gMet = vM.y;
          float rise = clamp((vec4(normalize(vNormal), 0.0) * viewMatrix).y, 0.0, 1.0);
          float opening = smoothstep(0.16, 0.46, gLi.r);
          gBs = uWet * opening * mix(0.75, 1.0, rise);
          gRo = clamp(vM.x + (t2.b - 0.5) * step(vM.w, 0.5), 0.03, 1.0);
          float pooling = gBs * rise * smoothstep(0.5, 0.66, texture2D(uTexture, vWp.xz * 0.071 + 0.2).r * 0.62
            + texture2D(uTexture, vWp.xz * 0.31).g * 0.38) * step(vLp.y, 0.2) * step(gLi.r, 1.19);
          al *= mix(1.0, 0.55, gBs * smoothstep(0.35, 0.85, gRo));
          al = mix(al, al * vec3(0.62, 0.54, 0.48), pooling * 0.8);
          gRo = mix(gRo, 0.16, gBs * 0.72);
          gRo = mix(gRo, 0.03, pooling);
          diffuseColor.rgb = al;
          gAl = al;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_maps>',
        /* glsl */ `
          if (vM.z > 0.01) {
            vec2 nt = (t2.xy * 2.0 - 1.0) * vM.z * (1.0 - pooling);
            vec3 e0 = dFdx(-vViewPosition);
            vec3 e1 = dFdy(-vViewPosition);
            vec2 s0 = dFdx(vMapUv);
            vec2 s1 = dFdy(vMapUv);
            vec3 a1 = cross(e1, normal);
            vec3 a0 = cross(normal, e0);
            vec3 tx = a1 * s0.x + a0 * s1.x;
            vec3 ty = a1 * s0.y + a0 * s1.y;
            float dt = max(dot(tx, tx), dot(ty, ty));
            if (dt > 0.0) normal = normalize((tx * nt.x - ty * nt.y) * inversesqrt(dt)
              + normal * sqrt(max(1.0 - dot(nt, nt), 0.04)));
          }
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin
          .replace(
            'getDirectionalLightInfo( directionalLight, directLight );',
            'getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=buildingShade(vLp,uSunInBuilding);'
          )
          .replace(
            /RE_Direct\( directLight,([^;]*)\);(?=\s*}\s*#pragma unroll_loop_end\s*#endif\s*#if \( NUM_RECT)/,
            'gSl=directLight.color; RE_Direct( directLight,$1);'
          ) +
          /* glsl */ `
            #if NUM_HEMI_LIGHTS > 0
            {
              float ny = (vec4(normal, 0.0) * viewMatrix).y;
              float n0 = (vec4(normalize(vNormal), 0.0) * viewMatrix).y;
              irradiance = hemisphereLights[0].skyColor * gLi.r * (1.25 + ny) / (1.25 + n0)
                + hemisphereLights[0].groundColor * gLi.g;
            }
            #endif
          `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <emissivemap_fragment>',
        /* glsl */ `
          vec3 lk = vec3(1.0, 0.7, 0.4);
          float jd = vM.w * t2.b;
          float lb = gLi.b * 4.4;
          lb = lb / (1.0 + 1.55 * lb);
          totalEmissiveRadiance += gAl * lb * lk * uLampGlow;
          if (vC.a > 0.02) totalEmissiveRadiance += vM.w > 0.5
            ? vec3(1.0, 0.6, 0.26) * jd * vC.a * uLampGlow * 0.85
              * (0.55 + 0.45 * texture2D(uTexture, vLp.xy * 0.13).g) : gAl * vC.a * lk * (uLampGlow * 1.9 + 0.1);
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <fog_fragment>',
        /* glsl */ `
          {
            vec3 V0 = normalize(vFogDir);
            vec3 N0 = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
            vec3 r0 = reflect(V0, N0);
            float nv = max(dot(-V0, N0), 0.0);
            float gl = 1.0 - gRo;
            float fr = pow(1.0 - nv, 5.0);
            float k = mix(0.04 + 0.96 * fr * gl, 0.75, gMet) * gl * gl * smoothstep(0.0, 0.32, gLi.r + gLi.g * 0.3);
            if (k > 0.004) {
              vec3 mr = N0.y > 0.75 && gBs > 0.05 ? mirror(r0, vWp, gRo * 4.0) : surroundings(r0, gRo * 0.5);
              gl_FragColor.rgb = mix(gl_FragColor.rgb, mr * mix(vec3(1.0), sqrt(gAl), gMet), clamp(k, 0.0, 1.0));
              gl_FragColor.rgb += uSun * pow(max(dot(r0, uSunDirection), 0.0), mix(8.0, 420.0, gl * gl)) * gl * gl
                * (0.25 + gMet) * min(1.0, dot(gSl, vec3(0.12)));
            }
          }

          #include <fog_fragment>
        `
      );
    },
    'buildings',
    buildingUniforms
  );

  // Shop windows: reflections from the 360° capture while the interior stays visible.
  const kc = patchMaterial(
    new THREE.MeshStandardMaterial({
      color: '#0a1012',
      roughness: 0.04,
      metalness: 0,
      envMapIntensity: 1.25,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    }),
    shader => {
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <opaque_fragment>',
        /* glsl */ `
          {
            vec3 sp = reflectedLight.directSpecular * 0.4 + reflectedLight.indirectSpecular;
            float s = clamp(max(sp.r, max(sp.g, sp.b)), 0.0, 1.0);
            float a = diffuseColor.a;
            float a2 = a + (1.0 - a) * s;
            outgoingLight = (max(outgoingLight - reflectedLight.directSpecular - reflectedLight.indirectSpecular,
              vec3(0.0)) * a + sp) / max(a2, 0.001);
            diffuseColor.a = a2;
          }

          #include <opaque_fragment>
        `
      );
    },
    'gedungk'
  );
  return [material, kc];
}

export function initCoopBuilding() {
  if (!coopAssets || coopAssets.g) {
    return;
  }

  try {
    coopAssets.g = decodeMesh();
    coopAssets.u = null;
    [coopAssets.m, coopAssets.kc] = createMaterial(coopAssets);
    const [c, x] = createCanvas(64, 64);
    const gradient = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    [
      [0, 1],
      [0.12, 0.62],
      [0.35, 0.2],
      [0.65, 0.05],
      [1, 0],
    ].forEach(([a, b]) => gradient.addColorStop(a, `rgba(255,205,140,${b})`));
    x.fillStyle = gradient;
    x.fillRect(0, 0, 64, 64);
    coopAssets.pt = new THREE.CanvasTexture(c);
  } catch (error) {
    console.warn('Corrupt building mesh', error);
    coopAssets = null;
  }
}

function toWorld(track, g, x, z) {
  const cos = Math.cos(g.rotation);
  const sin = Math.sin(g.rotation);
  return { x: g.x + x * cos + z * sin, z: g.z - x * sin + z * cos };
}

export function placeCoopBuildings(world) {
  const track = world.track;
  if (!coopAssets || !coopAssets.g) {
    return;
  }

  for (const site of track.sites) {
    if (site.t === 'coop') {
      // Concrete driveway from the yard to the edge of the road; its sides reach down to the ground.
      const y = site.y + YARD_HEIGHT;
      for (const k of ['hi', 'lo']) {
        const q = coopAssets.g[k];
        const positions = q.attributes.position;
        const { road: J } = q.userData;

        for (let i = 0; i < J.length; i += 2) {
          const v = J[i];
          const x = positions.getX(v);
          const z = positions.getZ(v);
          const p = toWorld(track, site, x, z);
          const nearest = track.near(p.x, p.z, 24);
          const r = nearest ? track.project(p.x, p.z, nearest.i) : null;
          const ry = r ? track.roadHeight(r.d, r.h, r.bank) : site.y;
          const f = smoothstep(13.4, 16.9, z);
          const at = lerp(y, ry + lerp(0.035, -0.06, smoothstep(17.1, 17.95, z)), f);
          positions.setY(v, (J[i + 1] === 10 ? Math.min(at, track.grid(p.x, p.z)) - 0.12 : at) - y);
        }

        positions.needsUpdate = true;
      }

      const build = (hi, lo, m, far, ord) => {
        const e = new THREE.Mesh(hi, m);
        e.position.set(site.x, y, site.z);
        e.rotation.y = site.rotation;
        e.renderOrder = ord;
        world.group.add(e);
        e.updateMatrixWorld();
        world.near.push({
          m: e,
          hi,
          lo,
          x: site.x,
          z: site.z,
          extraDistance: far - world.quality.detailDistance,
        });

        return e;
      };

      const ld = world.quality.shadow ? (world.quality.detailDistance > 40 ? 118 : 80) : 58;
      const a = build(coopAssets.g.hi, coopAssets.g.lo, coopAssets.m, ld, 0);
      build(coopAssets.g.glassHigh, coopAssets.g.glassLow, coopAssets.kc, ld, 2);
      a.castShadow = a.receiveShadow = true;

      a.onBeforeRender = () => {
        const d = uniforms.uSunDirection.value;
        const cos = Math.cos(site.rotation);
        const sin = Math.sin(site.rotation);
        buildingUniforms.uSunInBuilding.value.set(d.x * cos - d.z * sin, d.y, d.x * sin + d.z * cos);
        const n = uniforms.uNight.value;
        buildingUniforms.uLampGlow.value = Math.max(
          0.17,
          n,
          settings.timeOfDay === 'dusk' && !n ? 0.42 : 0,
          0.28 * smoothstep(0.8, 1, uniforms.uCloud.value)
        );
      };

      // Lamp glow: one draw call for all lamps.
      const lamps = coopAssets.q.lamps;
      const P = [];
      const C = [];
      const I = [];

      lamps.forEach(([x, h, z, s], i) => {
        for (const [a, b] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          P.push(x, h, z);
          C.push(a * s, b * s, i);
        }

        const o = i * 4;
        I.push(o, o + 1, o + 2, o, o + 2, o + 3);
      });

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geometry.setAttribute('aP', new THREE.Float32BufferAttribute(C, 3));
      geometry.setIndex(I);
      geometry.boundingSphere = new THREE.Sphere(vec3(0, 3, 6), 20);
      world.disposables.push(geometry);
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        toneMapped: false,
        uniforms: { t: { value: coopAssets.pt }, uLampGlow: buildingUniforms.uLampGlow },
        vertexShader: /* glsl */ `
          attribute vec3 aP;
          varying vec2 vQ;
          varying float vD;
          void main() {
            vQ = aP.xy;
            vec4 p = modelViewMatrix * vec4(position, 1.0);
            float s = 0.9 + 0.006 * length(p.xyz);
            vD = length(p.xyz);
            p.xy += aP.xy * s;
            p.z += 0.25;
            gl_Position = projectionMatrix * p;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D t;
          uniform float uLampGlow;
          varying vec2 vQ;
          varying float vD;
          void main() {
            float r = length(vQ);
            vec4 c = texture2D(t, normalize(vQ + 1e-5) * min(r, 1.0) * 0.5 + 0.5);
            gl_FragColor = vec4(c.rgb, c.a * 0.55 * smoothstep(0.05, 1.0, uLampGlow) * exp(-vD * 0.004));
          }
        `,
      });
      world.disposables.push(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(a.position);
      mesh.rotation.y = site.rotation;
      mesh.renderOrder = 4;

      mesh.onBeforeRender = () => {};

      world.group.add(mesh);
      mesh.updateMatrixWorld();
    }
  }
}

/** Runs as part of the world build, right after the start and finish arches. */
export function decorateCoopBuildings(track, items) {
  for (const site of track.sites) {
    if (site.t === 'coop') {
      // The sign has to be readable from the road: flags in front of it are removed.
      const i0 = items.findIndex(i => i.t === 'coop');
      if (i0 >= 0) {
        items.splice(i0, 1);
      }

      for (let i = items.length; i--;) {
        if (items[i].t === 'flag') {
          const it = items[i];
          const dx = it.x - site.x;
          const dz = it.z - site.z;
          const cos = Math.cos(site.rotation);
          const sin = Math.sin(site.rotation);
          const x = dx * cos - dz * sin;
          const z = dx * sin + dz * cos;

          if (x > 8 && x < 40 && z > 9 && z < 17) {
            items.splice(i, 1);
          }
        }
      }

      const placeAt = (t, x, z, rotation, o = {}) => {
        const p = toWorld(track, site, x, z);
        items.push({
          t,
          x: p.x,
          y: o.h != null ? site.y + YARD_HEIGHT + o.h : track.grid(p.x, p.z),
          z: p.z,
          scale: o.scale || 1,
          rotation: site.rotation + rotation,
          v: o.v || 0,
          ...(o.m != null ? { m: o.m } : {}),
        });
        return p;
      };

      if (!coopAssets) {
        for (const x of [-11, 0, 11]) {
          placeAt('house', x, 0, 0, { v: ((x + 11) / 11) | 0 });
        }

        continue;
      }

      const addCollider = (x, z, r, j = 'fence') => {
        const p = toWorld(track, site, x, z);
        track.addCollider(p.x, p.z, r, j);
      };

      // Walls, fence, gate, posts and large objects in the yard.
      for (let x = -7.9; x < 6.2; x += 1.3) {
        if (x < 3.4) {
          addCollider(x, 4.7, 0.85, 'buildings');
        }

        addCollider(x, -1.8, 0.85, 'buildings');
      }

      for (let z = -1.6; z < 5; z += 1.3) {
        addCollider(-7.8, z, 0.85, 'buildings');
        addCollider(6.3, z, 0.5, 'buildings');
        addCollider(3.1, z, 0.5, 'buildings');
      }

      for (const s of [-1, 1]) {
        for (let z = 5.2; z < 13.4; z += 1.05) {
          addCollider(s * 13.1, z, 0.42);
        }
      }

      for (const x of [-12.28, -5.32]) {
        addCollider(x, 13.22, 0.45, 'arch');
      }

      addCollider(-2.1, 12.2, 0.75, 'post');
      addCollider(-16.4, 13.9, 0.3, 'post');
      addCollider(-3.9, 14.6, 0.3, 'post');
      addCollider(10.2, 12.31, 0.65, 'post');
      addCollider(14.2, 6.09, 0.65, 'post');
      addCollider(7.76, 5.81, 0.4, 'planks');
      addCollider(11.7, 4.38, 0.4, 'planks');

      for (const [x, z] of [
        [-3.3, 8.1],
        [-2.25, 8.2],
        [-10.9, 9.6],
      ]) {
        addCollider(x, z, 0.55, 'motor');
      }

      addCollider(0.6, 9.9, 0.9, 'cart');
      addCollider(-10.1, 5.4, 0.6, 'tong');

      // [kind of person, x, z, facing, floor height]; z points towards the road. Cashier, customers on
      // the steps, villagers watching from the yard.
      for (const [m, x, z, r, h] of [
        [3, 2.62, 2.75, -1.35, 0.39],
        [11, -5.35, 5.72, 0.25, 0.46],
        [10, 0.72, 5.75, -0.2, 0.46],
        [0, -4.4, 12.3, 0.1],
        [8, -3.35, 12.5, 0.2],
        [2, -0.6, 12.4, -0.15],
        [4, 0.35, 12.55, 0.15],
        [5, 7.7, 12.4, -0.25],
        [8, 8.8, 12.7, 0.1],
        [1, 11.6, 12.7, 0.3],
        [6, -2.75, 14.2, 0.3],
      ]) {
        const o = { m, scale: 0.94 + Math.abs(Math.sin(x * 7.3)) * 0.12, v: 0.5 };
        if (h != null) {
          o.h = h + 0.06;
        } else if (z < 13.4) {
          o.h = 0.06;
        }

        placeAt('person', x, z, r, o);
      }

      // Potted plants and garden.
      for (const [x, z, h, s, t] of [
        [-8.19, 6.19, 0.4, 0.46, 'pandanus'],
        [-4, 5.8, 0.72, 0.34, 'taro'],
        [-0.875, 5.8, 0.72, 0.32, 'pandanus'],
        [-5, 13, 0.455, 0.58, 'pandanus'],
        [1, 13, 0.455, 0.6, 'taro'],
        [-12.2, 8.2, 0.455, 0.6, 'pandanus'],
        [12.2, 11.6, 0.455, 0.6, 'pandanus'],
      ]) {
        placeAt(t, x, z, x * 2.3, { h: h + 0.06, scale: s });
      }

      const random = createRandom(41);
      const jitter = (a, b) => a + (b - a) * random();

      for (const [t, x, z, s, c] of [
        ['coconut', -17.6, -3.2, 1.05, 0.32],
        ['coconut', 11.6, -6.6, 1.1, 0.32],
        ['coconut', -7.2, -8.4, 0.95, 0.32],
        ['coconut', 18.6, -4.4, 0.92, 0.32],
        ['coconut', 19.6, -9.6, 1, 0.32],
        ['roundTree', -17.8, 5.2, 1.0, 0.42],
        ['roundTree', 2.4, -9.4, 1.15, 0.42],
        ['roundTree', 17.2, 0.6, 0.95, 0.42],
        ['roundTree', -13.6, -8.6, 1.1, 0.42],
        ['roundTree', 21.6, -9.4, 1.15, 0.42],
        ['roundTree', -21.6, 0.2, 1.05, 0.42],
        ['banana', -13.6, -3.8, 1.05],
        ['banana', -14.4, -5.0, 0.85],
        ['banana', 13.4, -3.8, 1.1],
        ['banana', 14.4, -2.8, 0.9],
        ['banana', -2.9, -6.6, 1.0],
        ['banana', -4.0, -7.4, 0.85],
        ['bush', 9.0, -1.4, 0.7],
        ['bush', 9.2, -3.8, 0.8],
        ['bush', -10.6, 0.2, 0.75],
        ['bush', -10.4, -2.4, 0.8],
        ['bush', 15.2, 5.4, 0.8],
        ['bush', -15.4, 8.6, 0.75],
      ]) {
        placeAt(t, x, z, jitter(0, 6.28), { scale: s });
        if (c) {
          addCollider(x, z, c, 'tree');
        }
      }

      // Grass outside the kerb and around the walls.
      for (let i = 0; i < 210; i++) {
        const q = random();
        const s = random() < 0.5 ? 1 : -1;
        const [x, z] =
          q < 0.42
            ? [s * (13.4 + 5 * random() * random()), jitter(-5, 13.6)]
            : q < 0.7
              ? [jitter(-13, 13), -jitter(2.9, 6.6)]
              : [jitter(-16, 16), jitter(13.68, 14.7)];

        if (z > 13.6 && (Math.abs(x + 8.8) < 4 || Math.abs(x - 4.73) < 4)) {
          continue;
        }

        placeAt(random() < 0.72 ? 'grass' : random() < 0.6 ? 'tallGrass' : 'fern', x, z, jitter(0, 6.28), {
          scale: z > 13.6 ? jitter(0.35, 0.75) : jitter(0.5, 1.05),
        });
      }
    }
  }
}
