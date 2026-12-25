// Working machines: excavators, bulldozers, rollers, loaders and trucks with their work cycles.
import * as THREE from 'three';
import { createCanvas } from '../core/canvas.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { patchMaterial } from '../render/materials.js';
import { constructionAssets, createMachineMaterial, DEGREES, PI } from './construction-assets.js';
import { SITE_BUILDERS } from './construction-sites.js';

export function parsePath([x, y, a], code, closing) {
  a *= DEGREES;
  const P = [[x, y, a, 1]];
  const D = 0.25;

  for (let t of code.split(' ')) {
    const m = t[0] === '-' ? -1 : 1;
    if (m < 0) {
      t = t.slice(1);
    }

    const [p, q] = t.slice(1).split(':').map(Number);
    const L = t[0] === 's' ? p : p * q * DEGREES;
    const n = Math.max(1, Math.round(L / D));
    const h = L / n;
    const k = t[0] === 's' ? 0 : (t[0] === 'l' ? 1 : -1) / p;

    for (let i = 0; i < n; i++) {
      const am = a + (k * h) / 2;
      x += m * Math.cos(am) * h;
      y += m * Math.sin(am) * h;
      a += k * h;
      P.push([x, y, a, m, h]);
    }
  }

  const S = [0];
  for (let i = 1; i < P.length; i++) {
    S.push(S[i - 1] + P[i][4]);
  }

  const L = S[S.length - 1];
  return {
    L,
    at(q) {
      q = closing ? q - Math.floor(q / L) * L : clamp(q, 0, L);

      let i = Math.min(P.length - 2, Math.floor((q / L) * (P.length - 1)));
      while (i > 0 && S[i] > q) {
        i--;
      }

      while (i < P.length - 2 && S[i + 1] < q) {
        i++;
      }

      const f = (q - S[i]) / (S[i + 1] - S[i]);
      const A = P[i];
      const B = P[i + 1];

      return [lerp(A[0], B[0], f), lerp(A[1], B[1], f), lerp(A[2], B[2], f), B[3]];
    },
  };
}

export function ease(k) {
  return k * k * (3 - 2 * k);
}

function findKeyframe(K, t, T) {
  t = ((t % T) + T) % T;
  let i = 0;

  while (i < K.length - 1 && K[i + 1][0] <= t) {
    i++;
  }

  const A = K[i];
  const B = K[i + 1] || K[i];
  const k = B === A ? 0 : clamp((t - A[0]) / (B[0] - A[0] || 1), 0, 1);

  return { A, B, k: A.straight ? k : ease(k) };
}

function schedule(K, t, T) {
  const { A, B, k } = findKeyframe(K, t, T);
  return lerp(A[1], B[1], k);
}

export function L(a) {
  a.straight = 1;
  return a;
}

// Soft shadow under the body (width, length, z offset).
const FOOTPRINTS = {
  timber_truck: [3.5, 10.2, -0.1],
  dump: [3.5, 10, -0.1],
  mixer: [3.5, 10, -0.1],
  excavator: [3.9, 5.0, 0],
  bulldozer: [3.6, 5.2, 0.1],
  loader: [3.7, 6.6, -0.4],
  compactor: [3.1, 5.8, 0.1],
};
let blobGeometry = null;

function createBlobShadow() {
  const [c, g] = createCanvas(64, 64);
  const d = g.createImageData(64, 64);

  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const a = Math.abs(x - 31.5) / 32;
      const b = Math.abs(y - 31.5) / 32;
      const k = smoothstep(1, 0.42, a) * smoothstep(1, 0.7, b);
      d.data[(y * 64 + x) * 4 + 3] = 255 * 0.62 * k;
    }
  }

  g.putImageData(d, 0, 0);
  return patchMaterial(
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      toneMapped: false,
    }),
    null,
    'base'
  );
}

