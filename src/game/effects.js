// Particles, sounds and visible damage of the cars.
import { clamp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { emitWheelEffects, particleColors } from '../effects/wheel-effects.js';
import { uniforms } from '../render/uniforms.js';
import { isCockpitView, view } from './camera.js';
import { isDriving } from './progress.js';
import { hexToRgb } from './renderer.js';
import { state } from './state.js';
import { lampsNeeded } from './weather.js';

let wakeIndex = 0;

export function carEffects(c, m, dt, tr, mine) {
  const spl = emitWheelEffects(c, state.particles, dt, 0, state.environment, mine ? 1 : 0.6);
  const distance = Math.hypot(c.vx, c.vz);
  const col = state.track.def.col;

  if (spl > 0.3 && !c.wasInWater && distance > 5) {
    if (mine && state.audio && state.audioReady) {
      state.audio.splash(spl);
    }

    const n = (10 + spl * 16) | 0;
    const w =
      particleColors && particleColors[state.track.def.id]
        ? particleColors[state.track.def.id].water
        : hexToRgb(col.water).map(q => Math.min(1, q * 0.95 + 0.06));

    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1;
      const a = Math.random();
      const lx = Math.cos(c.yaw) * s;
      const lz = -Math.sin(c.yaw) * s;
      const k = c.wheels[i % 4];
      state.particles.add(
        k.px,
        k.y + 0.1,
        k.pz,
        c.vx * 0.5 + lx * (2 + a * 4) * spl,
        2 + a * 4.5 * spl,
        c.vz * 0.5 + lz * (2 + a * 4) * spl,
        {
          life: 0.6 + Math.random() * 0.4,
          size: 0.5 + a * 0.7,
          grow: 2.4,
          col: w,
          a: 0.85,
          kind: 4,
          g: 9.4,
          drag: 0.6,
          spin: 4,
        }
      );
    }

    if (mine && state.race) {
      if (isCockpitView()) {
        if (spl > 0.45) {
          state.playerModel.cockpit.splashWindscreen(spl * 9);
        }
      } else {
        if (state.screen === 'race') {
          state.lensOverlay.mud(
            (1 + spl * (state.cameraMode === 2 ? 8 : state.cameraMode === 4 ? 0 : 4)) | 0
          );
        }
      }

      view.shake = Math.max(view.shake, 0.35 * spl);
    }
  }

  c.wasInWater = spl > 0.15;
  if (dt && (c.wakeTimer = (c.wakeTimer || 0) - dt) <= 0) {
    let q = 0;
    for (const wheel of c.wheels) {
      q = Math.max(q, wheel.on ? wheel.water : 0);
    }

    if (q > 0.25 && distance > 1.2) {
      c.wakeTimer = clamp(1.5 / distance, 0.07, 0.22);
      uniforms.uWakes.value[(wakeIndex = (wakeIndex + 1) % 14)].set(
        c.x,
        c.z,
        uniforms.uTime.value,
        clamp(0.3 + distance / 17, 0, 1.15) * clamp(q * 1.4, 0, 1)
      );
    }
  }

  let mu = 0;
  let wt = 0;

  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i];
    if (!w.on) {
      continue;
    }

    mu += w.mud * (0.4 + 0.6 * state.wetness);
    wt = Math.max(wt, w.deep);
    const a =
      clamp(0.1 + w.slip * 0.5 + w.mud * 0.5 * state.wetness, 0, 0.8) *
      (w.kind === 'wood' ? 0.12 : w.kind === 'grass' ? 0.5 : 1) *
      (1 - w.water * 0.9) *
      clamp(distance / 3, 0, 1);
    const dc = hexToRgb(
      w.kind === 'grass' ? col.d1 : state.wetness > 0.5 || w.mud > 0.4 ? col.mud : col.road1
    ).map(q => Math.pow(q, 2.2) * (state.environment.night ? 0.14 : 0.5));
    tr.push(
      i,
      w.px,
      w.y + 0.025,
      w.pz,
      Math.cos(c.yaw),
      -Math.sin(c.yaw),
      c.spec.id === 'badak' ? 0.13 : 0.1,
      a,
      dc
    );
  }

  c.dirt = clamp(
    (c.dirt || 0) +
      dt * distance * mu * 0.00042 +
      (spl > 0.2 ? dt * 0.05 * spl : 0) +
      dt * distance * 0.00005 -
      dt * state.environment.rain * 0.004 -
      (wt > 0.25 ? dt * 0.04 : 0),
    0,
    0.6
  );
  m.setMud(c.dirt, col.mud);
  m.lights(lampsNeeded(), c.braking > 0.1 && c.gear > 0 && !c.locked);

  if (mine && state.audio && state.audio.backfired) {
    state.audio.backfired = 0;
    const e = m.exhaust.clone().applyQuaternion(m.chassis.quaternion).add(m.group.position);

    for (let i = 0; i < 5; i++) {
      state.particles.add(e.x, e.y, e.z, c.vx * 0.9 - c.forward[0] * 3, 0.3, c.vz * 0.9 - c.forward[2] * 3, {
        life: 0.12 + Math.random() * 0.1,
        size: 0.22,
        grow: 1.4,
        col: [2.2, 1.1, 0.3],
        a: 0.9,
        kind: 0,
      });
    }
  }

  if (
    m.damageVisuals &&
    c.damageRecord.engine > 0.22 &&
    Math.random() < dt * (6 + 22 * c.damageRecord.engine)
  ) {
    const steam = c.damageRecord.engine < 0.55;
    const e = vec3((Math.random() - 0.5) * 0.7, 0.82, m.damageVisuals.info.zf - 0.55)
      .applyQuaternion(m.chassis.quaternion)
      .add(m.group.position);
    state.particles.add(e.x, e.y, e.z, c.vx * 0.55, 1.3, c.vz * 0.55, {
      life: 1.1 + Math.random() * 0.6,
      size: 0.35,
      grow: 1.7,
      col: steam ? [0.86, 0.88, 0.9] : [0.24, 0.24, 0.25],
      a: (steam ? 0.3 : 0.42) * clamp(0.4 + c.damageRecord.engine, 0, 1),
      kind: 0,
      drag: 1,
    });
  }

  if (!m.damageVisuals && c.damage > 55 && Math.random() < dt * 14) {
    const e = vec3(0, 1, 1.5).applyQuaternion(m.chassis.quaternion).add(m.group.position);
    state.particles.add(e.x, e.y, e.z, c.vx * 0.5, 1.2, c.vz * 0.5, {
      life: 1.2,
      size: 0.5,
      grow: 1.6,
      col: [0.32, 0.32, 0.33],
      a: 0.4,
      kind: 0,
      drag: 1,
    });
  }
}

