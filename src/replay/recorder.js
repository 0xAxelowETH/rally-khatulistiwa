// Records a run and plays it back.
import { clamp, wrapAngle } from '../core/math.js';

const FIELDS_PER_FRAME = 33;
const FRAME_TIME = 30;

export class Recorder {
  constructor(sp) {
    this.spec = sp;
    this.frames = 0;
    this.data = new Float32Array(FIELDS_PER_FRAME * FRAME_TIME * 150);
    this.impactLog = [];
    this.t0 = -1;
  }

  record(c, t) {
    if (t < this.t0 + 1 / FRAME_TIME - 0.002 || this.frames > FRAME_TIME * 420) {
      return;
    }

    this.t0 = t;
    if ((this.frames + 1) * FIELDS_PER_FRAME > this.data.length) {
      const b = new Float32Array(this.data.length * 2);
      b.set(this.data);
      this.data = b;
    }

    const o = this.frames++ * FIELDS_PER_FRAME;
    const A = this.data;
    const wheels = c.wheels;
    let on = 0;
    wheels.forEach((w, i) => {
      if (w.on) {
        on |= 8 << i;
      }
    });

    if (this.frames > 1) {
      const p = A[o - FIELDS_PER_FRAME + 4];
      this.y = p + wrapAngle(c.yaw - p);
    } else {
      this.y = c.yaw;
    }

    A.set(
      [
        t,
        c.x,
        c.y,
        c.z,
        this.y,
        c.pitch,
        c.roll,
        c.vx,
        c.vy,
        c.vz,
        c.yawRate,
        c.steer,
        c.rpm,
        c.throttle,
        c.braking,
        c.gear,
        c.boost,
        wheels[0].compression,
        wheels[1].compression,
        wheels[2].compression,
        wheels[3].compression,
        wheels[0].spin,
        wheels[1].spin,
        wheels[2].spin,
        wheels[3].spin,
        wheels[0].slip,
        wheels[1].slip,
        wheels[2].slip,
        wheels[3].slip,
        (c.input.handbrake ? 1 : 0) | (c.shiftTimer > 0.06 ? 2 : 0) | on,
        c.lateralAccel || 0,
        c.forwardAccel || 0,
        c.dirt || 0,
      ],
      o
    );
  }

  /** Start time of every jump longer than m seconds. */
  jumpTimes(m) {
    const O = [];
    let a = -1;

    for (let i = 0; i < this.frames; i++) {
      const o = i * FIELDS_PER_FRAME;
      const t = this.data[o];
      const on = this.data[o + 29] >> 3;

      if (!on) {
        if (a < 0) {
          a = t;
        }
      } else if (a >= 0) {
        if (t - a > m) {
          O.push(a);
        }

        a = -1;
      }
    }

    return O;
  }

  get duration() {
    return this.frames ? this.data[(this.frames - 1) * FIELDS_PER_FRAME] : 0;
  }

  /** Fills a stand-in car with the state at time t. */
  apply(c, t, dt) {
    // Jump caused by a respawn.
    const A = this.data;
    const frames = this.frames;
    let i = clamp(this.cursor | 0, 0, frames - 2);

    while (i > 0 && A[i * FIELDS_PER_FRAME] > t) {
      i--;
    }

    while (i < frames - 2 && A[(i + 1) * FIELDS_PER_FRAME] <= t) {
      i++;
    }

    this.cursor = i;
    const a = i * FIELDS_PER_FRAME;
    const b = a + FIELDS_PER_FRAME;
    const h = Math.max(A[b] - A[a], 0.001);
    const k = clamp((t - A[a]) / h, 0, 1);
    const k2 = k * k;
    const k3 = k2 * k;
    const g = q => A[a + q] + (A[b + q] - A[a + q]) * k;
    const hermite = (p, v) =>
      (2 * k3 - 3 * k2 + 1) * A[a + p] +
      (k3 - 2 * k2 + k) * h * A[a + v] +
      (-2 * k3 + 3 * k2) * A[b + p] +
      (k3 - k2) * h * A[b + v];
    const far = Math.hypot(A[b + 1] - A[a + 1], A[b + 3] - A[a + 3]) > 6;

    if (far) {
      for (const [q, s] of [
        [1, 'x'],
        [2, 'y'],
        [3, 'z'],
        [4, 'yaw'],
      ]) {
        c[s] = A[(k < 0.5 ? a : b) + q];
      }
    } else {
      c.x = hermite(1, 7);
      c.y = hermite(2, 8);
      c.z = hermite(3, 9);
      c.yaw = hermite(4, 10);
    }

    c.pitch = g(5);
    c.roll = g(6);
    c.vx = g(7);
    c.vy = g(8);
    c.vz = g(9);
    c.yawRate = g(10);
    c.steer = g(11);
    c.rpm = g(12);
    c.throttle = g(13);
    c.braking = g(14);
    const gr = A[a + 15];

    if (gr > c.gear && gr > 1) {
      c.shifted = 1;
    }

    c.gear = gr;
    c.boost = g(16);
    const f = A[a + 29];
    c.input.handbrake = f & 1;
    c.shiftTimer = f & 2 ? 0.12 : 0;
    c.lateralAccel = g(30);
    c.forwardAccel = g(31);
    c.dirt = g(32);
    c.axes();
    const track = c.track;
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    c.speed = c.vx * sin + c.vz * cos;
    const vl = c.vx * cos - c.vz * sin;
    c.slipAngle = Math.hypot(c.vx, c.vz) > 2 ? Math.atan2(vl, Math.abs(c.speed)) : 0;
    const nearest = track.near(c.x, c.z, 60);
    const hint =
      nearest && (far || !(c.roadIndex >= 0) || Math.abs(nearest.i - c.roadIndex) > 12)
        ? nearest.i
        : c.roadIndex || 0;
    const q = track.locate(c.x, c.z, hint);
    c.roadIndex = q.i;
    c.s = q.s;
    c.d = q.d;
    c.roadHeading = q.heading;
    c.off = q.dist;
    let on = 0;

    c.wheels.forEach((w, j) => {
      const x = c.wheelX[j];
      const z = c.wheelZ[j];
      w.px = c.x + c.left[0] * x + c.forward[0] * z;
      w.pz = c.z + c.left[2] * x + c.forward[2] * z;
      const sf = track.surfaceAt(w.px, w.pz, c.roadIndex, c.sf);
      w.y = sf.y;
      w.kind = sf.kind;
      w.water = sf.water;
      w.deep = sf.deep;
      w.mud = sf.mud;
      w.compression = g(17 + j);
      w.spin = g(21 + j);
      w.slip = g(25 + j);
      w.on = !!(f & (8 << j));

      if (w.on) {
        on++;
      }

      w.rotation += w.spin * dt;
    });

    const y4 = c.wheels.map(w => w.y);
    const spec = c.spec;
    const rollSlope = (y4[0] - y4[1] + y4[2] - y4[3]) / (4 * spec.trackWidth);
    const ff = (y4[0] + y4[1] - y4[2] - y4[3]) / (2 * (spec.axleZ[0] - spec.axleZ[1]));
    const m = 1 / Math.hypot(1, rollSlope, ff);
    c.nx = (-ff * sin - rollSlope * cos) * m;
    c.nz = (-ff * cos + rollSlope * sin) * m;
    c.airborne = 1 - on / 4;

    if (on === 0) {
      c.airTime = (c.airTime || 0) + dt;
    } else {
      if (c.airTime > 0.28) {
        c.land = Math.min(1, c.airTime * 1.2);
      }

      c.airTime = 0;
    }

    c.locked = false;
    return far;
  }
}
