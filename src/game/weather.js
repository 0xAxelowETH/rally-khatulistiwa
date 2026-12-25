// Changing weather, lightning, smoke and spectators.
import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { getEnvironment, mixEnvironments } from '../render/environment.js';
import { skyBackdrop } from '../render/sky-backdrop.js';
import { uniforms } from '../render/uniforms.js';
import { scratch } from './camera.js';
import { applyWeather, makeEnvironment } from './lighting.js';
import { isDriving } from './progress.js';
import { settings } from './settings.js';
import { state } from './state.js';

/** Dynamic weather matches the position of the car right after seeking. */
export function syncDynamicWeather() {
  if (settings.weather !== 'dynamic') {
    return;
  }

  const f = (state.player.s - state.track.startS) / (state.track.finishS - state.track.startS);
  let w = 'clear';

  for (const [a, k] of DYNAMIC_WEATHER) {
    if (f >= a) {
      w = k;
    }
  }

  state.targetEnvironment = getEnvironment(settings.timeOfDay, w, state.track.def.col.hill);
  state.targetEnvironment.weatherName = w;
  skyBackdrop.approach(settings.timeOfDay, w, state.track.def.id, true);
  state.environment = mixEnvironments(
    { ...state.targetEnvironment, weatherName: 0 },
    { ...state.targetEnvironment, weatherName: 0 },
    0
  );
  state.environmentFade = 0;
  state.wetness = f < 0.5 ? 0 : f < 0.66 ? 0.55 : state.environment.wet;
}

const lightning = { t: 6, q: [], b: 0 };

function strikeLightning() {
  const d = Math.random();
  const a = Math.atan2(state.camera.getWorldDirection(scratch).x, scratch.z) + (Math.random() - 0.5) * 1.5;
  lightning.q = [
    [0, 1],
    [0.09, 0.15],
    [0.15, 0.9],
    [0.3, 0],
  ];
  lightning.at = 0;

  if (state.audio && state.audioReady) {
    state.audio.thunder(d);
  }

  const D = 420 + d * 330;
  const p = [];
  const c = vec3(
    state.camera.position.x + Math.sin(a) * D,
    state.camera.position.y + 250,
    state.camera.position.z + Math.cos(a) * D
  );
  const cos = Math.cos(a);
  const sz = -Math.sin(a);
  const index = [];

  const go = (x, y, w, n, st) => {
    let px = x;
    let py = y;

    for (let i = 0; i < n; i++) {
      const nx = px + (Math.random() - 0.5) * 34;
      const ny = py - st * (0.7 + Math.random() * 0.6);
      const b = p.length / 3;

      for (const [q, r, ww] of [
        [px, py, w],
        [nx, ny, w * 0.92],
      ]) {
        p.push(
          c.x + cos * (q - ww),
          c.y + r,
          c.z + sz * (q - ww),
          c.x + cos * (q + ww),
          c.y + r,
          c.z + sz * (q + ww)
        );
      }

      index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      px = nx;
      py = ny;

      if (w > 0.9 && Math.random() < 0.3) {
        go(px, py, w * 0.45, 5, st * 0.7);
      }
    }
  };

  go(0, 0, 1.5, 13, 22);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setIndex(index);
  state.bolt.geometry.dispose();
  state.bolt.geometry = geometry;
}

const DYNAMIC_WEATHER = [
  [0, 'clear'],
  [0.24, 'overcast'],
  [0.52, 'rain'],
  [0.68, 'storm'],
  [0.82, 'rain'],
  [0.92, 'clear'],
];

export function crowdLevel() {
  let k = 0;
  for (const v of [
    state.track.startS,
    state.track.finishS,
    ...state.track.villages,
    ...state.track.crests.map(c => c + 24),
  ]) {
    k = Math.max(k, 1 - Math.abs(state.player.s - v) / 70);
  }

  return clamp(k, 0, 1);
}