class Unit {
  constructor(assets, name, ad, bonnet, pose) {
    const D = (this.model = assets.m[name]);
    this.assets = assets;
    this.name = name;
    this.site = ad;
    this.bones = {};
    const count = D.b.length > 1;
    const e = (this.mesh = count
      ? new THREE.SkinnedMesh(D.hi, assets.material)
      : new THREE.Mesh(D.hi, assets.staticMaterial));

    const tl = D.b.map(([n, , x, y, z]) => {
      const bone = new THREE.Bone();
      bone.position.set(x, y, z);
      return (this.bones[n] = bone);
    });

    if (count) {
      D.b.forEach(([, i], k) => (i < 0 ? e : tl[i]).add(tl[k]));
      e.bind(
        new THREE.Skeleton(
          tl,
          tl.map(() => new THREE.Matrix4())
        ),
        new THREE.Matrix4()
      );
      e.boundingSphere = new THREE.Sphere(vec3(0, 2.4, 0), 9);
    }

    e.rotation.order = 'YXZ';
    e.castShadow = e.receiveShadow = true;

    if (D.trackHigh) {
      this.trackOffset = { value: vec3(D.j[0], D.j[1], 0) };
      this.tracks = new THREE.Mesh(D.trackHigh, createMachineMaterial(assets, this.trackOffset));
      this.tracks.receiveShadow = true;
      e.add(this.tracks);
    }

    if (FOOTPRINTS[name]) {
      const [l, pj, z] = FOOTPRINTS[name];
      const b = (this.blob = new THREE.Mesh(
        blobGeometry || (blobGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2)),
        assets.bl || (assets.bl = createBlobShadow())
      ));
      b.scale.set(l, 1, pj);
      b.position.set(0, 0.07, z);
      b.renderOrder = 1;
      e.add(b);
    }

    ad.world.group.add(e);
    this.columns = (bonnet || []).map(([z, r]) => {
      const c = { x: 0, z: 0, r, kind: name, o: z };
      ad.track.motion.push(c);
      return c;
    });

    this.pose = pose;
  }

  /** Sits on the ground at four points. */
  place(x, z, yaw, a = 2.6, b = 1.1, climb = 0) {
    const track = this.site.track;
    const sinYaw = Math.sin(yaw);
    const cosYaw = Math.cos(yaw);
    const f = track.grid(x + sinYaw * a, z + cosYaw * a);
    const r = track.grid(x - sinYaw * a, z - cosYaw * a);
    const l = track.grid(x + cosYaw * b, z - sinYaw * b);
    const k = track.grid(x - cosYaw * b, z + sinYaw * b);
    const mesh = this.mesh;
    mesh.position.set(x, (f + r + l + k) / 4 - 0.03 + climb, z);
    mesh.rotation.set(-Math.atan2(f - r, 2 * a), yaw, Math.atan2(l - k, 2 * b));
    this.x = x;
    this.z = z;
    this.yaw = yaw;

    for (const column of this.columns) {
      column.x = x + sinYaw * column.o;
      column.z = z + cosYaw * column.o;
    }
  }

  uv(u, v, direction, ...p) {
    const site = this.site;
    const [x, z] = site.toWorld(u, v);
    this.place(x, z, site.headingAt(direction), ...p);
  }

  wheel(nm, dq, r) {
    for (const n of nm) {
      this.bones[n].rotation.x += dq / r;
    }
  }

  points(z, y = 0, x = 0) {
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    return [this.x + sin * z + cos * x, this.mesh.position.y + y, this.z + cos * z - sin * x];
  }
}

/**
 * Hydraulic cylinder: a and b = [z, y] in the same frame; the barrel points away from a, the rod away from
 * b.
 */
function piston(tb, bt, [az, ay], [bz, by]) {
  const angle = Math.atan2(bz - az, by - ay);
  tb.position.y = ay;
  tb.position.z = az;
  bt.position.y = by;
  bt.position.z = bz;
  tb.rotation.x = bt.rotation.x = angle;
}

const BOOM = 5.42;
const STICK = 2.62;
const PIVOT_Z = 0.42;
const PIVOT_Y = 0.72;

/**
 * r, h = position of the bucket joint from the slew axis and from the ground, solved with the law of
 * cosines.
 */
