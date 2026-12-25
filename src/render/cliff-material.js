// Earth and rock faces beside the road.
import * as THREE from 'three';
import { GROUND_GLSL } from './ground-material.js';
import { patchMaterial, replaceInShader } from './materials.js';
import { uniform } from './uniforms.js';

/** Red-earth bank: vertical mapping, erosion channels and a grassy top. */
export function createCliffMaterial(definition) {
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

  return patchMaterial(
    new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }),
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
          attribute vec4 aS;
          varying vec4 vS;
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
          vS = aS;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          ${GROUND_GLSL}
          varying vec4 vS;
          vec2 cq;
          float cf;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <map_fragment>',
        /* glsl */ `
          // <cliff-colour>
          cq = vec2(vS.x, vS.y);
          float g1 = texture2D(uTexture, vec2(cq.x * 0.085, cq.y * 0.01)).g;
          float g2 = texture2D(uTexture, vec2(cq.x * 0.31, cq.y * 0.028 + 0.3)).g;
          vec4 e1 = texture2D(uDetail, cq * 0.33);
          vec4 e2 = texture2D(uDetail, cq * 0.09 + 0.3);
          float gr = smoothstep(0.62, 0.34, g1 * 0.55 + g2 * 0.45);
          cf = clamp(vS.z + (e2.g - 0.5) * 0.5, 0.0, 1.0);
          cf = smoothstep(0.35, 0.65, cf);
          vec3 cl = mix(uSoil1, uSoil2, clamp(e2.g * 0.7 + e1.g * 0.5 - 0.1 + smoothstep(1.2, 3.2, cq.y) * 0.15,
            0.0, 1.0));
          vec3 fr = rat(mix(pc(cq * 0.26, 3.0), pc(PR * cq * 0.15, 3.0), smoothstep(0.35, 0.65, e2.r + 0.2)), M3);
          cl *= (0.86 + 0.26 * e1.g) * fr;
          cl = mix(cl, cl * vec3(0.5, 0.44, 0.42), gr * 0.85);
          cl = mix(cl, vec3(0.36, 0.32, 0.28) * (0.6 + 0.6 * e1.r),
            smoothstep(0.2, 0.4, e1.r) * smoothstep(0.55, 0.8, e2.r + 0.3) * 0.6);
          cl *= mix(0.62, 1.0, smoothstep(-0.1, 0.7, cq.y));
          cl *= mix(1.0, 0.58, uWet);
          float dg;
          vec3 tp = ground(vWp.xz, 0.25, dg) * mix(1.0, 0.62, uWet);
          diffuseColor.rgb = mix(tp, cl, cf) * vG.y;
          // </cliff-colour>
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_maps>',
        /* glsl */ `
          // <cliff-normal>
          {
            vec2 nt = pq(cq * 0.26, 3.0) * vec2(2.1, -2.1);
            float e = 0.02;
            float gx = (texture2D(uTexture, vec2((cq.x + 0.12) * 0.085, cq.y * 0.01)).g
              - texture2D(uTexture, vec2((cq.x - 0.12) * 0.085, cq.y * 0.01)).g) * 3.2
                + (texture2D(uTexture, vec2((cq.x + 0.05) * 0.31, cq.y * 0.028 + 0.3)).g
                  - texture2D(uTexture, vec2((cq.x - 0.05) * 0.31, cq.y * 0.028 + 0.3)).g) * 2.2;
            vec3 t = normalize((viewMatrix * vec4(vS.w, 0.0, vG.w, 0.0)).xyz);
            normal = normalize(normal - t * (gx * cf - nt.x * 0.5)
              + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz * nt.y * 0.45);
          }

          // </cliff-normal>
        `
      );
    },
    'cliff',
    ex
  );
}