// World interface for loose panels: ground height, dust and sound.
const panelWorld = {
  get scene() {
    return state.scene;
  },
  heightAt: (x, z) => state.track.grid(x, z),
  onDetach(k, p) {
    if (state.audio && state.audioReady && isDriving()) {
      if (state.audio.panel) {
        state.audio.panel(k);
      } else {
        state.audio.hit(5 + Math.random() * 2, '');
      }
    }

    for (let i = 0; i < 7; i++) {
      state.particles.add(
        p.x,
        p.y,
        p.z,
        (Math.random() - 0.5) * 5,
        Math.random() * 3,
        (Math.random() - 0.5) * 5,
        {
          life: 0.8,
          size: 0.03 + Math.random() * 0.05,
          col: [0.12, 0.12, 0.13],
          a: 1,
          kind: 1,
          g: 9.8,
          spin: 16,
        }
      );
    }
  },
  onLand(p, h) {
    const c = hexToRgb(state.track.def.col.road1);
    const position = p.g.position;

    if (
      h > 2 &&
      state.audio &&
      state.audioReady &&
      isDriving() &&
      Math.hypot(position.x - state.player.x, position.z - state.player.z) < 30
    ) {
      if (state.audio.panel) {
        state.audio.panel(clamp(h * 0.09, 0.1, 0.8));
      } else {
        state.audio.shot('rock', 'tyres', clamp(h * 0.05, 0.05, 0.4), 0.5);
      }
    }

    for (let i = 0; i < 5; i++) {
      state.particles.add(
        position.x,
        position.y,
        position.z,
        (Math.random() - 0.5) * 3,
        0.6 + Math.random() * 1.4,
        (Math.random() - 0.5) * 3,
        { life: 0.9, size: 0.4, grow: 1.5, col: c, a: 0.4 * (1 - state.wetness), kind: 0, drag: 1.4 }
      );
    }
  },
};

