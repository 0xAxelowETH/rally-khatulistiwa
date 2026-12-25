// Rivers, flood water, ponds and the sea.
import * as THREE from 'three';
import { GLSL_WATER } from './glsl.js';
import { patchMaterial, replaceInShader } from './materials.js';

/** River and sea water. */
export function createWaterMaterial(color, sea) {
  return patchMaterial(
    new THREE.MeshLambertMaterial({
      color,
      transparent: true,
      opacity: sea ? 1 : 0.93,
      forceSinglePass: true,
    }),
    shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          varying vec3 vWp;
          attribute float aD;
          varying float vDp;
        `
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz; vDp = aD;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          varying vec3 vWp;
          varying float vDp;
          uniform sampler2D uNoise;
          vec3 gN;
          float gBh = 0.0;
          uniform float uWind;
          ${sea ? '' : 'uniform vec4 uWakes[14];'}
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <fog_pars_fragment>',
        `#include <fog_pars_fragment>
${GLSL_WATER}`
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_maps>',
        /* glsl */ `
          {
            vec2 p = vWp.xz;
            float t = uTime;
            vec2 a = texture2D(uNoise, p * ${sea ? '0.018' : '0.07'} + vec2(t * 0.012, t * 0.02)).xy - 0.5;
            vec2 b = texture2D(uNoise, p * ${sea ? '0.055' : '0.19'} - vec2(t * 0.03, t * 0.011)).xy - 0.5;
            vec2 w = (a + b * 0.7) * ${sea ? '(0.3 + 0.18 * uWind)' : '0.13'} + rip(p) * 0.12;
            ${
              sea
                ? ''
                : /* glsl */ `
          for (int i = 0; i < 14; i++) {
            vec4 j = uWakes[i];
            float a = t - j.z;
            if (j.w <= 0.0 || a < 0.0 || a > 5.5) continue;
            vec2 d = p - j.xy;
            float l = length(d) + 0.001;
            float r = 0.9 + a * 2.1;
            float e = (l - r) / (0.6 + a * 0.34);
            float g = cos((l - r) * 4.3 / (1.0 + a * 0.3)) * exp(-e * e - a * 0.4) * j.w;
            w += d / l * smoothstep(0.0, 0.8, l) * g * 0.21;
            gBh += j.w * exp(-a * 0.6 - l * l / (0.6 + a * 0.8)) + max(g - 0.18, 0.0) * 0.3;
          }

          w *= min(1.0, 0.3 / (length(w) + 0.001));
          `
            } gN = normalize(vec3(w.x, 1.0, w.y));
            normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);
          }
        `
      );

      if (sea) {
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <map_fragment>',
          /* glsl */ `
            float fo = sin(vDp * 2.6 - uTime * 0.9 + texture2D(uTexture, vWp.xz * 0.02).r * 7.0) * 0.5 + 0.5;
            float sh = smoothstep(2.6, 0.0, vDp);
            float foam = smoothstep(0.62, 0.95, fo * sh
              + texture2D(uTexture, vWp.xz * 0.12 + uTime * 0.01).g * 0.45 * sh);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.36, 0.34), smoothstep(6.0, 0.5, vDp) * 0.8);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.82), foam);
          `
        );
      }
      if (!sea) {
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <opaque_fragment>',
          /* glsl */ `
            {
              vec3 lt = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse)
                / max(diffuseColor.rgb, vec3(0.01));
              float n = texture2D(uTexture, vWp.xz * 0.55 + uTime * 0.02).g * 0.6
                + texture2D(uTexture, vWp.xz * 1.9 - uTime * 0.03).b * 0.6;
              float n2 = texture2D(uTexture, vWp.xz * 0.21 - uTime * 0.012).r;
              gBh = smoothstep(0.34, 1.15, gBh * (0.1 + 1.25 * n) * (0.55 + 0.9 * n2));
              outgoingLight = mix(outgoingLight, lt * mix(diffuseColor.rgb, vec3(0.6, 0.56, 0.48), 0.6), gBh * 0.72);
            }

            #include <opaque_fragment>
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
            vec3 rr = reflect(V, gN);
            float fr = pow(1.0 - max(dot(-V, gN), 0.0), 4.0);
            vec3 mr = ${sea ? 'skyBase(normalize(vec3(rr.x, abs(rr.y) + 0.02, rr.z)))' : 'mirror(rr, vWp, 0.4)'};
            gl_FragColor.rgb = mix(gl_FragColor.rgb, mr, (0.2 + 0.7 * fr) * (1.0 - gBh * 0.75));
            gl_FragColor.rgb += uSun * pow(max(dot(rr, uSunDirection), 0.0), ${sea ? '90.0' : '200.0'}) * ${sea ? '1.3' : '(1.0 - gBh) * 1.0'};
          }

          #include <fog_fragment>
        `
      );
    },
    sea ? 'ocean' : 'river'
  );
}
