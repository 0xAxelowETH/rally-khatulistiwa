// Driving cameras.
import { translate } from '../core/i18n.js';
import { clamp, lerp, wrapAngle } from '../core/math.js';
import { noise2D } from '../core/noise.js';
import { vec3 } from '../core/vec3.js';
import { CARS } from '../physics/cars.js';
import { uniforms } from '../render/uniforms.js';
import { loadCockpit } from '../vehicle/cockpit-assets.js';
import { useLightModel } from './cars.js';
import { showMessage } from './hud.js';
import { compileShaders } from './loading.js';
import { isDriving } from './progress.js';
import { saveSettings, settings } from './settings.js';
import { state } from './state.js';
import { $ } from './utils.js';

const CAMERA_NAMES = ['Chase', 'Near', 'Bonnet', 'Cockpit', 'Helicopter'];

export function loadCockpitView() {
  const m = state.playerModel;
  if (!m || !m.ensureCockpit) {
    return Promise.resolve(false);
  }

  return loadCockpit(CARS[settings.car].id, useLightModel()).then(v => {
    if (v && m === state.playerModel && !m.cockpit) {
      m.ensureCockpit();
      if (!state.holdFrames) {
        compileShaders();
      }
    }

    return v;
  });
}

export function isCockpitView() {
  return (
    state.cameraMode === 3 &&
    isDriving() &&
    !(state.photo && state.photo.on) &&
    state.playerModel &&
    state.playerModel.cockpit &&
    !(state.screen === 'race' && state.race.phase === 'finished' && state.race.finishedFor > 0.8)
  );
}

export function nextCamera() {
  settings.camera = (settings.camera + 1) % (state.helicopter ? 5 : 4);
  if (state.helicopter && settings.camera === 4) {
    if (state.helicopter.jump && state.helicopter.prepareCamera) {
      state.helicopter.prepareCamera(state.player);
    }
  }

  if (settings.camera === 3) {
    if (!state.playerModel.ensureCockpit) {
      settings.camera = 0;
    } else if (!state.playerModel.cockpit) {
      loadCockpitView();
    }
  }

  resetCamera();
  showMessage(translate(CAMERA_NAMES[settings.camera]), 1.1);
  saveSettings();
}

$('btn-camera').onclick = nextCamera;

export const view = { yaw: 0, shake: 0, y: 0, fov: 60 };
export const scratch = vec3(0, 0, 0);

export function resetCamera() {
  view.yaw = state.player.yaw;
  view.y = state.player.y;
  view.snap = 1;
}

