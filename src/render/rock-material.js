// Tiling rock faces and gravel from Blender, used on rock walls, steep slopes and quarry floors.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { loadImage } from '../core/load-image.js';
import { lerp } from '../core/math.js';
import { noise2D } from '../core/noise.js';
import { createCliffMaterial } from './cliff-material.js';
import { createGroundMaterial } from './ground-material.js';
import { replaceInShader } from './materials.js';
import { uniform } from './uniforms.js';

/** Builds on a finished material: patch f runs after the original patch. */
function extendMaterial(m, lock, f, ex) {
  const onBeforeCompile = m.onBeforeCompile;
  const customProgramCacheKey = m.customProgramCacheKey;

  m.onBeforeCompile = shader => {
    onBeforeCompile.call(m, shader);
    if (ex) {
      Object.assign(shader.uniforms, ex);
    }

    f(shader);
  };

  m.customProgramCacheKey = () => customProgramCacheKey.call(m) + lock;
  return m;
}

function assembleLayers(d, w, h, n) {
  const texture = new THREE.DataArrayTexture(d, w, h, n);
  texture.format = THREE.RGBAFormat;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = w > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.generateMipmaps = w > 1;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
}

export const ROCK_COLORS = [
  [
    [0.195, 0.191, 0.136],
    [0.238, 0.221, 0.199],
    [0.283, 0.278, 0.271],
  ],
  [
    [-1.017, 1.871],
    [-1.536, 1.316],
  ],
];

function plainRockLayers(f, n) {
  const d = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    d.set([...f(i), 255], i * 4);
  }

  return assembleLayers(d, 1, 1, n);
}

export const rockTileUniforms = {
  uRockTile: uniform(
    plainRockLayers(i => ROCK_COLORS[0][i].map(v => Math.round(Math.pow(v, 1 / 2.2) * 255)), 3)
  ),
  uRockNormal: uniform(plainRockLayers(() => [128, 128, 128], 3)),
};
let reliefData = null;

export function sampleRelief(l, x, y) {
  if (!reliefData || l > 1) {
    return (noise2D(x * 0.9, y * 0.9 + l * 9) - 0.5) * 0.9;
  }

  const [w, h] = [192, 96];
  const X = ((((x / 24) % 1) + 1) % 1) * w - 0.5;
  const Y = ((((y / 12) % 1) + 1) % 1) * h - 0.5;
  const i = Math.floor(X);
  const j = Math.floor(Y);
  const f = X - i;
  const g = Y - j;
  const q = (a, b) => reliefData[(l * h + ((b + h) % h)) * w + ((a + w) % w)];

  return lerp(lerp(q(i, j), q(i + 1, j), f), lerp(q(i, j + 1), q(i + 1, j + 1), f), g);
}

let loading = null;

export function loadRocks(small) {
  return (
    loading ||
    (loading = Promise.all([
      loadImage('assets/images/rock-wall.jpg'),
      loadImage('assets/images/rock-wall-normal.jpg'),
    ])
      .then(I => {
        const [a, b] = I.map((im, k) => {
          const w = small ? 512 : 1024;
          const h = w / 2;
          const [c, g] = createCanvas(w, h * 3);
          g.scale(1, -1);
          g.drawImage(im, 0, 0, w, -h * 3);

          // The bottom row of the image becomes the first row of the texture.
          const d = g.getImageData(0, 0, w, h * 3).data;
          const o = new Uint8Array(d.length);
          const n = w * h * 4;

          for (let l = 0; l < 3; l++) {
            o.set(d.subarray((2 - l) * n, (3 - l) * n), l * n);
          }

          if (k) {
            reliefData = new Float32Array(192 * 192);
            const s = w / 192;

            for (let l = 0; l < 2; l++) {
              for (let y = 0; y < 96; y++) {
                for (let x = 0; x < 192; x++) {
                  let m = 0;
                  let c2 = 0;

                  for (let j = 0; j < s; j += 2) {
                    for (let i = 0; i < s; i += 2) {
                      m += o[(l * h * w + (((y * s) | 0) + j) * w + ((x * s) | 0) + i) * 4 + 2];
                      c2++;
                    }
                  }

                  reliefData[(l * 96 + y) * 192 + x] = lerp(
                    ROCK_COLORS[1][l][0],
                    ROCK_COLORS[1][l][1],
                    m / c2 / 255
                  );
                }
              }
            }
          }

          c.width = c.height = 1;
          return assembleLayers(o, w, h, 3);
        });

        rockTileUniforms.uRockTile.value = a;
        rockTileUniforms.uRockNormal.value = b;
        return true;
      })
      .catch(error => {
        console.warn('Could not load the rock tiles', error);
        return false;
      }))
  );
}

