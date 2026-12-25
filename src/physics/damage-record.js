// What is broken on a car and how that changes the way it drives.
import { clamp } from '../core/math.js';

/**
 * Damage record of one car, used by the physics, the panel visuals and the service screen. Everything is
 * derived from the list of impacts, so replays always match.
 */
export class DamageRecord {
  constructor() {
    this.reset();
  }

  reset() {
    return Object.assign(this, {
      energy: { front: 0, rear: 0, left: 0, right: 0 },
      lampDamage: [0, 0, 0, 0],
      engine: 0,
      steering: 0,
      suspension: [0, 0, 0, 0],
      tyres: [0, 0, 0, 0],
      lamps: [1, 1, 1, 1],
      bonnet: 0,
      frontBumper: 0,
      rearBumper: 0,
      wing: 0,
      leftMirror: 0,
      rightMirror: 0,
      frontSide: 1,
      rearSide: 1,
      n: 0,
    });
  }

  clone() {
    return JSON.parse(JSON.stringify(this));
  }

  copies(o) {
    Object.assign(this, JSON.parse(JSON.stringify(o)));
    return this;
  }

  jitter(q) {
    const s = Math.sin(this.n * 12.9898 + q.x * 78.233 + q.z * 37.719) * 43758.5453;
    return s - Math.floor(s);
  }

  /** q: x, z contact point; nx, nz push direction; f impact speed; k kind of obstacle. */
  hit(q) {
    this.n++;
    const e = Math.max(0, q.f - 2.5);

    if (!e) {
      return;
    }

    const energy = this.energy;
    const hitSide = q.x > 0 ? 1 : -1;
    const h = this.jitter(q);

    const raise = (k, v, a, b) => {
      this[k] = Math.max(this[k], v > b ? 2 : v > a ? 1 : 0);
    };

    const lamps = (i, v) => {
      if ((this.lampDamage[i] += v) > 5) {
        this.lamps[i] = 0;
      }
    };

    if (q.nz < -0.55) {
      energy.front += e;
      this.engine = Math.min(1, this.engine + Math.max(0, e - 2) * 0.012);

      for (const i of [0, 1]) {
        lamps(i, e * Math.exp(-(((q.x - (i ? -0.62 : 0.62)) / 0.4) ** 2)));
      }
    } else if (q.nz > 0.55) {
      energy.rear += e;
      for (const i of [2, 3]) {
        lamps(i, e * Math.exp(-(((q.x - (i > 2 ? -0.62 : 0.62)) / 0.45) ** 2)));
      }
    } else {
      const s = q.nx < 0 ? 'l' : 'r';
      energy[s === 'l' ? 'left' : 'right'] += e;

      if (q.z > 0.8) {
        energy.front += e * 0.45;
        lamps(s === 'l' ? 0 : 1, e * 0.4);
      }

      if (q.z < -0.8) {
        energy.rear += e * 0.45;
        lamps(s === 'l' ? 2 : 3, e * 0.4);
      }

      if (Math.abs(q.z - 0.5) < 0.9 && e > 0.5) {
        raise(s === 'l' ? 'leftMirror' : 'rightMirror', e, 0.5, 2);
      }
    }

    if (!this.frontBumper && energy.front > 6) {
      this.frontSide = Math.abs(q.x) > 0.12 ? hitSide : h < 0.5 ? 1 : -1;
    }
    if (!this.rearBumper && !this.wing && energy.rear > 6) {
      this.rearSide = Math.abs(q.x) > 0.12 ? hitSide : h < 0.5 ? 1 : -1;
    }

    raise('frontBumper', energy.front, 6, 14);
    raise('bonnet', energy.front, 9, 21);
    raise('rearBumper', energy.rear, 6, 13);
    raise('wing', energy.rear, 8, 17);

    for (let i = 0; i < 4; i++) {
      const w = Math.exp(
        -((Math.hypot(q.x - (i % 2 ? -0.8 : 0.8), q.z - (i < 2 ? 1.28 : -1.28)) / 0.75) ** 2)
      );
      this.suspension[i] = Math.min(1, this.suspension[i] + Math.max(0, e - 1.5) * 0.04 * w);

      if (w > 0.35 && ((q.k === 'rock' && e > 3.5) || e > 12) && h < 0.45) {
        this.tyres[i] = 1;
      }
    }

    this.steering = clamp(
      this.steering +
        hitSide * Math.max(0, e - 2) * 0.0024 * (q.z > 0.5 ? (Math.abs(q.x) > 0.25 ? 1 : 0.3) : 0.12),
      -0.055,
      0.055
    );
  }
}
