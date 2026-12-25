// Terrain and road surface: soil, grass, mud, ruts, puddles, cracks.
import * as THREE from 'three';
import { GLSL_PHOTO, GLSL_WATER } from './glsl.js';
import { patchMaterial, replaceInShader } from './materials.js';
import { uniform } from './uniforms.js';

export const GROUND_GLSL =
  GLSL_PHOTO +
  /* glsl */ `
    uniform vec3 uGrass1, uGrass2, uGrass3, uSoil1, uSoil2, uRoad1, uRoad2, uMud, uWaterColor;
    uniform float uWet, uRainLevel, uRoadHalfWidth;
    uniform sampler2D uNoise, uDetail, uDetailNormal, uSoilDetail, uSoilNormal;
    uniform float uShadowStrength;
    #ifndef HAS_T
    #define HAS_T
    uniform sampler2D uTexture;
    #endif
    varying vec3 vWp;
    varying vec4 vG;
    vec3 ground(vec2 p, float dirt, out float dd) {
      vec4 a = texture2D(uTexture, p * 0.0117);
      vec4 b = texture2D(uTexture, p * 0.071 + 0.3);
      vec4 e = texture2D(uDetail, p * 0.23);
      vec4 e2 = texture2D(uDetail, p * 0.057 + 0.4);
    #ifdef FINE_DETAIL
      float mx = smoothstep(0.38, 0.62, b.r * 0.6 + a.g * 0.4);
      vec3 f0 = rat(mix(pc(p * 0.13, 0.0), pc(PR * p * 0.31, 0.0), mx), M0);
      vec3 f1 = rat(mix(pc(p * 0.37, 1.0), pc(PR * p * 0.23, 1.0), mx), M1);
    #else
      vec2 wb = (vec2(a.g, b.g) - 0.5) * 1.6;
      vec3 f0 = rat(pc(p * 0.17 + wb * 0.17, 0.0), M0);
      vec3 f1 = rat(pc(p * 0.34 + wb * 0.2, 1.0), M1);
    #endif
      vec3 g = mix(uGrass1, uGrass2, smoothstep(0.3, 0.72, a.r * 0.5 + e2.g * 0.5));
      g = mix(g, uGrass3, smoothstep(0.45, 0.85, b.g * 0.6 + e2.g * 0.4) * 0.6);
      g *= mix(vec3(1.0), f0, 0.8) * (0.8 + 0.4 * e.g);
      float lit = smoothstep(0.2, 0.5, e.b) * smoothstep(0.35, 0.7, b.r + 0.15);
      g = mix(g, mix(vec3(0.085, 0.048, 0.022), vec3(0.17, 0.105, 0.05), e.b) * (0.75 + 0.4 * e2.g) * f1,
        lit * 0.75);
      dd = smoothstep(0.4, 0.74, dirt + (b.g - 0.5) * 0.6 + (e.g - 0.5) * 0.45);
      vec3 s = mix(uSoil1, uSoil2, e.g * 0.6 + e2.g * 0.5 - 0.05);
      s *= (0.92 + 0.24 * e.r) * mix(vec3(1.0), f1, 0.85);
      s = mix(s, vec3(0.1, 0.06, 0.03) * f1, lit * 0.4);
      return mix(g, s, dd) * (0.93 + 0.14 * e.a);
    }

    float dapple(vec2 p, float ao, float l) {
      float k = clamp((1.0 / max(ao, 0.2) - 1.0) * 1.7, 0.0, 1.0) * uShadowStrength
        * smoothstep(22.0, 40.0, l);
      if (k < 0.02) return 1.0;
      float n = texture2D(uTexture, p * 0.047).g * 0.55 + texture2D(uTexture, p * 0.131 + 0.3).r * 0.45;
      return mix(1.0, 0.46 + 0.62 * smoothstep(0.43, 0.6, n), k);
    }

    vec3 char(vec3 c, vec2 p, float k) {
      if (k < 0.01) return c;
      float n = texture2D(uDetail, p * 0.13).g;
      float m = texture2D(uTexture, p * 0.05).g;
      vec3 b = mix(vec3(0.012, 0.011, 0.01), vec3(0.12, 0.112, 0.105),
        smoothstep(0.45, 0.8, n) * smoothstep(0.35, 0.7, m));
      return mix(c, b, smoothstep(0.15, 0.6, k + (m - 0.5) * 0.3));
    }
  `;

