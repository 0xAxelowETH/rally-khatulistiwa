// Assembles a car from its model: body, glass, lamps, wheels, damage and cockpit.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { clamp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { CARS } from '../physics/cars.js';
import { patchMaterial, replaceInShader } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';
import { applyCrackedGlass, createBodyMaterial } from './body-material.js';
import { isCarReady, modelKey, models, paintKey, paintTextures, SOLID_MATERIALS } from './car-assets.js';
import { Cockpit } from './cockpit.js';
import { isCockpitReady } from './cockpit-assets.js';
import { applyDentDeform, DamageVisuals, loadDamageTextures } from './damage-visuals.js';
import { buildFallbackCar } from './fallback/fallback-car.js';
import { CAR_SCHEMES, hexToLinear, PAINT_SCHEMES } from './paint-schemes.js';
import { Wipers } from './wipers.js';

/** The glint on the glass stays bright even though the glass is transparent. */
function brightenGlint(shader) {
  return replaceInShader(
    shader,
    'fragmentShader',
    '#include <opaque_fragment>',
    /* glsl */ `
      {
        vec3 sp = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        float s = clamp(max(sp.r, max(sp.g, sp.b)), 0.0, 1.0);
        float a = diffuseColor.a;
        float a2 = a + (1.0 - a) * s;
        outgoingLight = (max(outgoingLight - sp, vec3(0.0)) * a + sp) / max(a2, 0.001);
        diffuseColor.a = a2;
      }

      #include <opaque_fragment>
    `
  );
}

// Broken lamps: that side goes dark and its lens cracks white.
const SIDE_HEALTH_GLSL = /* glsl */ `
  (vOb.z > 0.0 ? (vOb.x > 0.0 ? uLampHealth.x : uLampHealth.y)
    : (vOb.x > 0.0 ? uLampHealth.z : uLampHealth.w))
`;

function passObjectPosition(shader) {
  replaceInShader(shader, 'vertexShader', '#include <common>', '#include <common>\nvarying vec3 vOb;');
  replaceInShader(
    shader,
    'vertexShader',
    '#include <begin_vertex>',
    '#include <begin_vertex>\nvOb = position;'
  );
  replaceInShader(
    shader,
    'fragmentShader',
    '#include <common>',
    /* glsl */ `
      #include <common>
      varying vec3 vOb;
      uniform vec4 uLampHealth;
      uniform sampler2D uSoilDetail;
    `
  );
}

function dimBrokenLamps(shader) {
  passObjectPosition(shader);
  replaceInShader(
    shader,
    'fragmentShader',
    '#include <emissivemap_fragment>',
    /* glsl */ `
      #include <emissivemap_fragment>
      {
        float n = ${SIDE_HEALTH_GLSL};
        totalEmissiveRadiance *= n;
        diffuseColor.rgb *= 0.25 + 0.75 * n;
      }
    `
  );
}

function crackedLens(shader) {
  passObjectPosition(shader);
  replaceInShader(
    shader,
    'fragmentShader',
    '#include <color_fragment>',
    /* glsl */ `
      #include <color_fragment>
      {
        float p = 1.0 - ${SIDE_HEALTH_GLSL};
        float r = texture2D(uSoilDetail, vOb.xy * 2.3 + vOb.z * 0.7).r;
        float b = step(0.42, texture2D(uSoilDetail, vOb.xy * 0.9 + vOb.z * 0.4 + 0.3).b);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.74, 0.76), p * r);
        diffuseColor.a = mix(diffuseColor.a, mix(0.05, 0.3 + 0.65 * r, b), p);
      }
    `
  );
}

const PANEL_KEYS = [
  'bonnet',
  'frontBumper',
  'rearBumper',
  'wing',
  'leftMirror',
  'rightMirror',
  'innards',
  'bootGlass',
];

