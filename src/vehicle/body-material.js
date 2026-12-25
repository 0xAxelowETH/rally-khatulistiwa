// Car body materials with mud, rain and damage.
import { GLSL_PHOTO } from '../render/glsl.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';
import { applyDentDeform, GLSL_DAMAGE, GLSL_SCRATCHES } from './damage-visuals.js';

const MUD_GLSL = /* glsl */ `
  uniform float uDirt;
  uniform vec3 uDirtColor;
  varying vec3 vOb;
  uniform vec4 uHit[4];
`;

/**
 * variant: '' = built-in car, 'paint' = atlas with per-vertex occlusion, 'solid' = colour, roughness and
 * metalness per vertex. Mud builds up from the bottom of the body.
 */
export function createBodyMaterial(m, key, own, k = 1, fresh = '') {
  return patchMaterial(
    m,
    shader => {
      if (fresh) {
        applyDentDeform(shader);
      }

      const KK = fresh === 'solid' ? '(2.24 * vRm.z)' : (1.12 * k).toFixed(2);
      if (fresh) {
        replaceInShader(
          shader,
          'vertexShader',
          '#include <common>',
          /* glsl */ `
            #include <common>
            attribute float aAo;
            varying float vAo;
            ${fresh === 'solid' ? 'attribute vec4 aRm; varying vec4 vRm;' : ''}
          `
        );
        replaceInShader(
          shader,
          'vertexShader',
          '#include <begin_vertex>',
          `#include <begin_vertex>
vAo = aAo; ${fresh === 'solid' ? 'vRm = aRm;' : ''}`
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <common>',
          `#include <common>
varying float vAo; ${fresh === 'solid' ? 'varying vec4 vRm;' : ''}`
        );
      }

      replaceInShader(shader, 'vertexShader', '#include <common>', '#include <common>\nvarying vec3 vOb;');
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvOb = position;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          ${MUD_GLSL}
          uniform sampler2D uTexture;
          #define HAS_T
          ${GLSL_PHOTO}
          float gD = 0.0;
          float gH = 0.0;
          ${fresh ? 'uniform vec3 uInterior, uGroundBounce;' + GLSL_DAMAGE : ''}
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <color_fragment>',
        /* glsl */ `
          #include <color_fragment>
          ${fresh ? GLSL_SCRATCHES : ''}
          {
            vec2 a = vOb.zy * vec2(0.55, 0.8) + vOb.x * 0.3;
            float n = texture2D(uTexture, a).r * 0.55 + texture2D(uTexture, a * 3.3 + 0.2).g * 0.3
              + texture2D(uTexture, a * 9.0).a * 0.15;
            float h = (vOb.y - 0.25) / 1.15;
            ${
              fresh
                ? /* glsl */ `
          float rd = step(length(vOb.yz), 0.37) * step(abs(vOb.x), 0.17);
          h = mix(h, mix(0.3, -0.06, smoothstep(0.2, 0.3, length(vOb.yz))), rd);
          `
                : ''
            }
            float du = clamp(uDirt * 1.5, 0.0, 1.0) * (0.05 + 0.22 * smoothstep(0.35, 0.75, n) + 0.22
              * smoothstep(0.2, -1.6, vOb.z));
            diffuseColor.rgb = mix(diffuseColor.rgb, uDirtColor * 1.9 + 0.03, du * step(0.01, uDirt));
            ${
              fresh
                ? /* glsl */ `
          if (!gl_FrontFacing || (uInterior.x > 0.5 && vOb.y > uInterior.y && vOb.z < uInterior.z
            && abs(vOb.x) < 0.84)) {
            diffuseColor.rgb = vec3(uInterior.x > 0.5 ? 0.0045 : 0.02);
            rL = 1.0;
            rPl = 1.0;
            rN = vec3(0.0);
          }
          `
                : /* glsl */ `
          float sc = 0.0;
          for (int i = 0; i < 4; i++) if (uHit[i].w > 0.01) {
            float q = smoothstep(0.75, 0.1, length(vOb - uHit[i].xyz) * (0.8 + n * 0.5))
              * min(uHit[i].w * 2.2, 1.0);
            sc = max(sc, q * smoothstep(0.45, 0.62, texture2D(uTexture,
              vec2(vOb.z * 0.9 + vOb.x * 0.7, vOb.y * 7.0)).g));
          }

          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.05), vec3(0.32, 0.32, 0.33), n), sc * 0.85);
          gD = sc * 0.8;
          `
            } gD = max(gD, smoothstep(0.0, 0.16, uDirt * ${KK} - (h * 0.62 + n * 0.55) + 0.12) * step(0.01, uDirt));
            float mm = smoothstep(0.0, 0.16, uDirt * ${KK} - (h * 0.62 + n * 0.55) + 0.12) * step(0.01, uDirt);
            ${
              fresh
                ? /* glsl */ `
          if (rPl > 0.99 && rL > 0.99) {
            mm = 0.0;
            gD = 0.0;
          }
          `
                : ''
            } // mud uses the soil photo with blotchy edges
            ${
              fresh
                ? /* glsl */ `
          vec3 oN = abs(cross(dFdx(vOb), dFdy(vOb)));
          float fp = length(fwidth(vOb));
          vec2 q3 = oN.x > max(oN.y, oN.z) ? vOb.zy : oN.y > oN.z ? vOb.xz : vOb.xy;
          `
                : /* glsl */ `
          const float fp = 0.0;
          vec2 q3 = abs(vOb.x) > 0.62 ? vOb.zy : vec2(vOb.x, vOb.y + vOb.z * 0.5);
          `
            }
            vec3 f3 = rat(pc(q3 * 1.15, 1.0), M1);
            float n3 = max(texture2D(uTexture, q3 * vec2(3.1, 2.3) + 0.4).b,
              texture2D(uTexture, q3 * vec2(6.7, 5.1) + 0.1).b * 0.93);
            float sp = smoothstep(-fp * 4.0, 0.1 + fp * 8.0, uDirt * 0.95 + n3 * 0.46
              + texture2D(uTexture, q3 * 0.55 + 0.2).g * 0.34 - h * 0.72 - 0.6) * step(0.02, uDirt)
                * (1.0 - mm) ${fresh ? '* (rPl > 0.99 && rL > 0.99 ? 0.0 : 1.0)' : ''};
            gH = (mm * (0.5 + 0.5 * n) + sp * 0.45) * 0.013 * (1.0 - smoothstep(0.0025, 0.009, fp));
            gD = max(gD, sp * 0.9);
            vec3 mw = uDirtColor * (0.8 + 0.5 * n) * mix(vec3(1.0), f3, 0.8);
            diffuseColor.rgb = mix(diffuseColor.rgb, mw, max(mm * 0.95, sp * 0.9));
          }
        `
      );

      // The thickness of the mud changes the surface normal; the lower body is darker.
      if (fresh) {
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <normal_fragment_maps>',
          /* glsl */ `
            #include <normal_fragment_maps>
            vec3 rNv = normalMatrix * rN * (1.0 - gD);
            normal = normalize(normal + rNv);
          `
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <clearcoat_normal_fragment_maps>',
          /* glsl */ `
            #include <clearcoat_normal_fragment_maps>
            #ifdef USE_CLEARCOAT
            clearcoatNormal = normalize(clearcoatNormal + rNv * 0.85);
            #endif
          `
        );
      }

      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_maps>',
        /* glsl */ `
          #include <normal_fragment_maps>
          {
            vec3 px = dFdx(vViewPosition);
            vec3 py = dFdy(vViewPosition);
            float hx = dFdx(gH);
            float hy = dFdy(gH);
            vec3 r1 = cross(py, normal);
            vec3 r2 = cross(normal, px);
            float dt = dot(px, r1);
            vec3 gr = sign(dt) * (hx * r1 + hy * r2);
            normal = normalize(abs(dt) * normal + clamp(gr, -0.8 * abs(dt), 0.8 * abs(dt)));
          }
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <lights_fragment_end>',
        fresh
          ? /* glsl */ `
            #include <lights_fragment_end>
            {
              float ao = vAo * (uInterior.x > 0.5 && rPl > 0.99 && rL > 0.99 ? 0.35 : 1.0);
              reflectedLight.indirectDiffuse *= ao;
              vec3 nw = inverseTransformDirection(normal, viewMatrix);
              float bw = max(0.5 - 0.5 * nw.y, 0.0);
              float sm = dot(nw.xz, uSunDirection.xz) / max(length(uSunDirection.xz), 0.3);
              // light bounced off the ground: warm on the sunny side, hidden by the car's own shadow on the shaded
              // side
              reflectedLight.indirectDiffuse += diffuseColor.rgb * RECIPROCAL_PI * uGroundBounce
                * (gCh * bw * mix(ao, 1.0, 0.45) * mix(0.3, 1.0, smoothstep(1.35, 0.12, vOb.y))
                  * smoothstep(-0.35, 0.45, sm + bw * 0.5));
              reflectedLight.indirectSpecular *= mix(ao * ao, 1.0, 0.12);
              reflectedLight.directDiffuse *= mix(1.0, ao, 0.45);
              reflectedLight.directSpecular *= smoothstep(0.04, 0.45, ao);
            #ifdef USE_CLEARCOAT
              clearcoatSpecularIndirect *= smoothstep(0.05, 0.8, ao);
              clearcoatSpecularDirect *= smoothstep(0.04, 0.45, ao);
            #endif
            }
          `
          : /* glsl */ `
            #include <lights_fragment_end>
            {
              float ao = mix(0.42, 1.0, smoothstep(0.12, 0.62, vOb.y));
              reflectedLight.indirectDiffuse *= ao;
              reflectedLight.indirectSpecular *= mix(ao, 1.0, 0.25);
            }
          `
      );

      if (m.isMeshStandardMaterial) {
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
${fresh === 'solid' ? 'roughnessFactor = vRm.x;' : m.map && !fresh ? 'roughnessFactor = mix(0.62, roughnessFactor, smoothstep(0.004, 0.03, dot(diffuseColor.rgb, vec3(0.33))));' : ''} ${fresh ? 'roughnessFactor = mix(mix(roughnessFactor, 0.62, rP), mix(0.4, 0.8, rPl), rL);' : ''}roughnessFactor = mix(roughnessFactor, 0.85, gD);`
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
${fresh === 'solid' ? 'metalnessFactor = vRm.y;' : ''}${fresh ? 'metalnessFactor = mix(metalnessFactor * (1.0 - rP), 0.8 * (1.0 - rPl), rL);' : ''}metalnessFactor *= 1.0 - gD;`
        );

        if (m.isMeshPhysicalMaterial) {
          replaceInShader(
            shader,
            'fragmentShader',
            '#include <lights_physical_fragment>',
            '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1.0 - gD)' +
              (fresh ? '* (1.0 - max(rP, rL))' : '') +
              (m.map && !fresh ? '* smoothstep(0.002, 0.02, dot(diffuseColor.rgb, vec3(0.33)))' : '') +
              ';'
          );
        }
      }
    },
    key,
    own
  );
}

export function applyCrackedGlass(shader) {
  replaceInShader(shader, 'vertexShader', '#include <common>', '#include <common>\nvarying vec3 vOb;');
  replaceInShader(
    shader,
    'vertexShader',
    '#include <begin_vertex>',
    '#include <begin_vertex>\nvOb = position;'
  );
  replaceInShader(
    shader,
    'fragmentShader',
    '#include <common>',
    /* glsl */ `
      #include <common>
      varying vec3 vOb;
      uniform vec4 uHit[4];
      uniform sampler2D uSoilDetail;
      uniform float uDirt;
      uniform vec3 uDirtColor;
    `
  );
  replaceInShader(
    shader,
    'fragmentShader',
    '#include <color_fragment>',
    /* glsl */ `
      #include <color_fragment>
      {
        vec2 a = abs(vOb.x) > 0.5 ? vOb.zy : vec2(vOb.x, vOb.y + vOb.z * 0.6);
        float cr = 0.0;
        for (int i = 0; i < 4; i++) if (uHit[i].w > 0.12) {
          vec3 d = vOb - uHit[i].xyz;
          float l = length(d * vec3(1.0, 0.8, 0.8));
          float an = atan(d.y + 0.001, abs(d.x) + d.z);
          float ring = smoothstep(0.045, 0.0, abs(fract(l * 5.0 + sin(an * 4.0) * 0.18) - 0.5))
            * smoothstep(1.2, 0.2, l);
          float ray = smoothstep(0.1, 0.0, abs(fract(an * 3.2 + sin(l * 9.0) * 0.1) - 0.5))
            * smoothstep(1.25, 0.25, l);
          float net = texture2D(uSoilDetail, a * 0.62).r * smoothstep(1.05, 0.35, l);
          cr = max(cr, (max(ring * 0.7, ray) + net * 0.8) * min(uHit[i].w * 1.5, 1.0));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.78, 0.8), clamp(cr, 0.0, 1.0) * 0.85);
        diffuseColor.a = mix(diffuseColor.a, 0.96, clamp(cr, 0.0, 1.0));
        float dd = uDirt * 0.55 * smoothstep(1.45, 0.95, vOb.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, uDirtColor * 1.8, dd * 0.5);
        diffuseColor.a = mix(diffuseColor.a, 0.92, dd * 0.5);
      }
    `
  );
}