export function excavatorArm(unit, sw, r, h, beta, fill, grapple) {
  const bones = unit.bones;
  r -= PIVOT_Z;
  h -= 1.02 + PIVOT_Y;
  const d = clamp(Math.hypot(r, h), BOOM - STICK + 0.15, BOOM + STICK - 0.05);
  const angle = Math.atan2(h, r);
  const elbow = Math.acos(clamp((BOOM * BOOM + d * d - STICK * STICK) / (2 * BOOM * d), -1, 1));
  const ab = angle + elbow;
  const ez = BOOM * Math.cos(ab);
  const ey = BOOM * Math.sin(ab);
  const aa = Math.atan2(d * Math.sin(angle) - ey, d * Math.cos(angle) - ez);
  bones.house.rotation.y = sw;
  bones.boom.rotation.x = -ab;
  bones.stick.rotation.x = -(aa - ab);
  const cos = Math.cos(ab);
  const sin = Math.sin(ab);
  const ca = Math.cos(aa);
  const sa = Math.sin(aa);
  const E = [PIVOT_Z + ez, PIVOT_Y + ey];
  const W = [E[0] + STICK * ca, E[1] + STICK * sa];
  const bm = (s, n) => [PIVOT_Z + s * cos - n * sin, PIVOT_Y + s * sin + n * cos];
  const st = (s, n) => [E[0] + s * ca - n * sa, E[1] + s * sa + n * ca];

  if (grapple) {
    bones.grapple.rotation.x = aa;
    bones.bucket.scale.setScalar(0.0001);
    bones.grapple.scale.setScalar(1);
    const bk = clamp((60 * DEGREES - beta) / (100 * DEGREES), 0, 1) * 45 * DEGREES;
    bones.jaw1.rotation.x = -bk;
    bones.jaw2.rotation.x = bk;
    bones.logs.scale.setScalar(fill > 0.5 ? 1 : 0.0001);
    piston(bones.barrel3, bones.rod3, st(0.35, 0.56), [W[0] + 0.22 * ca - 0.3 * sa * 0, W[1] + 0.3]);
  } else {
    bones.bucket.rotation.x = beta + aa;
    bones.grapple.scale.setScalar(0.0001);
    bones.bucket.scale.setScalar(1);
    bones.load.scale.set(1, Math.max(0.02, fill), 1);
    const m = 0.4;
    const t = -0.02;
    piston(bones.barrel3, bones.rod3, st(0.38, 0.56), [
      W[0] - t * Math.sin(beta) + m * Math.cos(beta),
      W[1] - t * Math.cos(beta) - m * Math.sin(beta),
    ]);
  }

  piston(bones.barrel1, bones.rod1, [0.98, 0.32], bm(2.35, 0.52));
  piston(bones.barrel2, bones.rod2, bm(2.76, 1.28), st(-0.7, 0.13));
  unit.bucketJoint = W;
  unit.sw = sw;
}

/**
 * Digging cycle: a list of dumping times within one period; angles and distances follow from the digging
 * and dumping points.
 */
export function digCycle(pour, T, G, B, hg = 0, ht = 4.55) {
  const K = [];
  const n = pour.length;

  pour.forEach((t0, i) => {
    const t1 = pour[(i + 1) % n] + (i === n - 1 ? T : 0);
    const s = Math.min(1.35, (t1 - t0) / 9);
    const a = (t, ...v) => K.push([t0 + t * s, ...v]);
    a(0, B[0], B[1], ht, 80, 1);
    a(1.1, B[0], B[1] + 0.25, ht + 0.1, -42, 0.02);
    a(1.7, B[0], B[1] + 0.25, ht + 0.15, -42, 0.02);
    a(3.4, G[0], G[1] + 1.1, 2.4 + hg, -38, 0.02);
    a(4.4, G[0], G[1] + 1.1, 1.22 + hg, -22, 0.05);
    a(6.1, G[0] + 0.05, G[1] - 1.1, 0.98 + hg, 34, 0.7);
    a(7.2, G[0] + 0.05, G[1] - 1.3, 2.1 + hg, 86, 1);
    const remaining = t1 - (t0 + 9 * s);

    if (remaining > 0.3) {
      K.push([t1 - 1.8 * s, G[0] + 0.05, G[1] - 1.3, 2.2 + hg, 86, 1]);
    }
  });

  K.sort((a, b) => a[0] - b[0]);
  const wrapped = K.map(k => [((k[0] % T) + T) % T, ...k.slice(1)]).sort((a, b) => a[0] - b[0]);

  return [
    [wrapped[wrapped.length - 1][0] - T, ...wrapped[wrapped.length - 1].slice(1)],
    ...wrapped,
    [wrapped[0][0] + T, ...wrapped[0].slice(1)],
  ];
}

