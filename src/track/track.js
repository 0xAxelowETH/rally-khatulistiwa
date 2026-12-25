// Builds the road, terrain heights, colliders, pace notes and object placement of a stage. No
// rendering here.
import { clamp, createRandom, lerp, smoothstep } from '../core/math.js';
import { fractalNoise, noise2D } from '../core/noise.js';
import { sampleNoise } from '../core/noise-textures.js';
import { CELL_SIZE, CHUNK_SIZE, SAMPLE_STEP } from './constants.js';
import { followRidge, LANDFORMS, poseBetween } from './landforms.js';
import { curvatureFromCorners, PADDING } from './reverse.js';

export class Track {
  constructor(definition) {
    this.def = definition;
    this.halfWidth = definition.halfWidth;
    const halfWidth = definition.halfWidth;

    // Centre line from the list of corners
    const source = definition.source || definition;
    const pad = PADDING;
    const rawCurvature = curvatureFromCorners(source.seq);
    const n = (this.n = rawCurvature.length);
    const G = [];

    for (let i = -7; i <= 7; i++) {
      G.push(Math.exp((-i * i) / 18));
    }

    const gs = G.reduce((a, b) => a + b);
    const F = () => new Float32Array(n);
    Object.assign(this, {
      x: F(),
      z: F(),
      h: F(),
      heading: F(),
      curvature: F(),
      mud: F(),
      crossLevel: F(),
      bridgeBlend: F(),
      bank: F(),
    });

    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -7; j <= 7; j++) {
        s += G[j + 7] * (rawCurvature[clamp(i + j, 0, n - 1)] || 0);
      }

