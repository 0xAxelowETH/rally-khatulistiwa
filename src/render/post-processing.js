// Final image: contact shadows, screen-space reflections, bloom, sun rays, depth of field, film look.
import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { uniforms } from './uniforms.js';

const quad = new THREE.PlaneGeometry(2, 2);
const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Shared functions: distance from the camera, view-space position, and interleaved noise (a 4×4 pattern
// that is easy to blur).
const DEPTH_GLSL = /* glsl */ `
  uniform highp sampler2D z;
  uniform highp vec4 pj;
  uniform highp vec2 nf;
  uniform vec2 px;
  highp float ld(vec2 u) {
    highp float d = texture2D(z, u).r;
    return nf.x * nf.y / (nf.y - d * (nf.y - nf.x));
  }

  highp vec3 vp(vec2 u, highp float d) {
    return vec3((u * 2.0 - 1.0 + pj.zw) * pj.xy * d, -d);
  }

  vec2 up(highp vec3 p) {
    return (p.xy / (-p.z * pj.xy) - pj.zw + 1.0) * 0.5;
  }
`;
const NOISE_GLSL = /* glsl */ `
  float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }
`;

export class PostProcessing {
  constructor(r, samples, hd) {
    this.renderer = r;
    this.highDetail = hd;
    const o = { type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const RT = (q = {}) => new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: false, ...q });

    // Write directly in display space.
    this.sceneTarget = new THREE.WebGLRenderTarget(4, 4, {
      ...o,
      samples,
      depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
    });
    this.sceneTarget.isXRRenderTarget = true;
    this.sceneTarget.texture.colorSpace = THREE.SRGBColorSpace;
    this.sceneTarget.texture.internalFormat = 'RGBA8';
    this.halfTarget = RT({ generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.bloomTargets = [RT(), RT()];
    this.wideBloomTargets = [RT(), RT()];
    this.streakTargets = [RT(), RT()];
    this.lensTarget = new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: true });
    this.rayTargets = [RT(), RT()];
    this.occlusionTargets = [RT(), RT(), RT()];
    this.velocityTarget = RT({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.exposureTargets = [0, 1].map(
      () =>
        new THREE.WebGLRenderTarget(1, 1, {
          ...o,
          depthBuffer: false,
          minFilter: THREE.NearestFilter,
          magFilter: THREE.NearestFilter,
        })
    );
    this.exposureIndex = 0;
    this.ea = 1;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(quad);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    const M = (u, fs) =>
      new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: VERTEX,
        fragmentShader: 'varying vec2 vUv;' + fs,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
    const t = v => ({ value: v });
    this.depthUniforms = {
      z: t(this.sceneTarget.depthTexture),
      pj: t(new THREE.Vector4()),
      nf: t(new THREE.Vector2()),
      px: t(new THREE.Vector2()),
    };

    // Half size; depth (log scale) travels in the alpha channel and is used by the puddle reflections to
    // trace rays.
    this.halfMaterial = M(
      { ...this.depthUniforms, t: t(null) },
      DEPTH_GLSL +
        /* glsl */ `
          uniform sampler2D t;
          void main() {
            vec3 c = (texture2D(t, vUv + px * vec2(0.5, 0.5)).rgb + texture2D(t, vUv + px * vec2(-0.5, 0.5)).rgb
              + texture2D(t, vUv + px * vec2(0.5, -0.5)).rgb + texture2D(t, vUv - px * 0.5).rgb) * 0.25;
            gl_FragColor = vec4(c, clamp(log2(ld(vUv) / 0.3) * 0.10034, 0.0, 1.0));
          }
        `
    );
    this.bloomMaterial = M(
      { t: t(null), d: t(new THREE.Vector2()), k: t(0) },
      /* glsl */ `
        uniform sampler2D t;
        uniform vec2 d;
        uniform float k;
        vec3 g(vec2 u) {
          vec3 c = texture2D(t, u).rgb;
          if (k > 0.5) {
            float l = max(c.r, max(c.g, c.b));
            c *= smoothstep(0.72, 1.0, l);
          }
          return c;
        }

        void main() {
          vec3 c = g(vUv) * 0.227;
          c += (g(vUv + d * 1.38) + g(vUv - d * 1.38)) * 0.316;
          c += (g(vUv + d * 3.23) + g(vUv - d * 3.23)) * 0.07;
          gl_FragColor = vec4(c, 1.0);
        }
      `
    );

    // Horizontal streaks from bright lights (anamorphic lens).
    this.streakMaterial = M(
      { t: t(null), d: t(0), k: t(0) },
      /* glsl */ `
        uniform sampler2D t;
        uniform float d, k;
        void main() {
          vec3 c = vec3(0.0);
          float w = 0.0;
          for (int i = -6; i <= 6; i++) {
            float f = float(i);
            float q = exp(-abs(f) * 0.42);
            vec3 s = texture2D(t, vUv + vec2(f * d, 0.0)).rgb;
            if (k > 0.5) s *= smoothstep(0.55, 1.05, max(s.r, max(s.g, s.b)));
            c += s * q;
            w += q;
          }
          gl_FragColor = vec4(c / w, 1.0);
        }
      `
    );

    // Ambient occlusion and contact shadows towards the sun; BA stores depth for the blur.
    const NA = hd ? 11 : 7;
    const NK = hd ? 10 : 6;
    this.occlusionMaterial = M(
      { ...this.depthUniforms, sv: t(new THREE.Vector3()), kk: t(1), fg: t(0) },
      DEPTH_GLSL +
        NOISE_GLSL +
        /* glsl */ `
          uniform highp vec3 sv;
          uniform float kk, fg;
          vec2 pk(highp float d) {
            highp float e = clamp(d / 320.0, 0.0, 0.9999) * 255.0;
            return vec2(floor(e) / 255.0, fract(e));
          }

          void main() {
            highp float d = ld(vUv);
            if (d > 300.0) {
              gl_FragColor = vec4(1.0, 1.0, pk(d));
              return;
            }
            highp vec3 P = vp(vUv, d);
            vec2 ex = vec2(px.x, 0.0);
            vec2 ey = vec2(0.0, px.y);
            highp float l = ld(vUv - ex), r = ld(vUv + ex), b = ld(vUv - ey), t = ld(vUv + ey);
            highp vec3 A = abs(r - d) < abs(d - l) ? vp(vUv + ex, r) - P : P - vp(vUv - ex, l),
              B = abs(t - d) < abs(d - b) ? vp(vUv + ey, t) - P : P - vp(vUv - ey, b);
            vec3 n = normalize(cross(A, B));
            float R = mix(0.55, 3.2, smoothstep(3.0, 75.0, d));
            float rp = clamp(R / (2.0 * d * pj.y), 2.5 * px.y, 0.17);
            float asp = px.x / px.y;
            float a = ign(gl_FragCoord.xy) * 6.2832;
            float o = 0.0;
            for (int i = 0; i < ${NA}; i++) {
              float f = (float(i) + 0.6) / ${NA}.;
              vec2 u = vUv + vec2(cos(a) * asp, sin(a)) * rp * f;
              a += 2.39996;
              highp vec3 v = vp(u, ld(u)) - P;
              float q = length(v);
              o += max(dot(v, n) / (q + 0.001) - 0.1 - 0.0006 * d, 0.0) * smoothstep(R * 1.25, R * 0.25, q);
            }
            float ao = clamp(1.0 - o / ${NA}. * 1.85, 0.0, 1.0);
            ao = ao * ao * (1.3 - 0.3 * ao);
            float k = 0.0;
            if (kk > 0.01 && d < 90.0) {
              float L = clamp(0.28 + 0.045 * d, 0.3, 2.6);
              float j = ign(gl_FragCoord.xy + 17.0);
              highp vec3 S = P + n * (0.012 + 0.0022 * d);
              for (int i = 0; i < ${NK}; i++) {
                float f = (float(i) + j) / ${NK}.;
                f *= f;
                highp vec3 q = S + sv * (L * f + 0.01);
                vec2 u = up(q);
                if (u.x < 0.0 || u.x > 1.0 || u.y < 0.0 || u.y > 1.0) break;
                highp float e = -q.z - ld(u);
                if (e > 0.006 + 0.0012 * d && e < 0.18 + 0.03 * d) {
                  k = 1.0 - f * 0.75;
                  break;
                }
              }
              k *= smoothstep(90.0, 55.0, d) * smoothstep(-0.05, 0.12, dot(n, sv));
            }
            float T = exp(-pow(fg * d, 1.35));
            gl_FragColor = vec4(mix(1.0, ao, T), 1.0 - k * kk * T, pk(d));
          }
        `
    );
    this.occlusionBlurMaterial = M(
      { t: t(null), d: t(new THREE.Vector2()) },
      /* glsl */ `
        uniform sampler2D t;
        uniform vec2 d;
        float up(vec2 q) {
          return (q.x * 255.0 + q.y) / 255.0 * 320.0;
        }

        void main() {
          vec4 c = texture2D(t, vUv);
          float z = up(c.ba);
          float k = 1.0 / (0.05 + 0.035 * z);
          float w = 1.0;
          vec2 s = c.rg;
          for (int i = -2; i <= 2; i++) {
            if (i == 0) continue;
            vec4 q = texture2D(t, vUv + d * float(i));
            float e = max(0.0, 1.0 - abs(up(q.ba) - z) * k);
            s += q.rg * e;
            w += e;
          }
          gl_FragColor = vec4(s / w, c.ba);
        }
      `
    );

    // Direction and length of the motion of every pixel since the previous frame; anything inside the car
    // box stays sharp.
    this.velocityMaterial = M(
      {
        ...this.depthUniforms,
        uB: t(new THREE.Matrix4()),
        uMo: t(new THREE.Matrix4()),
        ks: t(1),
        mx: t(0.05),
      },
      DEPTH_GLSL +
        /* glsl */ `
          uniform highp mat4 uB, uMo;
          uniform float ks, mx;
          void main() {
            highp float d = min(ld(vUv), 600.0);
            highp vec3 P = vp(vUv, d);
            highp vec4 q = uB * vec4(P, 1.0);
            vec2 v = q.w > 0.05 ? (vUv - (q.xy / q.w * 0.5 + 0.5)) * ks : vec2(0.0);
            float l = length(v);
            v *= min(1.0, mx / max(l, 1e-5));
            vec3 c = (uMo * vec4(P, 1.0)).xyz;
            float m = smoothstep(1.16, 1.06, abs(c.x)) * smoothstep(0.1, 0.2, c.y) * step(c.y, 2.3)
              * smoothstep(2.62, 2.48, abs(c.z));
            v *= 1.0 - m;
            gl_FragColor = vec4(sqrt(abs(v) / mx) * sign(v) * 0.5 + 0.5, m, 1.0);
          }
        `
    );

    // Sunlight in the air: marches along the view ray and asks the shadow map whether each point is lit.
    const NS = hd ? 22 : 13;
    this.rayMaterial = M(
      {
        ...this.depthUniforms,
        uFarShadowMap: uniforms.uFarShadowMap,
        uFarShadowMatrix: uniforms.uFarShadowMatrix,
        cw: t(new THREE.Matrix4()),
        sd: uniforms.uSunDirection,
        uTexture: uniforms.uTexture,
        uTime: uniforms.uTime,
        fr: t(0),
      },
      DEPTH_GLSL +
        NOISE_GLSL +
        /* glsl */ `
          uniform highp sampler2DShadow uFarShadowMap;
          uniform highp mat4 uFarShadowMatrix, cw;
          uniform vec3 sd;
          uniform sampler2D uTexture;
          uniform float uTime, fr;
          void main() {
            highp float d = ld(vUv);
            highp vec3 P = vp(vUv, 1.0);
            vec3 r = mat3(cw) * P;
            float rl = length(r);
            r /= rl;
            highp float D = min(d * rl, 125.0);
            highp vec3 o = cw[3].xyz;
            float j = ign(gl_FragCoord.xy + fr);
            float s = 0.0;
            float w = 0.0;
            for (int i = 0; i < ${NS}; i++) {
              float f = (float(i) + j) / ${NS}.;
              float t = D * f * f;
              float dt = 2.0 * D * f / ${NS}.;
              highp vec3 p = o + r * t;
              highp vec3 q = (uFarShadowMatrix * vec4(p, 1.0)).xyz;
              float v = 1.0;
              if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0) v = texture(uFarShadowMap,
                vec3(q.xy, q.z - 0.0016));
              float n = 0.72 + 0.56 * texture2D(uTexture, p.xz * 0.017 + vec2(uTime * 0.011, p.y * 0.021)).r;
              float e = dt * n * exp(-t * 0.017);
              s += v * e;
              w += e;
            }
            float c = dot(r, sd);
            float g = 0.62;
            float ph = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.25 + 0.1;
            gl_FragColor = vec4(vec3(clamp(s * 0.021 * ph * 1.6, 0.0, 1.0)), 1.0);
          }
        `
    );
    this.rayBlurMaterial = M(
      { t: t(null), d: t(new THREE.Vector2()) },
      /* glsl */ `
        uniform sampler2D t;
        uniform vec2 d;
        void main() {
          float c = texture2D(t, vUv).r * 0.26;
          c += (texture2D(t, vUv + d * 1.4).r + texture2D(t, vUv - d * 1.4).r) * 0.24;
          c += (texture2D(t, vUv + d * 3.3).r + texture2D(t, vUv - d * 3.3).r) * 0.13;
          gl_FragColor = vec4(vec3(c), 1.0);
        }
      `
    );

    // The eye adapts slowly to the brightness of the image.
    this.exposureMaterial = M(
      { t: t(null), p: t(null), k: t(0.05) },
      /* glsl */ `
        uniform sampler2D t, p;
        uniform float k;
        void main() {
          vec3 a = textureLod(t, vec2(0.5, 0.42), 20.0).rgb;
          float y = dot(a, vec3(0.27, 0.62, 0.11));
          vec2 q = texture2D(p, vec2(0.5)).rg;
          float o = q.x + q.y / 255.0;
          y = clamp(mix(o, y, k), 0.0, 0.999);
          float f = y * 255.0;
          gl_FragColor = vec4(floor(f) / 255.0, fract(f), 0.0, 1.0);
        }
      `
    );
    const NB = hd ? 9 : 6;
    this.finalMaterial = M(
      {
        ...this.depthUniforms,
        df: t(new THREE.Vector3(6, 0, 0)),
        t: t(null),
        h: t(null),
        b: t(null),
        b2: t(null),
        kr: t(null),
        l: t(null),
        o: t(null),
        v: t(null),
        g: t(null),
        ey: t(null),
        uTime: uniforms.uTime,
        res: t(new THREE.Vector2()),
        asp: t(1),
        mx: t(0.05),
        gk: t(0),
        gc: t(new THREE.Vector3()),
        kd: t(0),
        ab: t(0.8),
        kc: t(0.4),
        sr: t(0.1),
        eT: t(0.4),
        wr: t(new THREE.Vector4(0.92, 0.12, 1, 0.02)),
        bn: t(new THREE.Vector3()),
        tr: t(new THREE.Vector3()),
        mud: t(new THREE.Vector3()),
        tj: t(0.35),
        pd: t(0),
        mb: t(new THREE.Vector4(0, 0, 1, 1)),
      },
      DEPTH_GLSL +
        NOISE_GLSL +
        /* glsl */ `
          uniform vec3 df;
          uniform sampler2D t, h, b, b2, kr, l, o, v, g, ey;
          uniform vec2 res;
          uniform float uTime, asp, mx, gk, kd, ab, kc, sr, eT, tj, pd;
          uniform vec3 gc, bn, tr, mud;
          uniform vec4 wr, mb;
          void main() {
            vec4 L = texture2D(l, vUv);
            float w = L.b;
            float m = L.a;
            vec2 n = w > 0.01 ? (L.rg / w - 0.5) * 2.0 : vec2(0.0);
            vec2 uv = vUv - n * w * vec2(0.085 / max(asp, 0.6), 0.085);
            vec2 e = 1.0 / res;
            vec4 c4 = texture2D(t, uv);
            vec3 c = c4.rgb;
            vec4 V = texture2D(v, uv);
            vec2 q = V.rg * 2.0 - 1.0;
            q = q * abs(q) * mx;
            if (length(q * res) > 1.6) {
              float j = ign(gl_FragCoord.xy) - 0.5;
              float k = 1.0;
              vec2 qa = abs(q) * 0.5;
              bool dk = uv.x + qa.x > mb.x && uv.y + qa.y > mb.y && uv.x - qa.x < mb.z && uv.y - qa.y < mb.w;
              for (int i = 0; i < ${NB}; i++) {
                float f = (float(i) + 0.5 + j) / ${NB}. - 0.5;
                vec2 u = uv + q * f;
                float a = dk ? 1.0 - texture2D(v, u).b : 1.0;
                c += texture2D(t, u).rgb * a;
                k += a;
              }
              c /= k;
            } else {
              vec3 A = texture2D(t, uv + vec2(e.x, 0.0)).rgb;
              vec3 B = texture2D(t, uv - vec2(e.x, 0.0)).rgb;
              vec3 C = texture2D(t, uv + vec2(0.0, e.y)).rgb;
              vec3 D = texture2D(t, uv - vec2(0.0, e.y)).rgb;
              vec3 lo = min(min(A, B), min(C, D));
              vec3 hi = max(max(A, B), max(C, D));
              c = clamp(c + (c * 4.0 - A - B - C - D) * tj * 0.25, min(lo, c), max(hi, c));
            }
            if (df.y > 0.01) {
              // light background blur for the roadside cameras
              float d = ld(uv);
              float k = clamp((1.0 / df.x - 1.0 / d) * df.x * df.y, 0.0, 1.0);
              if (k > 0.06) {
                float a = ign(gl_FragCoord.xy) * 6.2832;
                float r = k * res.y * 0.011;
                vec3 s = vec3(0.0);
                float w0 = 0.0;
                for (int i = 0; i < 9; i++) {
                  vec2 u = uv + vec2(cos(a), sin(a)) * r * sqrt((float(i) + 0.5) / 9.0) * e;
                  float q = step(df.x * 1.12, ld(u)) + 0.02;
                  s += textureLod(h, u, k * 1.4).rgb * q;
                  w0 += q;
                  a += 2.39996;
                }
                c = mix(c, s / w0, smoothstep(0.06, 0.3, k));
              }
            }
            vec2 O = mix(vec2(1.0), texture2D(o, uv).rg, c4.a);
            float y0 = dot(c, vec3(0.27, 0.62, 0.11));
            c *= mix(1.0, O.r, ab * (1.0 - 0.55 * smoothstep(0.55, 1.0, y0))) * mix(1.0, O.g, kc);
            float ye = texture2D(ey, vec2(0.5)).r;
            float ex = clamp(pow(eT / max(ye, 0.02), 0.62), eT < 0.25 ? 0.55 : 0.74, eT < 0.25 ? 1.25 : 1.75);
            c = c * ex / (1.0 + c * (ex - 1.0));
            vec3 bl = texture2D(b, uv).rgb * 0.34 + texture2D(b2, uv).rgb * 0.3;
            if (gk > 0.004) bl += gc * texture2D(g, uv).r * gk;
            bl += texture2D(kr, uv).rgb * vec3(0.55, 0.75, 1.15) * sr;
            c = 1.0 - (1.0 - min(c, 1.0)) * (1.0 - min(bl, vec3(0.92)));
            if (w > 0.01) c = c * (1.0 - 0.25 * w * smoothstep(0.3, 1.0, length(n)))
              + w * smoothstep(0.55, 1.0, dot(n, vec2(-0.55, 0.75))) * 0.28;
            vec3 bh = texture2D(h, vUv, 4.0).rgb;
            if (kd > 0.5 && w > 0.01) {
              float tp = dot(n, vec2(-0.25, 0.97));
              c *= 1.0 - 0.55 * w * smoothstep(0.05, 0.55, tp);
              c += w * (bh * 0.55 + vec3(0.16, 0.18, 0.19) * dot(bh, vec3(0.6))) * smoothstep(0.1, 0.55, -tp);
            }
            c = mix(c, mud * (0.55 + 0.7 * bh) + bh * 0.1, clamp(m, 0.0, 1.0) * 0.95);
            // film look: pale colours are boosted more than strong ones, fresh green leaves, gentle S-curve
            float y = dot(c, vec3(0.27, 0.62, 0.11));
            float hj = clamp((c.g - max(c.r, c.b)) * 4.5, 0.0, 1.0);
            float sj = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
            vec3 cs = mix(vec3(y), c, wr.x + (wr.x > 0.95 ? 0.26 : 0.1) * smoothstep(0.03, 0.16, sj) * (1.0
              - smoothstep(0.28, 0.75, sj)));
            cs += hj * y * vec3(0.02, 0.05, -0.02);
            c = max(cs, 0.0);
            y = dot(c, vec3(0.27, 0.62, 0.11));
            c += bn * (1.0 - y) * (1.0 - y) * (0.25 + y) + tr * y * y;
            c = max(c, 0.0);
            c = mix(c, c * c * (3.0 - 2.0 * c), wr.y);
            c = pow(c, vec3(wr.z)) + wr.w * (1.0 - y) * (1.0 - y) * vec3(0.75, 0.95, 1.15);
            vec2 dv = (vUv - 0.5) * vec2(min(asp, 1.6) / 1.6, 1.0);
            c *= 1.0 - 0.2 * smoothstep(0.2, 0.85, dot(dv, dv) * 1.45);
            if (pd > 0.001) c *= smoothstep(pd - 0.0015, pd + 0.0015, min(vUv.y, 1.0 - vUv.y));
            float gn = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453)
              - 0.5;
            c += gn * (0.026 - 0.014 * y);
            gl_FragColor = vec4(c, 1.0);
          }
        `
    );

    // Depth of field for photo mode.
    this.focusTarget = null;
    this.focusMaterial = M(
      { ...this.depthUniforms, t: t(null), f: t(5), k: t(0), mx: t(12) },
      DEPTH_GLSL +
        /* glsl */ `
          uniform sampler2D t;
          uniform float f, k, mx;
          float lb(float d) {
            float c = d > f ? (1.0 / f - 1.0 / d) : (1.0 / d - 1.0 / f) * 0.8;
            return clamp((c - 0.02 / f) * f * k * 1.35, 0.0, 1.0) * mx;
          }

          void main() {
            float d0 = ld(vUv);
            float b0 = lb(d0);
            vec3 c = texture2D(t, vUv).rgb;
            float n = 1.0;
            float r = 0.7;
            float a = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;
            for (int i = 0; i < 110; i++) {
              if (r > mx) break;
              vec2 u = vUv + vec2(cos(a), sin(a)) * px * r;
              float d = ld(u);
              float b = lb(d);
              if (d > d0) b = min(b, b0 * 2.0);
              vec3 s = texture2D(t, u).rgb;
              float m = smoothstep(r - 0.7, r + 0.7, b)
                * (1.0 + 2.6 * smoothstep(0.8, 1.0, max(s.r, max(s.g, s.b))) * step(2.0, b));
              c += s * m;
              n += m;
              a += 2.39996;
              r += 0.95 / r * mx / 12.0;
            }
            gl_FragColor = vec4(c / n, 1.0);
          }
        `
    );
    this.previousViewProjection = new THREE.Matrix4();
    this.hasPreviousFrame = 0;
    this.previousPosition = new THREE.Vector3();
    this.previousQuaternion = new THREE.Quaternion();
    this.carToClip = new THREE.Matrix4();
    this.frame = 0;
    this.fill(this.occlusionTargets[1], 1, 1, 0);
    this.fill(this.velocityTarget, 0.5, 0.5, 0);
    this.fill(this.exposureTargets[0], 0.4, 0, 0);
    this.fill(this.exposureTargets[1], 0.4, 0, 0);
  }

  fill(t, r, g, b) {
    const renderer = this.renderer;
    const color = new THREE.Color();
    const a = renderer.getClearAlpha();
    renderer.getClearColor(color);
    const q = renderer.getRenderTarget();
    renderer.setRenderTarget(t);
    renderer.setClearColor(new THREE.Color().setRGB(r, g, b), 1);
    renderer.clear();
    renderer.setRenderTarget(q);
    renderer.setClearColor(color, a);
  }

  size(w, h) {
    this.width = w;
    this.height = h;
    const S = (t, k, j = k) => t.setSize(Math.max(2, (w / k) | 0), Math.max(2, (h / j) | 0));
    this.sceneTarget.setSize(w, h);
    S(this.halfTarget, 2);
    this.bloomTargets.forEach(q => S(q, 4));
    this.wideBloomTargets.forEach(q => S(q, 16));
    this.streakTargets.forEach(q => S(q, 16, 8));
    this.rayTargets.forEach(q => S(q, 4));
    S(this.lensTarget, 2);
    this.occlusionTargets.forEach(q => S(q, 2));
    S(this.velocityTarget, 2);
    this.hasPreviousFrame = 0;

    if (this.focusTarget) {
      this.focusTarget.dispose();
      this.focusTarget = null;
    }

    this.fill(this.occlusionTargets[1], 1, 1, 0);
    this.fill(this.velocityTarget, 128 / 255, 128 / 255, 0);
  }

  /**
   * Prepare every pass ahead of time, including those first needed at high speed or when mud hits the
   * lens.
   */
  warmUp(lens, glass, cam) {
    const renderer = this.renderer;
    const t = renderer.getRenderTarget();
    const material = this.quad.material;
    renderer.setRenderTarget(this.lensTarget);

    if (lens) {
      renderer.compile(lens.scene, lens.camera);
    }
    if (glass) {
      glass.compileLensShaders(renderer, cam);
    }

    renderer.setRenderTarget(this.halfTarget);
    for (const m of [
      this.halfMaterial,
      this.bloomMaterial,
      this.streakMaterial,
      this.occlusionMaterial,
      this.occlusionBlurMaterial,
      this.velocityMaterial,
      this.rayMaterial,
      this.rayBlurMaterial,
      this.exposureMaterial,
      this.focusMaterial,
    ]) {
      this.quad.material = m;
      renderer.compile(this.scene, this.camera);
    }

    renderer.setRenderTarget(null);
    this.quad.material = this.finalMaterial;
    renderer.compile(this.scene, this.camera);
    this.quad.material = material;
    renderer.setRenderTarget(t);
  }

  blur(o) {
    const width = this.width;
    const height = this.height;

    if (!this.focusTarget) {
      this.focusTarget = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
      });
    }

    const D = this.focusMaterial.uniforms;
    D.t.value = this.sceneTarget.texture;
    this.depthUniforms.px.value.set(1 / width, 1 / height);
    D.f.value = o.f;
    D.k.value = o.k;
    D.mx.value = Math.max(width, height) / 62;
    this.pass(this.focusMaterial, this.focusTarget);

    return this.focusTarget.texture;
  }

  dispose() {
    for (const q of [
      this.sceneTarget,
      this.halfTarget,
      this.lensTarget,
      this.velocityTarget,
      this.focusTarget,
      ...this.bloomTargets,
      ...this.wideBloomTargets,
      ...this.streakTargets,
      ...this.rayTargets,
      ...this.occlusionTargets,
      ...this.exposureTargets,
    ]) {
      if (q) {
        if (q.depthTexture) {
          q.depthTexture.dispose();
        }

        q.dispose();
      }
    }

    for (const m of [
      this.halfMaterial,
      this.bloomMaterial,
      this.streakMaterial,
      this.occlusionMaterial,
      this.occlusionBlurMaterial,
      this.velocityMaterial,
      this.rayMaterial,
      this.rayBlurMaterial,
      this.exposureMaterial,
      this.finalMaterial,
      this.focusMaterial,
    ]) {
      m.dispose();
    }
  }

  pass(m, to) {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * o: { ssr, blur (0..1), dt, car: car matrix, rays, color, dof, glass, mud, cinematic: 0..1 (depth
   * effects), night, film }.
   */
  render(scene, cam, lens, o) {
    const renderer = this.renderer;
    const width = this.width;
    const height = this.height;
    const cockpit = o.cinematic !== 0;
    uniforms.uPreviousFrame.value = this.halfTarget.texture;
    uniforms.uPreviousViewProjection.value.copy(this.previousViewProjection);
    uniforms.uReflections.value = this.hasPreviousFrame ? o.ssr : 0;
    renderer.setRenderTarget(this.sceneTarget);
    renderer.clear();
    renderer.render(scene, cam);
    uniforms.uReflections.value = 0;
    const elements = cam.projectionMatrix.elements;
    const depthUniforms = this.depthUniforms;
    depthUniforms.pj.value.set(1 / elements[0], 1 / elements[5], elements[8], elements[9]);
    depthUniforms.nf.value.set(cam.near, cam.far);
    depthUniforms.px.value.set(1 / width, 1 / height);

    // A camera cut must not turn into motion blur.
    const jump =
      !this.hasPreviousFrame ||
      this.previousPosition.distanceTo(cam.position) > 9 ||
      Math.abs(this.previousQuaternion.dot(cam.quaternion)) < 0.96;
    const F = this.finalMaterial.uniforms;
    const blur = jump ? 0 : o.blur || 0;
    this.halfMaterial.uniforms.t.value = this.sceneTarget.texture;
    this.pass(this.halfMaterial, this.halfTarget);

    if (cockpit) {
      const O = this.occlusionMaterial.uniforms;
      O.sv.value.copy(uniforms.uSunDirection.value).transformDirection(cam.matrixWorldInverse);
      O.kk.value = o.contactShadow || 0;
      O.fg.value = scene.fog ? scene.fog.density : 0;
      depthUniforms.px.value.set(2 / width, 2 / height);
      this.pass(this.occlusionMaterial, this.occlusionTargets[0]);
      const Q = this.occlusionBlurMaterial.uniforms;
      Q.t.value = this.occlusionTargets[0].texture;
      Q.d.value.set(2 / width, 0);
      this.pass(this.occlusionBlurMaterial, this.occlusionTargets[2]);
      Q.t.value = this.occlusionTargets[2].texture;
      Q.d.value.set(0, 2 / height);
      this.pass(this.occlusionBlurMaterial, this.occlusionTargets[1]);
    }

    if (blur > 0.02) {
      const Q = this.velocityMaterial.uniforms;
      Q.uB.value.multiplyMatrices(this.previousViewProjection, cam.matrixWorld);

      if (o.car) {
        Q.uMo.value.copy(o.car).invert().multiply(cam.matrixWorld);
      }

      Q.ks.value = blur * clamp(0.0078 / Math.max(o.dt || 0.0167, 0.004), 0.15, 1.4);
      Q.mx.value = 0.045;
      this.pass(this.velocityMaterial, this.velocityTarget);
      this.velocityInUse = 1;
    } else if (this.velocityInUse) {
      this.fill(this.velocityTarget, 128 / 255, 128 / 255, 0);
      this.velocityInUse = 0;
    }

    // Screen rectangle that contains the car.
    if (o.car) {
      const m = this.carToClip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(o.car);
      const p = this.corner || (this.corner = new THREE.Vector4());
      let a = 2;
      let b = 2;
      let c = -1;
      let d = -1;

      for (let i = 0; i < 8; i++) {
        p.set(i & 1 ? 1.2 : -1.2, i & 2 ? 2.3 : 0, i & 4 ? 2.65 : -2.65, 1).applyMatrix4(m);
        if (p.w < 0.1) {
          a = b = 0;
          c = d = 1;
          break;
        }

        const x = (p.x / p.w) * 0.5 + 0.5;
        const y = (p.y / p.w) * 0.5 + 0.5;
        a = Math.min(a, x);
        b = Math.min(b, y);
        c = Math.max(c, x);
        d = Math.max(d, y);
      }

      F.mb.value.set(a, b, c, d);
    }

    this.previousViewProjection.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.previousPosition.copy(cam.position);
    this.previousQuaternion.copy(cam.quaternion);
    this.hasPreviousFrame = 1;
    const B = this.bloomMaterial.uniforms;

    const bp = (a, b, x, y, k = 0) => {
      B.t.value = a.texture;
      B.k.value = k;
      B.d.value.set(x, y);
      this.pass(this.bloomMaterial, b);
    };

    bp(this.halfTarget, this.bloomTargets[0], 4 / width, 0, 1);
    bp(this.bloomTargets[0], this.bloomTargets[1], 0, 4 / height);
    bp(this.bloomTargets[1], this.bloomTargets[0], 9 / width, 0);
    bp(this.bloomTargets[0], this.bloomTargets[1], 0, 9 / height);
    bp(this.bloomTargets[1], this.wideBloomTargets[0], 22 / width, 0);
    bp(this.wideBloomTargets[0], this.wideBloomTargets[1], 0, 22 / height);
    bp(this.wideBloomTargets[1], this.wideBloomTargets[0], 48 / width, 0);
    bp(this.wideBloomTargets[0], this.wideBloomTargets[1], 0, 48 / height);
    const K = this.streakMaterial.uniforms;

    if (o.streaks > 0.01) {
      K.t.value = this.halfTarget.texture;
      K.k.value = 1;
      K.d.value = 14 / width;
      this.pass(this.streakMaterial, this.streakTargets[0]);
      K.t.value = this.streakTargets[0].texture;
      K.k.value = 0;
      K.d.value = 62 / width;
      this.pass(this.streakMaterial, this.streakTargets[1]);
    }

    F.gk.value = 0;
    if (cockpit && o.rays > 0.01 && uniforms.uFarShadow.value.x > 0) {
      const G = this.rayMaterial.uniforms;
      G.cw.value.copy(cam.matrixWorld);
      this.pass(this.rayMaterial, this.rayTargets[0]);
      const Q = this.rayBlurMaterial.uniforms;
      Q.t.value = this.rayTargets[0].texture;
      Q.d.value.set(4 / width, 0);
      this.pass(this.rayBlurMaterial, this.rayTargets[1]);
      Q.t.value = this.rayTargets[1].texture;
      Q.d.value.set(0, 4 / height);
      this.pass(this.rayBlurMaterial, this.rayTargets[0]);
      F.gk.value = o.rays;
      const S = uniforms.uSun.value;
      const m = Math.max(S.x, S.y, S.z, 0.001);
      F.gc.value.set(S.x / m, S.y / m, S.z / m);
    }

    {
      const E = this.exposureMaterial.uniforms;
      const i = (this.exposureIndex = 1 - this.exposureIndex);
      E.t.value = this.halfTarget.texture;
      E.p.value = this.exposureTargets[1 - i].texture;
      E.k.value = jump ? 1 : clamp((o.dt || 0.0167) * 1.5, 0.004, 0.2);
      this.pass(this.exposureMaterial, this.exposureTargets[i]);
      F.ey.value = this.exposureTargets[i].texture;
    }

    renderer.setRenderTarget(this.lensTarget);
    renderer.setClearColor(0, 0);
    renderer.clear();

    if (lens) {
      renderer.render(lens.scene, lens.camera);
    }
    if (o.glass) {
      o.glass.lens(renderer, cam);
    }

    renderer.setClearColor(0, 1);
    F.t.value = o.dof ? this.blur(o.dof) : this.sceneTarget.texture;
    F.h.value = this.halfTarget.texture;
    F.b.value = this.bloomTargets[1].texture;
    F.b2.value = this.wideBloomTargets[1].texture;
    F.kr.value = this.streakTargets[1].texture;
    F.sr.value = o.streaks > 0.01 ? o.streaks : 0;
    F.l.value = this.lensTarget.texture;
    F.o.value = this.occlusionTargets[1].texture;
    F.v.value = this.velocityTarget.texture;
    F.g.value = this.rayTargets[0].texture;
    F.res.value.set(width, height);
    F.asp.value = width / height;
    F.mx.value = 0.045;
    F.mud.value.copy(o.mud);
    F.kd.value = o.glass ? 1 : 0;
    F.ab.value = cockpit ? 0.74 : 0;
    F.kc.value = cockpit ? 0.36 : 0;
    F.pd.value = o.tape || 0;
    depthUniforms.px.value.set(1 / width, 1 / height);

    if (o.backdrop) {
      F.df.value.set(o.backdrop.f, o.backdrop.k, 0);
    } else {
      F.df.value.y = 0;
    }

    const film = o.film;
    if (film) {
      F.wr.value.set(film.saturation, film.contrast, film.gamma, film.warmth);
      F.bn.value.set(...film.shadowTint);
      F.tr.value.set(...film.highlightTint);
      F.eT.value = film.exposureTarget;
    }

    F.tj.value = 0.35;
    this.pass(this.finalMaterial, null);
  }
}