export const ROCK_TILE_GLSL = /* glsl */ `
  #if __VERSION__ >= 300
  uniform mediump sampler2DArray uRockTile, uRockNormal;
  vec3 ub(vec2 p, float l) {
    vec3 c = texture(uRockTile, vec3(p, l)).rgb;
    return c * c * (0.88 + 0.12 * c);
  }

  vec2 un(vec2 p, float l) {
    return texture(uRockNormal, vec3(p, l)).rg * 2.0 - 1.0;
  }

  vec3 ubg(vec2 p, float l, vec2 a, vec2 b) {
    vec3 c = textureGrad(uRockTile, vec3(p, l), a, b).rgb;
    return c * c * (0.88 + 0.12 * c);
  }

  vec2 ung(vec2 p, float l, vec2 a, vec2 b) {
    return textureGrad(uRockNormal, vec3(p, l), a, b).rg * 2.0 - 1.0;
  }

  #else
  vec3 ub(vec2 p, float l) {
    return vec3(0.22);
  }

  vec2 un(vec2 p, float l) {
    return vec2(0.0);
  }

  vec3 ubg(vec2 p, float l, vec2 a, vec2 b) {
    return vec3(0.22);
  }

  vec2 ung(vec2 p, float l, vec2 a, vec2 b) {
    return vec2(0.0);
  }
  #endif
`;

