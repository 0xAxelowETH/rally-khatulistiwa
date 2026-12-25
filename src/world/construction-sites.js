// Layout of the construction sites, the quarry and the machines at the arches.
import { constructionAssets, DEGREES, PI } from './construction-assets.js';
import {
  addBulldozer,
  addCirculatingTruck,
  addExcavator,
  addRoller,
  addWheelLoader,
  digCycle,
  digPose,
  ease,
  excavatorArm,
  GRAVEL_COLOR,
  L,
  LOOP_PATH,
  parsePath,
  Site,
  tipBed,
  TRUCK_SPACING,
} from './machines.js';

const LOOP_LENGTH = LOOP_PATH.L;
const aroundLongitudinal = [
  [0, 0],
  [22, 0],
  [37, LOOP_LENGTH / 2 - 6],
  L([37.01, LOOP_LENGTH / 2 - 6]),
  [57, LOOP_LENGTH / 2 + 6],
  [72, LOOP_LENGTH],
];
export const SITE_BUILDERS = {
  empty() {},
  // Road works: dug, loaded, spread on the move, graded and rolled.
  road(site) {
    const payload = (q, t) => {
      const fill =
        t < 4.6
          ? 0.0
          : t < 6
            ? ((t - 4.6) / 1.4) * 0.5
            : t < 15.6
              ? 0.5
              : t < 17
                ? 0.5 + ((t - 15.6) / 1.4) * 0.5
                : t < 41
                  ? 1
                  : t < 55
                    ? 1 - (t - 41) / 14
                    : 0;
      const th =
        46 *
        DEGREES *
        (t < 38 ? 0 : t < 43 ? ease((t - 38) / 5) : t < 54.5 ? 1 : t < 59 ? 1 - ease((t - 54.5) / 4.5) : 0);
      tipBed(q, th, fill);

      if (t > 41 && t < 55.5) {
        const p = q.points(-4.6, 0.9, (Math.random() - 0.5) * 1.8);
        site.emitDust(p, 7, GRAVEL_COLOR, { s: 1.0 });

        if (site.chance(16)) {
          site.dust(q.points(-4.9, 0.2, (Math.random() - 0.5) * 2), 1, { a: 0.34, s: 1.6 });
        }
      }
    };

    addCirculatingTruck(site, 'dump', aroundLongitudinal, 0, payload);
    addCirculatingTruck(site, 'dump', aroundLongitudinal, TRUCK_SPACING / 2, payload);
    addExcavator(site, 3.2, 13.2, 180, [4.6, 15.6], TRUCK_SPACING / 2, [9.4, 12.2], [1.2, 7.3], {
      hg: 0.5,
      color: GRAVEL_COLOR,
    });
    addBulldozer(site, -10, 9, 2.6, 21);
    addRoller(site, 12, -11, -2.2, 26, 5);

    const m = site.unit('mixer', [], (q, t) => {
      q.bones.drum.rotation.x = 0.218;
      q.bones.drum.rotation.z = t * 1.1;

      if (site.chance(1.6)) {
        site.smoke(q.points(1.7, 3, 0.95));
      }
    });

    m.uv(-13.5, 14.0, 0);
    for (const o of [3.2, 1.1, -1.1, -3.3]) {
      const [x, z] = site.toWorld(-13.5 + o, 14.0);
      site.track.addCollider(x, z, 1.35, 'truck');
    }

    site.addStatic('gravel_pile', 10.8, 13.0, 0, 3.1, 'mound', -0.05);
    site.addStatic(
      'pos',
      21.5,
      13.4,
      -90,
      [
        [-2, 1.6],
        [0, 1.6],
        [2, 1.6],
      ],
      'buildings'
    );
    site.addStatic('notice_board', -22.6, -9.4, -122, 0.5, 'planks');
    site.addStatic('warning_sign', -27, -10.8, -135, 0.3, 'planks');
    site.addStatic('safety_sign', 17.2, 11.2, -90, 0.3, 'planks');
    site.addInstanced(
      'cone',
      [-20, -16, -12, -8, -4, 0, 4, 8, 12, 16, 20].map(u => [u, -10.7])
    );
    site.addInstanced('barrier', [
      [-24.6, -3, 0],
      [-24.6, 0, 0],
      [24.6, -3, 0],
      [24.6, 0, 0],
    ]);
  },
  // Log yard: white timber trucks go round while a grapple excavator loads logs.
  wood(site) {
    const T = TRUCK_SPACING / 2;
    addCirculatingTruck(site, 'timber_truck', aroundX, 0);
    addCirculatingTruck(site, 'timber_truck', aroundX, T);
    const X = [2.5, 13.4];
    const G = [9.0, 13.3];
    const B = [0.9, 7.3];
    addExcavator(site, X[0], X[1], 180, [5, 16], T, G, B, { grapple: 1, hg: 1.5, ht: 5.5 });
    addBulldozer(site, 10, -10, 0.2, 22, 4);
    site.addStatic('notice_board', -23, -9.4, -122, 0.5, 'planks');
    site.addStatic('warning_sign', -27.4, -10.8, -135, 0.3, 'planks');
    site.addStatic('soil_pile', -14.5, 13.6, 20, 2.7, 'mound', -0.05);
    site.addInstanced(
      'cone',
      [-18, -12, -6, 0, 6, 12, 18].map(u => [u, -10.7])
    );
  },
  // Quarry: a loader fills the dump trucks while an excavator digs on the far side.
  rock(site) {
    const payload = (q, t) => {
      t = (t + TRUCK_SPACING / 2) % TRUCK_SPACING;
      const fill =
        t < 7.2
          ? 0
          : t < 8.4
            ? ((t - 7.2) / 1.2) * 0.5
            : t < 19.2
              ? 0.5
              : t < 20.4
                ? 0.5 + ((t - 19.2) / 1.2) * 0.5
                : t < 43
                  ? 1
                  : t < 50
                    ? 1 - (t - 43) / 7
                    : 0;
      const th =
        47 *
        DEGREES *
        (t < 38 ? 0 : t < 44 ? ease((t - 38) / 6) : t < 52 ? 1 : t < 57 ? 1 - ease((t - 52) / 5) : 0);
      tipBed(q, th, fill);

      if (t > 43 && t < 50.5) {
        site.emitDust(q.points(-4.6, 0.9, (Math.random() - 0.5) * 1.8), 8, GRAVEL_COLOR, { s: 1.1 });
        if (site.chance(20)) {
          site.dust(q.points(-5, 0.2, (Math.random() - 0.5) * 2), 1, { a: 0.4, s: 1.8 });
        }
      }
    };

    addCirculatingTruck(site, 'dump', aroundZ, 0, payload);
    addCirculatingTruck(site, 'dump', aroundZ, TRUCK_SPACING / 2, payload);
    const P = parsePath([-7.2, 0.3, 180], '-l4.6:90 s6.9');
    const a = (4.6 * PI) / 2;
    addWheelLoader(
      site,
      P,
      [
        [0, 0.0, 3, 34, 1],
        [3.0, a, 34, 38, 1],
        [4.4, a, 60, 40, 1],
        [6.6, P.L, 62, 40, 1],
        [7.2, P.L, 62, 36, 1],
        [8.4, P.L, 62, -44, 0.02],
        [9.0, P.L, 62, -40, 0.02],
        [10.6, a, 40, 0, 0.02],
        [13.0, 0.6, 1, 0, 0.02],
        [14.0, -0, 1, 4, 0.7],
        [14.8, 0, 3, 34, 1],
        [16.6, a, 40, 38, 1],
        [18.6, P.L, 62, 40, 1],
        [19.2, P.L, 62, 36, 1],
        [20.4, P.L, 62, -44, 0.02],
        [21.0, P.L, 62, -40, 0.02],
        [23.4, a, 34, 0, 0.02],
        [27.5, 0.9, 1, 0, 0.02],
        [29.5, 0, 1, 4, 0.7],
        [31, 0, 3, 34, 1],
        [TRUCK_SPACING / 2, 0, 3, 34, 1],
      ],
      TRUCK_SPACING / 2
    );
    site.addStatic('gravel_pile', -13.0, 0.3, 0, 3.1, 'mound', -0.05);
    addExcavator(site, 15.5, 14.2, 200, [3, 13, 23], TRUCK_SPACING / 2, [21, 12.2], [9.4, 13.8], {
      hg: 0.3,
      ht: 3.4,
      color: GRAVEL_COLOR,
    });
    site.addStatic('gravel_pile', 8.4, 14.0, 30, 3.0, 'mound', -0.05);
    site.addStatic('warning_sign', -27, -10.8, -135, 0.3, 'planks');
    site.addStatic('notice_board', -22.8, -9.6, -122, 0.5, 'planks');
    site.addInstanced(
      'cone',
      [-16, -8, 0, 8, 16].map(u => [u, -10.8])
    );
  },
};
const aroundX = [
  [0, 0],
  [23, 0],
  [TRUCK_SPACING - 21, LOOP_LENGTH * 0.62],
  [TRUCK_SPACING, LOOP_LENGTH],
];
const aroundZ = [
  [0, 0],
  [22, 0],
  [36, LOOP_LENGTH / 2 - 1.5],
  [58, LOOP_LENGTH / 2 - 1.5],
  [TRUCK_SPACING, LOOP_LENGTH],
];

