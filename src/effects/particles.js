// Dust, smoke, mud, spray and sparks.
import * as THREE from 'three';
import { GLSL_SKY } from '../render/glsl.js';
import { FADE_BLENDING } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';

export function FADE_FRAGMENT(n, s) {
  const attribute = new THREE.BufferAttribute(new Float32Array(n * s), s);
  attribute.setUsage(THREE.DynamicDrawUsage);
  return attribute;
}

export class Particles {
  constructor(scene, max) {
    this.capacity = max;
    this.pool = Array.from({ length: max }, () => ({ l: 0 }));
    this.next = 0;
    const g = (this.geometry = new THREE.BufferGeometry());
    this.sizes = FADE_FRAGMENT(max, 3);
    this.colors = FADE_FRAGMENT(max, 4);
    this.shapes = FADE_FRAGMENT(max, 4);
    g.setAttribute('position', this.sizes);
    g.setAttribute('aC', this.colors);
    g.setAttribute('aD', this.shapes);

    this.uniforms = {
      ...uniforms,
      uH: { value: 500 },
      fogDensity: { value: 0.002 },
      uL: { value: new THREE.Vector3(1, 1, 1) },
      uClearZone: { value: new THREE.Vector4(0, 0, 0, 0) },
      uBeamOrigin: { value: new THREE.Vector4(0, 0, 0, 0) },
      uBeamDirection: { value: new THREE.Vector4(0, -1, 0, 0.1) },
    };

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      ...FADE_BLENDING,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform vec4 uClearZone, uBeamOrigin, uBeamDirection;
        uniform float uNight;
        attribute vec4 aC, aD;
        varying float vLs;
        varying vec4 vC, vD;
        varying vec3 vFogDir;
        uniform float uH;
        void main() {
          vec4 mv = viewMatrix * vec4(position, 1.0);
          vC = aC;
          vD = aD;
          vFogDir = mv.xyz * mat3(viewMatrix);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(aD.x * uH / max(-mv.z, 0.3), 420.0) * step(0.001, aC.a);
          vC.a *= smoothstep(0.5, 2.2, -mv.z);
          vLs = 0.0;
          if (uBeamOrigin.w > 0.0) {
            vec3 q = position - uBeamOrigin.xyz;
            float h = max(dot(q, uBeamDirection.xyz), 0.1);
            vLs = uBeamOrigin.w * (1.0 - smoothstep(0.72, 1.18,
              length(q - uBeamDirection.xyz * h) / (h * uBeamDirection.w)));
          }
          vC.a *= mix(1.0, mix(0.42, 1.0, min(vLs * 2.0, 1.0)), uNight * step(aD.z, 2.5));
          if (uClearZone.w > 0.5) {
            vec3 d = uClearZone.xyz - cameraPosition;
            vec3 p = position - cameraPosition;
            float t = dot(p, d) / dot(d, d);
            float j = length(p - d * clamp(t, 0.0, 1.0)) - aD.x * 0.3;
            vC.a *= mix(1.0, mix(0.3, 1.0, smoothstep(0.25, 1.3, j)), smoothstep(1.06, 0.92, t));
          }
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec4 vC, vD;
        varying float vLs;
        varying vec3 vFogDir;
        uniform float fogDensity;
        uniform vec3 uL;
        ${GLSL_SKY}
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float c = cos(vD.y);
          float s = sin(vD.y);
          q = mat2(c, -s, s, c) * q;
          float r = length(q) * 2.0;
          float n = texture2D(uTexture, q * 0.33 + vD.w).r;
          float a;
          vec3 col = vC.rgb * (uL + vLs * vec3(0.8, 0.88, 1.0));
          if (vD.z < 0.5) {
            float m = texture2D(uTexture, q * 0.85 + vD.w * 3.0).g;
            a = smoothstep(1.0, 0.05, r + (n - 0.5) * 0.75 + (m - 0.5) * 0.55);
            a *= a * (3.0 - 2.0 * a);
            col *= 0.74 + 0.42 * (1.0 - gl_PointCoord.y) + 0.3 * (m - 0.5);
            col += uSun * 0.09 * (1.0 - gl_PointCoord.y);
            col = min(col, vec3(0.93));
          } else if (vD.z < 1.5) {
            float an = atan(q.y, q.x);
            float e = 0.62 + 0.3 * sin(an * 3.0 + vD.w * 20.0) + 0.16 * sin(an * 5.0 + vD.w * 47.0);
            a = smoothstep(e, e - 0.14, r * 1.05);
            col *= 0.55 + 0.55 * smoothstep(0.6, -0.4, (gl_PointCoord.y - 0.5) * 2.0 + (n - 0.5)) + 0.35 * n;
          } else if (vD.z < 2.5) {
            vec2 g = q * vec2(1.5, 1.0);
            float k = texture2D(uTexture, g * 0.3 + vD.w).r * 0.55
              + texture2D(uTexture, g * 0.95 + vD.w * 2.0).g * 0.45;
            float rr = r + (texture2D(uTexture, q / max(length(q), 0.001) * 0.09 + vD.w).r - 0.5) * 0.95;
            float body = smoothstep(0.95, 0.15, rr) * smoothstep(0.3, 0.66, k + (1.0 - r) * 0.22);
            vec2 c = floor(q * 13.0);
            vec2 f = fract(q * 13.0) - 0.5;
            vec2 h = fract(sin(vec2(dot(c, vec2(12.9, 78.2)), dot(c, vec2(39.3, 11.1))) + vD.w * 50.0) * 43758.5);
            float sp = smoothstep(0.34 * h.x, 0.34 * h.x - 0.12, length(f - (h - 0.5) * 0.5)) * step(0.62, h.y)
              * smoothstep(1.0, 0.5, r);
            a = max(body * 0.92, sp);
            col = mix(col * 0.7, col * 1.18 + 0.05, smoothstep(0.38, 0.72, k + (0.5 - gl_PointCoord.y) * 0.35));
          } else if (vD.z < 3.5) {
            float e = abs(r - 0.72);
            a = smoothstep(0.2, 0.0, e) * 0.7;
          } else {
            vec2 g = q * vec2(1.25, 1.0);
            float k = texture2D(uTexture, g * 0.42 + vD.w).r * 0.5
              + texture2D(uTexture, g * 1.35 + vD.w * 2.0).g * 0.5;
            float rr = r + (texture2D(uTexture, q / max(length(q), 0.001) * 0.1 + vD.w).r - 0.5) * 0.85;
            float m = smoothstep(1.0, 0.1, rr) * smoothstep(0.28, 0.72, k + (1.0 - r) * 0.2);
            float sp = 0.0;
            for (int i = 0; i < 2; i++) {
              vec2 u = q * (i == 0 ? 16.0 : 29.0) + vD.w * float(i + 3) * 7.0;
              vec2 c2 = floor(u);
              vec2 f = fract(u) - 0.5;
              vec2 h = fract(sin(vec2(dot(c2, vec2(12.9, 78.2)), dot(c2, vec2(39.3, 11.1))) + vD.w * 50.0)
                * 43758.5);
              sp = max(sp, smoothstep(0.34 * h.x + 0.05, 0.34 * h.x - 0.12,
                length((f - (h - 0.5) * 0.55) * vec2(1.0, 0.66))) * step(0.5, h.y) * (0.55 + 0.45 * h.x)
                  * smoothstep(1.02, 0.45, r));
            }
            a = max(m * 0.7, sp * 0.85);
            col = mix(col * 0.86, col * 1.22 + 0.07,
              clamp(sp + smoothstep(0.45, 0.75, k) * 0.5 + (0.5 - gl_PointCoord.y) * 0.35, 0.0, 1.0));
          }
          a *= vC.a;
          if (a < 0.012) discard;
          float l = length(vFogDir);
          float f = 1.0 - exp(-pow(fogDensity * l, 1.35));
          vec3 d = vFogDir / l;
          d.y = max(d.y, 0.0) * 0.5 + 0.015;
          gl_FragColor = vec4(mix(col, skyBase(normalize(d)) * uFogTint, f), a);
        }
      `,
    });
    this.mesh = new THREE.Points(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  add(x, y, z, vx, vy, vz, o) {
    const p = this.pool[this.next];
    this.next = (this.next + 1) % this.capacity;
    Object.assign(p, {
      x,
      y,
      z,
      vx,
      vy,
      vz,
      l: o.life,
      lifespan: o.life,
      s: o.size,
      growth: o.grow || 0,
      c: o.col,
      a: o.a,
      k: o.kind || 0,
      g: o.g || 0,
      drag: o.drag || 0,
      r: Math.random() * 6.28,
      spin: (Math.random() - 0.5) * (o.spin || 1),
      sd: Math.random(),
      floor: o.floor,
    });
  }

  update(dt, cam, H, fog, wind) {
    this.uniforms.uH.value = H / Math.tan(cam.fov / 114.6) / 2;
    this.uniforms.fogDensity.value = fog;
    const A = this.sizes.array;
    const C = this.colors.array;
    const D = this.shapes.array;

    for (let i = 0; i < this.capacity; i++) {
      const p = this.pool[i];
      const j = i * 4;

      if (p.l <= 0) {
        C[j + 3] = 0;
        continue;
      }

      p.l -= dt;
      const e = Math.exp(-p.drag * dt);
      p.vx = p.vx * e + wind * (p.drag > 0.5 ? dt * 0.9 : 0);
      p.vy = p.vy * e - p.g * dt;
      p.vz *= e;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      if (p.floor !== undefined && p.y < p.floor && p.vy < 0) {
        p.y = p.floor;
        p.vy = 0;
        p.vx *= 0.4;
        p.vz *= 0.4;
        p.l = Math.min(p.l, 0.12);
      }

      p.s += p.growth * dt;
      p.r += p.spin * dt;
      const t = Math.max(0, p.l / p.lifespan);
      A[i * 3] = p.x;
      A[i * 3 + 1] = p.y;
      A[i * 3 + 2] = p.z;
      C[j] = p.c[0];
      C[j + 1] = p.c[1];
      C[j + 2] = p.c[2];
      C[j + 3] = p.a * (p.k ? Math.min(1, t * 2.2) : Math.min(1, t * 1.4) * Math.min(1, (1 - t) * 9 + 0.45));
      D[j] = p.s;
      D[j + 1] = p.r;
      D[j + 2] = p.k;
      D[j + 3] = p.sd;
    }

    this.sizes.needsUpdate = this.colors.needsUpdate = this.shapes.needsUpdate = true;
  }

  clear() {
    this.pool.forEach(p => {
      p.l = 0;
    });
  }
}