const STEEP_GLSL = /* glsl */ `
  vec3 cuN = vec3(0.0);
  float cuK = 0.0;
  #if __VERSION__ >= 300
  vec3 pcg(vec2 p, float l, vec2 a, vec2 b) {
    return textureGrad(uPhotos, vec3(p, l), a, b).rgb;
  }

  vec2 pqg(vec2 p, float l, vec2 a, vec2 b) {
    return textureGrad(uPhotoNormals, vec3(p, l), a, b).rg * 2.0 - 1.0;
  }

  #else
  vec3 pcg(vec2 p, float l, vec2 a, vec2 b) {
    return pc(p, l);
  }

  vec2 pqg(vec2 p, float l, vec2 a, vec2 b) {
    return vec2(0.0);
  }
  #endif
  vec3 steepness(vec3 g, vec3 P, vec3 N, vec3 dx, vec3 dy) {
    float n0 = texture2D(uTexture, P.xz * 0.021).g * 0.6
      + texture2D(uTexture, vec2((P.x + P.z) * 0.05, P.y * 0.11)).g * 0.4;
    cuK = smoothstep(0.8, 0.6, N.y + (n0 - 0.5) * 0.16);
    if (cuK < 0.004) return g;
    float k = step(0.5, abs(N.x) / (abs(N.x) + abs(N.z) + 1e-4) + (n0 - 0.5) * 0.25);
    vec2 q = mix(P.xy, P.zy, k);
    vec2 a = mix(dx.xy, dx.zy, k);
    vec2 b = mix(dy.xy, dy.zy, k);
    // the dominant side; its border is jittered so it does not show up as a line
    float g1 = texture2D(uTexture, vec2(q.x * 0.031, q.y * 0.006)).g;
    float g2 = texture2D(uTexture, vec2(q.x * 0.11, q.y * 0.017 + 0.3)).g;
    float l1 = texture2D(uTexture, vec2(q.x * 0.0045 + 0.2, q.y * 0.052 + g1 * 0.05)).r;
    float l2 = texture2D(uTexture, vec2(q.x * 0.011, q.y * 0.17 + 0.6)).g;
    float channels = smoothstep(0.6, 0.36, g1 * 0.55 + g2 * 0.45);
    vec3 f1 = rat(pcg(q * 0.115, 3.0, a * 0.115, b * 0.115), M3);
    vec3 f2 = rat(pcg(PR * q * 0.041, 3.0, PR * a * 0.041, PR * b * 0.041), M3);
    vec3 t = mix(uSoil1, uSoil2, clamp(l1 * 0.9 + l2 * 0.35 - 0.12, 0.0, 1.0));
    vec3 bt = mix(vec3(0.135, 0.128, 0.118), vec3(0.3, 0.285, 0.26), l1 * 0.6 + l2 * 0.4);
    vec3 c = mix(t, bt, smoothstep(0.42, 0.62, l1 * 0.5 + n0 * 0.5) * 0.8);
    c *= mix(vec3(1.0), f1, 0.85) * mix(vec3(1.0), f2, 0.75);
    c *= mix(1.0, 0.52, channels) * (0.84 + 0.32 * l2);
    c *= mix(1.0, 0.62, uWet);
    c = mix(c, g * (0.55 + 0.5 * f1.g), smoothstep(0.5, 0.66, n0 * 0.55 + l2 * 0.45) * smoothstep(0.28,
      0.62, N.y) * 0.85); // shrubs and moss where it is less steep
    vec2 nt = (pqg(q * 0.115, 3.0, a * 0.115, b * 0.115) * 1.5
      + pqg(PR * q * 0.041, 3.0, PR * a * 0.041, PR * b * 0.041) * PR * 1.1) * vec2(1.0, -1.0);
    cuN = mix(vec3(nt.x, nt.y, 0.0), vec3(0.0, nt.y, nt.x), k) + vec3(0.0, (l2 - 0.5) * 0.8, 0.0);
    return mix(g, c, cuK);
  }
`;
const ROCK_TINT = /* glsl */ `
  {
    vec2 kp = p / vec2(6.0, 3.0);
    vec2 kq = PR * p / vec2(9.4, 4.7) + 0.37;
    float km = smoothstep(0.4, 0.6, b.r * 0.5 + e2.g * 0.5);
    vec3 kr = mix(ub(kp, 2.0), ub(kq, 2.0), km) / vec3(MEAN_COLOR);
    float kb = smoothstep(0.34, 0.66, a.g * 0.5 + e2.g * 0.45 + (b.r - 0.5) * 0.4 + 0.08);
    float fd = dot(f1, vec3(0.333));
    s = mix(uSoil1, uSoil2, clamp(e.g * 0.3 + e2.g * 0.5 + a.r * 0.45 - 0.18, 0.0, 1.0))
      * mix(vec3(0.62 + 0.38 * fd), kr, 0.3 + 0.62 * kb) * (0.92 + 0.16 * e.r);
    s *= mix(0.7, 1.13, smoothstep(0.32, 0.66, a.g * 0.55 + b.g * 0.45));
    s *= mix(vec3(1.0), vec3(1.05, 0.97, 0.86), smoothstep(0.52, 0.78, a.r * 0.7 + e2.g * 0.3));
  }
`;
const ROCK_ROUGHNESS = /* glsl */ `
  {
    vec2 kp = p / vec2(6.0, 3.0);
    vec3 kr = mix(ub(kp, 2.0), ub(PR * p / vec2(9.4, 4.7) + 0.37, 2.0), mx) / vec3(MEAN_COLOR);
    float kb = clamp(0.22 + 0.85 * smoothstep(0.36, 0.7, c2.r * 0.5 + c3.g * 0.5) * (1.0 - 0.75 * rut)
      + 0.45 * smoothstep(0.55, 1.0, ed) - 0.5 * mud, 0.0, 1.0);
    rc = mix(uRoad1, uRoad2, clamp(n2 * 0.4 + c3.g * 0.5 + c2.r * 0.25 - 0.05 + rut * 0.12, 0.0, 1.0))
      * mix(vec3(0.7 + 0.3 * dot(fs, vec3(0.333))), kr, kb);
    rc *= (0.93 + 0.14 * c4.g) * (1.0 - 0.24 * rut * (1.0 - mud * 0.6))
      * mix(0.8, 1.08, smoothstep(0.34, 0.66, c2.g * 0.6 + c3.g * 0.4));
  }
`;