export function placeArchMachines(world, s) {
  const track = world.track;
  if (!constructionAssets || !constructionAssets.m) {
    return false;
  }

  for (const sg of [1, -1]) {
    const point = track.pointAt(s, sg * 8.9);
    const g = { x: point.x, z: point.z, heading: point.heading, side: sg, v: 'empty' };
    const site = new Site(world, g);
    const U = site.unit('excavator', [], null);
    U.uv(0, 0, -PI / 2, 1.6, 1.1);
    track.addCollider(point.x, point.z, 2.1, 'excavator');

    U.pose = (q, t) => {
      const sin = Math.sin(t * 0.9 + (sg > 0 ? 0 : PI));
      const n = Math.max(0, Math.sin(t * 0.31)) ** 3;
      excavatorArm(q, 0, 6.3 + sin * 0.1 * n, 6.75 + sin * 0.16 * n, (-6 + sin * 9 * n) * DEGREES, 0.02);
    };

    (world.sites = world.sites || []).push(site);
  }

  return true;
}

/**
 * Machines scattered around the quarry (track.machines): the excavator digs on the spot, the dump truck
 * tips its load at intervals.
 */
export function placeQuarryMachines(world) {
  const track = world.track;
  if (!constructionAssets || !constructionAssets.m) {
    return false;
  }

  (track.machinery || []).forEach((it, i) => {
    const site = new Site(world, { x: it.x, z: it.z, heading: it.rotation, side: 1, v: 'empty' });
    const ph = i * 7.3;
    (world.sites = world.sites || []).push(site);

    if (it.t === 'truck') {
      const U = site.unit('dump', [], null);
      U.uv(0, 0, 0);

      U.pose = (q, t) => {
        t = (t + ph) % 46;
        const th =
          45 *
          DEGREES *
          (t < 8 ? 0 : t < 13 ? ease((t - 8) / 5) : t < 20 ? 1 : t < 25 ? 1 - ease((t - 20) / 5) : 0);
        const fill = t < 12 ? 1 : t < 18 ? 1 - (t - 12) / 6 : t < 28 ? 0.02 : Math.min(1, (t - 28) / 16);
        tipBed(q, th, fill);

        if (t > 12 && t < 18.5) {
          site.emitDust(q.points(-4.6, 0.9, (Math.random() - 0.5) * 1.8), 6, GRAVEL_COLOR, { s: 1 });
          if (site.chance(16)) {
            site.dust(q.points(-5, 0.2, (Math.random() - 0.5) * 2), 1, { a: 0.38, s: 1.7 });
          }
        }

        if (site.chance(1.6)) {
          site.smoke(q.points(1.7, 3, 0.95));
        }
      };
    } else {
      const T0 = 13;
      const K = digCycle([2], T0, [40 * DEGREES, 6.0], [-62 * DEGREES, 5.6], 0.1, 3.6);
      const U = site.unit('excavator', [], null);
      U.uv(0, 0, 0, 1.6, 1.1);

      U.pose = (q, t) => {
        const k = digPose(K, t + ph, T0);
        excavatorArm(q, k[1], k[2], k[3], k[4] * DEGREES, k[5]);

        if (site.parts) {
          const y = U.yaw + k[1];
          const r = U.bucketJoint[0];
          const g = [
            U.x + Math.sin(y) * r,
            U.mesh.position.y + 1.02 + U.bucketJoint[1] - 0.9,
            U.z + Math.cos(y) * r,
          ];
          const di = q.load === undefined ? 0 : k[5] - q.load;
          q.load = k[5];

          if (di < -0.004) {
            site.emitDust(g, 5, GRAVEL_COLOR);
            site.dust(g, 1, { a: 0.3 });
          }

          if (site.chance(2.2)) {
            site.smoke([U.x - Math.sin(y) * 0.9, U.mesh.position.y + 3.2, U.z - Math.cos(y) * 0.9]);
          }
        }
      };
    }
  });

  return true;
}