export function lampsNeeded() {
  return (
    state.environment.night > 0.5 ||
    state.environment.fog > 0.0056 ||
    state.fireAmount > 0.5 ||
    settings.timeOfDay === 'dusk'
  );
}

function zoneAmount(z, m) {
  let k = 0;
  for (const [a, b, n] of state.track.def.zone || []) {
    if (n === z) {
      k = Math.max(
        k,
        smoothstep(a - m, a + m * 0.6, state.player.s) * smoothstep(b + m, b - m * 0.6, state.player.s)
      );
    }
  }

  return k;
}

export function updateWeather(dt) {
  state.fireAmount = isDriving() ? zoneAmount('burnt', 70) : 0;
  state.sawAmount = zoneAmount('logged', 90);

  if (state.fireAmount > 0.15) {
    for (let i = 0; i < 2; i++) {
      if (Math.random() < state.fireAmount * dt * 26) {
        const a = Math.random() * 6.28;
        const q = 3 + Math.random() * 13;
        const f = 10 + state.player.speed * 0.5;
        state.particles.add(
          state.player.x + Math.sin(state.player.yaw) * f + Math.cos(a) * q,
          state.player.y + 0.3 + Math.random() * 3.5,
          state.player.z + Math.cos(state.player.yaw) * f + Math.sin(a) * q,
          1.5 + Math.random() * 1.5,
          0.8 + Math.random() * 1.8,
          Math.random() - 0.5,
          {
            life: 1.4 + Math.random(),
            size: 0.035 + Math.random() * 0.04,
            col: [3.2, 1.25, 0.25],
            a: 1,
            kind: 1,
            g: -0.5,
            drag: 0.1,
            spin: 5,
          }
        );
      }
    }
  }

  if (settings.weather === 'dynamic') {
    let w = 'overcast';
    if (state.race && isDriving()) {
      const f = (state.player.s - state.track.startS) / (state.track.finishS - state.track.startS);
      for (const [a, k] of DYNAMIC_WEATHER) {
        if (f >= a) {
          w = k;
        }
      }
    } else {
      w = 'clear';
    }

    if (w !== state.targetEnvironment.weatherName) {
      state.targetEnvironment = getEnvironment(settings.timeOfDay, w, state.track.def.col.hill);
      state.targetEnvironment.weatherName = w;
      state.environmentFade = 7;
      skyBackdrop.approach(settings.timeOfDay, w, state.track.def.id);
    }

    if (state.environmentFade > 0) {
      const p = state.environmentFade;
      state.environmentFade -= dt;
      const weatherName = state.targetEnvironment.weatherName;
      state.environment = mixEnvironments(
        { ...state.environment, weatherName: 0 },
        { ...state.targetEnvironment, weatherName: 0 },
        Math.min(1, dt * 0.55)
      );
      state.targetEnvironment.weatherName = weatherName;

      if (p > 2 && state.environmentFade <= 2) {
        if (state.probe && state.quality.post) {
          state.probeS = -1e9;
        } else {
          makeEnvironment();
        }
      }
    }
  }

  skyBackdrop.step(dt);
  state.wetness += clamp(state.targetEnvironment.wet - state.wetness, -dt * 0.02, dt * 0.06);

  if (state.targetEnvironment.storm > 0.5 && (lightning.t -= dt) < 0) {
    lightning.t = 5 + Math.random() * 9;
    strikeLightning();
  }

  let f = 0;
  if (lightning.q.length) {
    lightning.at += dt;
    for (const [t, v] of lightning.q) {
      if (lightning.at >= t) {
        f = v;
      }
    }

    if (lightning.at > 0.32) {
      lightning.q = [];
      f = 0;
    }
  }

  uniforms.uFlash.value = f;
  state.bolt.visible = f > 0.5;
  applyWeather();

  if (f) {
    state.lights.hemi.intensity *= 1 + f * 2.2;
  }
}
