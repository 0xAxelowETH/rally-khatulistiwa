// Props modelled in Blender: arches, tents, flags, houses, people, trucks, bridges.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { loadImage } from '../core/load-image.js';
import { renderOptions } from '../core/render-options.js';
import { createTexture } from '../core/textures.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';
import { objectTypes } from './vegetation.js';

export let propAssets = null;
export let propsMaterial = null;

/** Fire/smoke flipbook -> RGBA texture, with premultiplied colour. */
async function flipbook(name, alpha, split) {
  const I = await Promise.all([
    loadImage(`assets/images/${name}.jpg`),
    alpha ? loadImage(`assets/images/${name}-alpha.jpg`) : null,
  ]);
  const w = (I[0].naturalWidth / split) | 0;
  const h = (I[0].naturalHeight / split) | 0;
  const [c, g] = createCanvas(w, h);

  const x = im => {
    g.drawImage(im, 0, 0, w, h);
    return g.getImageData(0, 0, w, h).data;
  };

  const D = new Uint8Array(x(I[0]).buffer);
  if (alpha) {
    const A = x(I[1]);
    for (let i = 3; i < D.length; i += 4) {
      D[i] = A[i - 3];
    }
  } else {
    for (let i = 0; i < D.length; i += 4) {
      D[i + 3] = D[i + 1];
      D[i + 1] = D[i + 2] = D[i];
    }
  }

  c.width = c.height = 1;
  const texture = new THREE.DataTexture(D, w, h, THREE.RGBAFormat);

  if (alpha) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }

  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  return texture;
}

export function loadProps(small, onProgress = () => {}) {
  let n = 0;
  const p = v => {
    onProgress(++n / 3);
    return v;
  };

  const k = small ? 2 : 1;
  return Promise.all([
    fetch('assets/models/props.json')
      .then(r => {
        if (!r.ok) {
          throw r.status;
        }

        return r.json();
      })
      .then(p),
    loadImage('assets/images/props.jpg').then(p),
    loadImage('assets/images/people.jpg').then(p),
    Promise.all([flipbook('fire', 1, k), flipbook('smoke', 0, k)]).catch(() => null),
  ])
    .then(([q, a, b, f]) => {
      const s = atob(q.d);
      const u = new Uint8Array(s.length);

      for (let i = 0; i < u.length; i++) {
        u[i] = s.charCodeAt(i);
      }

      propAssets = {
        m: q.m,
        r: q.r,
        buf: u.buffer,
        props: createTexture(a, k, { anisotropy: 4 }),
        person: createTexture(b, k, { anisotropy: 4 }),
        fire: f,
      };

      if (objectTypes) {
        renderOptions.assetsChanged = 1;
      }

      return true;
    })
    .catch(error => {
      console.warn('Could not load the prop assets', error);
      return false;
    });
}

function decodeMesh([nv, nf, o0, sk]) {
  let o = o0;
  const buf = propAssets.buf;

  const L = (track, n) => {
    const r = new track(buf, o, n);
    o += (r.byteLength + 3) & ~3;
    return r;
  };

  const p = L(Int16Array, nv * 3);
  const n = L(Int8Array, nv * 3);
  const t = L(Uint16Array, nv * 2);
  const c = L(Uint8Array, nv * 3);
  const w = L(Uint8Array, nv);
  const f = L(Uint16Array, nf * 3);
  const geometry = new THREE.BufferGeometry();
  const A = (a, k) => new THREE.BufferAttribute(a, k);
  geometry.setAttribute(
    'position',
    A(
      Float32Array.from(p, v => v * sk),
      3
    )
  );
  geometry.setAttribute(
    'normal',
    A(
      Float32Array.from(n, v => v / 127),
      3
    )
  );
  geometry.setAttribute(
    'uv',
    A(
      Float32Array.from(t, v => v / 65535),
      2
    )
  );
  geometry.setAttribute(
    'color',
    A(
      Float32Array.from(c, v => v / 170),
      3
    )
  );
  geometry.setAttribute(
    'aW',
    A(
      Float32Array.from(w, v => v / 255),
      1
    )
  );
  geometry.setIndex(A(f.slice(), 1));
  geometry.computeBoundingSphere();

  return geometry;
}

/** Another variant: same shape, with the image cell shifted. */
function shiftCell(g, [x0, y0, x1, y1], dx, dy) {
  const geometry = new THREE.BufferGeometry();
  const u = g.attributes.uv;
  const a = Float32Array.from(u.array);

  for (let i = 0; i < u.count; i++) {
    const x = a[i * 2] * 2048;
    const y = (1 - a[i * 2 + 1]) * 2048;

    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
      a[i * 2] += dx / 2048;
      a[i * 2 + 1] -= dy / 2048;
    }
  }

  for (const k of ['position', 'normal', 'color', 'aW']) {
    geometry.setAttribute(k, g.attributes[k]);
  }

  geometry.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  geometry.setIndex(g.index);
  geometry.boundingSphere = g.boundingSphere.clone();

  return geometry;
}