/** Called while the world is built, once the ground exists. */
export function placeConstructionSites(world) {
  world.construction = null;
  const track = world.track;
  track.motion = [];

  if (!constructionAssets || !constructionAssets.m) {
    return;
  }

  constructionAssets.dust.value.set(track.def.col.d2);
  const A = (world.sites = track.sites.filter(g => g.t === 'construction').map(g => new Site(world, g)));
  world.construction = {
    A,
    motion: (dt, cam, parts, wetness) => {
      for (const a of A) {
        a.motion(dt, cam, parts, wetness);
      }
    },
    // Nearest machine to the camera: distance, direction, how hard it works and whether it is reversing.
    nearestSound: cam => {
      let m = null;
      let d0 = 1e9;
      let d2 = 1e9;
      let md = 1e9;
      const elements = cam.matrixWorld.elements;
      const eye = cam.position;

      for (const a of A) {
        if (Math.hypot(a.spot.x - eye.x, a.spot.z - eye.z) > 260) {
          continue;
        }

        for (const u of a.units) {
          if (u.x === undefined) {
            continue;
          }

          const distance = Math.hypot(u.x - eye.x, u.z - eye.z);
          if (distance < d0) {
            d2 = d0;
            d0 = distance;
            m = u;
          } else if (distance < d2) {
            d2 = distance;
          }

          if ((u.vj || 0) < -0.18 && distance < md) {
            md = distance;
          }
        }
      }

      if (!m) {
        return null;
      }

      return {
        d: d0,
        d2,
        pan: ((m.x - eye.x) * elements[0] + (m.z - eye.z) * elements[2]) / Math.max(d0, 4),
        k: m.kj || 0,
        reverse: md,
      };
    },
  };
}

