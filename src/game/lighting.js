// Applies time of day and weather to the scene, and keeps the reflections up to date.
import { clamp } from '../core/math.js';
import { applyEnvironment, getEnvironment, mixEnvironments } from '../render/environment.js';
import { ReflectionProbe } from '../render/reflection-probe.js';
import { skyBackdrop } from '../render/sky-backdrop.js';
import { uniforms } from '../render/uniforms.js';
import { scratch } from './camera.js';
import { hexToRgb } from './renderer.js';
import { settings } from './settings.js';
import { state } from './state.js';

export function makeEnvironment() {
  const f = uniforms.uFlash.value;
  uniforms.uFlash.value = 0;
  state.environmentTarget = state.pmrem.fromScene(state.environmentScene, 0.02, 0.1, 10);
  state.scene.environment = state.environmentTarget.texture;
  uniforms.uFlash.value = f;
}

function probeHidden() {
  return [
    state.playerModel && state.playerModel.group,
    state.rival && state.rivalModel.group,
    state.ghost && state.ghost.model.group,
    state.particles.mesh,
    state.rain.mesh,
    state.bolt,
  ].filter(Boolean);
}

function bakeProbe() {
  const f = uniforms.uFlash.value;
  uniforms.uFlash.value = 0;
  state.environmentTarget = state.pmrem.fromScene(state.probe.scene, 0, 0.1, 10);
  state.scene.environment = state.environmentTarget.texture;
  uniforms.uFlash.value = f;
}

export function probeFull() {
  if (!state.world || !state.post || !state.quality.post) {
    return;
  }

  state.probe =
    state.probe || new ReflectionProbe(state.renderer, state.quality.detailDistance > 40 ? 192 : 112);
  state.world.update(scratch.set(state.player.x, state.player.y, state.player.z), false);
  state.probe.faceIndex = 0;
  const h = probeHidden();

  for (let i = 0; i < 6; i++) {
    state.probe.face(state.scene, state.player.x, state.player.y + 1.15, state.player.z, h);
  }

  bakeProbe();
  state.probeS = state.player.s;
  state.probeActive = 0;
}

export function probeStep() {
  if (!state.probe || !state.quality.post) {
    return;
  }

  if (
    !state.probeActive &&
    Math.abs(state.player.s - state.probeS) > (state.quality.detailDistance > 40 ? 45 : 110)
  ) {
    state.probeActive = 1;
    state.probeS = state.player.s;
    state.probe.faceIndex = 0;
  }

  if (state.probeActive && (state.probeActive = -state.probeActive) > 0) {
    if (state.probe.face(state.scene, state.player.x, state.player.y + 1.15, state.player.z, probeHidden())) {
      state.probeActive = 0;
      bakeProbe();
    }
  }
}

export function setEnvironment(now, wx = settings.weather) {
  skyBackdrop
    .load(settings.timeOfDay, wx, state.track.def.id)
    .then(() =>
      skyBackdrop.approach(
        settings.timeOfDay,
        state.targetEnvironment.weatherName || (wx === 'dynamic' ? 'clear' : wx),
        state.track.def.id,
        state.screen !== 'race' && state.screen !== 'replay'
      )
    );
  state.targetEnvironment = getEnvironment(
    settings.timeOfDay,
    wx === 'dynamic' ? 'clear' : wx,
    state.track.def.col.hill
  );
  state.targetEnvironment.weatherName = wx === 'dynamic' ? 'clear' : '';
  skyBackdrop.approach(settings.timeOfDay, wx === 'dynamic' ? 'clear' : wx, state.track.def.id, now);
  uniforms.uBackdrop.value.z = state.track.def.id.startsWith('jungle')
    ? 1
    : state.track.def.id.startsWith('quarry')
      ? 0.8
      : 0.15;
  state.smokeEnvironment = getEnvironment(settings.timeOfDay, 'smoke', state.track.def.col.hill);
  state.environmentFade = 0;

  if (now || !state.environment) {
    state.environment = state.targetEnvironment;
    state.wetness = state.environment.wet;
    applyWeather();
    makeEnvironment();
  }

  state.spot.visible = !!(
    state.targetEnvironment.night ||
    /storm|fog|dynamic/.test(settings.weather) ||
    settings.timeOfDay === 'dusk'
  );
  if (state.scene.userData.searchlight) {
    state.scene.userData.searchlight.visible =
      state.targetEnvironment.night > 0.5 && state.quality.shadow > 0;
  }
}

// Average road colour (linear) for the bounced light.
const roadColors = {};

function averageRoadColor() {
  const col = state.track.def.col;
  return (
    roadColors[state.track.def.id] ||
    (roadColors[state.track.def.id] = [0, 1, 2].map(i => {
      const f = h => Math.pow(hexToRgb(h)[i], 2.2);
      return (f(col.road1) + f(col.road2)) / 2;
    }))
  );
}

export function applyWeather() {
  const e =
    state.fireAmount > 0.01
      ? mixEnvironments(
          { ...state.environment, weatherName: 0 },
          {
            ...state.smokeEnvironment,
            weatherName: 0,
            fog: 0.0088,
            wet: state.environment.wet,
            rain: state.environment.rain,
          },
          state.fireAmount * 0.85
        )
      : state.environment;
  applyEnvironment(e, state.lights);
  state.fogDensity = e.fog;

  {
    const t = averageRoadColor();
    const k =
      state.lights.sun.intensity * Math.max(uniforms.uSunDirection.value.y, 0) * (1 - 0.45 * state.wetness);
    const color = state.lights.sun.color;
    const l = state.environment.night ? 0.1 : 1;
    uniforms.uGroundBounce.value.set(color.r * t[0], color.g * t[1], color.b * t[2]).multiplyScalar(k * 1.7);
    uniforms.uGroundTint.value.set(...t).multiplyScalar(l * (0.55 + 0.22 * k));
  }

  if (state.fireAmount > 0.01) {
    state.lights.hemi.intensity *=
      1 +
      state.fireAmount * 0.06 * Math.sin(performance.now() * 0.011) * Math.sin(performance.now() * 0.0037);
  }

  uniforms.uWet.value = state.wetness;
  uniforms.uRainLevel.value = state.wetness * 0.24;
  state.track.wet = state.wetness;
  state.track.rainLevel = state.wetness * 0.24;
  const l = state.environment.night
    ? 0.26
    : settings.timeOfDay === 'dusk'
      ? 0.62
      : clamp(
          0.55 + state.environment.sunIntensity * 0.1 + state.environment.ambientIntensity * 0.07,
          0.5,
          1.02
        );
  state.particles.uniforms.uL.value.set(
    l * (state.environment.night ? 0.8 : 1),
    l * (state.environment.night ? 0.9 : 0.98),
    l * (state.environment.night ? 1.1 : 0.94)
  );
  state.lensOverlay.uniforms.uColor.value.set(...hexToRgb(state.track.def.col.mud).map(v => v * l * 1.05));
}