export function createTerrainMaterial(definition, road) {
  const m = createGroundMaterial(definition, road);
  const tb = definition.ground === 'rock';

  if (tb) {
    extendMaterial(
      m,
      'bt',
      shader => {
        const rk = ROCK_COLORS[0][2].map(v => v.toFixed(3)).join(',');
        replaceInShader(
          shader,
          'fragmentShader',
          'vec3 ground(vec2 p, float dirt, out float dd) {',
          ROCK_TILE_GLSL + 'vec3 ground(vec2 p, float dirt, out float dd) {'
        );
        replaceInShader(
          shader,
          'fragmentShader',
          's = mix(s, vec3(0.1, 0.06, 0.03) * f1, lit * 0.4);',
          ROCK_TINT.replace('MEAN_COLOR', rk)
        );

        if (road) {
          replaceInShader(
            shader,
            'fragmentShader',
            'rc = mix(rc, mix(rc, vec3(dot(rc, vec3(0.33))), 0.22) * (1.06 + 0.22 * (q1.b - 0.5)), ck * 0.8);',
            ROCK_ROUGHNESS.replace('MEAN_COLOR', rk) + 'ck *= 0.25;'
          );
          replaceInShader(
            shader,
            'fragmentShader',
            'vec2 kk = mix(k2, k1, kr) * vec2(1.7, -1.7);',
            'vec2 kk = mix(k2, un(p / vec2(6.0, 3.0), 2.0) * vec2(1.0, -1.0) * 1.3, 0.75) * vec2(1.7, -1.7);'
          );
        } else {
          replaceInShader(
            shader,
            'fragmentShader',
            'vec2 nt = mix(pq(vWp.xz * 0.13, 0.0), pq(vWp.xz * 0.37, 1.0), dd);',
            'vec2 nt = mix(pq(vWp.xz * 0.13, 0.0), un(vWp.xz / vec2(6.0, 3.0), 2.0) * vec2(1.0, -1.0) * 1.2, dd);'
          );
        }
      },
      rockTileUniforms
    );
  }

  if (road) {
    return m;
  }

  return extendMaterial(m, 'c', shader => {
    replaceInShader(
      shader,
      'fragmentShader',
      'float gWater = 0.0; float gGloss = 0.0; vec3 gN = vec3(0.0, 1.0, 0.0);',
      STEEP_GLSL + 'float gWater = 0.0; float gGloss = 0.0; vec3 gN = vec3(0.0, 1.0, 0.0);'
    );
    replaceInShader(
      shader,
      'fragmentShader',
      'vec3 gc = ground(vWp.xz, vG.x, dd);',
      /* glsl */ `
        vec3 gc = ground(vWp.xz, vG.x, dd);
        gc = steepness(gc, vWp, normalize((vec4(vNormal, 0.0) * viewMatrix).xyz), dFdx(vWp), dFdy(vWp));
      `
    );
    replaceInShader(
      shader,
      'fragmentShader',
      '.xyz * 0.62);',
      '.xyz * 0.62 * (1.0 - cuK) + (viewMatrix * vec4(cuN * cuK * 0.62, 0.0)).xyz);'
    );
  });
}

function shaderSection(n) {
  return new RegExp(`// <${n}>[\\s\\S]*?// </${n}>`);
}