// Motion code in aW (0-255): 60 jumping, 100-140 waving, 150-190 clapping, above 229 fluttering cloth.
const MOTION = /* glsl */ `
  #ifdef USE_INSTANCING
  vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  #else
  vec4 ip = vec4(0.0);
  #endif
  float ph = ip.x * 0.13 + ip.z * 0.17;
  float kd = floor(aW * 255.0 + 0.5);
  if (kd > 229.0) {
    vec3 dr = objectNormal * sign(dot(objectNormal, vec3(0.37, 0.05, 0.93)) + 0.0001);
    float a = (kd - 229.0) / 26.0;
    transformed += dr * a * (0.09 + 0.12 * uWind)
      * sin(dot(position, vec3(3.0, 0.9, 2.2)) - uTime * (4.0 + uWind * 2.0) + ph * 5.0);
  } else if (kd > 149.0) {
    float w = (kd - 150.0) / 40.0;
    transformed.x += sign(position.x) * w * 0.1 * (0.5 + 0.5 * sin(uTime * 10.0 + ph * 50.0));
  } else if (kd > 99.0) {
    float w = (kd - 100.0) / 40.0;
    transformed.x += w * 0.17 * sin(uTime * 5.5 + ph * 30.0);
    transformed.y -= w * w * 0.03;
  } else if (kd > 59.0) {
    transformed.y += max(0.0, sin(uTime * 6.0 + ph * 40.0)) * 0.13;
  }
`;

