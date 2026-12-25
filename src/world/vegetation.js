// Materials and object types of everything that is placed many times along the track.
import * as THREE from 'three';
import { createRandom } from '../core/math.js';
import { renderOptions } from '../core/render-options.js';
import { vec3 } from '../core/vec3.js';
import { FADE_BLENDING, patchMaterial, replaceInShader } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';
import { initCoopBuilding } from './coop-building.js';
import { GeometryBuilder } from './geometry-builder.js';
import { getGroveTexture, initNature, natureAssets, trimCards } from './nature-assets.js';
import { personVariant } from './people.js';
import { createLeafAtlas } from './plant-atlas.js';
import { plantBuilders } from './plants.js';
import { initProps, propAssets } from './prop-assets.js';
import { createPropAtlas } from './prop-atlas.js';
import { buildArrowBoard, buildFlag, buildHouse, propBuilders, vest } from './simple-props.js';

export let objectTypes = null;
export let propMaterial = null;

/** Fire and smoke: camera-facing cards animated by noise. */
function fireMat() {
  return patchMaterial(
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
    shader => {
      BILLBOARD_SIZES(shader);
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        '#include <common>\nvarying vec2 vQ; varying float vSd;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <map_fragment>',
        /* glsl */ `
          vec2 q = vQ;
          float t = uTime * 1.15 + vSd * 9.0;
          float n = texture2D(uTexture, vec2(q.x * 0.22 + vSd, q.y * 0.3 - t * 0.33)).g * 0.62
            + texture2D(uTexture, vec2(q.x * 0.55 - vSd, q.y * 0.62 - t * 0.6)).g * 0.38;
          q.x += (texture2D(uTexture, vec2(vSd, q.y * 0.25 - t * 0.3)).r - 0.5) * 0.8 * q.y;
          float sh = 1.0 - smoothstep(0.0, 0.52 * (1.0 - q.y * 0.75) + 0.06, abs(q.x));
          float f = smoothstep(0.3 + q.y * 0.42, 0.62 + q.y * 0.42, n * 0.75 + sh * 0.62) * sh
            * smoothstep(0.0, 0.1, q.y);
          vec3 c = mix(vec3(0.55, 0.05, 0.0), vec3(0.95, 0.26, 0.02), smoothstep(0.1, 0.6, f));
          c = mix(c, vec3(1.0, 0.62, 0.18), smoothstep(0.62, 1.05, f * (1.2 - q.y * 0.8)));
          diffuseColor = vec4(c, f * 0.8);
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <fog_fragment>',
        'gl_FragColor.rgb *= exp(-pow(fogDensity * length(vFogDir), 1.35) * 0.5);'
      );
    },
    'fire'
  );
}

function smokeMat() {
  return patchMaterial(
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      ...FADE_BLENDING,
    }),
    shader => {
      BILLBOARD_SIZES(shader);
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          varying vec2 vQ;
          varying float vSd;
          uniform float uLuminance;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <map_fragment>',
        /* glsl */ `
          vec2 q = vQ;
          float t = uTime * 0.055 + vSd * 7.0;
          float w = (texture2D(uTexture, vec2(vSd, q.y * 0.1 - t * 0.5)).r - 0.5) * 1.1 * q.y;
          q.x -= w + q.y * 0.18;
          float n = texture2D(uTexture, vec2(q.x * 0.16 + vSd, q.y * 0.2 - t)).r * 0.6
            + texture2D(uTexture, vec2(q.x * 0.42 - vSd, q.y * 0.5 - t * 1.7)).g * 0.4;
          float wd = 0.12 + 0.36 * q.y;
          float a = smoothstep(wd + 0.12, wd * 0.25, abs(q.x)) * smoothstep(0.0, 0.1, q.y)
            * smoothstep(1.0, 0.45, q.y);
          a *= smoothstep(0.3, 0.68, n + 0.12) * smoothstep(0.5, 0.34, abs(vQ.x));
          vec3 c = mix(vec3(0.13, 0.115, 0.105), vec3(0.46, 0.42, 0.39), q.y * 0.7 + n * 0.35)
            * mix(0.25, 1.0, uLuminance);
          c += vec3(0.55, 0.18, 0.03) * smoothstep(0.28, 0.0, q.y) * 0.8;
          diffuseColor = vec4(c, a * 0.62);
        `
      );
    },
    'smoke'
  );
}

function BILLBOARD_SIZES(shader) {
  replaceInShader(
    shader,
    'vertexShader',
    '#include <common>',
    '#include <common>\nvarying vec2 vQ; varying float vSd;'
  );
  replaceInShader(
    shader,
    'vertexShader',
    '#include <project_vertex>',
    /* glsl */ `
      vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      vec2 bs = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
      vec2 tc = normalize(cameraPosition.xz - ip.xz);
      vec3 rt = vec3(tc.y, 0.0, -tc.x);
      vQ = uv;
      vQ.x -= 0.5;
      vSd = fract(ip.x * 0.137 + ip.z * 0.231);
      vec4 mvPosition = viewMatrix * vec4(ip.xyz + rt * position.x * bs.x + vec3(0.0, position.y * bs.y, 0.0),
        1.0);
      gl_Position = projectionMatrix * mvPosition;
    `
  );
}

// Leaf material: sways in the wind. Normals are not flipped, so the canopy looks round.
const SWAY_BY_TYPE = /* glsl */ `
  #ifdef USE_INSTANCING
  vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  #else
  vec4 ip = vec4(0.0);
  #endif
  float ph = ip.x * 0.13 + ip.z * 0.17;
`;

function softenEdges(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    /ALPHA_GAIN/g,
    renderOptions.smoothEdges ? '3.6' : '9.'
  );
  if (!renderOptions.smoothEdges) {
    return;
  }

  replaceInShader(
    shader,
    'fragmentShader',
    '#include <alphatest_fragment>',
    /* glsl */ `
      float aEdge = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);
      if (aEdge < 0.02) discard;
    `
  );
  replaceInShader(
    shader,
    'fragmentShader',
    '#include <opaque_fragment>',
    '#include <opaque_fragment>\ngl_FragColor.a = aEdge;'
  );
}

softenEdges.ready = m => {
  m.alphaToCoverage = !!renderOptions.smoothEdges;
};

export function createAtlasLeafMaterial(map, key, tight) {
  return leafMat(map, key, `vec2(${map.image.width}., ${map.image.height}.)`, String(tight));
}

function leafMat(
  map,
  key,
  uk = 'vec2(2048.0, 1536.0)',
  tight = /* glsl */ `
    (vMapUv.y > 0.6667 && vMapUv.x > 0.25 && vMapUv.x < 0.5 ? 0.17 : vMapUv.y > 0.6667 && vMapUv.x > 0.75
      ? 0.1 : 0.28)
  `
) {
  return patchMaterial(
    new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide }),
    shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        '#include <common>\nattribute float aW; uniform float uTime, uWind;'
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        /* glsl */ `
          #include <begin_vertex>
          ${SWAY_BY_TYPE} transformed.xz += aW * uWind * vec2(sin(uTime * 1.5 + ph) + 0.45 * sin(uTime * 4.3 + ph * 3.0
            + position.x * 2.0 + position.y), cos(uTime * 1.2 + ph * 1.3) * 0.7
              + 0.4 * sin(uTime * 5.1 + position.z * 2.0)) * 0.13;
          transformed.x += aW * uWind * uWind * 0.1;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <map_fragment>',
        /* glsl */ `
          #include <map_fragment>
          {
            vec2 q = vMapUv * ${uk};
            float l = 0.5 * log2(max(dot(dFdx(q), dFdx(q)), dot(dFdy(q), dFdy(q))) + 1e-6);
            diffuseColor.a *= 1.0 + clamp(l, 0.0, ALPHA_GAIN) * ${tight};
          }

          diffuseColor.rgb *= mix(1.22, 1.05, uWet);
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        '#include <common>\nuniform float uWet;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_begin>',
        'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <opaque_fragment>',
        /* glsl */ `
          #ifdef USE_FOG
          outgoingLight += diffuseColor.rgb * uSun * 0.38
            * pow(max(dot(normalize(vFogDir), uSunDirection), 0.0), 2.5);
          #endif
          #include <opaque_fragment>
        `
      );
      softenEdges(shader);
    },
    key,
    null,
    softenEdges.ready
  );
}

export function initVegetation() {
  const fresh = !!natureAssets;
  const leaf = fresh ? null : leafMat(createLeafAtlas(), 'leaf');
  const pm = propAssets ? null : createPropAtlas();
  const prop = propAssets
    ? null
    : patchMaterial(
        new THREE.MeshLambertMaterial({ map: pm, vertexColors: true, side: THREE.DoubleSide }),
        shader => {
          replaceInShader(
            shader,
            'vertexShader',
            '#include <common>',
            '#include <common>\nattribute float aW; uniform float uTime, uWind;'
          );
          replaceInShader(
            shader,
            'vertexShader',
            '#include <begin_vertex>',
            /* glsl */ `
              #include <begin_vertex>
              ${SWAY_BY_TYPE}
              if (aW > 0.9) {
                float k = position.x * 3.0 - uTime * (4.0 + uWind * 2.0) + ph * 5.0 + position.y * 0.8;
                transformed.z += aW * (0.1 + 0.1 * uWind) * sin(k);
              } else if (aW > 0.2) {
                transformed.y += max(0.0, sin(uTime * 6.0 + ph * 40.0)) * 0.13;
              }
            `
          );
        },
        'props'
      );
  const Q = (objectTypes = {});

  const make = (f, s, detailed = 1) => {
    const builder = new GeometryBuilder();
    f(builder, createRandom(s), detailed);
    return builder.build();
  };

  const far = {
    forest: 420,
    roundTree: 380,
    oilPalm: 420,
    coconut: 420,
    pine: 420,
    banana: 260,
    bush: 230,
    fern: 190,
    pandanus: 230,
    tallGrass: 200,
    grass: 130,
    tea: 380,
    rock: 260,
  };

  if (fresh) {
    initNature(Q);
  }

  let s = 3;
  if (!fresh) {
    for (const t in plantBuilders) {
      Q[t] = {
        geometry: make(plantBuilders[t], (s += 7)),
        lo: make(plantBuilders[t], s, 0),
        material: leaf,
        far: far[t],
        cast: !['grass', 'fern', 'tallGrass'].includes(t),
        tint: t === 'rock' ? 0.1 : 0.24,
      };
    }
  }

  if (!fresh) {
    Object.assign(far, {
      gravel: 95,
      stump: 260,
      twig: 150,
      wood: 380,
      fallenLog: 260,
      charred: 380,
      palmFruit: 200,
    });
    for (const t of ['gravel', 'stump', 'twig', 'wood', 'fallenLog', 'charred', 'palmFruit']) {
      Q[t].far = far[t];
      Q[t].cast = !/twig|gravel/.test(t);
    }
  }

  if (!propAssets) {
    for (const t in propBuilders) {
      Q[t] = {
        geometry: make(propBuilders[t], 2),
        material: prop,
        far: 380,
        cast: !/drift/.test(t),
        tint: 0,
      };
    }
  }

  if (!propAssets) {
    Q.person6 = {
      geometry: make(vest, 1),
      lo: make(vest, 1, 0),
      material: prop,
      far: 230,
      cast: true,
      tint: 0,
    };
  }

  const bq = (w, h) => {
    const geometry = new THREE.PlaneGeometry(w, h);
    geometry.translate(0, h / 2 - 0.15, 0);
    return geometry;
  };

  Q.fire = { geometry: bq(2.3, 3.4), material: fireMat(), far: 260, isBillboard: true };
  Q.fireTall = { geometry: bq(4.6, 7.6), material: Q.fire.material, far: 330, isBillboard: true };
  Q.smoke = { geometry: bq(30, 42), material: smokeMat(), far: 420, isBillboard: true };
  initCoopBuilding(Q);

  if (propAssets) {
    initProps(Q);
  } else {
    for (let v = 0; v < 6; v++) {
      Q['house' + v] = {
        geometry: make(buildHouse(v), 1),
        lo: make(buildHouse(v), 1, 0),
        material: prop,
        far: 420,
        cast: true,
        tint: 0,
      };

      Q['person' + v] = {
        geometry: make(personVariant(v), 1),
        lo: make(personVariant(v), 1, 0),
        material: prop,
        far: 230,
        cast: true,
        tint: 0,
      };
    }

    for (let v = 0; v < 5; v++) {
      Q['flag' + v] = { geometry: make(buildFlag(v), 1), material: prop, far: 330, cast: true, tint: 0 };
    }

    for (let v = 0; v < 2; v++) {
      Q['arrow' + v] = {
        geometry: make(buildArrowBoard(v), 1),
        material: prop,
        far: 330,
        cast: true,
        tint: 0,
      };
    }
  }

  propMaterial = prop;
}

function createBillboardMaterial(map, key, k) {
  return patchMaterial(
    new THREE.MeshLambertMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide }),
    shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <project_vertex>',
        /* glsl */ `
          vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float isc = length(instanceMatrix[1].xyz);
          vec2 tc = normalize(cameraPosition.xz - ip.xz);
          vec3 rt = vec3(tc.y, 0.0, -tc.x);
          vec4 mvPosition = viewMatrix * vec4(ip.xyz + rt * transformed.x * isc * (instanceMatrix[0].x > 0.0 ? 1.0
            : -1.0) + vec3(0.0, transformed.y * isc, 0.0), 1.0);
          gl_Position = projectionMatrix * mvPosition;
        `
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <defaultnormal_vertex>',
        'vec3 transformedNormal = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <normal_fragment_begin>',
        'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <map_fragment>',
        `#include <map_fragment>
diffuseColor.rgb *= ${k};`
      );
      softenEdges(shader);
    },
    key,
    null,
    softenEdges.ready
  );
}

function bakeNewForest(name) {
  const [map, [u0, v0, u1, v1]] = getGroveTexture(name);
  const builder = new GeometryBuilder();
  const n = vec3(0, 0.85, 0.5).normalize();
  const W = 24;
  const H = 15;
  builder.quad(
    ...[
      [-1, 0, u0, v0],
      [1, 0, u1, v0],
      [1, 1, u1, v1],
      [-1, 1, u0, v1],
    ].map(([x, y, u, v]) => builder.vertex(vec3((x * W) / 2, y * H - 0.2, 0), n, u, 1 - v, [1, 1, 1]))
  );
  const material = bakeNewForest.m || (bakeNewForest.m = createBillboardMaterial(map, 'grove2', '1.22'));

  objectTypes[name] = {
    geometry: trimCards(builder.build(), map),
    material,
    far: 520,
    cast: false,
    tint: 0.13,
    isBillboard: true,
  };
}

/** Billboards of distant tree clumps, rendered once on the GPU from the real models. */
export function bakeForestBillboards(renderer, name, kinds) {
  if (objectTypes[name]) {
    return;
  }

  const scene = new THREE.Scene();
  const random = createRandom(name.length * 31);
  const W = 24;
  const H = 16;

  if (natureAssets) {
    bakeNewForest(name);
    return;
  }

  scene.add(new THREE.HemisphereLight(0xffffff, 0x6f7a66, Math.PI * 1.02));
  for (let i = 0; i < 17; i++) {
    const t = kinds[i % kinds.length];
    const T = objectTypes[t];
    const mesh = new THREE.Mesh(T.geometry, T.material);
    const x = (i / 16 - 0.5) * (W - 8) + (random() - 0.5) * 2;
    const s = (t === 'bush' ? 2 : 1) * (0.72 + random() * 0.4) * (1 - (0.22 * Math.abs(x)) / (W / 2));
    mesh.position.set(x, 0, -random() * 8);
    mesh.scale.setScalar(s);
    mesh.rotation.y = random() * 6;
    scene.add(mesh);
  }

  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H - 0.2, -0.2, -40, 40);
  const target = new THREE.WebGLRenderTarget(1024, 680, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    type: THREE.UnsignedByteType,
  });
  const color = new THREE.Color();
  renderer.getClearColor(color);
  const oa = renderer.getClearAlpha();
  renderer.setClearColor(0x1c2a12, 0);
  const w0 = uniforms.uWind.value;
  const q0 = uniforms.uWet.value;
  uniforms.uWind.value = 0;
  uniforms.uWet.value = 0;
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, cam);
  renderer.setRenderTarget(null);
  renderer.setClearColor(color, oa);
  uniforms.uWind.value = w0;
  uniforms.uWet.value = q0;
  const builder = new GeometryBuilder();
  const n = vec3(0, 0.85, 0.5).normalize();
  const id = [
    [-1, 0, 0, 0],
    [1, 0, 1, 0],
    [1, 1, 1, 1],
    [-1, 1, 0, 1],
  ].map(([x, y, u, v]) => builder.vertex(vec3((x * W) / 2, y * H - 0.5, 0), n, u, v, [1, 1, 1]));
  builder.quad(...id);
  const material = createBillboardMaterial(target.texture, 'grove', '0.8 / max(diffuseColor.a, 0.35)');

  objectTypes[name] = {
    geometry: builder.build(),
    material,
    far: 520,
    cast: false,
    tint: 0.16,
    isBillboard: true,
  };
}