export function digPose(K, t, T) {
  t = ((t % T) + T) % T;
  let i = 0;

  while (i < K.length - 2 && K[i + 1][0] <= t) {
    i++;
  }

  const A = K[i];
  const B = K[i + 1];
  const k = ease(clamp((t - A[0]) / (B[0] - A[0] || 1), 0, 1));

  return A.map((v, j) => lerp(v, B[j], k));
}

export class Site {
  constructor(world, g) {
    this.world = world;
    this.track = world.track;
    this.spot = g;
    this.assets = constructionAssets;
    this.units = [];
    this.time = 0;
    const sin = Math.sin(g.heading);
    const cos = Math.cos(g.heading);
    this.axis = [sin, cos];
    this.normal = [-cos * g.side, sin * g.side];
    this.near = false;
    (SITE_BUILDERS[g.v] || SITE_BUILDERS.road)(this);
  }

  toWorld(u, v) {
    return [
      this.spot.x + this.axis[0] * u + this.normal[0] * v,
      this.spot.z + this.axis[1] * u + this.normal[1] * v,
    ];
  }

  headingAt(a) {
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return Math.atan2(this.axis[0] * cos + this.normal[0] * sin, this.axis[1] * cos + this.normal[1] * sin);
  }

  unit(name, bonnet, pose) {
    const unit = new Unit(this.assets, name, this, bonnet, pose);
    this.units.push(unit);
    return unit;
  }

  addStatic(name, unit, v, direction = 0, r = 0, kind = 'construction', climb = 0) {
    const D = this.assets.m[name];
    const mesh = new THREE.Mesh(D.hi, this.assets.staticMaterial);
    const [x, z] = this.toWorld(unit, v);
    mesh.position.set(x, this.track.grid(x, z) + climb, z);
    mesh.rotation.y = this.headingAt(direction * DEGREES);
    mesh.castShadow = mesh.receiveShadow = true;
    this.world.group.add(mesh);
    mesh.updateMatrixWorld();
    this.world.near.push({ m: mesh, hi: D.hi, lo: D.lo, x, z, extraDistance: 30 });

    if (r) {
      for (const [q, k] of Array.isArray(r) ? r : [[0, r]]) {
        const y = this.headingAt(direction * DEGREES);
        this.track.addCollider(x + Math.cos(y) * q, z - Math.sin(y) * q, k, kind);
      }
    }

    return mesh;
  }

  addInstanced(name, L) {
    const D = this.assets.m[name];
    const mesh = new THREE.InstancedMesh(D.lo, this.assets.instancedMaterial, L.length);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const Y = vec3(0, 1, 0);

    L.forEach(([u, v, a = 0], i) => {
      const [x, z] = this.toWorld(u, v);
      matrix.compose(
        vec3(x, this.track.grid(x, z), z),
        quaternion.setFromAxisAngle(Y, this.headingAt(a * DEGREES)),
        vec3(1, 1, 1)
      );
      mesh.setMatrixAt(i, matrix);
    });

    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    this.world.group.add(mesh);
  }