function createPropsMaterial(map, person) {
  return patchMaterial(
    new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide }),
    shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          attribute float aW;
          uniform float uTime, uWind;
          varying vec3 vTn;
          varying float vPh;
        `
      );
      replaceInShader(
        shader,
        'vertexShader',
        '#include <begin_vertex>',
        /* glsl */ `
          #include <begin_vertex>
          ${MOTION}
          vPh = fract(ph * 7.31);
          ${person ? 'transformed.x += sin(uTime * 1.3 + ph * 20.0) * 0.012 * position.y;' : ''}
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          uniform float uWet, uNight;
          varying vec3 vTn;
          varying float vPh;
        `
      );

      // A different shirt colour per person: only the neutral cloth parts are tinted.
      if (person) {
        replaceInShader(
          shader,
          'vertexShader',
          '#include <color_vertex>',
          /* glsl */ `
            #if defined(USE_COLOR)||defined(USE_INSTANCING_COLOR)
            vColor = vec3(1.0);
            #endif
            #ifdef USE_COLOR
            vColor *= color;
            #endif
            #ifdef USE_INSTANCING_COLOR
            vTn = instanceColor.xyz;
            #else
            vTn = vec3(1.0);
            #endif
          `
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <color_fragment>',
          /* glsl */ `
            #include <color_fragment>
            {
              vec3 q = diffuseColor.rgb;
              float a = max(max(q.r, q.g), q.b);
              float b = min(min(q.r, q.g), q.b);
              diffuseColor.rgb *= mix(vec3(1.0), vTn, smoothstep(0.17, 0.08, (a - b) / max(a, 0.002))
                * smoothstep(0.05, 0.14, a)) * mix(1.0, 0.85, uWet);
            }
          `
        );
      } else {
        // Windows glow at night; the clock display is always lit.
        const J = propAssets.r.window;
        const clock = propAssets.r.clock;
        const v4 = a => `vec4(${a.map(v => v.toFixed(5)).join(',')})`;
        replaceInShader(
          shader,
          'vertexShader',
          '#include <color_vertex>',
          '#include <color_vertex>\nvTn = vec3(1.0);'
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, 0.84, uWet);'
        );
        replaceInShader(
          shader,
          'fragmentShader',
          '#include <emissivemap_fragment>',
          /* glsl */ `
            #include <emissivemap_fragment>
            {
              vec4 J = ${v4(J)};
              vec4 K = ${v4(clock)};
              vec2 q = (vMapUv - J.xy) / (J.zw - J.xy);
              vec2 k = (vMapUv - K.xy) / (K.zw - K.xy);
              if (uNight > 0.05 && vPh > 0.35 && q.x > 0.29 && q.x < 0.72 && q.y > 0.1 && q.y < 0.91
                && abs(q.x - 0.5) > 0.018 && abs(q.y - 0.508) > 0.016) totalEmissiveRadiance += vec3(1.0, 0.56, 0.2)
                  * uNight * (0.55 + 0.45 * q.y) * (abs(q.x - 0.5) > 0.16 ? 0.35 : 0.9);
              if (k.x > 0.0 && k.x < 1.0 && k.y > 0.0 && k.y < 0.72) totalEmissiveRadiance += diffuseColor.rgb * 0.8;
            }
          `
        );
      }
    },
    person ? 'orangb' : 'bendab'
  );
}

const DRAW_DISTANCES = {
  house: 420,
  person: 230,
  flag: 330,
  arrow: 330,
  span: 270,
  tent: 380,
  planks: 260,
  clock: 260,
  tyres: 300,
  boat: 380,
  drift: 260,
  truck: 420,
  excavator: 420,
  digger: 420,
};

export function initProps(Q) {
  // For fences and single objects; separate from the instanced ones.
  const a = createPropsMaterial(propAssets.props, 0);
  const b = createPropsMaterial(propAssets.person, 1);
  propsMaterial = createPropsMaterial(propAssets.props, 0);

  for (const t in propAssets.m) {
    const d = propAssets.m[t];
    const j = t.replace(/\d+$/, '');

    Q[t] = {
      geometry: decodeMesh(d.hi),
      lo: d.lo && decodeMesh(d.lo),
      material: j === 'person' ? b : a,
      far: DRAW_DISTANCES[j] || 300,
      cast: !/drift/.test(t),
      tint: 0,
      cloth: j === 'person',
    };
  }

  const pickVariant2 = (n, i, box, dx, dy) => {
    const T = Q[n + 0];
    Q[n + i] = {
      ...T,
      geometry: shiftCell(T.geometry, box, dx, dy),
      lo: T.lo && shiftCell(T.lo, box, dx, dy),
    };
  };

  for (let i = 1; i < 8; i++) {
    pickVariant2('flag', i, [0, 972, 126, 1532], i * 128, 0);
    pickVariant2('span', i, [0, 710, 510, 838], (i % 4) * 512, (i >> 2) * 130);
  }

  pickVariant2('arrow', 1, [1026, 972, 1280, 1226], 256, 0);
  pickVariant2('planks', 1, [1538, 972, 1792, 1226], 256, 0);
  Q.planks = Q.planks0;

  if (propAssets.fire) {
    addFireAndSmoke(Q);
  }
}

/** Camera-facing cards that play an image sequence of `K` columns and `B` rows. */
function createFlipbookMaterial(map, K, B, fill, lock) {
  return patchMaterial(
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
    shader => {
      replaceInShader(
        shader,
        'vertexShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          attribute vec3 aP;
          varying vec2 vQ;
          varying vec3 vSd;
        `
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
          float sd = fract(ip.x * 0.137 + ip.z * 0.231 + aP.x);
          vQ = uv;
          if (fract(sd * 7.3) > 0.5) vQ.x = 1.0 - vQ.x;
          vSd = vec3(sd, aP.y * (0.85 + 0.3 * fract(sd * 3.7)), position.y);
          vec4 mvPosition = viewMatrix * vec4(ip.xyz + rt * position.x * bs.x + vec3(tc.x, 0.0, tc.y) * aP.z
            + vec3(0.0, position.y * bs.y, 0.0), 1.0);
          gl_Position = projectionMatrix * mvPosition;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        /* glsl */ `
          #include <common>
          varying vec2 vQ;
          varying vec3 vSd;
          uniform float uLuminance;
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <fog_pars_fragment>',
        /* glsl */ `
          #include <fog_pars_fragment>
          vec4 bk(float i) {
            i = mod(i, ${K * B}.);
            vec2 c = vec2(mod(i, ${K}.), floor(i / ${K}.));
            return texture2D(map, (c + vec2(clamp(vQ.x, 0.012, 0.988), 1.0 - clamp(vQ.y, 0.008, 0.992)))
              / vec2(${K}., ${B}.));
          }
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <map_fragment>',
        /* glsl */ `
          float f = uTime * vSd.y + vSd.x * ${K * B}. * 3.0;
          vec4 q = mix(bk(floor(f)), bk(floor(f) + 1.0), fract(f));
          ${fill}
        `
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <fog_fragment>',
        /* glsl */ `
          #ifdef USE_FOG
          {
            vec3 z = doFog(vec3(0.0));
            vec3 g = doFog(gl_FragColor.rgb) - z * (1.0 - gl_FragColor.a);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, g, 0.75);
          }
          #endif
        `
      );
    },
    lock
  );
}

function leafCards(L) {
  const geometry = new THREE.BufferGeometry();
  const P = [];
  const N = [];
  const T = [];
  const A = [];
  const I = [];

  L.forEach(([x, y, w, h, ph, speed, z], k) => {
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      P.push(x + (a - 0.5) * w, y + b * h, 0);
      N.push(0, 0, 1);
      T.push(a, b);
      A.push(ph, speed, z);
    }

    const o = k * 4;
    I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });

  const F = (a, n) => new THREE.Float32BufferAttribute(a, n);
  geometry.setAttribute('position', F(P, 3));
  geometry.setAttribute('normal', F(N, 3));
  geometry.setAttribute('uv', F(T, 2));
  geometry.setAttribute('aP', F(A, 3));
  geometry.setIndex(I);
  geometry.computeBoundingSphere();

  return geometry;
}

