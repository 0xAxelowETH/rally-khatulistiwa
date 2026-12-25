// Drops and mud on the camera lens.
import * as THREE from 'three';
import { uniforms } from '../render/uniforms.js';

export class LensOverlay {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    this.count = 44;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.placement = new THREE.InstancedBufferAttribute(new Float32Array(this.count * 4), 4);
    this.appearance = new THREE.InstancedBufferAttribute(new Float32Array(this.count * 4), 4);
    geometry.setAttribute('aA', this.placement);
    geometry.setAttribute('aB', this.appearance);
    this.drops = Array.from({ length: this.count }, () => ({ l: 0 }));
    this.next = 0;
    this.uniforms = {
      ...uniforms,
      uCloudLight: { value: 1 },
      uColor: { value: new THREE.Vector3(0.3, 0.16, 0.1) },
    };
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aA, aB;
        varying vec2 vQ;
        varying vec4 vB;
        uniform float uCloudLight;
        void main() {
          vQ = position.xy;
          vB = aB;
          gl_Position = vec4(aA.xy + position.xy * vec2(aA.z / uCloudLight, aA.w), 0.0, 1.0);
          if (aB.y < 0.003) gl_Position = vec4(9.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vQ;
        varying vec4 vB;
        uniform sampler2D uTexture;
        uniform vec3 uColor, uZenith, uHorizon;
        void main() {
          float r = length(vQ);
          float an = atan(vQ.y, vQ.x);
          if (vB.x < 0.5) {
            vec2 dq = vec2(cos(an), sin(an));
            float n = texture2D(uTexture, dq * 0.055 + vB.z).r;
            float n2 = texture2D(uTexture, vQ * 0.35 + vB.z).g;
            float e = 0.34 + 0.5 * smoothstep(0.25, 0.85, n);
            vec2 g = vQ * 3.1 + vB.z * 9.0;
            vec2 gi = floor(g);
            float h = fract(sin(dot(gi, vec2(12.9, 78.2)) + vB.z * 40.0) * 43758.5);
            float h2 = fract(h * 91.7);
            vec2 gf = fract(g) - 0.5 - (vec2(h2, fract(h * 37.1)) - 0.5) * 0.62;
            // small specks are scattered instead of lined up
            float a = smoothstep(e, e - 0.16, r) + smoothstep(0.2 * h2, 0.2 * h2 - 0.07, length(gf)) * step(0.72,
              h) * smoothstep(1.0, 0.7, r);
            a = clamp(a, 0.0, 1.0) * vB.y;
            gl_FragColor = vec4(uColor * (0.6 + 0.8 * n2), a * 0.92);
          } else {
            float e = smoothstep(1.0, 0.78, r);
            vec3 c = mix(uHorizon * 0.95, uZenith * 0.45, smoothstep(-0.6, 0.8, vQ.y));
            float hi = smoothstep(0.34, 0.0, length(vQ - vec2(-0.32, 0.42)));
            float rim = smoothstep(0.45, 1.0, r);
            gl_FragColor = vec4(c + hi * 0.7, e * (rim * 0.42 + hi * 0.8 + 0.07) * vB.y);
          }
        }
      `,
    });
    const m2 = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: this.uniforms,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      vertexShader: material.vertexShader,
      fragmentShader: /* glsl */ `
        varying vec2 vQ;
        varying vec4 vB;
        uniform sampler2D uTexture;
        void main() {
          float r = length(vQ);
          if (vB.x < 0.5) {
            vec2 dq = vQ / max(r, 0.001);
            float n = texture2D(uTexture, dq * 0.055 + vB.z).r;
            float e = 0.3 + 0.52 * smoothstep(0.25, 0.85, n);
            vec2 g = vQ * 3.1 + vB.z * 9.0;
            vec2 gi = floor(g);
            float h = fract(sin(dot(gi, vec2(12.9, 78.2)) + vB.z * 40.0) * 43758.5);
            float h2 = fract(h * 91.7);
            vec2 gf = fract(g) - 0.5 - (vec2(h2, fract(h * 37.1)) - 0.5) * 0.62;
            float th = texture2D(uTexture, vQ * 0.3 + vB.z).g;
            float a = smoothstep(e, e - 0.2, r) * (0.55 + 0.5 * th)
              + smoothstep(0.2 * h2, 0.2 * h2 - 0.07, length(gf)) * step(0.72, h) * smoothstep(1.0, 0.7, r);
            gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(a, 0.0, 1.0) * vB.y);
          } else {
            float wb = texture2D(uTexture, vQ * 0.12 + vB.z).r - 0.5;
            r += wb * 0.35;
            float w = smoothstep(1.0, 0.72, r) * vB.y;
            vec2 n = vQ * (0.35 + 0.65 * r * r);
            gl_FragColor = vec4((n * 0.5 + 0.5) * w, w, 0.0);
          }
        }
      `,
    });
    const e = (this.mesh = new THREE.Mesh(geometry, material));
    e.frustumCulled = false;
    this.scene.add(e);
    this.material = [material, m2];
  }

  mode(map) {
    this.mesh.material = this.material[map ? 1 : 0];
  }

  add(k, x, y, s, life) {
    const d = this.drops[this.next];
    this.next = (this.next + 1) % this.count;
    Object.assign(d, {
      k,
      x,
      y,
      s,
      l: life,
      lifespan: life,
      z: Math.random(),
      v: 0,
      st: k ? 0.9 + Math.random() * 0.5 : 0.75 + Math.random() * 0.6,
    });
  }

  mud(n) {
    n = Math.max(1, (n * 0.55) | 0);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      const q = 0.45 + Math.random() * 0.75;
      this.add(
        0,
        Math.cos(a) * q,
        Math.sin(a) * q,
        0.035 + Math.pow(Math.random(), 2) * 0.16,
        2.2 + Math.random() * 2.6
      );
    }
  }

  update(dt, aspect) {
    this.uniforms.uCloudLight.value = aspect;
    const rain = uniforms.uRain.value;

    if (rain > 0.1 && Math.random() < rain * dt * 13) {
      this.add(
        1,
        Math.random() * 2 - 1,
        Math.random() * 2 - 0.8,
        0.009 + Math.pow(Math.random(), 3) * 0.045,
        1.6 + Math.random() * 2.4
      );
    }

    let on = false;
    this.drops.forEach((d, i) => {
      const A = this.placement.array;
      const B = this.appearance.array;
      const j = i * 4;

      if (d.l <= 0) {
        B[j + 1] = 0;
        return;
      }

      on = true;
      d.l -= dt * (d.k ? 1 : 1 + rain * 0.8);

      if (d.k) {
        d.v += dt * (d.s > 0.02 ? 0.5 : 0.08);
        d.y -= d.v * dt;
      } else {
        d.y -= dt * 0.012 * (1 + rain * 3);
      }

      const t = d.l / d.lifespan;
      A[j] = d.x;
      A[j + 1] = d.y;
      A[j + 2] = d.s;
      A[j + 3] = d.s * d.st * (d.k ? 1 + d.v * 0.8 : 1);
      B[j] = d.k;
      B[j + 1] = Math.min(1, t * 1.8);
      B[j + 2] = d.z;
    });

    this.enabled = on;
    this.placement.needsUpdate = this.appearance.needsUpdate = true;
  }

  clear() {
    this.drops.forEach(d => {
      d.l = 0;
    });
  }
}