  motion(dt, cam, parts, wetness) {
    this.time += dt;
    const distance = Math.hypot(this.spot.x - cam.x, this.spot.z - cam.z);
    const lod = this.world.quality.detailDistance;
    this.distance = distance;
    const look = distance < 420;

    for (const u of this.units) {
      if (u.mesh.visible !== look) {
        u.mesh.visible = look;
      }
    }

    if (!look && this.road) {
      return;
    }

    this.road = 1;
    this.camera = cam;
    this.parts = dt > 0 && distance < 150 ? parts : null;
    this.dt = dt;
    this.wetness = wetness;

    for (const u of this.units) {
      u.pose(u, this.time, dt);
      if (dt > 0) {
        const vx = (u.x - (u.xs ?? u.x)) / dt;
        const vz = (u.z - (u.zs ?? u.z)) / dt;
        const y = u.yaw || 0;
        u.vj = lerp(u.vj || 0, Math.hypot(vx, vz) < 30 ? vx * Math.sin(y) + vz * Math.cos(y) : 0, 0.15);
        u.kj = lerp(
          u.kj || 0,
          Math.min(
            1,
            (Math.abs((u.sw || 0) - (u.previousSwing || 0)) / dt) * 1.6 +
              Math.abs(u.vj) * 0.35 +
              (u.bucketJoint ? (Math.abs(u.bucketJoint[1] - (u.w0 ?? u.bucketJoint[1])) / dt) * 0.5 : 0)
          ),
          0.06
        );
        u.previousSwing = u.sw;

        if (u.bucketJoint) {
          u.w0 = u.bucketJoint[1];
        }

        u.xs = u.x;
        u.zs = u.z;
      }

      const dk = Math.hypot(u.x - cam.x, u.z - cam.z) < 34 + lod * 0.5;
      const model = u.model;

      if (u.mesh.geometry !== (dk ? model.hi : model.lo)) {
        u.mesh.geometry = dk ? model.hi : model.lo;
        if (u.tracks) {
          u.tracks.geometry = dk ? model.trackHigh : model.trackLow;
        }
      }

      if (u.blob) {
        u.blob.visible = dk || Math.hypot(u.x - cam.x, u.z - cam.z) < 110;
      }

      u.mesh.updateMatrixWorld(true);
    }
  }

  dust(p, n, o = {}) {
    const parts = this.parts;
    if (!parts) {
      return;
    }

    const c =
      this.color ||
      (this.color = (h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255))(this.track.def.col.d2));
    const k = 1 - this.wetness * 0.8;

    for (let i = 0; i < n; i++) {
      if (Math.random() < k) {
        parts.add(
          p[0] + (Math.random() - 0.5) * (o.s || 0.8),
          p[1] + Math.random() * 0.3,
          p[2] + (Math.random() - 0.5) * (o.s || 0.8),
          (o.vx || 0) + (Math.random() - 0.5) * 0.8,
          0.3 + Math.random() * 0.7,
          (o.vz || 0) + (Math.random() - 0.5) * 0.8,
          {
            life: 1.3 + Math.random() * 0.9,
            size: o.z || 0.55,
            grow: 2.3,
            col: c,
            a: (o.a || 0.22) * k,
            kind: 0,
            drag: 1.1,
          }
        );
      }
    }
  }

  emitDust(p, n, col, o = {}) {
    const parts = this.parts;
    if (parts) {
      for (let i = 0; i < n; i++) {
        parts.add(
          p[0] + (Math.random() - 0.5) * (o.s || 0.7),
          p[1] + (Math.random() - 0.5) * 0.3,
          p[2] + (Math.random() - 0.5) * (o.s || 0.7),
          (Math.random() - 0.5) * 0.7,
          -0.5 - Math.random(),
          (Math.random() - 0.5) * 0.7,
          { life: 0.75, size: 0.05 + Math.random() * 0.1, col, a: 1, kind: 1, g: 9.8, spin: 9 }
        );
      }
    }
  }

  chance(k) {
    return Math.random() < k * this.dt;
  }
}

/**
 * A truck on a path: the rear and front axles both stay on the line, so the body cuts corners like a real
 * truck.
 */