export function updateCamera(dt, x, y, z) {
  const c = state.player;
  const distance = Math.hypot(c.vx, c.vz);
  const port = state.width < state.height;
  const base = port ? 70 : 57;

  if (state.photo && state.photo.on) {
    state.photo.update(state.camera, c, state.track);
    return;
  }

  if (state.screen === 'replay') {
    const j = state.replay.director.update(dt, state.camera, c, {
      mode: state.replay.mode,
      opponent: state.rival,
      hasCockpit: !!state.playerModel.cockpit,
      portrait: port,
      m: state.playerModel,
      mm: uniforms.uTime.value,
    });
    state.cameraMode = state.replay.cameraMode = j === 'cockpit' ? 3 : 0;

    if (j !== state.replay.shot) {
      state.replay.shot = j;
      if (j === 'cockpit' || j === 'chase') {
        resetCamera();
      }
    }

    if (j !== 'cockpit' && j !== 'chase') {
      return;
    }
  }

  if (state.screen === 'menu') {
    view.orbit = (view.orbit || 0.75) + dt * 0.13;
    const r = port ? 7.9 : 6.9;
    const a = c.yaw + view.orbit;
    state.camera.position.set(x + Math.sin(a) * r, 0, z + Math.cos(a) * r);
    state.camera.position.y = Math.max(
      y + 1.5 + 0.4 * Math.sin(view.orbit * 0.7),
      state.track.grid(state.camera.position.x, state.camera.position.z) + 0.7
    );
    state.camera.lookAt(x, y + 0.62, z);
    state.camera.fov = port ? 52 : 44;
    state.camera.updateProjectionMatrix();

    return;
  }

  if (state.screen === 'race' && state.race.phase === 'finished' && state.race.finishedFor > 0.8) {
    const a = c.yaw + 2.5 + state.race.finishedFor * 0.28;
    const r = 6.4;
    scratch.set(x + Math.sin(a) * r, 0, z + Math.cos(a) * r);
    scratch.y = Math.max(y + 1.7, state.track.grid(scratch.x, scratch.z) + 0.8);
    state.camera.position.lerp(scratch, 1 - Math.exp(-dt * 2.4));
    state.camera.lookAt(x, y + 0.7, z);
    state.camera.fov = lerp(state.camera.fov, port ? 60 : 48, dt * 2);
    state.camera.updateProjectionMatrix();

    return;
  }

  view.shake = Math.max(0, view.shake - dt * 2.6);
  const j =
    view.shake * view.shake * 0.22 + clamp(distance / 45, 0, 1) ** 2 * 0.012 * (c.airborne < 0.5 ? 1 : 0);
  const sx = (Math.random() - 0.5) * j;
  const sy = (Math.random() - 0.5) * j;

  if (state.cameraMode === 4 && state.helicopter && state.helicopter.camera) {
    state.camera.up.set(0, 1, 0);
    if (state.camera.near !== 0.5) {
      state.camera.near = 0.5;
    }

    state.helicopter.camera(state.camera, dt, state.player, port);
    state.camera.updateProjectionMatrix();
    view.snap = 0;

    return;
  }

  // Driver's eyes: the head sways with the acceleration and the view turns slightly into the corner.
  if (isCockpitView()) {
    const info = state.playerModel.cockpit.info;
    const quaternion = state.playerModel.chassis.quaternion;
    const mt =
      info.mt ||
      (info.mt = (() => {
        const w = info.pw;
        const r = [...info.eyes];

        if (r[2] > w[2] - 0.36) {
          r[1] = Math.min(r[1], w[1] + 0.266);
          r[2] = w[2] - 0.36;
        }

        return { r, t: [r[0], w[1] + 0.284, w[2] - 0.35] };
      })());
    const a = port ? mt.t : mt.r;
    const H = view.head || (view.head = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, w: 0 });
    const ay = clamp((c.vy - (H.py || 0)) / Math.max(dt, 0.004), -25, 25);
    H.py = c.vy;

    if (view.snap) {
      H.x = H.y = H.z = H.vx = H.vy = H.vz = 0;
    }

    const pg = (k, t, s, d) => {
      H['v' + k] += ((t - H[k]) * s - H['v' + k] * d) * dt;
      H[k] = clamp(H[k] + H['v' + k] * dt, -0.07, 0.07);
    };

    pg('x', clamp((c.lateralAccel || 0) * -0.0026, -0.03, 0.03), 90, 12);
    pg('y', clamp(-ay * 0.0016, -0.03, 0.03), 160, 13);
    pg('z', clamp(-(c.forwardAccel || 0) * 0.003, -0.04, 0.04), 90, 12);
    H.w +=
      (clamp(c.steer * 0.3 + (distance > 4 ? clamp(c.slipAngle, -0.6, 0.6) * 0.4 : 0), -0.42, 0.42) - H.w) *
      (1 - Math.exp(-dt * 5));
    const o = vec3(a[0] + H.x + sx * 0.25, a[1] + H.y + sy * 0.25, a[2] + H.z).applyQuaternion(quaternion);
    state.camera.position.set(x + o.x, y + o.y, z + o.z);
    H.w2 = H.w + (port ? info.headTurnPortrait || 0 : 0);
    const f = vec3(Math.sin(H.w2), port ? -0.135 : -0.125, Math.cos(H.w2)).applyQuaternion(quaternion);
    state.camera.up
      .set(0, 1, 0)
      .lerp(vec3(0, 1, 0).applyQuaternion(quaternion), 0.72)
      .normalize();
    state.camera.lookAt(
      state.camera.position.x + f.x,
      state.camera.position.y + f.y,
      state.camera.position.z + f.z
    );
    state.camera.up.set(0, 1, 0);
    view.snap = 0;
    state.camera.fov = (port ? 86 : 56) + clamp(distance / 42, 0, 1) * (port ? 3 : 5);

    if (state.camera.near !== 0.04) {
      state.camera.near = 0.04;
    }

    state.camera.updateProjectionMatrix();
    return;
  }

  if (state.camera.near !== 0.12) {
    state.camera.near = 0.12;
  }

  if (state.cameraMode >= 2) {
    const shape = state.playerModel.shape;
    const quaternion = state.playerModel.chassis.quaternion;
    const o = vec3(0, shape.roof - 0.06, shape.cowl - 0.12).applyQuaternion(quaternion);
    state.camera.position.set(x + o.x + sx, y + o.y + sy, z + o.z);
    const f = vec3(0, -0.055, 1).applyQuaternion(quaternion);
    state.camera.up.set(0, 1, 0).lerp(vec3(0, 1, 0).applyQuaternion(quaternion), 0.7);
    state.camera.lookAt(
      state.camera.position.x + f.x,
      state.camera.position.y + f.y,
      state.camera.position.z + f.z
    );
    state.camera.up.set(0, 1, 0);
  } else {
    const vy = distance > 3 ? Math.atan2(c.vx, c.vz) : c.yaw;
    const rv = c.speed < -1;
    const want = rv ? c.yaw : c.yaw + wrapAngle(vy - c.yaw) * 0.55;
    view.yaw += wrapAngle(want - view.yaw) * (view.snap ? 1 : 1 - Math.exp(-dt * (4.2 + distance * 0.09)));
    view.y = view.snap ? y : lerp(view.y, y, 1 - Math.exp(-dt * 11));
    const near = state.cameraMode === 1;
    const fx = clamp(c.forwardAccel || 0, -12, 9);
    view.lag = view.snap ? 0 : lerp(view.lag || 0, fx * (fx > 0 ? 0.055 : 0.04), 1 - Math.exp(-dt * 2.6));
    const D = (near ? 4.5 : 5.9) + (port ? 0.7 : 0) + distance * 0.022 + view.lag;
    const h = (near ? 1.4 : 1.9) + (port ? 0.45 : 0) + (state.playerModel.spec.id === 'badak' ? 0.35 : 0);
    const px = x - Math.sin(view.yaw) * D;
    const pz = z - Math.cos(view.yaw) * D;
    const gy = state.track.grid(px, pz) + 0.75;
    state.camera.position.set(
      px + sx,
      Math.max(view.y + h - clamp(state.player.pitch, -0.2, 0.2) * 2.2, gy) + sy,
      pz
    );
    state.camera.lookAt(
      x + Math.sin(view.yaw) * 4.5,
      view.y + (near ? 0.95 : 1.05) + clamp(state.player.pitch, -0.25, 0.25) * 2.4,
      z + Math.cos(view.yaw) * 4.5
    );

    {
      const t = uniforms.uTime.value;
      const k = 0.001 + 0.0016 * clamp(distance / 40, 0, 1);
      state.camera.rotateX((noise2D(t * 1.7, 3.1) - 0.5) * k * 2);
      state.camera.rotateY((noise2D(t * 1.3, 8.4) - 0.5) * k * 2);
      state.camera.rotateZ(
        clamp(state.player.lateralAccel || 0, -9, 9) * -0.003 + (noise2D(t * 1.1, 5.9) - 0.5) * k * 1.6
      );
    }
  }

  view.snap = 0;
  const f = base + (state.cameraMode >= 2 ? 8 : 0) + clamp(distance / 42, 0, 1) * 13;
  state.camera.fov = lerp(state.camera.fov, f, 1 - Math.exp(-dt * 4));
  state.camera.updateProjectionMatrix();
}
