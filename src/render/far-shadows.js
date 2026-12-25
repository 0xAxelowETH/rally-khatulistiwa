// Second, coarse shadow map for trees far from the car.
import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { uniforms } from './uniforms.js';

const RANGE = 118;
const DEPTH = 460;
const SMALL =
  /^(person|planks|span|gravel|tyres$|clock|arrow|grass|fern|tallGrass|taro|twig|drift|palmFruit|rock|bush|pandanus|stump|grove|fire|smoke)/;

function VERTEX(d) {
  return /* glsl */ `
    varying vec2 vQ;
    void main() {
      vQ = uv;
      vec4 p = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      p = instanceMatrix * p;
    #endif
      p = modelMatrix * p;
      p.y -= ${d.toFixed(2)};
      gl_Position = projectionMatrix * viewMatrix * p;
    }
  `;
}

function solidDepthMaterial(d) {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX(d),
    fragmentShader: /* glsl */ `
      varying vec2 vQ;
      void main() {
        gl_FragColor = vec4(1.0);
      }
    `,
    side: THREE.DoubleSide,
    colorWrite: false,
  });
}

// Placeholder until the first map is ready. Its type must match (depth with comparison), otherwise the
// graphics card rejects it.
const emptyShadowMap = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
emptyShadowMap.compareFunction = THREE.LessEqualCompare;
emptyShadowMap.magFilter = emptyShadowMap.minFilter = THREE.LinearFilter;
emptyShadowMap.needsUpdate = true;
uniforms.uFarShadowMap.value = emptyShadowMap;

export class FarShadows {
  constructor(world, renderer, quality) {
    this.world = world;
    this.renderer = renderer;
    const n = (this.size = quality.detailDistance > 40 ? 2048 : 1024);
    this.strength = 0;
    this.front = -1;
    this.queue = null;
    this.center = null;
    this.matrices = [new THREE.Matrix4(), new THREE.Matrix4()];

    this.targets = [0, 1].map(() => {
      const texture = new THREE.DepthTexture(n, n, THREE.UnsignedIntType);
      texture.compareFunction = THREE.LessEqualCompare;
      texture.magFilter = texture.minFilter = THREE.LinearFilter;
      return new THREE.WebGLRenderTarget(n, n, {
        depthTexture: texture,
        format: THREE.RedFormat,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
      });
    });

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, DEPTH);
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.depthMaterials = {
      solidDepthMaterial: solidDepthMaterial(0),
      ground: solidDepthMaterial(1.1),
      mesh: solidDepthMaterial(0),
    };

    // Single and instanced objects use separate materials so the program is not looked up again.
    this.leaf = new Map();
    this.groups = [];
    const near = new Map(world.near.map(d => [d.m, d.lo]));

    for (const chunk of world.chunks) {
      const group = new THREE.Group();
      group.userData = { x: chunk.x, z: chunk.z, r: 68 };
      const mesh = new THREE.Mesh(chunk.m.geometry, this.depthMaterials.ground);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);

      for (const m of chunk.inst) {
        const userData = m.userData;
        const nm = userData.name || '';

        if (!userData.cast || SMALL.test(nm)) {
          continue;
        }

        const e = new THREE.InstancedMesh(userData.lo || userData.hi, this.depthMaterialFor(m.material), 1);
        e.instanceMatrix = userData.B ? new THREE.InstancedBufferAttribute(userData.B, 16) : m.instanceMatrix;
        e.count = userData.B ? userData.B.length / 16 : m.count;
        e.boundingSphere = m.boundingSphere;
        e.matrixAutoUpdate = false;
        group.add(e);
      }