function followPath(unit, P, q, dt) {
  const site = unit.site;
  const r = P.at(q - 2.4);
  const f = P.at(q + 3.35);
  const angle = Math.atan2(f[1] - r[1], f[0] - r[0]);
  unit.uv(r[0] + Math.cos(angle) * 2.4, r[1] + Math.sin(angle) * 2.4, angle);
  let s = (f[2] - angle) * (site.spot.side > 0 ? -1 : 1);
  s = Math.atan2(Math.sin(s), Math.cos(s));
  const dq = unit.qa === undefined ? 0 : q - unit.qa;
  unit.qa = q;
  const v = dt > 0 ? dq / dt : 0;
  const dl = Math.abs(dq) < 4 ? dq : 0;
  unit.wheel(['wheelLeft', 'wheelRight', 'rearAxle1', 'rearAxle2'], dl, 0.52);

  for (const n of ['wheelLeft', 'wheelRight']) {
    unit.bones[n].rotation.order = 'YXZ';
    unit.bones[n].rotation.y = s;
  }

  if (Math.abs(v) > 1.2 && site.chance(9 * Math.min(1.5, Math.abs(v) / 3))) {
    site.dust(unit.points(-3.2, 0.2, Math.random() < 0.5 ? 0.9 : -0.9), 1, { a: 0.26 });
  }
  if (site.chance(1.4)) {
    site.smoke(unit.points(1.7, 3.0, 0.95));
  }
}

Site.prototype.smoke = function (p) {
  const parts = this.parts;
  if (parts) {
    parts.add(p[0], p[1], p[2], (Math.random() - 0.5) * 0.3, 0.9, (Math.random() - 0.5) * 0.3, {
      life: 1.1,
      size: 0.16,
      grow: 1.5,
      col: [0.16, 0.16, 0.17],
      a: 0.22,
      kind: 0,
      drag: 0.8,
    });
  }
};

const TRUCK_CAPACITY = [
  [3.2, 1.35],
  [1.1, 1.35],
  [-1.1, 1.35],
  [-3.3, 1.35],
];
export const GRAVEL_COLOR = [0.52, 0.47, 0.41];
const SOIL_COLOR = [0.3, 0.18, 0.11];

export function tipBed(unit, th, fill) {
  const bones = unit.bones;
  bones.bed.rotation.x = -th;
  bones.tailgate.rotation.x = th * 0.96;
  bones.payload.scale.set(1, Math.max(0.03, fill), 1);
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const z = 5.9;
  const y = -0.02;
  piston(bones.barrel, bones.rod, [1.9, 0.62], [-4.15 + z * cos - y * sin, 1.1 + z * sin + y * cos]);
}

/** Excavator at (u, v): dig and load = [u, v]. */
export function addExcavator(site, unit, v, direction, pour, T, dig, loadImage2, o = {}) {
  const U = site.unit('excavator', [], null);
  const h0 = site.headingAt(direction * DEGREES);

  const ar = ([a, b]) => {
    const [x, z] = site.toWorld(a, b);
    const [x0, z0] = site.toWorld(unit, v);
    const y = Math.atan2(x - x0, z - z0) - h0;
    return [Math.atan2(Math.sin(y), Math.cos(y)), Math.hypot(x - x0, z - z0)];
  };

  const G = ar(dig);
  const B = ar(loadImage2);

  if (Math.abs(G[0] - B[0]) > PI) {
    G[0] += G[0] < B[0] ? 2 * PI : -2 * PI;
  }

  const K = o.K || digCycle(pour, T, G, B, o.hg, o.ht);
  U.uv(unit, v, direction * DEGREES, 1.6, 1.1);

  {
    const [x, z] = site.toWorld(unit, v);
    site.track.addCollider(x, z, 2.1, 'excavator');
  }

  U.pose = (q, t) => {
    const k = digPose(K, t, T);
    excavatorArm(q, k[1], k[2], k[3], k[4] * DEGREES, k[5], o.grapple);

    if (site.parts) {
      const y = U.yaw + k[1];
      const r = U.bucketJoint[0];
      const p = [
        U.x + Math.sin(y) * r,
        U.mesh.position.y + 1.02 + U.bucketJoint[1] - 0.9,
        U.z + Math.cos(y) * r,
      ];
      const di = q.load === undefined ? 0 : k[5] - q.load;
      q.load = k[5];

      if (!o.grapple) {
        if (di < -0.004) {
          site.emitDust(p, 5, o.color || SOIL_COLOR);
          site.dust(p, 1, { a: 0.3 });
        } else if (di > 0.002 && k[3] < 1.5) {
          site.dust(p, site.chance(9) ? 1 : 0, { a: 0.22 });
        }
      }

      if (site.chance(2.2)) {
        site.smoke([U.x - Math.sin(y) * 0.9, U.mesh.position.y + 3.2, U.z - Math.cos(y) * 0.9]);
      }
    }
  };

  return U;
}

