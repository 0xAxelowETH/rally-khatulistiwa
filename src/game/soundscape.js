// Describes to the audio engine what can be heard from the current camera.
import { clamp } from '../core/math.js';
import { isCockpitView, scratch } from './camera.js';
import { isDriving } from './progress.js';
import { settings } from './settings.js';
import { state } from './state.js';
import { crowdLevel } from './weather.js';

const OUT_OF_EARSHOT = 99;

/** Stereo position (-1 left, 1 right) of a point on the ground, heard from the camera. */
function panOf(x, z, distance) {
  const { matrixWorld, position } = state.camera;
  const [rightX, , rightZ] = matrixWorld.elements;
  return ((x - position.x) * rightX + (z - position.z) * rightZ) / Math.max(distance, 3);
}

function rivalSound() {
  const { camera, rival } = state;
  if (!rival) {
    return { rivalDist: OUT_OF_EARSHOT, rivalPan: 0 };
  }

  const distance = Math.hypot(rival.x - camera.position.x, rival.z - camera.position.z);
  return { rivalDist: distance, rivalPan: panOf(rival.x, rival.z, distance) };
}

/** 0 to 1: how close the nearest river is. */
function riverLevel() {
  const { player, track } = state;
  return track.rivers.reduce(
    (level, river) =>
      Math.max(level, clamp(1 - Math.hypot(player.x - river.x, player.z - river.z) / 75, 0, 1)),
    0
  );
}

/** Cameras beside the road or in the air hear the player's car from outside. */
function outsideCamera() {
  const { player, replay, screen } = state;
  const isOutside =
    state.cameraMode === 4 || (screen === 'replay' && replay.shot !== 'chase' && replay.shot !== 'cockpit');

  if (!isOutside) {
    return { distance: 0, direction: 0 };
  }

  const distance = state.camera.position.distanceTo(scratch.set(player.x, player.y, player.z));
  return { distance, direction: panOf(player.x, player.z, distance) };
}

function helicopterSound() {
  const { helicopter } = state;
  if (!helicopter || state.screen === 'menu') {
    return null;
  }

  return { d: helicopter.distance ?? 60, pan: helicopter.pan || 0, v: helicopter.speed || 0 };
}

function machinerySound() {
  const { construction } = state.world;
  return state.screen !== 'menu' && construction?.nearestSound
    ? construction.nearestSound(state.camera)
    : null;
}

/** 1 while a loose bumper drags over the ground. */
function draggingPanel() {
  const panels = state.playerModel.damageVisuals?.panelState;
  const drags = name => panels[name].s === 1 && panels[name].dragging;
  return panels && (drags('frontBumper') || drags('rearBumper')) ? 1 : 0;
}

/** In slow motion the engine sounds deeper. */
function carForSound() {
  const { player, replay, screen } = state;
  return screen === 'replay' && replay.speed < 1
    ? Object.create(player, { rpm: { value: player.rpm * (0.42 + 0.58 * replay.speed) } })
    : player;
}

function cameraPosition() {
  if (isCockpitView()) {
    return 3;
  }

  return isDriving() && state.cameraMode < 3 ? state.cameraMode : 0;
}

export function updateSound(dt) {
  const { environment, player, screen, track } = state;

  state.audio.update(dt, {
    car: carForSound(),
    rival: state.rival,
    ...rivalSound(),
    wet: state.wetness,
    rain: environment.rain,
    wind: environment.wind,
    night: environment.night,
    dusk: settings.timeOfDay === 'dusk' ? 1 : 0,
    sea: track.def.sea ? clamp(1.15 - (player.x - track.box[0] + 26) / 150, 0.15, 1) : 0,
    river: riverLevel(),
    vegetation: track.def.vegetation,
    fire: state.fireAmount,
    saw: state.sawAmount,
    cam: cameraPosition(),
    crowd: isDriving() ? crowdLevel() : 0,
    ...outsideCamera(),
    speed: screen === 'replay' ? state.replay.speed : 1,
    helicopter: helicopterSound(),
    machinery: machinerySound(),
    drag: draggingPanel(),
    quiet: screen === 'menu' ? 0.45 : 1,
  });
}
