// Start and finish area, spectator zones, bridges and parked machines.
import * as THREE from 'three';
import { lerp } from '../core/math.js';
import { SAMPLE_STEP } from '../track/constants.js';
import { placeArchMachines } from './construction-sites.js';
import { objectTypes } from './vegetation.js';

/** Extra equipment: banner fences at start and finish, the start clock, and flag marshals at tight corners. */
export function placeEventProps(track, items) {
  const halfWidth = track.halfWidth;
  const river = (x, z, m) =>
    track.rivers.some(r => {
      const dx = x - r.x;
      const dz = z - r.z;
      return (
        Math.abs(dx * Math.sin(r.heading) + dz * Math.cos(r.heading)) < r.halfWidth + m &&
        Math.abs(-dx * Math.cos(r.heading) + dz * Math.sin(r.heading)) < 134
      );
    });

  const free = (x, z, m) => {
    const nearest = track.near(x, z, m + 2);
    return !nearest || nearest.d > m;
  };

  const placeAt = (t, p, rotation, x = {}) =>
    items.push({ t, x: p.x, y: track.grid(p.x, p.z), z: p.z, scale: 1, rotation, ...x });

  // No spectators in the middle of the fire.
  for (let i = items.length; i--;) {
    if (items[i].t === 'person') {
      const nearest = track.near(items[i].x, items[i].z, 60);
      if (nearest && track.zone(nearest.i * SAMPLE_STEP) === 'burnt') {
        items.splice(i, 1);
      }
    }
  }

  if (track.flood) {
    for (const item of items) {
      if (item.t === 'arrow') {
        const nearest = track.near(item.x, item.z, 40);
        if (nearest && nearest.i * SAMPLE_STEP > track.flood.s0 && nearest.i * SAMPLE_STEP < track.flood.s1) {
          item.y = Math.max(item.y, track.flood.y - 0.34);
        }
      }
    }
  }

  for (const [s0, a, b, tent] of [
    [track.startS, -9, 8, 1],
    [track.finishS, -12, 7, 0],
  ]) {
    for (const sg of [1, -1]) {
      for (let k = a; k <= b; k++) {
        const s = s0 + k * 2.52;
        const d = tent ? s - s0 - (sg > 0 ? -3 : 9) : 99;

        if (Math.abs(d) < 3.4 || s < 4 || s > track.length - 4) {
          continue;
        }

        const p = track.pointAt(s, sg * (halfWidth + 3.7));
        if (
          !free(p.x, p.z, halfWidth + 2.6) ||
          river(p.x, p.z, 4) ||
          (track.def.sea && track.grid(p.x, p.z) < 0.7)
        ) {
          continue;
        }

        placeAt('span', p, p.heading + (sg * Math.PI) / 2, { v: ((k - a) >> 1) + (sg > 0 ? 0 : 4) });
        track.addCollider(p.x, p.z, 0.55, 'fence');
      }
    }
  }

  const point = track.at(track.startS + 3, -(halfWidth + 1.75));
  placeAt('clock', point, point.heading + Math.PI);
  let ls = -999;

  for (const note of track.notes) {
    if (
      note.dir &&
      note.severity <= 2 &&
      note.s - ls > 160 &&
      note.s > track.startS + 60 &&
      track.zone(note.s) !== 'burnt'
    ) {
      const sg = note.dir === 'left' ? 1 : -1;
      const p = track.at(note.s - 9, sg * (halfWidth + 2.6));

      if (free(p.x, p.z, halfWidth + 2) && !river(p.x, p.z, 3)) {
        ls = note.s;
        placeAt('person', p, p.heading + Math.PI + sg * 0.5, { v: 0, m: 7 });
      }
    }
  }

  for (const [s, sg] of [
    [track.startS + 7.6, -1],
    [track.finishS - 3, 1],
  ]) {
    const p = track.at(s, sg * (halfWidth + 2.5));
    placeAt('person', p, p.heading + Math.PI + sg * 0.5, { v: 0, m: 7 });
  }
}

function addSingle(world, t, x, y, z, ry, sx = 1, extraDistance = 60) {
  const T = objectTypes[t];
  const mesh = new THREE.Mesh(T.geometry, T.material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  mesh.scale.x = sx;
  mesh.castShadow = mesh.receiveShadow = true;
  world.group.add(mesh);
  mesh.updateMatrixWorld();

  if (T.lo) {
    world.near.push({ m: mesh, hi: T.geometry, lo: T.lo, x, z, extraDistance });
  }

  return mesh;
}

export function buildArches(world) {
  const track = world.track;
  const halfWidth = track.halfWidth;

  for (const [i, s] of [
    [0, track.startS + 7],
    [1, track.finishS],
  ]) {
    const point = track.at(s, 0);
    addSingle(world, 'arch' + i, point.x, point.h, point.z, point.heading, (halfWidth + 1.7) / 6, 75);

    for (const e of [1, -1]) {
      const q = track.at(s, e * (halfWidth + 1.7));
      track.addCollider(q.x, q.z, 0.6, 'arch');
    }
  }
}

export function buildBridges(world) {
  const track = world.track;
  for (const river of track.rivers) {
    if (river.bridge) {
      addSingle(
        world,
        'bridge',
        river.x,
        track.h[river.i],
        river.z,
        river.heading,
        track.halfWidth / 4.3,
        90
      );
    }
  }
}

export function buildMachines(world) {
  const track = world.track;
  const z = (track.def.zone || []).find(q => q[2] === 'logged');

  if (!z) {
    return;
  }
  if (placeArchMachines(world, lerp(z[0], z[1], 0.45))) {
    return;
  }

  for (const [t, f, d, r] of [
    ['excavator', 0.3, 15, 0.9],
    ['truck', 0.55, -(track.halfWidth + 4.6), 0.06],
    ['excavator', 0.78, -19, -2.2],
    ['truck', 0.16, 21, 1.2],
    ['digger2', 0.45, 8.4, Math.PI / 2],
    ['digger2', 0.45, -8.4, -Math.PI / 2],
  ]) {
    const point = track.at(lerp(z[0], z[1], f), d);
    const m = addSingle(
      world,
      t,
      point.x,
      track.grid(point.x, point.z) - 0.05,
      point.z,
      point.heading + r,
      1,
      55
    );

    for (const o of t === 'truck' ? [-3.5, -1.2, 1.2, 3.5] : [-1, 1]) {
      track.addCollider(point.x + Math.sin(m.rotation.y) * o, point.z + Math.cos(m.rotation.y) * o, 1.35, t);
    }
  }
}