export function createRockMaterial(definition) {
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
    ...rockTileUniforms,
  };

  const tb = definition.ground === 'rock';
  const m = createCliffMaterial(definition);
  const onBeforeCompile = m.onBeforeCompile;
  m.side = THREE.FrontSide;

  m.onBeforeCompile = shader => {
    onBeforeCompile.call(m, shader);
    Object.assign(shader.uniforms, ex);
    replaceInShader(
      shader,
      'fragmentShader',
      'varying vec4 vS; vec2 cq; float cf;',
      /* glsl */ `
        varying vec4 vS;
        vec2 cq;
        float cf;
        vec2 bn = vec2(0.0);
      `
    );
    replaceInShader(
      shader,
      'fragmentShader',
      'vec3 ground(vec2 p, float dirt, out float dd) {',
      ROCK_TILE_GLSL + 'vec3 ground(vec2 p, float dirt, out float dd) {'
    );

    if (tb) {
      replaceInShader(
        shader,
        'fragmentShader',
        's = mix(s, vec3(0.1, 0.06, 0.03) * f1, lit * 0.4);',
        ROCK_TINT.replace('MEAN_COLOR', ROCK_COLORS[0][2].map(v => v.toFixed(3)).join(','))
      );
    }

    // vS.x distance along the wall, vS.y height above the foot, vS.z 1 = rock face, 0 = top lip, vG.x wall
    // height at this column, vG.z layer.
    const color = /* glsl */ `
      cq = vec2(vS.x / 24.0, vS.y / 12.0);
      vec4 e2 = texture2D(uDetail, vec2(vS.x, vS.y) * 0.09 + 0.3);
      vec4 e1 = texture2D(uDetail, vec2(vS.x, vS.y) * 0.43);
      float ly = floor(vG.z + 0.5);
      float tg = vG.x;
      cf = smoothstep(0.3, 0.7, clamp(vS.z + (e2.g - 0.5) * 0.6, 0.0, 1.0));
      vec2 cp = cq + vec2(floor(cq.y) * 0.37, 0.0);
      vec2 cs = vec2(cq.x + 0.31, (vS.y + 12.0 - tg) / 12.0);
      float km = smoothstep(0.38, 0.62, vS.y / max(tg, 1.0) + (e2.g - 0.5) * 0.5) * step(tg, 11.5);
      vec2 xa = dFdx(cq);
      vec2 xb = dFdy(cq);
      vec3 cl = mix(ubg(cp, ly, xa, xb), ubg(cs, ly, xa, xb), km);
      bn = mix(ung(cp, ly, xa, xb), ung(cs, ly, xa, xb), km);
      vec3 dt = rat(pc(vec2(vS.x, vS.y) * 0.31, 3.0), M3);
      cl *= mix(vec3(1.0), dt, 0.42) * (0.86 + 0.28 * e1.g);
      vec2 bd = pq(vec2(vS.x, vS.y) * 0.31, 3.0);
      bn += bd * vec2(0.55, -0.55);
      float ms = ly < 0.5 ? smoothstep(0.45, 0.85, e2.g * 0.6 + (1.0 - vS.y / max(tg, 1.0)) * 0.35 + uWet * 0.1)
        : 0.0;
      cl = mix(cl, vec3(0.045, 0.07, 0.018) * (0.6 + 0.9 * e1.g), ms * 0.55);
      cl *= mix(1.0, 0.52, uWet * (0.7 + 0.3 * e2.r));
      cl *= mix(0.6, 1.0, smoothstep(-0.2, 1.1, vS.y));
      float dg;
      vec3 tp = ground(vWp.xz, ${tb ? '1.' : '.18'}, dg) * mix(1.0, 0.62, uWet);
      diffuseColor.rgb = mix(tp, cl, cf) * vG.y;
    `;
    const norm = /* glsl */ `
      {
        vec3 tx = vec3(vS.w, 0.0, vG.w);
        normal = normalize(normal + ((viewMatrix * vec4(tx, 0.0)).xyz * bn.x
          + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz * bn.y) * cf * 1.15);
      }
    `;
    shader.fragmentShader = shader.fragmentShader
      .replace(shaderSection('cliff-colour'), () => color)
      .replace(shaderSection('cliff-normal'), () => norm);
  };

  m.customProgramCacheKey = () => 'rockwall' + (tb ? 1 : 0);
  return m;
}
