// Free camera for photo mode.
import { clamp } from '../core/math.js';

export class PhotoCamera {
  constructor(el) {
    this.element = el;
    this.pointers = new Map();
    this.on = false;
    this.fov = 38;
    this.roll = 0;

    const d = e => {
      if (!this.on || e.target.closest('.fk')) {
        return;
      }

      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    };

    const m = e => {
      const p = this.pointers.get(e.pointerId);
      if (!p || !this.on) {
        return;
      }

      const dx = e.clientX - p[0];
      const dy = e.clientY - p[1];

      if (this.pointers.size === 1) {
        const k = 0.0052 * clamp(this.fov / 45, 0.3, 1.2);
        this.azimuth -= dx * k;
        this.elevation = clamp(this.elevation + dy * k, -0.12, 1.35);
      } else {
        const q = [...this.pointers.entries()].find(([i]) => i !== e.pointerId)[1];
        const distance = Math.hypot(p[0] - q[0], p[1] - q[1]);
        const l1 = Math.hypot(e.clientX - q[0], e.clientY - q[1]);

        if (distance > 20) {
          this.distance = clamp((this.distance * distance) / Math.max(l1, 20), 1.6, 26);
        }

        const g = this.distance * 0.0011;
        this.panX -= dx * g;
        this.panY = clamp(this.panY + dy * g, -0.6, 3);
      }

      p[0] = e.clientX;
      p[1] = e.clientY;
    };

    const u = e => this.pointers.delete(e.pointerId);
    addEventListener('pointerdown', d);
    addEventListener('pointermove', m);
    addEventListener('pointerup', u);
    addEventListener('pointercancel', u);
    addEventListener(
      'wheel',
      event => {
        if (this.on) {
          this.distance = clamp(this.distance * (1 + event.deltaY * 0.001), 1.6, 26);
        }
      },
      { passive: true }
    );
  }

  enter(cam, c) {
    this.on = true;
    this.pointers.clear();
    const dx = cam.position.x - c.x;
    const dz = cam.position.z - c.z;
    const dy = cam.position.y - c.y - 0.6;
    const distance = Math.hypot(dx, dz);
    this.distance = clamp(Math.hypot(distance, dy), 3.6, 14);
    this.azimuth = distance > 1.5 ? Math.atan2(dx, dz) : c.yaw + 2.5;
    this.elevation = distance > 1.5 ? clamp(Math.atan2(dy, distance), 0.02, 1.2) : 0.16;
    this.panX = 0;
    this.panY = 0;
    this.fov = 38;
    this.roll = 0;
  }

  update(cam, c, T) {
    const cos = Math.cos(this.elevation);
    const rx = Math.cos(this.azimuth);
    const rz = -Math.sin(this.azimuth);
    const X = c.x + rx * this.panX;
    const Y = c.y + 0.6 + this.panY;
    const Z = c.z + rz * this.panX;
    const x = X + Math.sin(this.azimuth) * cos * this.distance;
    const z = Z + Math.cos(this.azimuth) * cos * this.distance;
    const y = Math.max(Y + Math.sin(this.elevation) * this.distance, T.grid(x, z) + 0.16);
    cam.near = 0.12;
    cam.position.set(x, y, z);
    cam.up.set(0, 1, 0);
    cam.lookAt(X, Y, Z);

    if (this.roll) {
      cam.rotateZ(this.roll);
    }

    cam.fov = this.fov;
    cam.updateProjectionMatrix();
  }

  leave() {
    this.on = false;
    this.pointers.clear();
  }
}