/** Impact records from the physics are passed on to the visuals (and stored for the replay). */
export function applyDamage(c, m, dt) {
  const damageVisuals = m.damageVisuals;
  if (!damageVisuals) {
    c.pendingImpacts.length = 0;
    c.pendingScrape = null;
    return;
  }

  for (const q of c.pendingImpacts) {
    damageVisuals.press(q);
    if (state.race && state.race.phase !== 'countdown') {
      (c.impactLog = c.impactLog || []).push([+state.race.clock.toFixed(2), q]);
    }
  }

  c.pendingImpacts.length = 0;
  if (c.pendingScrape) {
    c.scrapeTimer = (c.scrapeTimer || 0) - dt;
    if (c.scrapeTimer <= 0) {
      c.scrapeTimer = 0.16;
      damageVisuals.scrape(c.pendingScrape);

      if (state.race) {
        (c.impactLog = c.impactLog || []).push([+state.race.clock.toFixed(2), c.pendingScrape, 1]);
      }
    }

    c.pendingScrape = null;
  }

  damageVisuals.update(dt, c, panelWorld);

  // A dragging bumper kicks up soil.
  for (const k of ['frontBumper', 'rearBumper']) {
    const s = damageVisuals.panelState[k];
    if (s.s === 1 && s.dragging && Math.random() < dt * 22) {
      const info = damageVisuals.info;
      const sd =
        k === 'frontBumper' ? damageVisuals.damageRecord.frontSide : damageVisuals.damageRecord.rearSide;
      const p = vec3(sd * 0.75, 0.1, k === 'frontBumper' ? info.zf - 0.1 : info.zr + 0.1)
        .applyQuaternion(m.chassis.quaternion)
        .add(m.group.position);
      const cl = hexToRgb(state.track.def.col.road1);
      state.particles.add(
        p.x,
        p.y,
        p.z,
        c.vx * 0.5 + (Math.random() - 0.5) * 2,
        0.5 + Math.random() * 1.6,
        c.vz * 0.5 + (Math.random() - 0.5) * 2,
        {
          life: 0.5,
          size: 0.04 + Math.random() * 0.06,
          col: cl.map(v => v * 0.7),
          a: 1,
          kind: 1,
          g: 9.8,
          spin: 9,
        }
      );
      state.particles.add(p.x, p.y, p.z, c.vx * 0.3, 0.5, c.vz * 0.3, {
        life: 0.9,
        size: 0.35,
        grow: 1.6,
        col: cl,
        a: 0.45 * (1 - state.wetness),
        kind: 0,
        drag: 1.4,
      });
    }
  }
}

export function dentFallbackCar(c, m, h) {
  if (m.damageVisuals) {
    return;
  }

  const [x, z] = c.hitAt;
  const dx = x - c.x;
  const dz = z - c.z;
  const sin = Math.sin(c.yaw);
  const cos = Math.cos(c.yaw);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const l = Math.hypot(lx, lz) || 1;
  const y = c.hitKind === 'rock' || c.hitKind === 'rail' ? 0.45 : 0.72;
  m.dent(
    clamp(lx * 1.05, -0.92, 0.92),
    y,
    clamp(lz * 1.12, -1.95, 2.0),
    (-lx / l) * (Math.abs(lx) > 0.5 ? 1 : 0.4),
    0,
    -lz / l,
    h
  );
}
