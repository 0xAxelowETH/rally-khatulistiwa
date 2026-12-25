// Looks ahead along the road and decides which brake hint to show.
import { clamp, wrapAngle } from '../core/math.js';
import { SAMPLE_STEP } from '../track/constants.js';

export class BrakeCue {
  constructor(track) {
    this.track = track;
    this.action = 'throttle';
    this.hold = 0;
    this.pull = null;
    this.done = {};

    for (const note of track.notes) {
      if (note.dir) {
        note.how = this.plan(note);
      }
    }
  }

  grip(i) {
    const track = this.track;
    const m = track.mud[clamp(i, 0, track.n - 1)];
    return 1 - 0.1 * (track.wet || 0) - 0.15 * m;
  }

  /** Suggested braking technique for a corner, shown on the pace-note tile. */
  plan(n) {
    const v = Math.sqrt(7.6 * n.rad);
    return n.severity === 0 || (n.severity === 1 && n.deg > 88) || (n.deg > 95 && n.rad < 38)
      ? 'handbrake'
      : v < 23.5
        ? 'brake'
        : v < 29
          ? 'lift'
          : 'throttle';
  }

  update(c, dt) {
    const track = this.track;
    const v = Math.max(0, c.speed);
    const roadIndex = c.roadIndex;
    const spec = c.spec;
    const side = 0.5 * (spec.grip + 1);

    // Speed limit of every point ahead -> deceleration needed from now on.
    let need = 0;
    let tb = 9;
    let vx = 99;
    let vl = 99;
    const brake = 6.6 * this.grip(roadIndex + 8) * (c.airborne > 0.6 ? 0.5 : 1);
    const lead = v * 0.28 + 1.5;

    for (let j = 0; j < 80; j++) {
      const i = roadIndex + j;
      if (i >= track.n) {
        break;
      }

      const kk = Math.abs(track.curvature[i]);
      if (kk < 1 / 230) {
        continue;
      }

      const lim = Math.sqrt((7.6 * side * this.grip(i)) / kk);
      const d = Math.max(0.8, j * SAMPLE_STEP - lead);
      const q = (v * v - lim * lim) / (2 * d);

      if (j * SAMPLE_STEP < v * 0.7 + 4) {
        vl = Math.min(vl, lim);
      }

      if (q > need) {
        need = q;
        vx = lim;
      }

      if (v > lim) {
        tb = Math.min(tb, (d - (v * v - lim * lim) / (2 * brake)) / Math.max(v, 4));
      }
    }

    this.need = need;
    this.timeToBrake = tb;
    this.targetSpeed = vx;

    // Handbrake: at the mouth of a tight corner, once slow enough, until the car has rotated.
    let a = 'throttle';
    const n = track.notes.find(
      q => q.dir && q.how === 'handbrake' && c.s < q.s + (q.e - q.s) * 0.5 && q.s - c.s < 60
    );

    if (this.pull) {
      const pull = this.pull;
      pull.t += dt;
      const turned = Math.abs(wrapAngle(c.yaw - pull.yaw));

      if (pull.t > 0.75 || turned > 0.62 || Math.abs(c.slipAngle) > 0.5 || v < 5.5) {
        this.done[pull.n.s] = 1;
        this.pull = null;
      }
    } else if (
      n &&
      !this.done[n.s] &&
      c.s > n.s - v * 0.22 - 1 &&
      v > 7 &&
      v < Math.sqrt(7.6 * n.rad) * 1.42
    ) {
      this.pull = { n, t: 0, yaw: c.yaw };
    }

    // Inside a corner: don't nag.
    const inn = Math.abs(track.curvature[clamp(roadIndex, 0, track.n - 1)]) > 1 / 170;
    if (this.pull) {
      a = 'handbrake';
    } else if (
      need > brake * (inn && v < vx * 1.08 ? 1.6 : 0.8) ||
      (this.action === 'brake' && need > brake * 0.3)
    ) {
      a = 'brake';
    } else if (
      (need > (inn && v < vx * 1.1 ? 9 : 2.7) && v - vx < 5.5) ||
      (this.action === 'lift' && need > 1.1)
    ) {
      a = 'lift';
    }

    // Lifting off is enough when only slightly too fast.
    if (a === 'brake' && this.action !== 'brake' && v - vx < 1.3) {
      a = 'lift';
    }

    // Mid-corner and close to the limit: gentle throttle only.
    if (a === 'throttle' && vl < 90 && v > vl * (this.action === 'hold' ? 0.84 : 0.92)) {
      a = 'hold';
    }
    if (inn && this.action === 'hold' && a === 'lift') {
      a = 'hold';
    }

    if (inn && this.action === 'hold' && a === 'brake' && need < brake * 1.05) {
      a = 'hold';
    }

    // A cue must not flicker: hold it briefly before stepping down a level.
    const L = { throttle: 0, hold: 1, lift: 2, brake: 3, handbrake: 4 };
    if (a !== this.action) {
      if (L[a] > L[this.action] || this.hold <= 0) {
        this.prev = this.action;
        this.action = a;
        this.hold = a === 'throttle' ? 0.25 : a === 'hold' ? 0.55 : a === 'lift' ? 0.45 : 0.38;
        this.fresh = 1;
      }
    }

    this.hold -= dt;

    // Get ready: 1.5 seconds before the braking point.
    this.ready =
      this.action === 'throttle' || this.action === 'lift' || this.action === 'hold'
        ? tb < 1.5 && v > 9
          ? clamp(1 - tb / 1.5, 0, 1)
          : 0
        : 0;
    this.note = n;

    return this.action;
  }
}