function buildModelledCar(id, paint, low) {
  const sp = CARS.find(q => q.id === id);
  const D = models[modelKey(id, low)];
  const info = D.i;
  const sk = PAINT_SCHEMES[CAR_SCHEMES[id][paint % CAR_SCHEMES[id].length]];
  const gb = paintTextures[paintKey(id, paint)];
  gb.n++;

  const own = {
    uHit: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) },
    uDirt: { value: 0 },
    uDirtColor: { value: new THREE.Color('#5a2f1c') },
    uDentField: { value: null },
    uScarField: { value: null },
    uDamaged: { value: 0 },
    uLampHealth: { value: new THREE.Vector4(1, 1, 1, 1) },
    uInterior: { value: vec3(0, 9, 9) },
  };

  const group = new THREE.Group();
  const chassis = new THREE.Group();
  const M = {};
  const texture = gb.texture;
  group.add(chassis);
  const color = SOLID_MATERIALS.slice();
  color[13] = [hexToLinear(sk[5]), 0.34, 0.45, 1.1];
  color[15] = [
    hexToLinear(/^(sun|emerald)$/.test(CAR_SCHEMES[id][paint % CAR_SCHEMES[id].length]) ? sk[4] : sk[3]),
    0.4,
    0,
    0.6,
  ];
  M.paint = createBodyMaterial(
    new THREE.MeshPhysicalMaterial({
      map: texture,
      color: '#dcdcdc',
      roughness: 0.36,
      metalness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.035,
      envMapIntensity: 0.85,
      side: THREE.DoubleSide,
    }),
    'car-paint',
    own,
    1,
    'paint'
  );
  M.rubber = createBodyMaterial(
    new THREE.MeshStandardMaterial({
      map: texture,
      color: '#dcdcdc',
      roughness: 0.72,
      metalness: 0,
      envMapIntensity: 0.7,
      side: THREE.DoubleSide,
    }),
    'car-rubber',
    own,
    1.1,
    'paint'
  );
  M.solid = createBodyMaterial(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
      metalness: 0,
      envMapIntensity: 0.9,
      side: THREE.DoubleSide,
    }),
    'car-solid',
    own,
    1,
    'solid'
  );

  M.glass = patchMaterial(
    new THREE.MeshStandardMaterial({
      color: '#070b0d',
      roughness: 0.03,
      metalness: 0,
      envMapIntensity: 1.5,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
    shader => {
      applyDentDeform(shader);
      applyCrackedGlass(shader);
      brightenGlint(shader);
    },
    'car-glass',
    own
  );

  const clearPlastic = (c, o) =>
    patchMaterial(
      new THREE.MeshStandardMaterial({
        color: c,
        roughness: 0.04,
        metalness: 0,
        envMapIntensity: 1.3,
        transparent: true,
        opacity: o,
        depthWrite: false,
      }),
      shader => {
        applyDentDeform(shader);
        brightenGlint(shader);
        crackedLens(shader);
      },
      'car-lamp_lens',
      own
    );
  M.lamp_lens = clearPlastic('#dfe6ea', 0.06);
  M.lamp_lens_rear = clearPlastic('#5c0606', 0.62);
  const glow = (c, i) =>
    patchMaterial(
      new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.25 }),
      shader => {
        applyDentDeform(shader);
        dimBrokenLamps(shader);
      },
      'car-lamps',
      own
    );
  M.lamps = glow('#f4f8ff', 1.2);
  M.brake = glow('#ff1a0c', 0.6);

  const geometry = (d, copies) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(copies ? d.p.slice() : d.p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(copies ? d.n.slice() : d.n, 3));
    g.setAttribute('aAo', new THREE.BufferAttribute(d.ao, 1, true));
    g.setIndex(new THREE.BufferAttribute(d.ix, 1));

    if (d.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(d.x, 2, true));
    } else {
      const n = d.x.length;
      const c = new Float32Array(n * 3);
      const r = new Uint8Array(n * 4);

      for (let i = 0; i < n; i++) {
        const w = color[d.x[i]];
        c.set(w[0], i * 3);
        r[i * 4] = w[1] * 255;
        r[i * 4 + 1] = w[2] * 255;
        r[i * 4 + 2] = w[3] * 127;
        r[i * 4 + 3] = 255;
      }

      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.setAttribute('aRm', new THREE.BufferAttribute(r, 4, true));
    }

    return g;
  };

  const attach = (B, ke, copies, wheel, bay = 1) => {
    for (const k in B) {
      const e = new THREE.Mesh(geometry(B[k], copies), M[k]);
      e.castShadow = !!bay && (k === 'paint' || (k === 'solid' && bay > 0));
      e.renderOrder = k === 'glass' ? 3 : k === 'lamp_lens' || k === 'lamp_lens_rear' ? 2 : 0;

      if (wheel) {
        e.userData.wheel = 1;
      }

      ke.add(e);
    }
  };

  attach(D.body, chassis, false);
  const panel = {};

  for (const k of PANEL_KEYS) {
    if (D[k]) {
      const g = (panel[k] = new THREE.Group());
      attach(D[k], g, false, 0, /^(bonnet|frontBumper|rearBumper|wing)$/.test(k) ? -1 : 0);
      chassis.add(g);
    }
  }

  if (panel.innards) {
    panel.innards.visible = false;
  }

  const pod = new THREE.Group();
  attach(D.lampPod, pod, true);
  pod.visible = false;
  chassis.add(pod);

  const wheels = [0, 1, 2, 3].map(i => {
    const st = new THREE.Group();
    const sg = new THREE.Group();
    const mg = new THREE.Group();
    const kg = new THREE.Group();
    const kn = i % 2;
    st.add(sg, kg);
    sg.add(mg);
    attach(D.wheel, mg, false, 1);
    attach(D.caliper, kg, false, 1);

    if (kn) {
      mg.rotation.y = Math.PI;
    }

    kg.rotation.set(i < 2 !== !!kn ? Math.PI : 0, kn ? Math.PI : 0, 0);
    st.position.set(kn ? -sp.trackWidth : sp.trackWidth, sp.r, sp.axleZ[i >> 1]);
    chassis.add(st);

    return { steerGroup: st, spinGroup: sg };
  });

  // Lamp glow and contact shadow.
  const [c, x] = createCanvas(64, 64);
  const gradient = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.2, 'rgba(255,255,255,.5)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,.12)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gradient;
  x.fillRect(0, 0, 64, 64);
  const gt = new THREE.CanvasTexture(c);

  const flare = (col, [X, Y, Z], s) => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: gt,
        color: col,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0,
        fog: false,
      })
    );
    sprite.position.set(X, Y, Z);
    sprite.scale.setScalar(s);
    chassis.add(sprite);

    return sprite;
  };

  const fF = info.lm.slice(0, 2).map(([X, Y, Z]) => flare('#fff0cc', [X, Y, Z + 0.12], 1.3));
  const fB = info.brake.map(p => flare('#ff2a14', [p[0], p[1], p[2] - 0.14], 0.8));
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, (info.zf - info.zr) * 1.2),
    new THREE.MeshBasicMaterial({
      map: gt,
      color: 0,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  group.add(mesh);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const nU = vec3(0, 1, 0);
  const Y1 = vec3(0, 1, 0);
  const X1 = vec3(1, 0, 0);
  const rsk = new DamageVisuals(own, chassis, panel, info, sp);
  const wp = info.kd ? new Wipers(chassis, info) : null;
  let cockpit = null;
  loadDamageTextures();

  return {
    group,
    chassis,
    wheels,
    M,
    uniforms: own,
    lampPod: pod,
    spec: sp,
    shape: { roof: info.bonnet[2] + 0.3, cowl: info.bonnet[1] + 0.2 },
    blob: mesh,
    exhaust: vec3(info.ex[0], info.ex[1], info.ex[2] - 0.12),
    isModelled: 1,
    damageVisuals: rsk,
    panel,
    wipers: wp,
    repair: () => rsk.repair(),
    get cockpit() {
      return cockpit;
    },
    // Detailed interior: fitted as soon as its file is ready.
    ensureCockpit() {
      return cockpit || (isCockpitReady(id, low) ? (cockpit = new Cockpit(chassis, id, low, sk, wp)) : null);
    },
    interior(v) {
      if (cockpit) {
        cockpit.setVisible(v);
        const j = cockpit.info.jk;
        own.uInterior.value.set(v ? 1 : 0, j[1] - 0.05, j[0] + 0.09);
      }

      if (panel.bootGlass) {
        panel.bootGlass.visible = !v || !cockpit;
      }

      const outside = !v || !cockpit;
      for (const k of ['wing', 'rearBumper']) {
        if (panel[k] && panel[k].parent === chassis) {
          panel[k].visible = outside;
        }
      }

      fF.forEach(s => {
        s.userData.hiddenInCockpit = !outside;
      });
    },
    setMud(v, col) {
      own.uDirt.value = v < 0.3 ? v : 0.3 + (v - 0.3) * 0.42;
      if (col) {
        own.uDirtColor.value.set(col);
      }
    },
    lights(on, brake) {
      M.lamps.emissiveIntensity = on ? 4 : 1.1;
      M.brake.emissiveIntensity = brake ? 11 : on ? 4.5 : 0.6;
      const lu = own.uLampHealth.value;

      fF.forEach((s, i) => {
        s.material.opacity = on ? 0.85 : 0;
        s.visible = on && !s.userData.hiddenInCockpit && (info.lm[i][0] > 0 ? lu.x : lu.y) > 0;
      });

      fB.forEach((s, i) => {
        s.visible = (brake || on) && (info.brake[i][0] > 0 ? lu.z : lu.w) > 0;
        s.material.opacity = brake ? 0.9 : 0.5;
      });
    },
    sync(c, x = c.x, y = c.y, z = c.z) {
      const left = c.left;
      const u = c.up;
      const forward = c.forward;
      matrix.set(
        left[0],
        u[0],
        forward[0],
        0,
        left[1],
        u[1],
        forward[1],
        0,
        left[2],
        u[2],
        forward[2],
        0,
        0,
        0,
        0,
        1
      );
      chassis.quaternion.setFromRotationMatrix(matrix);
      group.position.set(x, y, z);

      wheels.forEach((w, i) => {
        const k = c.wheels[i];
        w.steerGroup.position.y = sp.r + clamp(k.compression - c.staticCompression, -0.13, 0.15);
        w.steerGroup.rotation.y = i < 2 ? c.steer : 0;
        w.spinGroup.rotation.x = k.rotation;
      });

      const h = (c.wheels[0].y + c.wheels[1].y + c.wheels[2].y + c.wheels[3].y) / 4 - y;
      mesh.position.y = h + 0.03;
      nU.set(c.nx || 0, 1, c.nz || 0).normalize();
      quaternion.setFromUnitVectors(Y1, nU);
      mesh.quaternion
        .setFromAxisAngle(X1, -Math.PI / 2)
        .premultiply(new THREE.Quaternion().setFromAxisAngle(Y1, c.yaw))
        .premultiply(quaternion);
      mesh.material.opacity = 0.62 * clamp(1 + h * 1.2, 0.1, 1) * (1 - 0.35 * uniforms.uNight.value);
    },
    dispose() {
      gb.n--;
      for (const k in panel) {
        if (panel[k].parent !== chassis) {
          chassis.add(panel[k]);
        }
      }

      rsk.dispose();
      if (cockpit) {
        cockpit.dispose();
      }

      if (wp) {
        wp.dispose();
      }

      group.traverse(o => {
        if (o.geometry) {
          o.geometry.dispose();
        }
      });
      for (const k in M) {
        M[k].dispose();
      }

      gt.dispose();
      group.removeFromParent();
    },
  };
}

export function buildCar(id, paint, number = '88', low = false) {
  return isCarReady(id, paint, low) && CAR_SCHEMES[id]
    ? buildModelledCar(id, paint, low)
    : isCarReady(id, paint, !low) && CAR_SCHEMES[id]
      ? buildModelledCar(id, paint, !low)
      : buildFallbackCar(id, paint, number);
}
