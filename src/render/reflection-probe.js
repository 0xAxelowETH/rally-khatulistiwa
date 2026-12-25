// Cube map of the surroundings of the car, for reflections on paint and glass.
import * as THREE from 'three';
import { uniforms } from './uniforms.js';

export class ReflectionProbe {
  constructor(r, n = 128) {
    this.renderer = r;
    this.target = new THREE.WebGLCubeRenderTarget(n, {
      type: THREE.UnsignedByteType,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
    });
    this.target.isXRRenderTarget = true;
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.target.texture.internalFormat = 'RGBA8';

    // 170 m is enough on phones: far fewer objects have to be redrawn for the reflections.
    this.cubeCamera = new THREE.CubeCamera(0.3, n > 150 ? 420 : 170, this.target);
    this.cubeCamera.coordinateSystem = r.coordinateSystem;
    this.cubeCamera.updateCoordinateSystem();
    this.faceIndex = 0;
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: false,
      uniforms: { ...uniforms, t: { value: this.target.texture } },
      vertexShader: /* glsl */ `
        varying vec3 vD;
        void main() {
          vD = position;
          vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
          gl_Position = p.xyww;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vD;
        uniform samplerCube t;
        uniform vec3 uSun, uSunDirection;
        void main() {
          vec3 d = normalize(vD);
          vec3 c = pow(textureCube(t, d).rgb, vec3(2.2));
          float l = max(c.r, max(c.g, c.b));
          c *= 1.12 + 1.5 * smoothstep(0.62, 1.0, l);
          c += uSun * uSun * pow(max(dot(d, uSunDirection), 0.0), 260.0) * 9.0;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
    this.scene = new THREE.Scene();
    this.scene.background = {};

    // See makeEnvironment in game/lighting.js.
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** One face per call; returns true once all six faces are fresh. */
  face(scene, x, y, z, hide) {
    const renderer = this.renderer;
    const shadowMap = renderer.shadowMap;
    const was = shadowMap.autoUpdate;
    const vis = hide.map(o => o.visible);
    const ss = uniforms.uReflections.value;
    const tm = renderer.getRenderTarget();

    if (this.faceIndex === 0) {
      this.cubeCamera.position.set(x, y, z);
      this.cubeCamera.updateMatrixWorld(true);
    }

    hide.forEach(o => {
      o.visible = false;
    });
    shadowMap.autoUpdate = false;
    uniforms.uReflections.value = 0;
    renderer.setRenderTarget(this.target, this.faceIndex);
    renderer.clear();
    renderer.render(scene, this.cubeCamera.children[this.faceIndex]);
    renderer.setRenderTarget(tm);
    shadowMap.autoUpdate = was;
    uniforms.uReflections.value = ss;
    hide.forEach((o, i) => {
      o.visible = vis[i];
    });
    this.faceIndex = (this.faceIndex + 1) % 6;

    return this.faceIndex === 0;
  }
}