/** Workers, log piles and clearing of the site. */
export function decorateSites(track, items) {
  for (const site of track.sites) {
    if (site.t === 'construction') {
      const i0 = items.findIndex(i => i.t === 'construction');
      if (i0 >= 0) {
        items.splice(i0, 1);
      }

      const sin = Math.sin(site.heading);
      const cos = Math.cos(site.heading);
      const n = [-cos * site.side, sin * site.side];
      const d = (u, v) => [site.x + sin * u + n[0] * v, site.z + cos * u + n[1] * v];

      const page = a => {
        const x = Math.cos(a);
        const y = Math.sin(a);
        return Math.atan2(sin * x + n[0] * y, cos * x + n[1] * y);
      };

      const person =
        site.v === 'wood'
          ? [
              [6.2, 10.4, 200],
              [-5.5, 11.2, -20],
              [-20.6, 4, 0],
              [20.8, -8.6, -120],
            ]
          : site.v === 'rock'
            ? [
                [2.6, 11.6, 180],
                [-20, 10.5, -40],
                [20.5, -8.8, -120],
              ]
            : [
                [16.4, 9.6, 200],
                [18.4, 9.9, 170],
                [-4.6, 11.6, -60],
                [-20.8, -9.4, -100],
                [6.6, 10.2, 220],
                [21.2, -8.9, -120],
              ];
      for (const [u, v, a] of person) {
        const [x, z] = d(u, v);
        items.push({
          t: 'person',
          m: 6,
          x,
          y: track.grid(x, z),
          z,
          scale: 1,
          rotation: page(a * DEGREES),
          v: 0.99,
        });
      }

      if (site.v === 'wood') {
        for (const [u, v, a, sc] of [
          [10.2, 13.6, 90, 1],
          [15.8, 13.2, 92, 1.05],
          [21.5, 12.4, 80, 0.95],
          [-21, 10.5, 30, 0.9],
        ]) {
          const [x, z] = d(u, v);
          const y = page(a * DEGREES);
          items.push({ t: 'wood', x, y: track.grid(x, z), z, scale: sc, rotation: y });

          for (const o of [-2.4, 0, 2.4]) {
            track.addCollider(x + Math.sin(y) * o, z + Math.cos(y) * o, 1.5, 'wood');
          }
        }
      }
    }
  }
}
