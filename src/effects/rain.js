// Rain around the camera.
import * as THREE from 'three';
import { createRandom, lerp } from '../core/math.js';
import { uniforms } from '../render/uniforms.js';

export class Rain {
  constructor(scene, n) {
    const P = [];
    const K = [];
    const I = [];
    const random = createRandom(4);

    for (let i = 0; i < n; i++) {
      const a = [random(), random(), random()];
      const s = random();

      for (let k = 0; k < 4; k++) {
        P.push(...a);
        K.push(k & 1 ? 1 : -1, k > 1 ? 1 : 0, s);
      }

      const b = i * 4;
      I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geometry.setAttribute('aK', new THREE.Float32BufferAttribute(K, 3));
    geometry.setIndex(I);

    this.uniforms = {
      ...uniforms,
      uO: { value: new THREE.Vector3() },
      uV: { value: new THREE.Vector3(0, -11, 0) },
      uCameraVelocity: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Vector3(0.8, 0.87, 0.9) },
      uNearCut: { value: 0.5 },
    };

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aK;
        uniform vec3 uO, uV, uCameraVelocity;
        uniform float uRain, uNearCut;
        varying float vA;
        void main() {
          vec3 B = vec3(26.0, 15.0, 26.0);
          vec3 p = mod(position * B + uO * (0.85 + aK.z * 0.3) - cameraPosition, B) - B * 0.5;
          vec3 rel = uV - uCameraVelocity;
          vec3 st = rel * (0.012 + 0.01 * aK.z) * aK.y;
          vec3 w = p + cameraPosition - st;
          vec3 side = normalize(cross(rel, p));
          float d = length(p);
          w += side * aK.x * (0.0022 + 0.0009 * d);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
          vA = (1.0 - aK.y * 0.85) * smoothstep(13.0, 7.0, d) * smoothstep(uNearCut, uNearCut * 1.4 + 1.3, d)
            * step(aK.z, uRain * 1.02) * step(0.01, uRain);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vA;
        uniform vec3 uColor;
        uniform float uFlash;
        void main() {
          gl_FragColor = vec4(uColor * (1.0 + uFlash), vA * 0.34);
        }
      `,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  /** Keeps the number from growing without bound. */
  update(dt, cv) {
    const w = uniforms.uWind.value;
    this.uniforms.uV.value.set(w * 2.6, -10.5 - uniforms.uRain.value * 2, w * 0.8);
    this.uniforms.uO.value.addScaledVector(this.uniforms.uV.value, dt);
    this.uniforms.uCameraVelocity.value.copy(cv);
    const k = lerp(0.95, 0.3, uniforms.uNight.value);
    this.uniforms.uColor.value.set(0.82 * k, 0.88 * k, 0.92 * k);
    this.mesh.visible = uniforms.uRain.value > 0.02;

    if (!this.mesh.visible) {
      this.uniforms.uO.value.set(0, 0, 0);
    }
  }
}
