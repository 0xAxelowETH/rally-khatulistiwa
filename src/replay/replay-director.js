// Chooses cameras and cuts during a replay.
import { clamp, lerp, wrapAngle } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { getCameraSpots } from './camera-spots.js';

export class ReplayDirector {
  constructor(T, helicopter) {
    this.track = T;
    this.helicopter = helicopter;
    this.position = vec3(0, 0, 0);
    this.lookAt = vec3(0, 0, 0);
    this.fov = 50;
    this.current = '';
    this.shotAge = 0;
    this.order = 0;
  }

  static NAMES = {
    auto: 'Automatic',
    roadside: 'Roadside',
    helicopter: 'Helicopter',
    wheel: 'Wheel',
    front: 'Front',
    cockpit: 'Cockpit',
    chase: 'Chase',
  };

  cut() {
    this.current = '';
    this.isCut = 1;
    this.near = null;
    this.check = 0;
  }

  /** Picks the next shot; o = { mode, hasCockpit, portrait, m: model, mm: time }. */
  update(dt, cam, c, o) {
    const track = this.track;
    const position = this.position;
    const distance = Math.hypot(c.vx, c.vz);
    let j = o.mode;
    this.shotAge += dt;
    const spot = getCameraSpots(track).find(q => c.s >= q.s0 && c.s <= q.s1);

    // Out of range of every spot: use the nearest one with a clear view and do not switch too often.
    if (j === 'auto') {
      if (spot && (this.spot === spot || this.shotAge > 2.2 || !this.current)) {
        j = 'roadside';
      } else if (this.current && this.current !== 'roadside' && this.shotAge < 6.5) {
        j = this.current;
      } else {
        const G = ['helicopter', 'wheel', 'front', o.hasCockpit ? 'cockpit' : 'chase', 'helicopter', 'chase'];
        j =
          this.current === 'roadside' || !this.current || this.shotAge >= 6.5
            ? G[this.order++ % G.length]
            : this.current;
      }
    } else if (j === 'roadside' && !spot) {
      const X = getCameraSpots(track);
      const score = q => {
        const h = c.s;
        const m = Math.abs(q.s - c.s);
        return m + (q.s < c.s ? 14 : 0) + track.obstacles(q, h - 1, h + 7) * 7;
      };

      this.check = (this.check || 0) - dt;
      if (!this.near || this.check < 0 || Math.abs(this.near.s - c.s) > 130) {
        this.check = 0.5;
        const n0 = this.near ? score(this.near) : 1e9;

        if (n0 > 62) {
          let b = this.near || X[0];
          let bd = n0;

          for (const q of X) {
            if (Math.abs(q.s - c.s) < 150) {
              const d = score(q);
              if (d < bd - 12) {
                bd = d;
                b = q;
              }
            }
          }

          this.near = b;
        }
      }
    }

    if (spot) {
      this.near = spot;
    }

    const sp = j === 'roadside' ? spot || this.near : null;
    if (j !== this.current || (sp !== this.spot && j === 'roadside')) {
      this.current = j;
      this.spot = sp;
      this.shotAge = 0;
      this.isCut = 1;
      this.side = Math.random() < 0.5 ? 1 : -1;

      if (o.mode === 'wheel') {
        this.order++;
      }
    }

    const isCut = this.isCut;
    this.isCut = 0;
    cam.up.set(0, 1, 0);
    const tj = this.spotA || (this.spotA = vec3(0, 0, 0));
    const quaternion = o.m.chassis.quaternion;
    const X = this.spotB || (this.spotB = vec3(0, 0, 0));
    const cut = o.portrait;
    cam.near = 0.12;

    if (j === 'roadside' && sp) {
      position.set(sp.x, sp.y, sp.z);
      tj.set(c.x + c.vx * 0.06, c.y + 0.62, c.z + c.vz * 0.06);

      if (isCut) {
        this.lookAt.copy(tj);
      } else {
        this.lookAt.lerp(tj, 1 - Math.exp(-dt * 11));
      }

      const d = position.distanceTo(tj);
      const f = clamp(
        2 * Math.atan((cut ? 3.0 : 2.5) / d) * 57.3 * (cut ? 1.35 : 1),
        cut ? 17 : 12,
        cut ? 66 : 52
      );
      this.fov = isCut ? f : lerp(this.fov, f, 1 - Math.exp(-dt * 3.2));
      const g = clamp(1 - d / 11, 0, 1) * clamp(distance / 24, 0, 1) * 0.035;
      const n = o.mm || 0;
      cam.position.set(
        position.x + Math.sin(n * 1.7) * 0.006 + (Math.random() - 0.5) * g,
        position.y + Math.sin(n * 2.3) * 0.005 + (Math.random() - 0.5) * g,
        position.z
      );
      cam.lookAt(this.lookAt);
    } else if (j === 'helicopter' && this.helicopter && this.helicopter.camera) {
      if (isCut) {
        if (this.helicopter.jump) {
          this.helicopter.jump(c);
        }
      }

      this.helicopter.camera(cam, dt, c, cut);
      cam.updateProjectionMatrix();
      return j;
    } else if (j === 'helicopter') {
      const a = track.heading[clamp(c.roadIndex + 6, 0, track.n - 1)];
      this.angle = isCut ? a : this.angle + wrapAngle(a - this.angle) * (1 - Math.exp(-dt * 0.9));
      tj.set(c.x - Math.sin(this.angle) * 25, c.y + 21, c.z - Math.cos(this.angle) * 25);

      if (isCut) {
        position.copy(tj);
      } else {
        position.lerp(tj, 1 - Math.exp(-dt * 2.2));
      }

      X.set(c.x + Math.sin(this.angle) * 7, c.y, c.z + Math.cos(this.angle) * 7);
      if (isCut) {
        this.lookAt.copy(X);
      } else {
        this.lookAt.lerp(X, 1 - Math.exp(-dt * 6));
      }

      cam.position.copy(position);
      cam.lookAt(this.lookAt);
      this.fov = cut ? 44 : 33;
    } else if (j === 'wheel') {
      // Two positions: from the tail looking forward, or from the nose watching the front wheel turn.
      const side = this.side;
      const dp = this.order % 2;
      const g = clamp(distance * 0.002, 0, 0.06);
      X.set(
        side * (dp ? (cut ? 1.66 : 1.74) : cut ? 1.34 : 1.46),
        (dp ? 0.43 : 0.5) + g,
        dp ? (cut ? 2.75 : 2.55) : cut ? -1.75 : -1.95
      ).applyQuaternion(quaternion);
      cam.position.set(c.x + X.x, Math.max(c.y + X.y, track.grid(c.x + X.x, c.z + X.z) + 0.22), c.z + X.z);
      X.set(side * (dp ? 0.66 : cut ? 0.93 : 0.74), dp ? 0.47 : 0.41, dp ? 0.55 : 1.3).applyQuaternion(
        quaternion
      );
      cam.lookAt(c.x + X.x, c.y + X.y, c.z + X.z);
      this.fov = cut ? (dp ? 62 : 68) : dp ? 48 : 56;
      cam.near = 0.06;
    } else if (j === 'front') {
      const opponent = o.opponent;
      const lx = opponent ? (opponent.x - c.x) * Math.cos(c.yaw) - (opponent.z - c.z) * Math.sin(c.yaw) : 0;
      const lz = opponent ? (opponent.x - c.x) * Math.sin(c.yaw) + (opponent.z - c.z) * Math.cos(c.yaw) : 0;
      const ad = opponent && lz > 0.5 && lz < 11 && Math.abs(lx) < 6;

      if (isCut && ad) {
        this.side = lx > 0 ? -1 : 1;
      }

      this.dx = lerp(this.dx || 0, ad ? lz : 0, isCut ? 1 : 1 - Math.exp(-dt * 1.5));
      const a = c.yaw + this.side * (0.42 + this.dx * 0.035);
      const d = (cut ? 5.6 : 4.7) + this.dx * 0.8;
      tj.set(c.x + Math.sin(a) * d, 0, c.z + Math.cos(a) * d);
      tj.y = Math.max(c.y + 0.72, track.grid(tj.x, tj.z) + 0.42);

      if (isCut) {
        position.copy(tj).sub(X.set(c.x, c.y, c.z));
      } else {
        position.lerp(tj.sub(X.set(c.x, c.y, c.z)), 1 - Math.exp(-dt * 5));
      }

      cam.position.set(c.x + position.x, c.y + position.y, c.z + position.z);
      cam.lookAt(c.x, c.y + 0.58, c.z);
      this.fov = cut ? 62 : 46;
    } else {
      return j === 'cockpit' ? 'cockpit' : 'chase';
    }

    // Drawn by the regular camera.
    cam.fov = this.fov;
    cam.updateProjectionMatrix();

    return j;
  }
}