/** Pushes forward with the blade down, reverses with the blade up. */
export function addBulldozer(site, u0, u1, v, T, slide = 0) {
  const U = site.unit(
    'bulldozer',
    [
      [1.9, 1.7],
      [0, 1.5],
      [-1.2, 1.4],
    ],
    null
  );
  const dr = Math.sign(u1 - u0);
  const K = [[0, 0], L([0.4, 0]), [T * 0.52, 1], [T * 0.58, 1], [T * 0.95, 0], [T, 0]];
  const B = [
    [0, 1],
    [T * 0.52, 1],
    [T * 0.58, 0],
    [T * 0.93, 0],
    [T, 1],
  ];

  U.pose = (q, t, dt) => {
    t += slide;
    const k = schedule(K, t, T);
    const tr = schedule(B, t, T);
    const u = lerp(u0, u1, k);
    const th = lerp(14, -1.5, tr) * DEGREES;
    const bones = q.bones;
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    q.uv(u, v, dr > 0 ? 0 : PI, 1.6, 1.1);
    bones.blade.rotation.x = -th;
    piston(
      bones.barrel,
      bones.rod,
      [1.35, 1.8],
      [-0.3 + 3.22 * cos - 0.52 * sin, 0.5 + 3.22 * sin + 0.52 * cos]
    );
    const jl = Math.abs(u1 - u0) * k;
    q.trackOffset.value.z = jl;
    const dq = q.qa === undefined ? 0 : jl - q.qa;
    q.qa = jl;

    if (dt > 0 && Math.abs(dq / dt) > 0.4) {
      if (site.chance(8)) {
        site.dust(q.points(Math.random() * 3 - 1.5, 0.1, Math.random() < 0.5 ? 1.1 : -1.1), 1, { a: 0.2 });
      }
      if (dq > 0 && site.chance(10)) {
        site.dust(q.points(3.1, 0.2, (Math.random() - 0.5) * 3), 1, { a: 0.3 });
      }
    }

    if (site.chance(3)) {
      site.smoke(q.points(1.05, 2.9, 0.22));
    }
  };

  return U;
}

export function addRoller(site, u0, u1, v, T, slide = 0) {
  const U = site.unit(
    'compactor',
    [
      [1.5, 1.35],
      [0, 1.2],
      [-1.6, 1.3],
    ],
    null
  );
  const K = [[0, 0], L([0.6, 0]), [T * 0.46, 1], [T * 0.52, 1], [T * 0.96, 0], [T, 0]];

  U.pose = (q, t, dt) => {
    const k = schedule(K, t + slide, T);
    const u = lerp(u0, u1, k);
    q.uv(u, v, u1 > u0 ? 0 : PI, 1.5, 1.0);
    const jl = Math.abs(u1 - u0) * k;
    const dq = q.qa === undefined ? 0 : jl - q.qa;
    q.qa = jl;
    q.wheel(['drum'], dq, 0.77);
    q.wheel(['wheel'], dq, 0.74);
    q.bones.front.position.y =
      q.gy === undefined ? (q.gy = q.bones.front.position.y) : q.gy + Math.sin(t * 46) * 0.006;

    if (dt > 0 && Math.abs(dq / dt) > 0.3 && site.chance(5)) {
      site.dust(q.points(2.2, 0.1, (Math.random() - 0.5) * 2), 1, { a: 0.16 });
    }
    if (site.chance(2)) {
      site.smoke(q.points(-1.75, 2.5, 0.42));
    }
  };

  return U;
}