      this.groups.push(group);
    }

    for (const m of world.group.children) {
      if (m.isMesh && !m.isInstancedMesh && m.castShadow) {
        const q0 = near.get(m) || m.geometry;
        if (!q0.boundingSphere) {
          q0.computeBoundingSphere();
        }

        const boundingSphere = q0.boundingSphere;
        if (boundingSphere.radius < 2.2) {
          continue;
        }

        m.updateMatrixWorld(true);
        const mesh = new THREE.Mesh(q0, this.depthMaterials.mesh);
        const p = boundingSphere.center.clone().applyMatrix4(m.matrixWorld);
        mesh.matrixAutoUpdate = false;
        mesh.matrixWorld.copy(m.matrixWorld);
        mesh.matrix.copy(m.matrixWorld);
        const group = new THREE.Group();
        group.userData = { x: p.x, z: p.z, r: boundingSphere.radius };
        group.add(mesh);
        this.groups.push(group);
      }
    }

    this.scene.add(...this.groups);
    this.scene.updateMatrixWorld(true);

    for (const g of this.groups) {
      g.visible = false;
    }

    uniforms.uFarShadow.value.set(0, 0, 0, 0);
  }

  depthMaterialFor(m) {
    const map = m.map;
    if (!map || !m.alphaTest) {
      return this.depthMaterials.solidDepthMaterial;
    }

    let q = this.leaf.get(map);
    if (!q) {
      this.leaf.set(
        map,
        (q = new THREE.ShaderMaterial({
          uniforms: { t: { value: map } },
          vertexShader: VERTEX(0),
          fragmentShader: /* glsl */ `
            varying vec2 vQ;
            uniform sampler2D t;
            void main() {
              if (texture2D(t, vQ).a < 0.34) discard;
              gl_FragColor = vec4(1.0);
            }
          `,
          side: THREE.DoubleSide,
          colorWrite: false,
        }))
      );
    }

    return q;
  }

  /**
   * Prepares the light direction, the frustum and the list of chunks whose shadow can fall near the
   * centre.
   */
  begin(x, y, z) {
    const D = uniforms.uSunDirection.value;
    const el = Math.asin(clamp(D.y, 0.06, 1));
    const A = vec3(D.z, 0, -D.x).normalize();
    const B = vec3(0, 0, 0).crossVectors(D, A);
    const size = this.size;
    const H = RANGE * Math.sin(el) + 20 * Math.cos(el);
    const sa = (2 * RANGE) / size;
    const sb = (2 * H) / size;
    const a = Math.round((x * A.x + z * A.z) / sa) * sa;
    const b = Math.round((x * B.x + y * B.y + z * B.z) / sb) * sb;
    const d = x * D.x + y * D.y + z * D.z + DEPTH / 2;
    const camera = this.camera;
    camera.left = -RANGE;
    camera.right = RANGE;
    camera.top = H;
    camera.bottom = -H;
    camera.updateProjectionMatrix();
    camera.matrixWorld
      .makeBasis(A, B, D)
      .setPosition(A.x * a + B.x * b + D.x * d, B.y * b + D.y * d, A.z * a + B.z * b + D.z * d);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const i = (this.active = this.front === 0 ? 1 : 0);
    this.matrices[i]
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    const jb = Math.min(130, 18 / Math.tan(el));

    this.queue = this.groups.filter(g => {
      const userData = g.userData;
      return Math.hypot(userData.x - x, userData.z - z) < RANGE + userData.r + jb;
    });

    this.chunksPerStep = Math.max(1, Math.ceil(this.queue.length / 7));
    this.needsClear = 1;
    this.center = [x, z, D.x, D.y, D.z];
  }

  renderNext(all) {
    const renderer = this.renderer;
    const L = this.queue.splice(0, all ? 1e4 : this.chunksPerStep);
    const t = renderer.getRenderTarget();
    const autoUpdate = renderer.shadowMap.autoUpdate;
    const autoClear = renderer.autoClear;

    for (const g of L) {
      g.visible = true;
    }

    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.targets[this.active]);

    if (this.needsClear) {
      renderer.clear();
      this.needsClear = 0;
    }

    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(t);
    renderer.shadowMap.autoUpdate = autoUpdate;
    renderer.autoClear = autoClear;

    for (const g of L) {
      g.visible = false;
    }

    if (!this.queue.length) {
      this.queue = null;
      this.front = this.active;
      uniforms.uFarShadowMap.value = this.targets[this.active].depthTexture;
      uniforms.uFarShadowMatrix.value.copy(this.matrices[this.active]);
      uniforms.uFarShadow.value.set(1, 1.0 / DEPTH, 0.8 / this.size, uniforms.uFarShadow.value.w);
    }
  }

  /**
   * Called every frame with the camera position and direction; `force` draws everything at once (race
   * start, or a large camera jump).
   */
  update(cam, dir, force) {
    const track = this.world.track;
    const x = cam.x + dir.x * 74;
    const z = cam.z + dir.z * 74;
    const D = uniforms.uSunDirection.value;
    const center = this.center;
    const y = track.grid(x, z);
    const g = center ? Math.hypot(center[0] - x, center[1] - z) : 1e9;
    const sunMoved =
      !center || Math.abs(center[2] - D.x) + Math.abs(center[3] - D.y) + Math.abs(center[4] - D.z) > 0.002;

    if (force || sunMoved || g > 70) {
      this.queue = null;
      this.begin(x, y, z);
      this.renderNext(true);
      return;
    }

    if (this.queue) {
      this.renderNext();
    } else if (g > 14) {
      this.begin(x, y, z);
      this.renderNext();
    }
  }

  dispose() {
    this.targets.forEach(q => {
      q.depthTexture.dispose();
      q.dispose();
    });

    this.scene.traverse(o => {
      if (o.isInstancedMesh) {
        o.dispose();
      }
    });
    for (const k in this.depthMaterials) {
      this.depthMaterials[k].dispose();
    }

    this.leaf.forEach(m => m.dispose());
    uniforms.uFarShadowMap.value = emptyShadowMap;
    uniforms.uFarShadow.value.x = 0;
  }
}
