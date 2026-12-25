// GLSL functions shared by several materials.

export const GLSL_PHOTO = /* glsl */ `
  const vec3 M0 = vec3(0.2715, 0.2363, 0.1256);
  const vec3 M1 = vec3(0.3382, 0.2877, 0.2418);
  const vec3 M2 = vec3(0.6175, 0.4799, 0.3541);
  const vec3 M3 = vec3(0.4244, 0.3555, 0.2889);
  const vec3 M4 = vec3(0.4983, 0.443, 0.4084);
  #if __VERSION__ >= 300
  uniform mediump sampler2DArray uPhotos, uPhotoNormals;
  vec3 pc(vec2 p, float l) {
    return texture(uPhotos, vec3(p, l)).rgb;
  }

  vec2 pq(vec2 p, float l) {
    return texture(uPhotoNormals, vec3(p, l)).rg * 2.0 - 1.0;
  }

  #else
  vec3 pc(vec2 p, float l) {
    return l < 0.5 ? M0 : l < 1.5 ? M1 : l < 2.5 ? M2 : l < 3.5 ? M3 : M4;
  }

  vec2 pq(vec2 p, float l) {
    return vec2(0.0);
  }
  #endif
  const mat2 PR = mat2(0.7986, 0.6018, -0.6018, 0.7986);
  // photo colour divided by its mean, so every stage can tint it; two rotated scales hide the tiling
  vec3 rat(vec3 c, vec3 m) {
    c /= m;
    return min(c * c * 1.05, vec3(2.3));
  }
`;
export const GLSL_SKY = /* glsl */ `
  uniform vec3 uZenith, uHorizon, uSun, uSunDirection, uTree;
  uniform float uFlash, uTime, uRain, uFogTint;
  #ifndef HAS_T
  #define HAS_T
  uniform sampler2D uTexture;
  #endif
  vec3 skyBase(vec3 d) {
    float h = clamp(d.y, 0.0, 1.0);
    vec3 c = mix(uHorizon, uZenith, 1.0 - pow(1.0 - h, 3.4));
    float s = max(dot(d, uSunDirection), 0.0);
    c += uSun * (0.2 * pow(s, 5.0) + 0.38 * pow(s, 42.0));
    return c * (1.0 + uFlash * 1.3) + uFlash * 0.16;
  }
`;
export const GLSL_WATER = /* glsl */ `
  uniform sampler2D uPreviousFrame;
  uniform mat4 uPreviousViewProjection;
  uniform float uReflections;
  // reflections: march the reflected ray against the screen depth (alpha of uPreviousFrame = log-scale
  // distance); if nothing is hit, use the sky from the screen or the computed sky
  vec3 mirror(vec3 r, vec3 wp, float blur) {
    r.y = abs(r.y) + 0.015;
    r = normalize(r);
    vec3 c = skyBase(r);
    float tl = 0.05 + 0.22 * texture2D(uTexture, vec2(atan(r.x, r.z) * 0.9549, 0.13)).r;
    c = mix(uTree, c, smoothstep(tl - 0.05, tl + 0.07, r.y));
  #if __VERSION__ >= 300
    if (uReflections > 0.01) {
      highp float t = 0.22, dt = 0.42, t0 = 0.0;
      vec2 s = vec2(0.0);
      float ok = 0.0;
      t += dt * 0.8 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  #ifdef FINE_DETAIL
  #define NTS 17
  #else
  #define NTS 11
  #endif
      for (int i = 0; i < NTS; i++) {
        highp vec4 q = uPreviousViewProjection * vec4(wp + r * t, 1.0);
        if (q.w < 0.15) break;
        s = q.xy / q.w * 0.5 + 0.5;
        if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) break;
        highp float e = q.w - 0.3 * exp2(textureLod(uPreviousFrame, s, 0.0).a * 9.9658);
        if (e > 0.0 && e < dt * 1.3 + 0.3 + 0.05 * q.w) {
          ok = 1.0;
          break;
        }
        t0 = t;
        t += dt;
        dt *= 1.42;
      }
      if (ok > 0.5) {
        for (int i = 0; i < 4; i++) {
          highp float m = (t0 + t) * 0.5;
          highp vec4 q = uPreviousViewProjection * vec4(wp + r * m, 1.0);
          vec2 a = q.xy / q.w * 0.5 + 0.5;
          if (q.w > 0.3 * exp2(textureLod(uPreviousFrame, a, 0.0).a * 9.9658)) {
            t = m;
            s = a;
          } else t0 = m;
        }
      } else {
        highp vec4 q = uPreviousViewProjection * vec4(r, 0.0);
        if (q.w > 0.05) {
          s = q.xy / q.w * 0.5 + 0.5;
          if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0
            && textureLod(uPreviousFrame, s, 0.0).a > 0.93) ok = 0.9;
        }
      }
      if (ok > 0.0) {
        float m = ok * uReflections * smoothstep(0.0, 0.07, s.x) * smoothstep(1.0, 0.93, s.x)
          * smoothstep(1.0, 0.9, s.y) * smoothstep(0.0, 0.05, s.y);
        c = mix(c, textureLod(uPreviousFrame, s, blur).rgb, m);
      }
    }
  #endif
    return c;
  }

  vec2 rip(vec2 p) {
    vec2 o = vec2(0.0);
    for (int i = 0; i < 2; i++) {
      vec2 q = p * (i == 0 ? 2.3 : 3.9) + float(i) * 3.7;
      vec2 c = floor(q);
      vec2 f = fract(q) - 0.5;
      vec2 h = fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 43758.5);
      float ph = fract(h.x * 7.0 + uTime * (1.1 + h.y * 0.6));
      vec2 e = f - (h - 0.5) * 0.45;
      float l = length(e) + 0.001;
      float w = l - ph * 0.42;
      o += e / l * sin(w * 46.0) * smoothstep(0.09, 0.0, abs(w)) * (1.0 - ph);
    }
    return o * uRain;
  }
`;