/** Wheel loader: K = [time, position on the path, arm angle, bucket tilt, load]. */
export function addWheelLoader(site, P, K, T) {
  const U = site.unit(
    'loader',
    [
      [2.6, 1.6],
      [0.6, 1.45],
      [-1.7, 1.5],
    ],
    null
  );
  U.pose = (q, t, dt) => {
    const k = digPose(K, t, T);
    const p = P.at(k[1]);
    const bones = q.bones;
    const th = k[2] * DEGREES;
    const pt = k[3] * DEGREES;
    const e = 0.35;
    const a = P.at(k[1] - e);
    const c = P.at(k[1] + e);
    q.uv(p[0], p[1], p[2], 1.5, 1.05);
    const kv = c[3] === a[3] ? ((c[2] - a[2]) / (2 * e)) * p[3] : 0;
    const ar = clamp(kv * 3 * (site.spot.side > 0 ? -1 : 1), -0.6, 0.6);
    q.ar = q.ar === undefined ? ar : lerp(q.ar, ar, 1 - Math.exp(-dt * 3));
    bones.front.rotation.y = q.ar;
    const dq = q.qa === undefined ? 0 : (k[1] - q.qa) * p[3];
    q.qa = k[1];
    q.wheel(['frontWheels', 'rearWheels'], dq, 0.76);
    bones.arm.rotation.x = -th;
    bones.bucket.rotation.x = -pt + th;
    bones.load.scale.set(1, Math.max(0.02, k[4]), 1);
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    piston(
      bones.barrel,
      bones.rod,
      [0.62, 0.98],
      [0.72 + 1.0 * cos + 0.35 * sin, 1.86 + 1.0 * sin - 0.35 * cos]
    );

    if (site.parts) {
      const di = q.load === undefined ? 0 : k[4] - q.load;
      q.load = k[4];
      const z = 0.72 + 2.02 * cos + 1.36 * sin + 1.1;
      const y = 1.86 + 2.02 * sin - 1.36 * cos;

      if (di < -0.004) {
        site.emitDust(q.points(z, y, (Math.random() - 0.5) * 2), 7, GRAVEL_COLOR, { s: 1.1 });
        site.dust(q.points(z, y - 0.4), 1, { a: 0.3, s: 1.6 });
      } else if (di > 0.002) {
        site.dust(q.points(3.6, 0.3, (Math.random() - 0.5) * 2), 1, { a: 0.26 });
      }

      if (Math.abs(dq) > 0.01 && site.chance(6)) {
        site.dust(q.points(-1.6, 0.15, Math.random() < 0.5 ? 1 : -1), 1, { a: 0.2 });
      }
      if (site.chance(2.4)) {
        site.smoke(q.points(-1.6, 2.9, 0.45));
      }
    }
  };

  return U;
}

/** Zero is the middle of the far side; travels one way: far -> near -> far. */
export const LOOP_PATH = parsePath([0, 7.2, 180], 's15 l7.2:180 s30 l7.2:180 s15', 1);
export const TRUCK_SPACING = 72;

export function addCirculatingTruck(site, kind, K, slide, fill) {
  const U = site.unit(kind, TRUCK_CAPACITY, null);
  U.pose = (q, t, dt) => {
    t += slide;
    followPath(q, LOOP_PATH, schedule(K, t, TRUCK_SPACING) + Math.floor(t / TRUCK_SPACING) * 0, dt);

    if (fill) {
      fill(q, ((t % TRUCK_SPACING) + TRUCK_SPACING) % TRUCK_SPACING, dt);
    }

    if (kind === 'mixer') {
      q.bones.drum.rotation.x = 0.218;
      q.bones.drum.rotation.z = t * 0.9;
    }
  };

  return U;
}