export function createGroundMaterial(definition, road) {
  const c = definition.col;
  const col = h => uniform(new THREE.Color(h));

  const ex = {
    uGrass1: col(c.g1),
    uGrass2: col(c.g2),
    uGrass3: col(c.g3),
    uSoil1: col(c.d1),
    uSoil2: col(c.d2),
    uRoad1: col(c.road1),
    uRoad2: col(c.road2),
    uMud: col(c.mud),
    uWaterColor: col(c.water),
  };

  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  return patchMaterial(
    material,
    shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          varying vec3 vWp;
          varying vec4 vG;
          attribute vec4 aG;
          ${road ? 'attribute vec4 aS; varying vec4 vS;' : ''}
        `
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        /* glsl */ `
          #include <begin_vertex>
          vWp = (modelMatrix * vec4(position, 1.0)).xyz;
          vG = aG;
          ${road ? 'vS = aS;' : ''}
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          ${GROUND_GLSL}
          ${road ? 'varying vec4 vS;' : ''}
          float gWater = 0.0;
          float gGloss = 0.0;
          vec3 gN = vec3(0.0, 1.0, 0.0);
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <fog_pars_fragment>',
        `#include <fog_pars_fragment>
${GLSL_WATER}`
      );

      if (!road) {
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <map_fragment>',
          /* glsl */ `
            float dd;
            vec3 gc = ground(vWp.xz, vG.x, dd);
            gc = char(gc, vWp.xz, vG.z);
            gc *= mix(1.0, 0.6, uWet * (0.35 + 0.65 * dd));
            diffuseColor.rgb = gc * vG.y * dapple(vWp.xz, vG.y, length(vFogDir));
            gGloss = uWet * dd * 0.35;
          `
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <normal_fragment_maps>',
          /* glsl */ `
            vec2 nt = mix(pq(vWp.xz * 0.13, 0.0), pq(vWp.xz * 0.37, 1.0), dd);
            vec3 n2 = texture2D(uDetailNormal, vWp.xz * 0.057 + 0.4).xyz * 2.0 - 1.0;
            normal = normalize(normal
              + (viewMatrix * vec4(nt.x * 1.25 + n2.x * 0.45, 0.0, -nt.y * 1.25 + n2.y * 0.45, 0.0)).xyz * 0.62);
          `
        );
      } else {
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <map_fragment>',
          /* glsl */ `
            float s = vS.x;
            float d = vS.y;
            float mud = vG.x;
            float brg = step(0.7, vG.z);
            float bn = vG.z < 0.7 ? vG.z * 2.0 : 0.0;
            vec2 p = vWp.xz;
            vec2 side = vS.zw;
            float n1 = texture2D(uTexture, vec2(s * 0.031, d * 0.09)).r;
            float n2 = texture2D(uTexture, vec2(s * 0.11, d * 0.23)).r;
            float wob = (texture2D(uTexture, vec2(s * 0.012, 0.37)).r - 0.5) * 1.5;
            float ad = abs(d - wob);
            float rd = (ad - 0.82) / 0.34;
            float rut = exp(-rd * rd);
            float ed = abs(d) / uRoadHalfWidth;
            float HH = (n1 - 0.5) * 1.15 + (n2 - 0.5) * 0.4 - rut * (0.14 + 0.3 * mud) + 0.3 * ed * ed;
            float dep = vG.y + uRainLevel - HH;
            vec4 c1 = texture2D(uDetail, p * 0.31);
            vec4 c2 = texture2D(uTexture, p * 0.13 + 0.4);
            vec4 c3 = texture2D(uDetail, p * 0.093 + 0.2);
            vec4 c4 = texture2D(uDetail, p * 1.17 + 0.6);
            float inR = smoothstep(1.12, 0.98, ed + (c2.g - 0.5) * 0.16);
            float water = smoothstep(0.0, 0.035, dep + (c1.g - 0.5) * 0.05) * inR * (1.0 - brg);
            float damp2 = smoothstep(-0.42, 0.02, dep) * inR;
            vec4 q1 = texture2D(uSoilDetail, p * 0.4);
            vec4 q2 = texture2D(uSoilDetail, p * 0.21 + 0.37);
            float dry = (1.0 - smoothstep(-0.42, -0.06, dep)) * (1.0 - uWet * 0.92);
            float ck = clamp((mud * 1.25 + smoothstep(0.52, 0.72, c2.r) * 0.75) * dry * (1.0 - rut * 0.55), 0.0, 1.0);
            float gravel = clamp((1.0 - rut * 1.15) * (1.0 - mud * 0.75)
              * smoothstep(0.2, 0.75, c2.r * 0.6 + c3.g * 0.6), 0.0, 1.0);
            float mx = smoothstep(0.4, 0.6, c2.g * 0.55 + c2.r * 0.45);
            vec2 pa = p * 0.34;
            vec2 pb = PR * p * 0.27 + 0.31;
            #ifdef FINE_DETAIL
            vec3 fk = rat(mix(pc(pa, 2.0), pc(pb, 2.0), mx), M2);
            vec3 fs = rat(mix(pc(p * 0.47, 1.0), pc(PR * p * 0.33, 1.0), mx), M1);
            #else
            pa += (vec2(c2.g, c3.g) - 0.5) * 0.22;
            vec2 ps = p * 0.41 + (vec2(c3.g, c2.r) - 0.5) * 0.25;
            vec3 fk = rat(pc(pa, 2.0), M2);
            vec3 fs = rat(pc(ps, 1.0), M1);
            #endif
            float kr = clamp(ck * 1.15 + 0.3 * dry * (1.0 - rut), 0.0, 1.0);
            vec3 rc = mix(uRoad1, uRoad2, clamp(n2 * 0.35 + c3.g * 0.55 + (c1.g - 0.5) * 0.25, 0.0, 1.0));
            rc *= mix(mix(vec3(1.0), fs, 0.72), fk, kr);
            rc *= 0.93 + 0.14 * c4.g * (1.0 - 0.5 * mud);
            rc *= 1.0 - 0.14 * rut * (1.0 - mud);
            rc = mix(rc, mix(rc, vec3(dot(rc, vec3(0.33))), 0.22) * (1.06 + 0.22 * (q1.b - 0.5)), ck * 0.8);
            float ruf = abs(fract(s * 6.6 + (d > wob ? 0.5 : 0.0)) - 0.5) * 2.0;
            float tread = smoothstep(0.62, 0.2, abs(rd)) * (0.5 + 0.5 * smoothstep(0.3, 0.6, ruf)) * mud;
            float mk = clamp(mud * 1.15 * smoothstep(-0.62, -0.08, dep + (c3.g - 0.5) * 0.4)
              + damp2 * 0.55 * max(mud, uWet), 0.0, 1.0);
            vec3 mc = uMud * (0.5 + 0.55 * c1.g + 0.3 * c3.g + 0.55 * q2.g);
            mc *= mix(vec3(1.0), fs, 0.55);
            mc *= 1.0 - 0.24 * rut * mud;
            mc *= 1.0 - 0.3 * tread;
            rc = mix(rc, mc, mk);
            rc *= 1.0 - q1.r * ck * 0.42;
            // exposed stones: grey and cream like the rubble on a dirt road
            float stk = smoothstep(0.52, 0.86, c2.r * 0.45 + c3.g * 0.55 + (ed - 0.6) * 0.4) * (1.0 - mk * 0.7)
              * (1.0 - rut * 0.8);
            float sh1 = smoothstep(0.1, 0.3, c1.r) * stk;
            float sh2 = smoothstep(0.12, 0.34, c4.r) * gravel * 0.8;
            vec3 stc = mix(mix(vec3(0.12, 0.11, 0.1), vec3(0.3, 0.27, 0.235),
              smoothstep(0.3, 0.75, c3.r * 0.5 + c2.g * 0.6)), uRoad2, 0.28);
            rc *= 1.0 - 0.45 * smoothstep(0.0, 0.08, c1.r) * (1.0 - smoothstep(0.08, 0.2, c1.r)) * stk;
            rc = mix(rc, stc * (0.62 + 0.62 * c1.r), sh1);
            rc = mix(rc, mix(stc, uRoad2, 0.5) * (0.6 + 0.6 * c4.r), sh2 * 0.75);
            rc *= mix(1.0, 0.55, clamp(uWet * 0.85 + damp2 * 0.5 * mud, 0.0, 1.0) * (1.0 - mk * 0.45));
            float dg;
            vec3 gr = ground(p, vG.w > 0.0 ? 0.78 : 0.6, dg) * mix(1.0, 0.62, uWet);
            float e = smoothstep(0.82, 1.14, ed + (c2.g - 0.5) * 0.5 + (c3.g - 0.5) * 0.35);
            gr = char(gr, p, bn);
            rc = mix(rc, rc * 0.62 + 0.012, bn * 0.6);
            rc = mix(rc, gr, e);
            if (brg > 0.01) {
              float pl = s * 3.1;
              float f = fract(pl);
              float id = floor(pl);
              vec3 w = mix(vec3(0.2, 0.135, 0.085), vec3(0.36, 0.26, 0.17),
                texture2D(uTexture, vec2(id * 0.171, d * 0.21)).r * 0.6
                  + texture2D(uTexture, vec2(id * 0.37, d * 0.9)).g * 0.4)
                    * rat(pc(vec2(d * 0.42 + id * 0.37, (id * 0.161 + f * 0.128) + 0.012), 4.0), M4);
              w *= 0.55 + 0.45 * smoothstep(0.0, 0.07, f) * smoothstep(1.0, 0.93, f);
              w *= 1.0 - 0.25 * rut;
              w *= mix(1.0, 0.55, uWet);
              rc = mix(rc, w, step(0.5, brg));
            }

            rc = mix(rc, uWaterColor * mix(0.92, 0.62, smoothstep(0.0, 0.5, dep)), water * 0.95);
            diffuseColor.rgb = rc * vG.w * dapple(p, vG.w, length(vFogDir));
            gWater = water;
            gGloss = max(mk * (0.35 + 0.65 * uWet) * 0.55, uWet * 0.3) * (1.0 - e * 0.7) + brg * uWet * 0.4;
            gN = vec3(0.0, 1.0, 0.0);
            float rs = rut * rd * 2.9 * sign(d - wob) * (0.14 + 0.3 * mud) * 0.22 * (1.0 - brg);
            #ifdef FINE_DETAIL
            vec2 k1 = mix(pq(pa, 2.0), pq(pb, 2.0) * PR, mx);
            vec2 k2 = mix(pq(p * 0.47, 1.0), pq(PR * p * 0.33, 1.0) * PR, mx);
            #else
            vec2 k1 = pq(pa, 2.0);
            vec2 k2 = pq(ps, 1.0);
            #endif
            vec2 kk = mix(k2, k1, kr) * vec2(1.7, -1.7);
            vec3 nt = vec3(kk, 0.0);
            vec3 n4 = texture2D(uDetailNormal, p * 0.093 + 0.2).xyz * 2.0 - 1.0;
            vec3 n5 = texture2D(uDetailNormal, p * 1.17 + 0.6).xyz * 2.0 - 1.0;
            vec3 nd = vec3(nt.x, 0.0, nt.y) * mix(0.62, 0.42, mk) + vec3(n4.x, 0.0, n4.y) * mix(0.35, 0.75, mk)
              + vec3(n5.x, 0.0, n5.y) * 0.34 * (1.0 - mk * 0.6)
                + vec3(texture2D(uSoilNormal, p * 0.4).x * 2.0 - 1.0, 0.0, texture2D(uSoilNormal, p * 0.4).y * 2.0
                  - 1.0) * ck * 0.45 + vec3(texture2D(uSoilNormal, p * 0.21 + 0.37).z * 2.0 - 1.0, 0.0,
                    texture2D(uSoilNormal, p * 0.21 + 0.37).w * 2.0 - 1.0) * mk * (1.0 - 0.6 * rut) * 1.05
                      - vec3(side.x, 0.0, side.y) * rs;
            nd *= (1.0 - brg * 0.8);
            vec2 rp = rip(p);
            vec2 wv = (texture2D(uNoise, p * 0.05 + uTime * 0.012).xy - 0.5) * 0.03
              + (texture2D(uNoise, p * 0.13 - uTime * 0.02).xy - 0.5) * 0.018;
            vec3 wd = vec3(rp.x * 0.1 + wv.x, 0.0, rp.y * 0.1 + wv.y);
            nd = mix(nd, wd, water);
          `
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <normal_fragment_maps>',
          /* glsl */ `
            normal = normalize(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, gWater * 0.96)
              + (viewMatrix * vec4(nd, 0.0)).xyz);
            gN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          `
        );
      }

      replaceInShader(
        shader,
        'fragmentShader',
        '#include <fog_fragment>',
        /* glsl */ `
          {
            vec3 V = normalize(vFogDir);
            ${road ? '' : 'gN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);'}
            vec3 rr = reflect(V, gN);
            float nv = max(dot(-V, gN), 0.0);
            float fr = pow(1.0 - nv, 4.0);
            float k = gWater * (0.22 + 0.78 * fr) + (1.0 - gWater) * gGloss * (0.07 + 0.8 * fr);
            if (k > 0.01) {
              vec3 mr = mirror(rr, vWp, gWater > 0.5 ? 0.0 : 2.6);
              gl_FragColor.rgb = mix(gl_FragColor.rgb, mr, clamp(k, 0.0, 1.0));
              float sp = max(dot(rr, uSunDirection), 0.0);
              gl_FragColor.rgb += uSun * (gWater * pow(sp, 220.0) * 1.6 + (1.0 - gWater) * gGloss * pow(sp, 18.0)
                * 0.5);
            }
          }

          #include <fog_fragment>
        `
      );
    },
    road ? 'road' : 'ground',
    ex
  );
}