      this.curvature[i] = s / gs;
    }

    let x = 0;
    let z = 0;
    let th = source.startHeading || 0;

    for (let i = 0; i < n; i++) {
      this.x[i] = x;
      this.z[i] = z;
      this.heading[i] = th;
      const m = th + (this.curvature[i] * SAMPLE_STEP) / 2;
      x += Math.sin(m) * SAMPLE_STEP;
      z += Math.cos(m) * SAMPLE_STEP;
      th += this.curvature[i] * SAMPLE_STEP;
    }

    // Reversed: exactly the same road and terrain, in the opposite order.
    if (definition.source) {
      for (const q of ['x', 'z', 'heading', 'curvature']) {
        this[q].reverse();
      }

      for (let i = 0; i < n; i++) {
        this.heading[i] += Math.PI;
        this.curvature[i] = -this.curvature[i];
      }
    }

    this.length = (n - 1) * SAMPLE_STEP;
    this.startS = pad * SAMPLE_STEP + 20;
    this.finishS = this.length - pad * SAMPLE_STEP - 20;
    let x0 = 1e9;
    let x1 = -1e9;
    let z0 = 1e9;
    let z1 = -1e9;

    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, this.x[i]);
      x1 = Math.max(x1, this.x[i]);
      z0 = Math.min(z0, this.z[i]);
      z1 = Math.max(z1, this.z[i]);
    }

    this.box = [x0, x1, z0, z1];

    // Road elevation. The beach is on the west side (small x).
    const raw = F();
    for (let i = 0; i < n; i++) {
      raw[i] = definition.high
        ? poseBetween(definition.high, i * SAMPLE_STEP)
        : this.base(this.x[i], this.z[i], true) + (definition.climb0 || 0) + (definition.climb * i) / n;
    }

    for (let i = 0; i < n; i++) {
      let s = 0;
      let w = 0;

      for (let j = -24; j <= 24; j++) {
        const g = Math.exp((-j * j) / 220);
        s += g * raw[clamp(i + j, 0, n - 1)];
        w += g;
      }

      this.h[i] = s / w;
    }

    if (definition.sea) {
      for (let i = 0; i < n; i++) {
        this.h[i] = Math.max(this.h[i], 2.4);
      }
    }

    // Limit the gradient: crests that are too steep are cut, dips are filled.
    if (definition.steepness) {
      for (let q = 0; q < 900; q++) {
        let m = 0;
        for (let k = 0; k < n - 1; k++) {
          const i = q & 1 ? n - 2 - k : k;
          const d = this.h[i + 1] - this.h[i];
          const e = Math.abs(d) - definition.steepness * SAMPLE_STEP;

          if (e > 0) {
            const g = Math.sign(d) * e * 0.5;
            this.h[i] += g;
            this.h[i + 1] -= g;
            m = Math.max(m, e);
          }
        }

        if (m < 0.004) {
          break;
        }
      }
    }

    this.crests = definition.crest.map(c => c[0]);
    for (const [s0, a, r] of definition.crest) {
      for (let i = 0; i < n; i++) {
        const u = (i * SAMPLE_STEP - s0) / r;
        if (Math.abs(u) < 3) {
          this.h[i] += a * Math.exp(-u * u * (u > 0 ? 1.9 : 0.8));
        }
      }
    }

    // Rivers: bridges and fords
    this.rivers = [];
    const river = (s, bridge) => {
      const i = Math.round(s / SAMPLE_STEP);
      const hw = bridge ? 9 : 6.5;

      if (bridge) {
        const a = i - 9;
        const b = i + 9;
        const ha = this.h[a];
        const hb = this.h[b];

        for (let j = a; j <= b; j++) {
          this.h[j] = lerp(ha, hb, (j - a) / (b - a)) + 0.25 * (1 - ((j - i) / 9) ** 2);
        }

        for (let j = i - 6; j <= i + 6; j++) {
          this.bridgeBlend[j] = 1;
        }
      } else {
        const h0 = this.h[i];
        for (let j = -20; j <= 20; j++) {
          const w = smoothstep(20, 4, Math.abs(j));
          this.h[i + j] = lerp(this.h[i + j], h0 - 0.85, w);
        }
      }

      const r = {
        i,
        s: i * SAMPLE_STEP,
        bridge,
        halfWidth: hw,
        x: this.x[i],
        z: this.z[i],
        heading: this.heading[i],
        L: [0, 0],
      };

      [1, -1].forEach((sg, q) => {
        let v = 8;
        for (; v < 130; v += 4) {
          const px = r.x - Math.cos(r.heading) * v * sg;
          const pz = r.z + Math.sin(r.heading) * v * sg;
          let bad = false;

          for (let j = 0; j < n; j += 2) {
            if (Math.abs(j - i) > 30 && Math.hypot(this.x[j] - px, this.z[j] - pz) < 30) {
              bad = true;
              break;
            }
          }

          if (bad) {
            break;
          }
        }

        r.L[q] = v;
      });

      this.rivers.push(r);
    };

    definition.ford.forEach(s => river(s, false));
    definition.bridge.forEach(s => river(s, true));

    // Limit crests so that jumps stay believable.
    const lim = F();
    for (let i = 0; i < n; i++) {
      lim[i] = 0.012 * SAMPLE_STEP * SAMPLE_STEP;
    }

    for (const [s0] of definition.crest) {
      for (let i = 0; i < n; i++) {
        if (Math.abs(i * SAMPLE_STEP - s0) < 34) {
          lim[i] = 0.021 * SAMPLE_STEP * SAMPLE_STEP;
        }
      }
    }

    for (let q = 0; q < 400; q++) {
      for (let i = 1; i < n - 1; i++) {
        const c = this.h[i] * 2 - this.h[i - 1] - this.h[i + 1];
        if (c > lim[i]) {
          const e = (c - lim[i]) / 6;
          this.h[i] -= 2 * e;
          this.h[i - 1] += e;
          this.h[i + 1] += e;
        }
      }
    }

    for (const r of this.rivers) {
      r.water = this.h[r.i] + (r.bridge ? -2.9 : 0.24);
      r.bed = r.water - (r.bridge ? 1.4 : 0.75);

      if (definition.stream) {
        this.traceStream(r);
      }
    }

    this.wall = (definition.wall || []).map(([s0, s1, sg, h]) => ({ s0, s1, side: sg, h }));
    this.pond = definition.pond || null;
    this.cliff = (definition.cliff || []).map(followRidge);

    // Flood: the road is levelled and water covers it
    this.flood = null;
    if (definition.flood) {
      const a = (definition.flood[0] / SAMPLE_STEP) | 0;
      const b = (definition.flood[1] / SAMPLE_STEP) | 0;
      let lv = 1e9;

      for (let i = a; i <= b; i++) {
        lv = Math.min(lv, this.h[i]);
      }

      lv -= 0.35;
      for (let i = a - 34; i <= b + 34; i++) {
        this.h[i] = lerp(
          this.h[i],
          lv + 0.05 * Math.sin(i * 0.21),
          smoothstep(a - 34, a, i) * smoothstep(b + 34, b, i)
        );
      }

      this.flood = { a, b, y: lv + 0.3, s0: definition.flood[0], s1: definition.flood[1] };
    }

    // Mud along the road
    for (let i = 0; i < n; i++) {
      const s = i * SAMPLE_STEP;
      let m = 0.12 + 0.22 * noise2D(s * 0.013, definition.seed + 4);

      for (const [a, b, v] of definition.mud) {
        m = Math.max(m, v * smoothstep(a - 14, a + 10, s) * smoothstep(b + 14, b - 10, s));
      }

      for (const r of this.rivers) {
        if (!r.bridge) {
          m = Math.max(m, 0.8 * smoothstep(30, 8, Math.abs(s - r.s)));
        }
      }

      if (this.bridgeBlend[i]) {
        m = 0;
      }

      this.mud[i] = m;
      this.crossLevel[i] = lerp(-0.86, 0.02, m);
      this.bank[i] = clamp(this.curvature[i] * 2.2, -0.06, 0.06);
    }

    // Spatial hash of the road samples. A dense grid is much faster to read than a Map.
    const hs = (this.hashSize = 16);
    this.hashX = Math.floor(x0 / hs);
    this.hashZ = Math.floor(z0 / hs);
    this.hashRows = Math.floor(z1 / hs) - this.hashZ + 1;
    this.hashColumns = Math.floor(x1 / hs) - this.hashX + 1;
    this.hashCells = new Array(this.hashColumns * this.hashRows);

    for (let i = 0; i < n; i++) {
      const k =
        (Math.floor(this.x[i] / hs) - this.hashX) * this.hashRows + Math.floor(this.z[i] / hs) - this.hashZ;
      (this.hashCells[k] || (this.hashCells[k] = [])).push(i);
    }

    // Large roadside buildings (def.buildings): find the straight closest to f (0..1 of the stage), level
    // the ground and keep plants away
    this.sites = [];
    for (const g of definition.buildings || []) {
      const L2 = g.L / 2;
      const hl = Math.ceil((L2 + 10) / SAMPLE_STEP);
      let ok = null;

      for (let q = 0; q < n * 0.4 && !ok; q++) {
        for (const a of q ? [q, -q] : [0]) {
          const i = Math.round(n * g.f) + a;
          if (
            i < 55 ||
            i > n - 55 ||
            this.rivers.some(r => Math.abs(r.i - i) * SAMPLE_STEP < L2 + 46) ||
            (this.flood && i > this.flood.a - 60 && i < this.flood.b + 60) ||
            definition.crest.some(c => Math.abs(c[0] - i * SAMPLE_STEP) < L2 + 26) ||
            (/logged|burnt/.test(this.zone(i * SAMPLE_STEP)) && !g.zoned) ||
            this.sites.some(o => Math.abs(o.s - i * SAMPLE_STEP) < o.L2 + L2 + 24)
          ) {
            continue;
          }

          let m = 0;
          for (let j = -hl; j <= hl; j++) {
            m = Math.max(m, Math.abs(this.curvature[i + j]));
          }

          if (m > 1 / 330) {
            continue;
          }

          for (const sg of g.side ? [g.side] : [1, -1]) {
            const d = definition.halfWidth + g.distance + g.D / 2;
            let free = true;

            for (let u = -L2 - 5; u <= L2 + 5 && free; u += 5) {
              for (const v of [-g.D / 2 - 2, 0, g.D / 2 + 5]) {
                const point = this.pointAt(i * SAMPLE_STEP + u, sg * (d + v));
                const nearest = this.near(point.x, point.z, definition.halfWidth + g.distance - 3.5);

                if (nearest) {
                  free = false;
                  break;
                }
              }
            }

            if (
              definition.sea &&
              free &&
              this.base(this.at(i * SAMPLE_STEP, sg * d).x, this.at(i * SAMPLE_STEP, sg * d).z) < 1.6
            ) {
              free = false;
            }

            if (free) {
              const point = this.at(i * SAMPLE_STEP, sg * d);
              let y = 0;

              for (let j = -hl; j <= hl; j++) {
                y += this.h[i + j] / (2 * hl + 1);
              }

              ok = {
                ...g,
                i,
                s: i * SAMPLE_STEP,
                side: sg,
                d,
                x: point.x,
                z: point.z,
                heading: point.heading,
                y: y - 0.05,
                L2,
                D2: g.D / 2,
                rotation: point.heading + (sg * Math.PI) / 2,
              };

              break;
            }
          }

          if (ok) {
            break;
          }
        }
      }

      if (ok) {
        this.sites.push(ok);
      }
    }

    // Vertical rock walls (shared by rendering, collision and object placement)
    this.rockWalls = [];
    if (definition.terraces) {
      this.buildTerraces();
    }

    for (const w of this.wall) {
      this.roadWallColumns(w.s0, w.s1, w.side, halfWidth + 3.2, s => [
        this.h[Math.round(s / SAMPLE_STEP)] - 0.35,
        w.h * this.wallFactor(w, s),
      ]);
    }

    for (const t of this.cliff) {
      this.rockWalls.push({ columns: t.columns, free: 1 });
    }

    // Terrain height grid
    const M = 230;
    this.gx = Math.floor((x0 - M) / CHUNK_SIZE) * CHUNK_SIZE;
    this.gz = Math.floor((z0 - M) / CHUNK_SIZE) * CHUNK_SIZE;
    this.nx = (Math.ceil((x1 + M - this.gx) / CHUNK_SIZE) * CHUNK_SIZE) / CELL_SIZE + 1;
    this.nz = (Math.ceil((z1 + M - this.gz) / CHUNK_SIZE) * CHUNK_SIZE) / CELL_SIZE + 1;
    this.heights = new Float32Array(this.nx * this.nz).fill(NaN);
    this.rainLevel = 0;
    this.colliders = new Map();
    this.notes = this.makeNotes();

    // Target speed profile for the bot.
    this.targetSpeed = F();
    for (let i = 0; i < n; i++) {
      const kk = Math.abs(this.curvature[i]);
      this.targetSpeed[i] = Math.min(46, Math.sqrt(8.2 / Math.max(kk, 1e-4)));
    }

    for (let i = n - 2; i >= 0; i--) {
      this.targetSpeed[i] = Math.min(
        this.targetSpeed[i],
        Math.sqrt(this.targetSpeed[i + 1] ** 2 + 2 * 5.2 * SAMPLE_STEP)
      );
    }
  }

  zone(s) {
    for (const [a, b, z] of this.def.zone || []) {
      if (s >= a && s < b) {
        return z;
      }
    }

    return '';
  }

  base(x, z, road) {
    const d = this.def;
    const s = d.seed * 13.7;
    let h = (fractalNoise(x / d.wave + s, z / d.wave - s, 3) - 0.5) * 2 * d.amplitude;

    if (d.landform) {
      h += LANDFORMS[d.landform](x, z, s);
    }

    if (d.sea) {
      const c = this.box[0] - 26 + (noise2D(z / 90, s) - 0.5) * 30;
      const u = x - c;
      h = (h + d.amplitude * 0.7) * smoothstep(10, 110, u) + clamp(u * 0.085, -7, 4.5);
    }

    if (!road) {
      h += (fractalNoise(x / 34 + s, z / 34, 3) - 0.5) * (d.sea ? 2.4 : 6.5);
    }

    return h;
  }

  /** Projects (x, z) onto the road, starting from a hint index. */
  locate(x, z, hint) {
    const n = this.n;
    let bi = hint | 0;
    let bd = 1e18;
    const a = Math.max(0, bi - 14);
    const b = Math.min(n - 1, bi + 14);

    for (let i = a; i <= b; i++) {
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }

    return this.project(x, z, bi);
  }

  project(x, z, i) {
    const n = this.n;
    const dx = x - this.x[i];
    const dz = z - this.z[i];
    const th = this.heading[i];
    const sin = Math.sin(th);
    const cos = Math.cos(th);
    const t = clamp((dx * sin + dz * cos) / SAMPLE_STEP, -1, 1);
    let j = i;
    let f = t;

    if (t < 0) {
      j = Math.max(0, i - 1);
      f = t + 1;
    } else if (i === n - 1) {
      j = i - 1;
      f = 1;
    }

    const q = Math.min(n - 1, j + 1);
    const L = A => A[j] + (A[q] - A[j]) * f;
    const px = L(this.x);
    const pz = L(this.z);
    const h2 = L(this.heading);
    const ex = x - px;
    const ez = z - pz;
    const d = -ex * Math.cos(h2) + ez * Math.sin(h2);

    return {
      i,
      s: (j + f) * SAMPLE_STEP,
      d,
      dist: Math.hypot(ex, ez),
      h: L(this.h),
      heading: h2,
      mud: L(this.mud),
      crossLevel: L(this.crossLevel),
      bank: L(this.bank),
      bridgeBlend: this.bridgeBlend[i],
    };
  }

  /**
   * Mountain stream: the surface follows the slope (pools, rapids, waterfall) while the bed narrows and
   * winds away from the road. Sampled every 3 m on both sides of the road.
   */
  traceStream(r) {
    const N = 44;
    const D = 3;
    const Y = new Float32Array(2 * N + 1);
    const B = Y.slice();
    const O = Y.slice();
    const sin = Math.sin(r.heading);
    const cos = Math.cos(r.heading);
    const tj = this.def.waterfall && Math.abs(this.def.waterfall.s - r.s) < 12 ? this.def.waterfall : null;
    const ground = (v, o) => this.base(r.x - cos * v + sin * o, r.z + sin * v + cos * o, true);

    for (const sg of [1, -1]) {
      const climb = ground(40 * sg, 0) > ground(-40 * sg, 0);
      const water = tj && sg === tj.side;
      let y = r.water;

      for (let k = sg > 0 ? 0 : 1; k <= N; k++) {
        const a = k * D;
        const v = a * sg;
        const o =
          7 *
          smoothstep(12, 44, a) *
          (noise2D(v * 0.026 + 40, r.s * 0.013) - 0.5) *
          2 *
          (water ? smoothstep(tj.v0 + 4, tj.v0 + 30, a) : 1);
        const g = ground(v, o);
        const q = k * sg + N;
        let hw = lerp(r.halfWidth, 2.7, smoothstep(8, 26, a));

        if (water) {
          hw = a <= tj.v0 ? lerp(r.halfWidth, 7.5, smoothstep(4, 14, a)) : 2.6;
          if (a > tj.v0 && a - D <= tj.v0) {
            r.fall = tj.h;
            y = r.water + r.fall;
          }
        }

        if (a > 9 && !(water && a <= tj.v0)) {
          y = climb ? clamp(g - 1, y, y + D * 0.5) : clamp(g - 1, y - D * 0.75, y - D * 0.012);
        }

        if (!climb && a > 40 && g > y + 3.5 && !r.stop) {
          r.stop = 1;
          r.L[sg > 0 ? 0 : 1] = Math.min(r.L[sg > 0 ? 0 : 1], a);
        }

        Y[q] = y;
        B[q] = hw;
        O[q] = o;
      }
    }

    Object.assign(r, { flow: { N, D, Y, B, O }, tj });
    if (tj) {
      this.waterfall = r;
    }
  }

  flowAt(r, v) {
    const { N, D, Y, B, O } = r.flow;
    const f = clamp(v / D + N, 0, 2 * N - 0.001);
    const i = f | 0;
    const k = f - i;

    return [lerp(Y[i], Y[i + 1], k), lerp(B[i], B[i + 1], k), lerp(O[i], O[i + 1], k)];
  }

  /** Distance of the waterfall wall from the road axis (curved like an alcove). */
  front(u) {
    return this.waterfall.tj.v0 - 0.0085 * u * u + (noise2D(u * 0.11 + 5, 3.3) - 0.5) * 2.2;
  }

  /** The uphill side. */
  uphillSide(s) {
    const point = this.at(s, 26);
    const b = this.at(s, -26);
    return this.base(point.x, point.z, true) > this.base(b.x, b.z, true) ? 1 : -1;
  }

  wallFactor(w, s) {
    return (
      smoothstep(w.s0, w.s0 + 12, s) *
      smoothstep(w.s1, w.s1 - 12, s) *
      (0.84 + 0.32 * noise2D(s * 0.05, w.s0))
    );
  }

  /** Columns of a wall that runs parallel to the road: foot, facing direction and height. */
  roadWallColumns(s0, s1, sg, e, f) {
    const columns = [];
    let u = 0;
    let px, pz;

    for (let s = s0; s <= s1 + 0.01; s += 1) {
      const point = this.pointAt(s, sg * e);
      const [y, h, b = 0, hb = 0, t = 10.5] = f(s);

      if (px !== undefined) {
        u += Math.hypot(point.x - px, point.z - pz);
      }

      px = point.x;
      pz = point.z;
      const g =
        1 + (noise2D(s * 0.21, e + sg * 7) - 0.5) * 0.2 + (noise2D(s * 0.83, e + sg * 3) - 0.5) * 0.09;
      columns.push({
        x: point.x,
        z: point.z,
        nx: sg * Math.cos(point.heading),
        nz: -sg * Math.sin(point.heading),
        y,
        h: h * g,
        b,
        hb: hb * (2 - g),
        u,
        s,
        t,
      });
    }

    if (columns.length > 6) {
      this.rockWalls.push({ columns, side: sg, e });
    }
  }

  /**
   * Quarry terraces: between two road sections at different levels the ground climbs over two vertical
   * walls. td = height difference on each side (0 normal, -1 level up to the terrace edge), tf = 1 when
   * there is room for both walls, tr = 1 for the top wall.
   */
  buildTerraces() {
    const terraces = this.def.terraces;
    const n = this.n;
    const halfWidth = this.halfWidth;
    const C = () => new Float32Array(n);
    const a = Math.round(terraces.s[0] / SAMPLE_STEP);
    const b = Math.round(terraces.s[1] / SAMPLE_STEP);
    this.terraceInner = halfWidth + 3.2;
    this.terraceOuter = this.terraceInner + 7.4;
    this.terraceStep = [C(), C()];
    this.terraceFull = [C(), C()];
    this.terraceTop = [C(), C()];

    for (const sd of [0, 1]) {
      const sg = sd ? -1 : 1;
      const D = this.terraceStep[sd];
      const R1 = this.terraceTop[sd];
      const f = this.terraceFull[sd];
      const Q = C();

      for (let i = a; i <= b; i++) {
        const point = this.at(i * SAMPLE_STEP, sg * 40);
        const nearest = this.near(point.x, point.z, 27);

        if (nearest) {
          const d = this.h[nearest.i] - this.h[i];
          Q[i] = d > 0.25 ? d : -1;
        }

        f[i] = -this.curvature[i] * sg > 1 / 45 ? 0 : 1;
      }

      for (const [s0, s1, g, H] of terraces.rim || []) {
        if (g === sg) {
          for (let i = Math.round(s0 / SAMPLE_STEP); i <= s1 / SAMPLE_STEP; i++) {
            if (Q[i] <= 0) {
              Q[i] = H * smoothstep(s0, s0 + 16, i * SAMPLE_STEP) * smoothstep(s1, s1 - 16, i * SAMPLE_STEP);
              R1[i] = 1;
            }
          }
        }
      }

      const f0 = f.slice();
      for (let i = 0; i < n; i++) {
        if (Q[i] < 0) {
          D[i] = -1;
          continue;
        }

        let m = 0;
        let w = 0;
        let g = 0;

        for (let j = -7; j <= 7; j++) {
          const v = Q[clamp(i + j, 0, n - 1)];
          m += Math.max(0, v);
          w++;
          g += f0[clamp(i + j, 0, n - 1)];
        }

        D[i] = Q[i] > 0 ? (m / w) * smoothstep(a - 1, a + 8, i) : 0;
        f[i] = g / 15;
      }

      let i0 = -1;
      for (let i = a - 1; i <= b + 1; i++) {
        const has = D[i] > 0.5;
        if (has && i0 < 0) {
          i0 = i;
        }

        if (!has && i0 >= 0) {
          const L = (s, A) => {
            const k = Math.min(n - 2, Math.floor(s / SAMPLE_STEP));
            return lerp(A[k], A[k + 1], s / SAMPLE_STEP - k);
          };

          this.roadWallColumns(i0 * SAMPLE_STEP, (i - 1) * SAMPLE_STEP, sg, this.terraceInner, s => {
            const d = Math.max(0, L(s, D));
            const g = L(s, f);
            const B = d * 0.46 * g;
            return [L(s, this.h) - 0.35, d - B + 0.35, 7.4 * g, B, lerp(8.6, 10.8, g)];
          });

          i0 = -1;
        }
      }
    }
  }

  /** Position of a point relative to the pond: < 1 is inside (with an irregular shoreline). */
  pondFactor(x, z) {
    const pond = this.pond;
    const a = (x - pond.x) / pond.rx;
    const b = (z - pond.z) / pond.rz;
    return Math.hypot(a, b) + (noise2D(x / 17, z / 17) - 0.5) * 0.16;
  }

  /** Exposed quarry ground (0..1), used for the soil colour and for plant placement. */
  bareGround(x, z) {
    const nearest = this.near(x, z, 100);
    let b = 0;

    if (nearest && this.zone(nearest.i * SAMPLE_STEP) === 'rock') {
      b = smoothstep(66, 44, nearest.d + (noise2D(x * 0.06, z * 0.06) - 0.5) * 26);
      if (this.terraceTop) {
        const p = this.project(x, z, nearest.i);
        const sd = p.d > 0 ? 0 : 1;

        if (this.terraceTop[sd][nearest.i]) {
          b *= smoothstep(this.terraceOuter + 12, this.terraceOuter + 7, p.dist);
        }
      }
    }

    if (this.def.floor) {
      const [cx, cz, r] = this.def.floor;
      b = Math.max(b, smoothstep(r + 20, r, Math.hypot(x - cx, z - cz)));
    }

    if (this.pond) {
      b = Math.max(b, smoothstep(1.95, 1.6, this.pondFactor(x, z)));
    }

    return b;
  }

  /** Nearest road sample through the spatial hash. */
  near(x, z, rad) {
    const r = Math.ceil(rad / this.hashSize);
    const cx = Math.floor(x / this.hashSize) - this.hashX;
    const cz = Math.floor(z / this.hashSize) - this.hashZ;
    const hashCells = this.hashCells;
    const X = this.x;
    const Z = this.z;
    const H = this.h;
    const hashRows = this.hashRows;
    const a1 = Math.min(this.hashColumns - 1, cx + r);
    const b0 = Math.max(0, cz - r);
    const b1 = Math.min(hashRows - 1, cz + r);
    let bi = -1;
    let bd = rad * rad;
    let sw = 0;
    let shader = 0;

    for (let a = Math.max(0, cx - r); a <= a1; a++) {
      for (let b = b0; b <= b1; b++) {
        const l = hashCells[a * hashRows + b];
        if (!l) {
          continue;
        }

        for (let q = 0; q < l.length; q++) {
          const k = l[q];
          const dx = X[k] - x;
          const dz = Z[k] - z;
          const d = dx * dx + dz * dz;

          if (d < bd) {
            bd = d;
            bi = k;
          }

          const w = 1 / (d * d + 40);
          sw += w;
          shader += w * H[k];
        }
      }
    }

    return bi < 0 ? null : { i: bi, d: Math.sqrt(bd), average: shader / sw };
  }

  roadHeight(d, h, bank) {
    const a = Math.abs(d);
    const halfWidth = this.halfWidth;
    return h + d * bank - 0.06 * (a / halfWidth) ** 2 - (a > halfWidth ? (a - halfWidth) ** 2 * 0.16 : 0);
  }

  /** Terrain height without the road strip. */
  height(x, z) {
    const halfWidth = this.halfWidth;
    const nearest = this.near(x, z, 52);
    let h = this.base(x, z);

    // The slope follows the gradient of the road.
    if (this.def.climb) {
      h += (this.def.climb0 || 0) + (this.def.climb * this.forward(x, z)) / this.n;
    }

    if (nearest) {
      const p = this.project(x, z, nearest.i);
      const dist = p.dist;
      const rh = lerp(p.h + p.d * p.bank, nearest.average, smoothstep(halfWidth + 3, halfWidth + 14, dist));
      const t = smoothstep(halfWidth + 3, 44, dist);
      const lo = lerp(-0.62, -0.2, smoothstep(halfWidth - 0.5, halfWidth + 2.4, dist));
      const fz = this.flood && nearest.i > this.flood.a - 26 && nearest.i < this.flood.b + 26;
      const berm =
        (this.def.sea ? 0.35 : fz ? 0.12 : 1.5) *
        smoothstep(halfWidth + 2.5, halfWidth + 8, dist) *
        noise2D(x * 0.045 + 3, z * 0.045);
      h = lerp(rh + lo + berm, h, t);
      const D = this.terraceStep && this.terraceStep[p.d > 0 ? 0 : 1][nearest.i];

      if (D) {
        const sd = p.d > 0 ? 0 : 1;
        const e = dist;
        const g =
          p.h +
          p.d * p.bank * smoothstep(halfWidth + 5, halfWidth, e) +
          lo +
          0.55 * smoothstep(halfWidth + 4, halfWidth + 9, e) * (noise2D(x * 0.11, z * 0.11) - 0.3);

        if (D < 0) {
          h = g;
        } else {
          const st = lerp(this.terraceInner + 4.4, this.terraceInner + 11.6, this.terraceFull[sd][nearest.i]);
          const y = g + D * smoothstep(st, st + 1.9, e);
          h = this.terraceTop[sd][nearest.i] ? lerp(y, Math.max(h, y), smoothstep(st + 6, 50, e)) : y;
        }
      }

      for (const w of this.wall) {
        const e = p.d * w.side;
        if (e < halfWidth + 2.9 || e > 46 || p.s < w.s0 - 1 || p.s > w.s1 + 1) {
          continue;
        }

        h = lerp(
          h,
          Math.max(h, p.h + w.h * this.wallFactor(w, p.s) + (e - halfWidth - 5) * 0.16),
          smoothstep(halfWidth + 7.6, halfWidth + 9.5, e) * smoothstep(46, 30, e)
        );
      }
    }

    // Hills level out before the edge of the terrain so that ridges are not cut off.
    if (this.def.landform && !(nearest && nearest.d < 100)) {
      let bd = 1e18;
      let bi = 0;

      for (let i = 0; i < this.n; i += 9) {
        const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }

      const d = Math.sqrt(bd) + (noise2D(x * 0.012, z * 0.012 + 7) - 0.5) * 50;
      const y = this.h[bi] - 6;

      if (d > 110 && h > y) {
        h = y + (h - y) * (1 - smoothstep(110, 205, d)) + 0;
      }
    }

    for (const t of this.cliff) {
      if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) {
        continue;
      }

      let b = 1e9;
      let c = null;

      for (const column of t.columns) {
        const d = (column.x - x) ** 2 + (column.z - z) ** 2;
        if (d < b) {
          b = d;
          c = column;
        }
      }

      const v = -((x - c.x) * c.nx + (z - c.z) * c.nz);
      const g = v > 0 ? Math.sqrt(b) : v;

      if (g > 0) {
        h = lerp(
          h,
          Math.max(h, c.y + 0.35 + (c.h - 0.35) + 0.1 * Math.max(0, g - 4)),
          smoothstep(4.4, 6.3, g) * smoothstep(44, 26, g)
        );
      }
    }

    if (this.pond) {
      const k = this.pondFactor(x, z);
      if (k < 1.25) {
        h = lerp(
          h,
          Math.min(h, this.pond.y - 2.4 * smoothstep(1.02, 0.7, k) + 1.1 * smoothstep(0.98, 1.25, k)),
          smoothstep(1.25, 1.02, k) * (nearest ? smoothstep(halfWidth + 0.5, halfWidth + 6, nearest.d) : 1)
        );
      }
    }

    if (this.flood) {
      const g = nearest && nearest.d < 52 ? nearest : this.near(x, z, 150);
      if (g && g.i > this.flood.a - 40 && g.i < this.flood.b + 40) {
        const inn =
          smoothstep(this.flood.a - 40, this.flood.a - 8, g.i) *
          smoothstep(this.flood.b + 40, this.flood.b + 8, g.i);
        const y = this.flood.y;
        h = lerp(
          h,
          y - 0.75 + 0.5 * noise2D(x * 0.05, z * 0.05),
          inn * smoothstep(20, 44, g.d) * smoothstep(112, 84, g.d)
        );
        h = Math.max(h, lerp(-99, y + 0.7, g.d > 84 ? smoothstep(84, 104, g.d) : 0));

        if (inn < 0.9 && g.d > 24) {
          h = Math.max(h, y + 0.5 * (1 - inn) + 0.1);
        }
      }
    }

    for (const river of this.rivers) {
      const dx = x - river.x;
      const dz = z - river.z;
      const us = dx * Math.sin(river.heading) + dz * Math.cos(river.heading);
      const u = Math.abs(us);

      if (u > (river.flow ? 52 : river.halfWidth + 16)) {
        continue;
      }

      if (river.flow) {
        const v = -dx * Math.cos(river.heading) + dz * Math.sin(river.heading);
        const a = Math.abs(v);
        const L = v > 0 ? river.L[0] : river.L[1];

        if (a > L) {
          continue;
        }

        const tj = river.tj && v * river.tj.side > 0 ? river.tj : null;
        const [yw, hw, off] = this.flowAt(river, v);
        const c = Math.abs(us - off);
        const fd = smoothstep(L, L - 14, a);

        if (tj && u < 40) {
          const m = this.front(us);
          const k = smoothstep(m + 0.5, m + 4.5, a);
          const w = smoothstep(40, 25, u);
          h =
            a < m + 2.5
              ? lerp(
                  h,
                  Math.min(h, river.water + 0.7 + 3.2 * smoothstep(9, 24, u)),
                  smoothstep(8, 15, a) * smoothstep(34, 20, u) * (1 - k)
                )
              : h;
          h = lerp(
            h,
            Math.max(h, river.water + river.fall + 0.5 + (a - m) * 0.12),
            k * w * smoothstep(m + 40, m + 16, a)
          );
        }

        if (c > hw + 13) {
          continue;
        }

        const depth = lerp(river.water - river.bed, 0.55, smoothstep(8, 20, a));
        const prof = lerp(yw - depth, yw + 0.5, smoothstep(hw - 1.4, hw + 1.6, c));
        const bl = 1 - smoothstep(hw + 1.6, hw + (tj && a > tj.v0 ? 6 : 12), c);
        let riverHeight = lerp(h, prof, bl);

        if (!river.bridge && a < halfWidth + 4) {
          riverHeight = Math.min(riverHeight, h - 0.1);
        }

        h = lerp(h, riverHeight, fd * (tj && a > tj.v0 - 1 && a < tj.v0 + 3 ? 0 : 1));
        continue;
      }

      if (u > river.halfWidth + 16) {
        continue;
      }

      const v = -dx * Math.cos(river.heading) + dz * Math.sin(river.heading);
      const L = v > 0 ? river.L[0] : river.L[1];
      const fd = smoothstep(L, L - 14, Math.abs(v));

      if (fd <= 0) {
        continue;
      }

      const bank = river.water + 0.55;
      const prof = lerp(river.bed, bank, smoothstep(river.halfWidth - 2, river.halfWidth + 2, u));
      const bl = 1 - smoothstep(river.halfWidth + 2, river.halfWidth + 15, u);
      let goal = lerp(h, prof, bl);

      if (!river.bridge && Math.abs(v) < halfWidth + 4) {
        goal = Math.min(goal, h - 0.1);
      }

      h = lerp(h, goal, fd);
    }

    for (const site of this.sites) {
      const [u, v] = this.siteOffset(site, x, z);
      const m = Math.max(Math.abs(u) - site.L2 - 9, v - site.D2 - 7, -v - site.D2 - site.distance + 1);

      if (m < 14) {
        h = lerp(
          h,
          site.y,
          smoothstep(14, 0, m) * (nearest ? smoothstep(halfWidth + 1, halfWidth + 4.5, nearest.d) : 1)
        );
      }
    }

    return h;
  }

  /**
   * Position of a point relative to a building: u along the road, v away from the road (0 = centre of the
   * building).
   */
  siteOffset(g, x, z) {
    const dx = x - g.x;
    const dz = z - g.z;
    return [
      dx * Math.sin(g.heading) + dz * Math.cos(g.heading),
      (-dx * Math.cos(g.heading) + dz * Math.sin(g.heading)) * g.side,
    ];
  }

  /**
   * Progress along the road, averaged by distance: slopes between two road sections blend smoothly instead
   * of forming a step.
   */
  forward(x, z) {
    let s = 0;
    let w = 0;

    for (let i = 4; i < this.n; i += 8) {
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2 + 90;
      const q = 1 / (d * d);
      s += q * i;
      w += q;
    }

    return s / w;
  }

  far(x, z) {
    let b = 0;
    let bd = 1e18;

    for (let i = 0; i < this.n; i += 12) {
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) {
        bd = d;
        b = i;
      }
    }

    return b;
  }

  gv(i, j) {
    i = clamp(i, 0, this.nx - 1);
    j = clamp(j, 0, this.nz - 1);
    const k = j * this.nx + i;
    let h = this.heights[k];

    if (h !== h) {
      h = this.heights[k] = this.height(this.gx + i * CELL_SIZE, this.gz + j * CELL_SIZE);
    }

    return h;
  }

  /** Exactly the height of the triangle that is drawn. */
  grid(x, z) {
    const u = (x - this.gx) / CELL_SIZE;
    const v = (z - this.gz) / CELL_SIZE;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const f = u - i;
    const g = v - j;
    const a = this.gv(i, j);
    const b = this.gv(i + 1, j);
    const c = this.gv(i, j + 1);
    const d = this.gv(i + 1, j + 1);

    return f + g < 1 ? a + (b - a) * f + (c - a) * g : d + (c - d) * (1 - f) + (b - d) * (1 - g);
  }

  /** Micro surface of the road: ruts, ripples and puddles. Same formula as the GLSL in the ground material. */
  micro(s, d, mud) {
    const n1 = sampleNoise(s * 0.031, d * 0.09, 0);
    const n2 = sampleNoise(s * 0.11, d * 0.23, 0);
    const wander = (sampleNoise(s * 0.012, 0.37, 0) - 0.5) * 1.5;
    const rd = (Math.abs(d - wander) - 0.82) / 0.34;
    const rut = Math.exp(-rd * rd);

    return {
      H: (n1 - 0.5) * 1.15 + (n2 - 0.5) * 0.4 - rut * (0.14 + 0.3 * mud) + 0.3 * (d / this.halfWidth) ** 2,
      rut,
      n1,
      n2,
      ad: Math.abs(d - wander),
    };
  }

  /**
   * Height of the ruts, the ridges beside them and the ripples. Used by both the road mesh and the
   * physics.
   */
  displacement(m, d, mud) {
    const f = smoothstep(this.halfWidth + 0.4, this.halfWidth - 0.8, Math.abs(d));
    const b = (m.ad - 1.42) / 0.26;
    return (
      f *
      (-m.rut * (0.028 + 0.115 * mud) +
        Math.exp(-b * b) * (0.014 + 0.055 * mud) +
        (m.n1 - 0.5) * (0.05 + 0.1 * mud) +
        (m.n2 - 0.5) * (0.045 + 0.06 * mud))
    );
  }

  /** What a single wheel feels. */
  surfaceAt(x, z, hint, out) {
    const p = this.locate(x, z, hint);
    const a = Math.abs(p.d);
    const halfWidth = this.halfWidth;
    out.p = p;
    out.water = 0;
    out.deep = 0;
    out.kind = 'grass';
    out.mud = 0;
    let g = -1e9;

    if (!p.bridgeBlend || a > halfWidth + 1) {
      g = this.grid(x, z);
    }

    let y = g;
    if (a < halfWidth + 2.6) {
      const m = this.micro(p.s, p.d, p.mud);
      const ry =
        this.roadHeight(p.d, p.h, p.bank) +
        (p.bridgeBlend ? (Math.floor(p.s * 2.4) & 1 ? 0.01 : 0) : this.displacement(m, p.d, p.mud));

      if (ry > g - 0.02) {
        y = ry;
        out.kind = p.bridgeBlend ? 'wood' : this.def.sea ? 'sand' : 'road';
        out.mud = p.mud;

        if (!p.bridgeBlend && a < halfWidth + 0.4) {
          out.water = smoothstep(0, 0.12, p.crossLevel + this.rainLevel - m.H);
        }
      }
    }

    for (const river of this.rivers) {
      if (
        (Math.abs(p.s - river.s) < river.halfWidth + 4 && !river.bridge) ||
        (river.bridge && y < river.water)
      ) {
        const dx = x - river.x;
        const dz = z - river.z;
        const u = Math.abs(dx * Math.sin(river.heading) + dz * Math.cos(river.heading));
        const v = -dx * Math.cos(river.heading) + dz * Math.sin(river.heading);

        if (u < river.halfWidth + 2 && y < river.water && v < river.L[0] && v > -river.L[1]) {
          out.deep = river.water - y;
          out.water = Math.max(out.water, smoothstep(0, 0.12, out.deep));
        }
      }
    }

    if (this.flood && p.s > this.flood.s0 - 60 && p.s < this.flood.s1 + 60 && y < this.flood.y && a < 100) {
      out.deep = Math.max(out.deep, this.flood.y - y);
      out.water = Math.max(out.water, smoothstep(0, 0.1, this.flood.y - y));
    }

    if (
      this.pond &&
      y < this.pond.y &&
      p.s > this.pond.s[0] - 90 &&
      p.s < this.pond.s[1] + 90 &&
      this.pondFactor(x, z) < 1.2
    ) {
      out.deep = Math.max(out.deep, this.pond.y - y);
      out.water = Math.max(out.water, smoothstep(0, 0.1, this.pond.y - y));
    }

    if (this.def.sea && y < 0) {
      out.deep = Math.max(out.deep, -y);
      out.water = 1;
    }

    out.y = y;
    return out;
  }

  /** Pace notes derived from the curvature. */
  makeNotes() {
    const N = [];
    const n = this.n;
    const curvature = this.curvature;
    let i = 0;

    while (i < n) {
      if (Math.abs(curvature[i]) < 1 / 210) {
        i++;
        continue;
      }

      const sg = Math.sign(curvature[i]);
      let j = i;
      let ang = 0;
      let km = 0;

      while (j < n && Math.sign(curvature[j]) === sg && Math.abs(curvature[j]) >= 1 / 210) {
        ang += curvature[j] * SAMPLE_STEP;
        km = Math.max(km, Math.abs(curvature[j]));
        j++;
      }

      const deg = Math.abs(ang) * 57.3;
      const rad = 1 / km;

      if (deg > 14) {
        N.push({
          s: i * SAMPLE_STEP,
          e: j * SAMPLE_STEP,
          dir: sg > 0 ? 'left' : 'right',
          deg,
          rad,
          severity:
            deg > 125 && rad < 36
              ? 0
              : rad < 31
                ? 1
                : rad < 44
                  ? 2
                  : rad < 60
                    ? 3
                    : rad < 82
                      ? 4
                      : rad < 115
                        ? 5
                        : 6,
        });
      }

      i = j;
    }

    const ex = [];
    for (const river of this.rivers) {
      ex.push({
        s: river.s - river.halfWidth,
        e: river.s + river.halfWidth,
        ex: river.bridge ? 'bridge' : 'water',
      });
    }

    if (this.pond) {
      ex.push({ s: this.pond.s[0], e: this.pond.s[1], ex: 'water' });
    }

    for (const c of this.crests) {
      ex.push({ s: c - 8, e: c + 6, ex: 'jump' });
    }

    for (const [a, b, v] of this.def.mud) {
      if (v >= 0.7 && !(this.flood && a < this.flood.s1 && b > this.flood.s0)) {
        ex.push({ s: a, e: b, ex: 'bog' });
      }
    }

    if (this.flood) {
      ex.push({ s: this.flood.s0, e: this.flood.s1, ex: 'flood' });
    }

    for (const [a, , z] of this.def.zone || []) {
      if (z === 'burnt') {
        ex.push({ s: a, e: a + 60, ex: 'fire' });
      }
    }

    return [...N, ...ex].sort((a, b) => a.s - b.s);
  }

  /** Object placement */
  addCollider(x, z, r, kind) {
    const k = Math.floor(x / 8) * 65536 + Math.floor(z / 8);
    (this.colliders.get(k) || this.colliders.set(k, []).get(k)).push({ x, z, r, kind });
  }

  pointAt(s, d) {
    const f = clamp(s / SAMPLE_STEP, 0, this.n - 1.001);
    const i = f | 0;
    const k = f - i;
    const th = lerp(this.heading[i], this.heading[i + 1], k);

    return {
      x: lerp(this.x[i], this.x[i + 1], k) - Math.cos(th) * d,
      z: lerp(this.z[i], this.z[i + 1], k) + Math.sin(th) * d,
      heading: th,
    };
  }

  at(s, d) {
    const i = clamp(Math.round(s / SAMPLE_STEP), 0, this.n - 1);
    const th = this.heading[i];
    return { i, x: this.x[i] - Math.cos(th) * d, z: this.z[i] + Math.sin(th) * d, heading: th, h: this.h[i] };
  }

  populate() {
    const random = createRandom(this.def.seed * 101);
    const halfWidth = this.halfWidth;
    const items = (this.items = []);
    const self = this;
    const n = this.n;
    const sea = this.def.sea;

    const free = (x, z, m) => {
      const nearest = self.near(x, z, m + 2);
      return !nearest || nearest.d > m;
    };

    const inRiver = (x, z, m) =>
      self.rivers.some(r => {
        const dx = x - r.x;
        const dz = z - r.z;

        if (r.flow) {
          const v = -dx * Math.cos(r.heading) + dz * Math.sin(r.heading);
          if (Math.abs(v) > (v > 0 ? r.L[0] : r.L[1])) {
            return false;
          }

          const [, hw, off] = self.flowAt(r, v);
          const us = dx * Math.sin(r.heading) + dz * Math.cos(r.heading);

          return (
            Math.abs(us - off) < hw + m ||
            (r.tj &&
              v * r.tj.side > 0 &&
              Math.abs(v * r.tj.side - self.front(us)) < 2.5 + m &&
              Math.abs(us) < 34)
          );
        }

        return (
          Math.abs(dx * Math.sin(r.heading) + dz * Math.cos(r.heading)) < r.halfWidth + m &&
          Math.abs(-dx * Math.cos(r.heading) + dz * Math.sin(r.heading)) < 134
        );
      });
    this.closing = null;
    const occ = new Map();
    const cellKey = (x, z) => Math.floor(x / 4) + '_' + Math.floor(z / 4);

    const put = (t, x, z, sc, rotation, col) => {
      const y = self.rockWalls.length ? self.ground(x, z) : self.grid(x, z);
      if (sea && y < 0.6) {
        return null;
      }

      const it = { t, x, y, z, scale: sc, rotation };

      items.push(it);
      if (col) {
        self.addCollider(
          x,
          z,
          col,
          /^rock/.test(t)
            ? 'rock'
            : /forest|roundTree|oilPalm|coconut|pine|giantTree|bamboo|treeFern|charred/.test(t)
              ? 'tree'
              : t
        );
      }

      return it;
    };

    const vegetation = this.def.vegetation;

    // Villages: stilt houses along a few straights.
    this.villages = [];
    const straight = i => {
      let m = 0;
      for (let j = -14; j <= 14; j++) {
        m = Math.max(m, Math.abs(this.curvature[clamp(i + j, 0, n - 1)]));
      }

      return m < 1 / 260;
    };

    if (this.def.village) {
      this.villages.push(...this.def.village);
    } else {
      let last = -400;
      for (let i = 60; i < n - 60; i += 6) {
        if (
          straight(i) &&
          !/logged|burnt/.test(this.zone(i * SAMPLE_STEP)) &&
          !(this.flood && Math.abs(i - (this.flood.a + this.flood.b) / 2) < 120) &&
          i * SAMPLE_STEP - last > 420 &&
          !this.rivers.some(r => Math.abs(r.i - i) < 34)
        ) {
          this.villages.push(i * SAMPLE_STEP);
          last = i * SAMPLE_STEP;
        }
      }
    }

    // A large building becomes the centre of its own village.
    for (const site of this.sites) {
      this.villages = this.villages.filter(v => Math.abs(v - site.s) > 95);
      if (site.t !== 'construction') {
        this.villages.push(site.s);
      }

      this.villages.sort((a, b) => a - b);
    }

    for (const s of this.villages) {
      for (const sg of [1, -1]) {
        for (let k = 0; k < 3; k++) {
          if (this.sites.some(g => g.s === s && g.side === sg)) {
            continue;
          }

          const point = this.at(s + (k - 1) * 17 + random() * 4, sg * (halfWidth + 9.5 + random() * 5));
          if (!free(point.x, point.z, halfWidth + 7.5) || inRiver(point.x, point.z, 6)) {
            continue;
          }

          const rotation = point.heading + (sg > 0 ? Math.PI / 2 : -Math.PI / 2) + (random() - 0.5) * 0.2;
          const y = this.grid(point.x, point.z);

          if (sea && y < 1) {
            continue;
          }

          items.push({
            t: 'house',
            x: point.x,
            y,
            z: point.z,
            scale: 0.92 + random() * 0.2,
            rotation,
            v: (random() * 6) | 0,
          });
          for (const a of [-2.6, 0, 2.6]) {
            for (const b of [-1.8, 1.8]) {
              this.addCollider(
                point.x + Math.cos(rotation) * a + Math.sin(rotation) * b,
                point.z - Math.sin(rotation) * a + Math.cos(rotation) * b,
                1.5,
                'house'
              );
            }
          }

          for (let q = -4; q < 5; q++) {
            for (let w = -4; w < 5; w++) {
              occ.set(cellKey(point.x + q * 2, point.z + w * 2), 1);
            }
          }
        }
      }
    }

    // Spectators and feather flags.
    const crowd = [
      ...this.villages.map(s => [s, 26]),
      [this.startS, 24],
      [this.finishS, 34],
      ...this.crests.map(s => [s + 24, 12]),
    ];
    for (const [s, c] of crowd) {
      for (let k = 0; k < c; k++) {
        const sg = random() < 0.5 ? 1 : -1;
        const point = this.at(s + (random() - 0.5) * 44, sg * (halfWidth + 4.6 + random() * 2.8));

        if (free(point.x, point.z, halfWidth + 4) && !inRiver(point.x, point.z, 3)) {
          items.push({
            t: 'person',
            x: point.x,
            y: this.grid(point.x, point.z),
            z: point.z,
            scale: 0.92 + random() * 0.16,
            rotation: point.heading + (sg > 0 ? Math.PI / 2 : -Math.PI / 2) + (random() - 0.5) * 0.8,
            v: random(),
          });
        }
      }
    }

    for (const s of [...this.villages, this.startS, this.finishS]) {
      for (let k = -3; k <= 3; k++) {
        for (const sg of [1, -1]) {
          const point = this.at(s + k * 11, sg * (halfWidth + 2.9));
          if (free(point.x, point.z, halfWidth + 2) && !inRiver(point.x, point.z, 3)) {
            items.push({
              t: 'flag',
              x: point.x,
              y: this.grid(point.x, point.z),
              z: point.z,
              scale: 1,
              rotation: point.heading + (sg > 0 ? 0 : Math.PI),
              v: (k + 3 + (sg > 0 ? 0 : 3)) % 5,
            });
          }
        }
      }
    }

    // Arrow boards on the outside of tight corners. v 1 = arrow to the left, 0 = to the right.
    for (const note of this.notes) {
      if (note.dir && note.severity <= 3) {
        const sg = note.dir === 'left' ? 1 : -1;
        const m = (note.s + note.e) / 2;
        const count = note.severity <= 1 ? 4 : 3;

        for (let k = 0; k < count; k++) {
          const point = this.at(m + (k - (count - 1) / 2) * 6, sg * (halfWidth + 2.7));
          if (free(point.x, point.z, halfWidth + 2)) {
            items.push({
              t: 'arrow',
              x: point.x,
              y: this.grid(point.x, point.z),
              z: point.z,
              scale: 1,
              rotation: point.heading + Math.PI - sg * 0.55,
              v: sg > 0 ? 1 : 0,
            });
          }
        }
      }
    }

    // Bamboo fences and rocks on the inside of corners.
    for (const note of this.notes) {
      if (note.dir && note.severity <= 2) {
        const sg = note.dir === 'left' ? -1 : 1;
        for (let k = 0; k < 3; k++) {
          const point = this.at(lerp(note.s, note.e, 0.3 + k * 0.2), sg * (halfWidth + 1.9 + random() * 0.5));
          if (free(point.x, point.z, halfWidth + 1.2) && !inRiver(point.x, point.z, 1)) {
            put('rock', point.x, point.z, 0.55 + random() * 0.4, random() * 6, 0.5);
          }
        }
      }
    }

    // Barrier tape on the outside of corners, rows of rocks, guard rails above drops and tyre stacks.
    const corners = this.notes.filter(c => c.dir);
    this.tape = [];
    this.rail = [];

    corners.forEach((c, q) => {
      const sg = c.dir === 'left' ? 1 : -1;
      const a = c.s - 10;
      const b = c.e + 14;

      if (this.rivers.some(r => r.s > a - 24 && r.s < b + 24)) {
        return;
      }

      const kind =
        vegetation === 'tea' && c.severity <= 3 ? 'rail' : c.severity <= 1 && q % 2 ? 'tyres' : 'tape';
      if (kind === 'tape') {
        this.tape.push([a, b, sg * (halfWidth + 3.3)]);
      } else if (kind === 'rail') {
        this.rail.push([a, b, sg * (halfWidth + 1.5)]);
        for (let u = a; u <= b; u += 1.4) {
          const point = this.at(u, sg * (halfWidth + 1.9));
          this.addCollider(point.x, point.z, 0.4, 'rail');
        }
      } else {
        for (let u = c.s + 4; u < c.e - 2; u += 2.6) {
          const point = this.at(u, sg * (halfWidth + 1.9));
          if (free(point.x, point.z, halfWidth + 1.2)) {
            put('tyres', point.x, point.z, 1, point.heading, 0.62);
          }
        }
      }
    });

    for (let k = 0; k < (vegetation === 'coast' ? 9 : 13); k++) {
      const s0 = 90 + random() * (this.length - 240);
      const n0 = (9 + random() * 12) | 0;
      const sg = random() < 0.5 ? 1 : -1;

      if (this.villages.some(v => Math.abs(v - s0) < 60)) {
        continue;
      }

      for (let u = 0; u < n0; u++) {
        const point = this.at(s0 + u * 1.7, sg * (halfWidth + 1.75 + random() * 1.6));
        if (free(point.x, point.z, halfWidth + 1.3) && !inRiver(point.x, point.z, 1)) {
          const sc = 0.32 + random() * random() * 1.0;
          put('rock', point.x, point.z, sc, random() * 6.28, sc > 0.5 ? sc * 0.7 : 0);
        }
      }
    }

    // Red-earth banks left by the road cutting.
    this.cliffs = [];
    if (vegetation !== 'coast' && !this.rockWalls.length) {
      let ls = 120;
      for (let s = 150; s < this.length - 260; s += 10) {
        if (s - ls < 150) {
          continue;
        }

        const L = 46 + random() * 52;
        const r0 = random();
        const sg = this.def.landform ? this.uphillSide(s + L / 2) : r0 < 0.5 ? 1 : -1;
        const s1 = s + L;
        let ok =
          !this.wall.some(w => w.s1 > s - 30 && w.s0 < s1 + 30) &&
          this.zone(s) !== 'burnt' &&
          this.zone(s1) !== 'burnt' &&
          !(this.flood && s1 > this.flood.s0 - 70 && s < this.flood.s1 + 70) &&
          !this.villages.some(v => v > s - 48 && v < s1 + 48) &&
          !this.sites.some(g => g.s > s - g.L && g.s < s1 + g.L) &&
          !this.rivers.some(r => r.s > s - 34 && r.s < s1 + 34) &&
          Math.abs(this.finishS - s) > 90;

        if (ok) {
          for (const c of corners) {
            if (c.e > s - 16 && c.s < s1 + 16 && (c.dir === 'left' ? 1 : -1) === sg) {
              ok = false;
            }
          }
        }

        if (ok) {
          for (let u = s; u <= s1; u += 4) {
            const point = this.at(u, sg * (halfWidth + 10));
            if (!free(point.x, point.z, halfWidth + 8.6)) {
              ok = false;
              break;
            }
          }
        }

        if (!ok) {
          continue;
        }

        const c = { s0: s, s1, side: sg, h: 2 + random() * 1.9 };
        this.cliffs.push(c);
        ls = s1;

        for (let u = s + 3; u < s1 - 3; u += 1.5) {
          const point = this.at(u, sg * (halfWidth + 3.15));
          this.addCollider(point.x, point.z, 0.9, 'cliff');
        }
      }
    }

    for (const wall of this.rockWalls) {
      for (let i = 0; i < wall.columns.length; i++) {
        if (i % 3 !== 2 && wall.columns[i].h > 1 && !(wall.e > this.halfWidth + 8)) {
          const k = wall.columns[i];
          this.addCollider(k.x - k.nx * 0.75, k.z - k.nz * 0.75, 0.95, 'cliff');
        }
      }
    }

    // Start area: tents, marshals and boards.
    for (const [ds, sd] of [
      [-3, 1],
      [9, -1],
    ]) {
      const point = this.at(this.startS + ds, sd * (halfWidth + 5.4));
      if (free(point.x, point.z, halfWidth + 3.6)) {
        items.push({
          t: 'tent',
          x: point.x,
          y: this.grid(point.x, point.z),
          z: point.z,
          scale: 1,
          rotation: point.heading,
        });
        for (let k = 0; k < 4; k++) {
          const o = this.at(this.startS + ds - 1.6 + k * 1.1, sd * (halfWidth + 3.3 + (k % 2) * 0.8));
          items.push({
            t: 'person',
            x: o.x,
            y: this.grid(o.x, o.z),
            z: o.z,
            scale: 1,
            rotation: o.heading + ((sd > 0 ? 1 : -1) * Math.PI) / 2,
            v: 0.99,
          });
        }

        this.addCollider(point.x, point.z, 1.5, 'tent');
        for (let q = -3; q < 4; q++) {
          for (let w = -3; w < 4; w++) {
            occ.set(cellKey(point.x + q * 2, point.z + w * 2), 1);
          }
        }
      }
    }

    for (const sg of [1, -1]) {
      const point = this.at(this.startS + 5, sg * (halfWidth + 1.4));
      items.push({
        t: 'planks',
        x: point.x,
        y: this.grid(point.x, point.z),
        z: point.z,
        scale: 1,
        rotation: point.heading + Math.PI,
        v: 0,
      });
    }

    // Flood: boats, barrels and drifting drums.
    if (this.flood) {
      for (let k = 0; k < 26; k++) {
        const sg = random() < 0.5 ? 1 : -1;
        const point = this.at(
          this.flood.s0 + random() * (this.flood.s1 - this.flood.s0),
          sg * (halfWidth + 1.5 + random() * 26)
        );

        if (free(point.x, point.z, halfWidth + 0.8) && this.grid(point.x, point.z) < this.flood.y - 0.15) {
          items.push({
            t: k % 9 === 0 ? 'boat' : 'drift' + (k % 3),
            x: point.x,
            y: this.flood.y + 0.05,
            z: point.z,
            scale: 0.8 + random() * 0.5,
            rotation: random() * 6.28,
          });
        }
      }
    }

    if (this.flood) {
      for (let k = 0; k < 6; k++) {
        const sg = k % 2 ? 1 : -1;
        const point = this.at(
          lerp(this.flood.s0 + 14, this.flood.s1 - 14, k / 5),
          sg * (halfWidth + 10 + random() * 6)
        );

        if (free(point.x, point.z, halfWidth + 7)) {
          items.push({
            t: 'house',
            x: point.x,
            y: this.flood.y - 1.05,
            z: point.z,
            scale: 1,
            rotation: point.heading + (sg * Math.PI) / 2,
            v: k,
          });
          for (const a of [-2.6, 0, 2.6]) {
            this.addCollider(
              point.x + Math.cos(point.heading) * 0 + Math.sin(point.heading) * a,
              point.z + Math.cos(point.heading) * a,
              2,
              'house'
            );
          }

          for (let q = -4; q < 5; q++) {
            for (let w = -4; w < 5; w++) {
              occ.set(cellKey(point.x + q * 2, point.z + w * 2), 1);
            }
          }
        }
      }
    }

    // Bridge railings.
    for (const river of this.rivers) {
      if (river.bridge) {
        for (let q = -11.5; q <= 11.5; q += 1.1) {
          for (const sg of [1, -1]) {
            const point = this.at(river.s + q, sg * (halfWidth + 0.1));
            this.addCollider(point.x, point.z, 0.35, 'rail');
          }
        }
      }
    }

    // Vegetation scattered along the road.
    for (let i = 4; i < n - 4; i++) {
      const s = i * SAMPLE_STEP;
      const density = noise2D(s * 0.009, 5.5 + this.def.seed);
      const inVillage = this.villages.some(v => Math.abs(v - s) < 34);

      const drop = (count, lo, hi, types, gap) => {
        let c = count;
        while (c > 0) {
          if (random() > c) {
            break;
          }

          c--;
          const sg = random() < 0.5 ? 1 : -1;
          const u = random();
          const d = sg * (halfWidth + lo + (hi - lo) * u * (types.pw ? u : 1));
          const point = this.at(s + random() * 2, d);

          if (!free(point.x, point.z, halfWidth + lo - 0.3) || inRiver(point.x, point.z, 1)) {
            continue;
          }

          if (gap) {
            const k = cellKey(point.x, point.z);
            if (occ.has(k)) {
              continue;
            }

            occ.set(k, 1);
          }

          const t = types[(random() * types.length) | 0];
          const sc = 0.78 + random() * 0.5;
          const tint = {
            charred: 0.35,
            stump: 0.5,
            forest: 0.5,
            roundTree: 0.42,
            oilPalm: 0.55,
            coconut: 0.32,
            pine: 0.4,
            giantTree: 1.5,
            bamboo: 1.0,
            treeFern: 0.3,
            rockMossy: 0.9,
          }[t];

          if (this.closing && this.closing(s, d, t)) {
            continue;
          }

          put(t, point.x, point.z, sc, random() * 6.283, Math.abs(d) < 34 && tint ? tint * sc : 0);
        }
      };

      if (this.def.planting === 'mountain') {
        this.mountainForest(i, s, density, inVillage, random, drop, put, free, inRiver, occ, cellKey);
      } else if (this.def.planting === 'quarry') {
        this.quarryScenery(i, s, density, random, drop, put, free);
      } else if (vegetation === 'jungle') {
        const zn = this.zone(s);
        const palm = this.def.zone ? zn === 'oilPalm' : noise2D(s * 0.0042, 2.2) > 0.54;
        const water = this.flood && i > this.flood.a - 20 && i < this.flood.b + 20;

        if (palm) {
          if (i % 4 === 0) {
            for (const sg of [1, -1]) {
              for (let r = 0; r < 5; r++) {
                const point = this.at(s + (r % 2) * 4, sg * (halfWidth + 4.6 + r * 7.6));
                if (
                  free(point.x, point.z, halfWidth + 4) &&
                  !inRiver(point.x, point.z, 2) &&
                  !occ.has(cellKey(point.x, point.z))
                ) {
                  occ.set(cellKey(point.x, point.z), 1);
                  put(
                    'oilPalm',
                    point.x + random() - 0.5,
                    point.z + random() - 0.5,
                    0.82 + random() * 0.34,
                    random() * 6.28,
                    0.55
                  );
                }
              }
            }
          }

          drop(1.5, 2.4, 18, Object.assign(['fern', 'fern', 'bush', 'tallGrass'], { pw: 1 }));
          drop(1.1, 1.7, 7, ['tallGrass', 'fern']);

          if (random() < 0.035) {
            const sg = random() < 0.5 ? 1 : -1;
            const point = this.at(s, sg * (halfWidth + 2.4));

            if (free(point.x, point.z, halfWidth + 1.7)) {
              put('palmFruit', point.x, point.z, 1, random() * 6, 0.7);
            }
          }

          drop(1, 45, 105, ['groveOilPalm']);
        } else if (zn === 'logged') {
          drop(1.3, 3, 60, ['stump', 'stump', 'stump', 'twig'], 1);
          drop(0.9, 2.4, 40, ['twig', 'tallGrass', 'twig']);
          drop(0.1, 12, 60, ['forest'], 1);

          if (i % 17 === 0) {
            const sg = random() < 0.5 ? 1 : -1;
            const point = this.at(s, sg * (halfWidth + 7 + random() * 9));

            if (free(point.x, point.z, halfWidth + 5.5)) {
              put('wood', point.x, point.z, 0.9 + random() * 0.25, point.heading + random() * 0.5);
              for (const a of [-2.4, 0, 2.4]) {
                this.addCollider(
                  point.x + Math.sin(point.heading) * a,
                  point.z + Math.cos(point.heading) * a,
                  1.5,
                  'wood'
                );
              }
            }
          }

          if (i % 11 === 0) {
            drop(0.8, 6, 30, ['fallenLog'], 1);
          }

          drop(1, 74, 112, ['grove']);
        } else if (zn === 'burnt') {
          drop(1.0, 4.5, 60, ['charred', 'charred', 'stump'], 1);
          drop(0.5, 3, 40, ['twig']);
          drop(0.75, 4.2, 46, Object.assign(['fire', 'fire', 'fireTall'], { pw: 1 }));
          drop(0.16, 14, 70, ['smoke']);
          drop(0.5, 78, 112, ['grove']);
        } else {
          drop(
            (inVillage ? 0.4 : water ? 0.8 : 1.3) * (0.6 + density),
            water ? 8 : 5.5,
            44,
            ['forest', 'forest', 'roundTree', 'roundTree', 'roundTree'],
            1
          );
          if (!water) {
            drop(
              inVillage ? 0.3 : 1.5,
              3.1,
              24,
              Object.assign(['bush', 'bush', 'bush', 'banana'], { pw: 1 })
            );
            drop(
              inVillage ? 0.5 : 1.9,
              1.9,
              12,
              Object.assign(['fern', 'tallGrass', 'tallGrass'], { pw: 1 })
            );
          } else {
            drop(0.6, 3, 20, ['tallGrass', 'banana']);
          }

          drop(1.5, 34, 105, ['grove']);
        }
      } else if (vegetation === 'tea') {
        const pine = noise2D(s * 0.005, 8.1) > 0.56;
        if (pine) {
          drop(1.2, 5, 46, ['pine', 'pine', 'pine', 'roundTree'], 1);
          drop(1, 3, 20, ['bush', 'fern']);
          drop(1.2, 1.9, 9, ['tallGrass', 'fern']);
          drop(0.9, 36, 100, ['grovePine']);
        } else {
          if (i % 2 === 0) {
            for (const sg of [1, -1]) {
              for (let r = 0; r < 12; r++) {
                const point = this.at(s, sg * (halfWidth + 4.2 + r * 2.35));
                if (
                  free(point.x, point.z, halfWidth + 3.6) &&
                  !inRiver(point.x, point.z, 1.5) &&
                  !occ.has(cellKey(point.x, point.z) + r) &&
                  (this.near(point.x, point.z, 60) || { i }).i - i < 12 &&
                  !inVillage
                ) {
                  put('tea', point.x, point.z, 1, point.heading, 0);
                }
              }
            }
          }

          drop(0.13, 7, 40, ['roundTree'], 1);
          drop(0.35, 1.9, 3.6, ['tallGrass']);
          drop(0.3, 44, 110, ['grovePine']);
        }
      } else {
        drop(0.5 + density * 0.5, 3.8, 36, ['coconut', 'coconut', 'coconut', 'roundTree'], 1);
        drop(0.9, 3, 24, ['bush', 'pandanus', 'pandanus']);
        drop(1.2, 1.9, 12, ['tallGrass']);
        drop(0.5, 40, 100, ['groveCoconut']);
      }

      if (random() < 0.05) {
        const sg = random() < 0.5 ? 1 : -1;
        const point = this.at(s, sg * (halfWidth + 2.6 + random() * 3));

        if (free(point.x, point.z, halfWidth + 1.8) && !inRiver(point.x, point.z, 0)) {
          put('rock', point.x, point.z, 0.4 + random() * 0.8, random() * 6, 0.5);
        }
      }

      const zq = this.zone(s);
      if (
        (vegetation !== 'tea' || !inVillage) &&
        zq !== 'burnt' &&
        !(this.flood && i > this.flood.a - 6 && i < this.flood.b + 6)
      ) {
        for (let g = 0; g < (zq === 'logged' ? 3 : 10); g++) {
          const sg = random() < 0.5 ? 1 : -1;
          const u = random();
          const point = this.at(s + random() * 2, sg * (halfWidth + 1.15 + u * u * 11));

          if (this.def.ground === 'rock' && random() < 1.25 * this.bareGround(point.x, point.z)) {
            continue;
          }
          if (free(point.x, point.z, halfWidth + 0.9) && !inRiver(point.x, point.z, -1)) {
            put('grass', point.x, point.z, 0.55 + random() * 0.8, random() * 6.28);
          }
        }
      }
    }

    // Clear anything in the way, then place the building.
    for (const site of this.sites) {
      this.items = this.items.filter(it => {
        const [u, v] = this.siteOffset(site, it.x, it.z);
        return !(
          Math.abs(u) < site.L2 + 6 &&
          v < site.D2 + 5 &&
          v > -site.D2 - site.distance + (it.t === 'flag' || it.t === 'person' ? 5.2 : 2.2)
        );
      });

      const col = (u, v, r) => {
        const point = this.pointAt(site.s + u, site.side * (site.d + v));
        this.addCollider(point.x, point.z, r, 'buildings');
      };

      for (const l of this.colliders.values()) {
        for (let q = l.length; q--;) {
          const [u, v] = this.siteOffset(site, l[q].x, l[q].z);
          if (l[q].kind !== 'cliff' && Math.abs(u) < site.L2 + 5 && Math.abs(v) < site.D2 + 4) {
            l.splice(q, 1);
          }
        }
      }

      if (site.fence !== 0) {
        for (let u = -site.L2 + 0.8; u <= site.L2 - 0.7; u += 1.5) {
          col(u, -site.D2 + 0.9, 0.95);
          col(u, site.D2 - 0.9, 0.95);
        }
      }

      if (site.fence !== 0) {
        for (let v = -site.D2 + 2.4; v < site.D2 - 2; v += 1.5) {
          col(-site.L2 + 0.9, v, 0.95);
          col(site.L2 - 0.9, v, 0.95);
        }
      }

      this.items.push({
        t: site.t,
        x: site.x,
        y: site.y,
        z: site.z,
        scale: 1,
        rotation: site.rotation,
        v: 0,
      });
    }

    // Heavy machinery and gravel piles whose position is set by the stage.
    this.machinery = [];
    for (const [t, s, d, r, sc = 1] of this.def.decorations || []) {
      const point = this.pointAt(s, d);
      const gd = /mound/.test(t);
      const m = gd ? 3.9 * sc + (t === 'mound1' ? 1.4 : 0) : t === 'truck' ? 3.6 : 4;

      if (
        !free(point.x, point.z, halfWidth + m + 0.6) ||
        (this.pond && this.pondFactor(point.x, point.z) < 1.25) ||
        this.isNearWall(point.x, point.z, 5)
      ) {
        continue;
      }

      const it = {
        t,
        x: point.x,
        y: this.ground(point.x, point.z),
        z: point.z,
        scale: sc,
        rotation: point.heading + r,
      };

      const sin = Math.sin(it.rotation);
      const cos = Math.cos(it.rotation);
      this.items = this.items.filter(
        o =>
          o.t === 'gravel' ||
          (o.x - it.x) ** 2 + (o.z - it.z) ** 2 > (m + (/forest|roundTree|grove/.test(o.t) ? 2.5 : 0.6)) ** 2
      );

      for (const l of this.colliders.values()) {
        for (let q = l.length; q--;) {
          if (l[q].kind !== 'cliff' && (l[q].x - it.x) ** 2 + (l[q].z - it.z) ** 2 < (m + 0.6) ** 2) {
            l.splice(q, 1);
          }
        }
      }

      if (gd) {
        this.items.push(it);
        for (const o of t === 'mound1' ? [-1.7, 0, 1.7] : [0]) {
          this.addCollider(it.x + cos * o * sc, it.z - sin * o * sc, 2.5 * sc, 'mound');
        }
      } else {
        this.machinery.push(it);
        for (const o of t === 'truck' ? [-3.5, -1.2, 1.2, 3.5] : [-1, 1]) {
          this.addCollider(it.x + sin * o, it.z + cos * o, 1.35, t);
        }
      }
    }

    // Remove plants buried by a bank, then plant its top.
    if (this.cliffs.length) {
      this.items = this.items.filter(it => {
        const nearest = this.near(it.x, it.z, halfWidth + 14);
        if (!nearest) {
          return true;
        }

        const p = this.project(it.x, it.z, nearest.i);
        return !this.cliffs.some(
          c =>
            p.s > c.s0 - 1 &&
            p.s < c.s1 + 1 &&
            p.d * c.side > halfWidth + 1.2 &&
            p.d * c.side < halfWidth + 11.5
        );
      });

      for (const cliff of this.cliffs) {
        for (let u = cliff.s0 + 2; u < cliff.s1 - 2; u += 0.42) {
          const d = halfWidth + 3.5 + random() * random() * 6;
          const point = this.pointAt(u, cliff.side * d);
          const y = this.cliffY(cliff, u, d);

          if (y > this.grid(point.x, point.z) - 0.1) {
            this.items.push({
              t: random() < 0.62 ? 'grass' : random() < 0.55 ? 'tallGrass' : random() < 0.6 ? 'fern' : 'bush',
              x: point.x,
              y: y - 0.05,
              z: point.z,
              scale: 0.55 + random() * 0.6,
              rotation: random() * 6.28,
            });
          }
        }
      }
    }

    // Loose stones on and beside the road.
    for (let i = 6; i < n - 6; i++) {
      if (!this.bridgeBlend[i] && !(this.flood && i > this.flood.a - 10 && i < this.flood.b + 10)) {
        for (let q = 0; q < 5; q++) {
          const e = random();
          const sd = random() < 0.5 ? 1 : -1;
          const d =
            sd * (e < 0.7 ? lerp(halfWidth * 0.62, halfWidth + 1.5, random()) : random() * halfWidth * 0.6);

          if (noise2D(i * 0.11, sd * 3 + 7) < 0.38) {
            continue;
          }

          const point = this.pointAt(i * SAMPLE_STEP + random() * 2, d);
          const m = this.micro(i * SAMPLE_STEP, d, this.mud[i]);
          const y = Math.max(
            this.roadHeight(d, this.h[i], this.bank[i]) + this.displacement(m, d, this.mud[i]),
            this.grid(point.x, point.z)
          );
          this.items.push({
            t: 'gravel',
            x: point.x,
            y,
            z: point.z,
            scale: 0.35 + random() * random() * 1.1,
            rotation: random() * 6.28,
          });
        }
      }
    }

    return this.items;
  }

  /**
   * Mountain jungle: bamboo, giant buttressed trees, tree ferns and mossy rocks. The valley side is opened
   * up in places so the view is visible.
   */
  mountainForest(i, s, density, inVillage, random, drop, put, free, inRiver, occ, cellKey) {
    const halfWidth = this.halfWidth;
    const zn = this.zone(s);
    const P = (l, pw) => Object.assign(l, { pw });
    const unlocked = this.def.openings || [];
    const isLarge = /forest|roundTree|giantTree|bamboo|grove|treeFern/;
    this.closing = (s, d, t) =>
      (isLarge.test(t) &&
        unlocked.some(
          ([a, b, sg]) => s > a - 6 && s < b + 6 && d * sg > 0 && Math.abs(d) < (/^grove/.test(t) ? 60 : 46)
        )) ||
      this.wall.some(
        w =>
          s > w.s0 - 3 &&
          s < w.s1 + 3 &&
          d * w.side > 0 &&
          Math.abs(d) < halfWidth + (isLarge.test(t) ? 8 : 5.6)
      );

    const putOne = (t, sg, d, sc, col) => {
      const point = this.pointAt(s + random() * 2, sg * d);
      if (
        this.closing(s, sg * d, t) ||
        !free(point.x, point.z, halfWidth + (t === 'giantTree' ? 4.6 : 2)) ||
        inRiver(point.x, point.z, 1.5)
      ) {
        return 0;
      }

      const k = cellKey(point.x, point.z);
      if (occ.has(k)) {
        return 0;
      }

      for (let a = -1; a < 2; a++) {
        for (let b = -1; b < 2; b++) {
          if (t === 'giantTree') {
            occ.set(cellKey(point.x + a * 4, point.z + b * 4), 1);
          }
        }
      }

      occ.set(k, 1);
      return put(t, point.x, point.z, sc, random() * 6.283, col * sc);
    };

    if (zn === 'bamboo') {
      if (i % 3 === 0 && !inVillage) {
        for (const sg of [1, -1]) {
          for (let r = 0; r < 3; r++) {
            if (random() < [0.86, 0.6, 0.5][r]) {
              putOne(
                'bamboo',
                sg,
                halfWidth + [2.9, 8.5, 15][r] + random() * [1.6, 4, 7][r],
                0.82 + random() * 0.42,
                1
              );
            }
          }
        }
      }

      drop(0.7, 1.9, 12, P(['fern', 'tallGrass', 'fern'], 1));
      drop(0.35, 14, 40, ['forest', 'roundTree'], 1);
      drop(1.1, 30, 105, ['grove']);

      return;
    }

    const dark = zn === 'dark';
    if (!inVillage && i % (dark ? 9 : 17) === 0) {
      const sg = random() < 0.5 ? 1 : -1;
      putOne('giantTree', sg, halfWidth + 5.2 + random() * (dark ? 12 : 20), 0.82 + random() * 0.36, 1.45);

      if (dark && random() < 0.6) {
        putOne('giantTree', -sg, halfWidth + 7 + random() * 20, 0.8 + random() * 0.3, 1.45);
      }
    }

    drop(
      (inVillage ? 0.3 : dark ? 0.6 : 0.95) * (0.6 + density),
      5,
      44,
      ['forest', 'forest', 'roundTree', 'forest', 'roundTree'],
      1
    );
    drop(inVillage ? 0.12 : 0.42, 2.8, 20, P(['treeFern'], 1), 1);

    if (random() < 0.06) {
      putOne('bamboo', random() < 0.5 ? 1 : -1, halfWidth + 5 + random() * 16, 0.7 + random() * 0.4, 1);
    }

    drop(inVillage ? 0.3 : 1.1, 2.6, 24, P(['bush', 'bush', 'banana', 'fern'], 1));
    drop(inVillage ? 0.5 : 1.9, 1.8, 12, P(['fern', 'fern', 'tallGrass'], 1));

    if (random() < (dark ? 0.12 : 0.07)) {
      putOne(
        'rockMossy',
        random() < 0.5 ? 1 : -1,
        halfWidth + 2.2 + random() * 9,
        0.6 + random() * random() * 1.6,
        0.85
      );
    }

    drop(1.5, 32, 105, ['grove']);
  }

  /**
   * Quarry: safety boulders along the terrace edges, rubble at the foot of the walls and gravel piles in
   * the yard; forest only outside the bare ground.
   */
  quarryScenery(i, s, density, random, drop, put, free) {
    const halfWidth = this.halfWidth;
    const zn = this.zone(s);
    const P = (l, pw) => Object.assign(l, { pw });
    const wetness = (x, z) => this.pond && this.pondFactor(x, z) < 1.12;

    this.closing = (s, d, t) => {
      const point = this.pointAt(s, d);
      if (wetness(point.x, point.z)) {
        return true;
      }

      const g = this.bareGround(point.x, point.z);
      return (
        g >
          (/forest|roundTree|grove|banana/.test(t)
            ? 0.02
            : /bush|tallGrass|fern/.test(t)
              ? 0.5 + 0.4 * random()
              : 0.9) || this.isNearWall(point.x, point.z, /forest|roundTree|grove/.test(t) ? 4 : 1.2)
      );
    };

    const placeAt = (t, d, sc, col, ds = 0) => {
      const point = this.pointAt(s + ds, d);
      if (!free(point.x, point.z, halfWidth + 0.6 + (col ? 0.5 : 0)) || wetness(point.x, point.z)) {
        return;
      }

      put(t, point.x, point.z, sc, random() * 6.283, col);
    };

    for (const sd of [0, 1]) {
      const sg = sd ? -1 : 1;
      const D = this.terraceStep ? this.terraceStep[sd][i] : 0;
      const w = this.wall.some(w => w.side === sg && s > w.s0 + 4 && s < w.s1 - 4);

      if (D < 0 && i % 2 === 0) {
        const sc = 0.55 + random() * 0.5;
        placeAt('rockMossy', sg * (halfWidth + 7.5 + random() * 0.9), sc, sc * 0.85, random());
      }

      if (D > 1 || w) {
        for (let k = 0; k < 2; k++) {
          if (random() < 0.5) {
            const sc = 0.16 + random() * random() * 0.55;
            placeAt(
              'rockMossy',
              sg * (this.halfWidth + 2.75 - random() * random() * 1.5),
              sc,
              sc > 0.42 ? sc * 0.7 : 0,
              random() * 2
            );
          }
        }
      }

      if (D > 1 && this.terraceFull[sd][i] > 0.8 && random() < 0.45) {
        placeAt(
          'rockMossy',
          sg * (this.terraceInner + 1.8 + random() * 4.6),
          0.3 + random() * random() * 0.9,
          0,
          random() * 2
        );
      }
    }

    const addSmoothing =
      zn === 'rock' &&
      !(this.terraceStep && s > this.def.terraces.s[0] - 20 && s < this.def.terraces.s[1] + 20);
    if (addSmoothing && i % 2 === 0) {
      for (const sg of [1, -1]) {
        if (random() < 0.5) {
          const sc = 0.4 + random() * 0.55;
          placeAt('rockMossy', sg * (halfWidth + 1.9 + random() * 0.7), sc, sc * 0.8, random());
        }
      }
    }

    drop(1.1 * (0.6 + density), 9, 50, ['forest', 'forest', 'roundTree', 'roundTree'], 1);
    drop(1.3, 3.4, 34, P(['bush', 'tallGrass', 'tallGrass', 'fern'], 1));
    drop(1.0, 1.9, 14, P(['tallGrass', 'tallGrass', 'bush'], 1));
    drop(1.6, 34, 105, ['grove']);
  }

  ground(x, z) {
    let g = this.grid(x, z);
    for (const wall of this.rockWalls) {
      if (!this.isNearSite(wall, x, z)) {
        continue;
      }

      const columns = wall.columns;
      let d0 = 99;
      let c = null;

      for (let i = 0; i < columns.length; i += 2) {
        const k = columns[i];
        const d = (k.x - x) ** 2 + (k.z - z) ** 2;

        if (d < d0 * d0) {
          d0 = Math.sqrt(d);
          c = k;
        }
      }

      if (!c) {
        continue;
      }

      const v = -((x - c.x) * c.nx + (z - c.z) * c.nz);
      const w = Math.abs((x - c.x) * c.nz - (z - c.z) * c.nx);

      if (w > 2.2 || v < 0.8) {
        continue;
      }

      const y1 = c.y + c.h;
      const y2 = y1 + c.hb;

      if (c.b > 2 && v < c.b - 0.3) {
        g = Math.max(g, y1);
      } else if (v > c.b + 0.6 && v < c.b + c.t) {
        g = Math.max(g, lerp(y2, g, smoothstep(3, c.t, v - c.b)));
      }
    }

    return g;
  }

  isNearSite(b, x, z) {
    if (!b.bounds) {
      const X = b.columns.map(k => k.x);
      const Z = b.columns.map(k => k.z);
      b.bounds = [Math.min(...X) - 19, Math.max(...X) + 19, Math.min(...Z) - 19, Math.max(...Z) + 19];
    }

    const [a, c, d, e] = b.bounds;
    return x > a && x < c && z > d && z < e;
  }

  /** In front of the wall, or behind its surface. */
  isNearWall(x, z, m) {
    for (const wall of this.rockWalls) {
      if (!this.isNearSite(wall, x, z)) {
        continue;
      }

      const columns = wall.columns;
      for (let i = 0; i < columns.length; i += 2) {
        const k = columns[i];
        const dx = x - k.x;
        const dz = z - k.z;

        if (dx * dx + dz * dz > 360 || k.h < 0.8) {
          continue;
        }

        const v = -(dx * k.nx + dz * k.nz);
        const w = Math.abs(dx * k.nz - dz * k.nx);

        if (w < 1.6 && v > -m && (v < 1 + m * 0.3 || (k.b > 2 && v > k.b - m && v < k.b + 1 + m * 0.3))) {
          return true;
        }
      }
    }

    return false;
  }

  /** Height of the bank surface at distance d from the road axis. */
  cliffY(c, s, d) {
    const halfWidth = this.halfWidth;
    const k = smoothstep(c.s0, c.s0 + 11, s) * smoothstep(c.s1, c.s1 - 11, s);
    const H = c.h * k * (0.78 + 0.5 * noise2D(s * 0.055, c.s0));
    const i = clamp(Math.round(s / SAMPLE_STEP), 0, this.n - 1);
    const y0 = this.roadHeight(c.side * (halfWidth + 2), this.h[i], this.bank[i]) - 0.12;
    const point = this.pointAt(s, c.side * d);
    const P = [
      [halfWidth + 2.1, -0.05],
      [halfWidth + 2.45, 0.1],
      [halfWidth + 2.72, 0.36],
      [halfWidth + 2.96, 0.64],
      [halfWidth + 3.2, 0.86],
      [halfWidth + 3.6, 1],
      [halfWidth + 5.5, 1.05],
      [halfWidth + 8, 0.92],
    ];
    let v = 1;

    if (d <= P[0][0]) {
      v = P[0][1];
    } else {
      for (let q = 1; q < P.length; q++) {
        if (d <= P[q][0]) {
          v = lerp(P[q - 1][1], P[q][1], (d - P[q - 1][0]) / (P[q][0] - P[q - 1][0]));
          break;
        } else {
          v = P[q][1];
        }
      }
    }

    const g = this.grid(point.x, point.z);
    const y = y0 + v * H;

    return d > halfWidth + 7
      ? lerp(y, g - 0.35, smoothstep(halfWidth + 7, halfWidth + 11.5, d))
      : d > halfWidth + 4
        ? Math.max(y, g - 0.1)
        : y;
  }
}