/**
 * Fire and smoke: Blender gas simulation played back frame by frame with smooth blending. The cards always
 * face the camera.
 */
function addFireAndSmoke(Q) {
  const [a, s] = propAssets.fire;
  const m = createFlipbookMaterial(
    a,
    8,
    6,
    /* glsl */ `
      q *= smoothstep(0.0, 0.09, vQ.y - 0.022 * sin(vQ.x * 17.0 + vSd.x * 40.0) - 0.008)
        * (1.0 - smoothstep(0.76, 0.9, vQ.y));
      diffuseColor = vec4(q.rgb * vec3(1.75, 1.6, 1.5), q.a * 0.95);
    `,
    'fireTall'
  );
  const n = createFlipbookMaterial(
    s,
    6,
    3,
    /* glsl */ `
      float y = vQ.y;
      q *= 1.0 - smoothstep(0.78, 0.92, y);
      vec3 t = mix(vec3(0.07, 0.058, 0.05), vec3(0.34, 0.305, 0.28), clamp(y * 1.15 + 0.05, 0.0, 1.0))
        * mix(0.14, 1.0, uLuminance);
      vec3 c = t * q.r * (0.5 + 0.85 * q.r / max(q.a, 0.01)) + uSun * q.r * q.r * 0.03;
      c += vec3(1.0, 0.27, 0.04) * q.a * smoothstep(0.17, 0.0, y) * 0.42;
      diffuseColor = vec4(c, q.a) * 0.86;
    `,
    'smokeTall'
  );
  Q.fire = {
    ...Q.fire,
    geometry: leafCards([
      [-0.42, 0.42, 2.0, 3.0, 0, 25, 0.12],
      [0.62, 0.42, 1.5, 2.2, 0.41, 28, -0.12],
    ]),
    material: m,
  };
  Q.fireTall = {
    ...Q.fireTall,
    geometry: leafCards([
      [0, 0.38, 4.3, 7.0, 0, 18, 0],
      [-1.7, 0.38, 2.6, 4.0, 0.37, 22, 0.3],
      [1.6, 0.38, 3.0, 4.6, 0.71, 21, 0.25],
    ]),
    material: m,
  };
  Q.smoke = { ...Q.smoke, geometry: leafCards([[4, -0.4, 33, 42, 0, 1.9, 0]]), material: n };
}

const PERSON_ORDER = [0, 0, 1, 1, 2, 2, 3, 4, 4, 5, 8, 8, 9, 10, 11, 11];

const CLOTH_COLORS = [
  [0.6, 0.045, 0.035],
  [0.86, 0.55, 0.05],
  [0.07, 0.2, 0.5],
  [0.09, 0.36, 0.16],
  [1.05, 1.05, 1.03],
  [0.95, 0.3, 0.04],
  [0.045, 0.075, 0.18],
  [0.3, 0.04, 0.07],
  [0.3, 0.56, 0.78],
  [0.055, 0.055, 0.06],
  [0.22, 0.11, 0.42],
  [0.82, 0.34, 0.42],
  [0.05, 0.36, 0.36],
  [0.62, 0.6, 0.54],
  [0.42, 0.24, 0.12],
  [0.98, 0.92, 0.72],
];

export function getPropKind(item, n) {
  return item.t === 'person'
    ? 'person' + (item.m ?? (item.v > 0.985 ? 6 : PERSON_ORDER[(item.v * PERSON_ORDER.length) | 0]))
    : item.t === 'flag'
      ? 'flag' + ((Math.abs(item.x * 7.3 + item.z * 3.1) | 0) % 8)
      : item.t === 'span'
        ? 'span' + (item.v % 8)
        : item.t === 'planks'
          ? 'planks' + (n & 1)
          : null;
}

// Kinds of people whose shirt colour may vary.
const TINTABLE = { 0: 1, 1: 1, 4: 1, 5: 1, 8: 1, 10: 1 };

export function tintCloth(item, col, t) {
  if (!TINTABLE[t.replace(/^\D+/, '')]) {
    return col.setRGB(1, 1, 1);
  }

  const c =
    CLOTH_COLORS[
      (((item.rotation * 37.7 + item.x * 1.3 + item.z * 0.7) % CLOTH_COLORS.length) + CLOTH_COLORS.length) &
        15
    ];
  const k = 0.85 + (Math.abs(item.x * 3.1) % 1) * 0.3;
  return col.setRGB(c[0] * k, c[1] * k, c[2] * k);
}
