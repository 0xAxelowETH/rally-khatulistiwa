// Sky dome with sun, clouds and stars.
import * as THREE from 'three';
import { GLSL_SKY } from './glsl.js';
import { uniforms } from './uniforms.js';

export function createSky(env) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vD;
      void main() {
        vD = position;
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      varying highp vec3 vD;
      ${GLSL_SKY}
      uniform float uCloud, uNight, uHaze, uVolcanic, uLuminance, uCloudMix, uBackdropOn;
      uniform vec3 uHill, uCloudLight, uCloudAmbient, uGroundTint;
      uniform highp vec4 uBackdrop;
      uniform sampler2D uClouds, uClouds2, uHills;
      float h1(vec2 p) {
        return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5);
      }

      void main() {
        highp vec3 d = normalize(vD);
        vec3 c = skyBase(d);
        float up = max(d.y, 0.0);
        float sd = dot(d, uSunDirection);
        highp float an = atan(d.x, d.z) * 0.15915494;
        vec3 hz = skyBase(normalize(vec3(d.x, up * 0.5 + 0.015, d.z)));
        vec3 bt = vec3(0.0);
        if (uNight > 0.1 && up > 0.02) {
          vec2 g = vec2(an * 238.8, asin(up) * 60.0);
          vec2 i = floor(g);
          vec2 f = fract(g) - 0.5;
          float h = h1(i);
          vec2 o = (vec2(h1(i + 3.0), h1(i + 7.0)) - 0.5) * 0.7;
          bt = vec3(0.92, 0.96, 1.0) * step(0.86, h) * smoothstep(0.09, 0.0, length(f - o)) * uNight * 0.9
            * (0.6 + 0.4 * sin(uTime * 2.0 + h * 90.0));
        }
        float ck = smoothstep(0.99935, 0.99968, sd);
      #if __VERSION__ >= 300
        if (uBackdropOn > 0.5) {
          highp float el = asin(clamp(d.y, -1.0, 1.0));
          vec2 p = vec2(an + uBackdrop.w, pow(max(el, 0.0) * 0.63661977, 0.6));
          vec3 q = textureLod(uClouds, p, 0.0).rgb;
          if (uCloudMix > 0.003) q = mix(q, textureLod(uClouds2, p, 0.0).rgb, uCloudMix);
          // cloud edges are sharpened with fine noise so they do not look blurry when magnified
          float dt = texture2D(uTexture, vec2(an * 46.0, el * 7.4)).g * 0.6
            + texture2D(uTexture, vec2(an * 121.0, el * 19.0)).b * 0.4 - 0.42;
          float T = clamp(q.r + dt * 0.2 * q.r * (1.0 - q.r) * 4.0, 0.0, 1.0);
          float S = q.g * q.g;
          float A = q.b * q.b;
          c += (bt + uSun * ck * (uNight > 0.5 ? 2.6 : 3.0)) * (1.0 - 0.0 * T);
          c = c * T + (uCloudLight * S + uCloudAmbient * A) * (1.0 + uFlash * 1.4) * (1.0 + dt * 0.05);
          float kg = 1.0 - exp(-uBackdrop.x / (up + 0.03));
          c = mix(c, hz, kg);
          vec3 hl = mix(uHill, vec3(0.19, 0.26, 0.145) * (uNight > 0.5 ? 0.17 : 0.6 + 0.4 * uLuminance), 0.68);
          float er = el * 57.29578;
          if (er < 15.4) {
            vec3 b = textureLod(uHills, vec2(an, (max(er, -0.45) + 0.5) * 0.0625), 0.0).rgb;
            float nx = b.r * 2.0 - 1.0;
            float nz = b.g * 2.0 - 1.0;
            float ny = sqrt(max(0.0, 1.0 - nx * nx - nz * nz));
            float L = max(dot(vec3(nx, ny, nz), uSunDirection), 0.0);
            vec3 al = mix(hl, vec3(dot(hl, vec3(0.33))) * 1.7 + 0.08, smoothstep(0.62, 0.34, ny) * uBackdrop.z);
            float km = 1.4 * exp(min(b.b, 0.86) * 3.6388);
            vec3 bc = al * (0.5 + 0.3 * ny + 1.25 * L * uSun / (max(uSun.r, 0.35)) * (uNight > 0.5 ? 0.35 : 1.0)
              * clamp(uSun.r * 2.2, 0.0, 1.0));
            c = mix(c, mix(bc, c, 1.0 - exp(-km * uBackdrop.y)), smoothstep(0.955, 0.905, b.b));
          }
          if (d.y < 0.002) {
            // forested plain below the horizon; hides the gap beyond the drawn terrain
            highp float km = 0.1 / max(-d.y, 0.0025);
            vec2 q2 = d.xz * km * 1000.0 * 0.0011;
            float n = smoothstep(0.25, 0.75, textureLod(uTexture, q2 * 0.35, 1.0).r * 0.55
              + textureLod(uTexture, q2 * 2.1, 2.0).g * 0.45);
            vec3 bc = hl * (0.42 + 0.8 * n) * (0.72 + 0.75 * uSunDirection.y * clamp(uSun.r * 2.2, 0.0, 1.0)
              * (uNight > 0.5 ? 0.3 : 1.0));
            c = mix(c, mix(bc, hz, 1.0 - exp(-km * uBackdrop.y * 1.15 - uBackdrop.x * 2.0)),
              smoothstep(0.002, -0.004, d.y));
          }
        } else
      #endif
        {
          c += bt * (1.0 - uCloud);
          c += uSun * ck * (1.0 - 0.92 * smoothstep(0.5, 0.9, uCloud)) * 1.6;
          vec2 p = d.xz / (up + 0.16);
          float t = uTime * 0.0035;
          float a = texture2D(uTexture, p * 0.055 + vec2(t, t * 0.4)).r;
          float b = texture2D(uTexture, p * 0.17 + vec2(t * 2.0, 0.3)).g;
          float e = texture2D(uTexture, p * 0.43 - vec2(t, 0.1)).g;
          float n = a * 0.62 + b * 0.27 + e * 0.11;
          float cv = mix(0.8, 0.12, uCloud);
          float k = smoothstep(cv, cv + 0.26, n) * smoothstep(0.0, 0.16, up);
          float lit = smoothstep(0.75, 0.25, texture2D(uTexture, (p + uSunDirection.xz * 0.8) * 0.055
            + vec2(t, t * 0.4)).r * 0.7 + b * 0.3);
          vec3 cl = mix(mix(uZenith, uHorizon, mix(0.82, 0.45, uCloud)) * mix(0.94, 0.62, uCloud),
            mix(uHorizon, vec3(1.0) * uLuminance, 0.7) + uSun * 0.2, lit * (1.0 - 0.45 * uCloud));
          cl *= 1.0 + uFlash * 1.2;
          c = mix(c, cl, k * 0.93);
          float r1 = 0.035 + 0.085 * texture2D(uTexture, vec2(an * 2.0, 0.21)).r
            + 0.018 * texture2D(uTexture, vec2(an * 7.0, 0.6)).g;
          float r2 = 0.012 + 0.05 * texture2D(uTexture, vec2(an * 3.0 + 0.4, 0.73)).r
            + 0.012 * texture2D(uTexture, vec2(an * 11.0, 0.4)).g;
          if (uVolcanic > 0.5) {
            float v = abs(fract(an + 0.33) - 0.5) * 6.2832;
            r1 = max(r1, 0.3 * exp(-pow(v * 2.7, 1.25)) - 0.012 * smoothstep(0.05, 0.0, v));
          }
          c = mix(c, hz, 1.0 - exp(-uBackdrop.x / (up + 0.03)));
          c = mix(c, mix(uHill * 0.95 + hz * 0.12, hz,
            mix(0.55, 1.0, uHaze) * (1.0 - 0.25 * smoothstep(0.0, 0.3, d.y))),
              smoothstep(0.0025, -0.0025, d.y - r1));
          c = mix(c, mix(uHill * 0.72, hz, mix(0.28, 1.0, uHaze)), smoothstep(0.0025, -0.0025, d.y - r2));
          if (d.y < 0.0) c = mix(c, hz, smoothstep(0.0, -0.03, d.y));
        }
        ${
          env
            ? /* glsl */ `
      c = pow(max(c, 0.0), vec3(2.2)) * 1.25;
      c = mix(c, mix(pow(uTree * 1.7 + vec3(0.05, 0.03, 0.02), vec3(2.2)) * 2.0, uGroundTint,
        smoothstep(-0.12, -0.5, d.y)), smoothstep(0.01, -0.05, d.y));
      `
            : ''
        }
        gl_FragColor = vec4(c + (h1(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;

  return mesh;
}
