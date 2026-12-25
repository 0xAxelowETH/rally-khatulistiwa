// What the wheels throw up, depending on the surface.
import { clamp } from '../core/math.js';

export let particleColors = {};

export function emitWheelEffects(c, P, dt, k, env, q) {
  const track = c.track;
  const wet = track.wet || 0;
  const definition = track.def;

  const lin = h => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };

  const D = particleColors || (particleColors = {});
  const pc =
    D[definition.id] ||
    (D[definition.id] = {
      dust: lin(definition.col.road2).map(v => Math.min(1, v * 0.86 + 0.16)),
      mud: lin(definition.col.mud).map(v => v * 1.05),
      water: lin(definition.col.water).map((v, k) =>
        Math.min(1, (v * 0.5 + lin(definition.col.mud)[k] * 0.22) * 0.86 + [0.33, 0.318, 0.292][k])
      ),
      soil: lin(definition.col.road1),
    });
  const random = Math.random;
  const distance = Math.hypot(c.vx, c.vz);
  c.emit = c.emit || [0, 0, 0, 0];
  let spl = 0;

  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i];
    if (!w.on) {
      continue;
    }

    const act =
      clamp(distance / 26, 0, 1.2) * 0.55 +
      w.slip * 0.8 * clamp(distance / 6 + Math.abs(w.spin) * 0.02, 0, 1);
    if (act < 0.05) {
      continue;
    }

    const x = w.px;
    const y = w.y;
    const z = w.pz;
    const bx = -c.vx * 0.12;
    const bz = -c.vz * 0.12;
    const sx = Math.cos(c.yaw) * (i % 2 ? -1 : 1);
    const sz = -Math.sin(c.yaw) * (i % 2 ? -1 : 1);
    c.emit[i] += dt * act * q;

    // Water or mud splash.
    if (w.water > 0.3 && distance > 2) {
      const n = Math.min(3, (c.emit[i] * 95) | 0);
      c.emit[i] -= n / 95;
      const pw = clamp(distance / 22, 0.15, 1.3);
      spl = Math.max(spl, pw * w.water);

      for (let j = 0; j < n; j++) {
        const o = 1.4 + random() * 2.8 * pw;
        P.add(
          x + sx * 0.15,
          y + 0.06,
          z + sz * 0.15,
          c.vx * 0.42 + sx * o + (random() - 0.5) * 2,
          (1.6 + random() * 3.8) * pw,
          c.vz * 0.42 + sz * o + (random() - 0.5) * 2,
          {
            life: 0.5 + random() * 0.45,
            size: 0.3 + random() * 0.55,
            grow: 1.9,
            col: pc.water,
            a: 0.85,
            kind: 4,
            g: 9.5,
            drag: 0.7,
            spin: 5,
          }
        );

        if (random() < 0.5) {
          P.add(
            x,
            y + 0.1,
            z,
            c.vx * 0.35 + sx * o * 1.3 + (random() - 0.5) * 3,
            2 + random() * 4.2 * pw,
            c.vz * 0.35 + sz * o * 1.3 + (random() - 0.5) * 3,
            { life: 0.8, size: 0.05 + random() * 0.1, col: pc.water, a: 1, kind: 1, g: 9.8, floor: y }
          );
        }
      }
    } else if ((w.mud > 0.45 || wet > 0.5) && w.kind !== 'wood') {
      // Clods of mud.
      const n = Math.min(2, (c.emit[i] * 42) | 0);
      c.emit[i] -= n / 42;

      for (let j = 0; j < n; j++) {
        P.add(
          x + (random() - 0.5) * 0.2,
          y + 0.08,
          z + (random() - 0.5) * 0.2,
          c.vx * 0.55 + bx + sx * random() * 1.2 + (random() - 0.5) * 2,
          1 + random() * 3.4 * Math.min(1, act),
          c.vz * 0.55 + bz + sz * random() * 1.2 + (random() - 0.5) * 2,
          {
            life: 0.5 + random() * 0.4,
            size: 0.05 + random() * 0.13,
            col: w.kind === 'grass' ? [0.16, 0.2, 0.08] : pc.mud,
            a: 1,
            kind: 1,
            g: 9.8,
            spin: 14,
            floor: y,
          }
        );
      }

      if (random() < dt * 14 * act) {
        P.add(x, y + 0.15, z, c.vx * 0.25, 0.6, c.vz * 0.25, {
          life: 0.7,
          size: 0.5,
          grow: 1.8,
          col: pc.water,
          a: 0.2 + wet * 0.12,
          kind: 0,
          drag: 1.5,
        });
      }
    } else if (w.kind !== 'wood') {
      // Dust.
      const n = Math.min(3, (c.emit[i] * 46) | 0);
      c.emit[i] -= n / 46;
      const dry = clamp(1 - wet * 1.5, 0, 1) * (1 - w.mud * 0.6) * (w.kind === 'grass' ? 0.4 : 1);

      for (let j = 0; j < n; j++) {
        if (dry > 0.06) {
          P.add(
            x,
            y + 0.22,
            z,
            c.vx * 0.3 + sx * (0.4 + random() * 1.3) + (random() - 0.5) * 1.4,
            0.7 + random() * 1.5,
            c.vz * 0.3 + sz * (0.4 + random() * 1.3) + (random() - 0.5) * 1.4,
            {
              life: 1.7 + random() * 2.1,
              size: 0.8 + random() * 0.8,
              grow: 2.6 + act * 1.9,
              col: pc.dust,
              a: 0.95 * dry * Math.min(1.2, act * 1.1 + 0.2) * (i > 1 ? 1 : 0.4),
              kind: 0,
              drag: 0.95,
              g: -0.1,
              spin: 0.7,
            }
          );
        }
        if (w.slip > 0.35 && random() < 0.55 * q) {
          P.add(
            x,
            y + 0.12,
            z,
            c.vx * 0.34 + bx * 1.4 + sx * random() * 1.6 + (random() - 0.5) * 1.6,
            1.2 + random() * 2.4 * act,
            c.vz * 0.34 + bz * 1.4 + sz * random() * 1.6 + (random() - 0.5) * 1.6,
            {
              life: 0.55 + random() * 0.45,
              size: 0.5 + random() * 0.55,
              grow: 2.2,
              col: pc.soil,
              a: 0.9 * dry,
              kind: 2,
              g: 5.5,
              drag: 0.8,
              spin: 2,
            }
          );
        }

        if (random() < 0.3 + w.slip * 0.7) {
          P.add(
            x,
            y + 0.06,
            z,
            c.vx * 0.5 + bx + (random() - 0.5) * 3,
            1 + random() * 2.6 * act,
            c.vz * 0.5 + bz + (random() - 0.5) * 3,
            {
              life: 0.55 + random() * 0.4,
              size: 0.025 + random() * random() * 0.13,
              col: pc.soil.map(v => v * (0.55 + random() * 0.4)),
              a: 1,
              kind: 1,
              g: 9.8,
              spin: 12,
              floor: y,
            }
          );
        }
      }
    }
  }

  return spl;
}
