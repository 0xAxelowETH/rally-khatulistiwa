// Game loop: one simulation step, then one drawn frame.
import { clamp } from '../core/math.js';
import { vec3 } from '../core/vec3.js';
import { getFilmLook } from '../render/environment.js';
import { uniforms } from '../render/uniforms.js';
import { adaptQuality } from './adaptive-quality.js';
import { isCockpitView, scratch, updateCamera } from './camera.js';
import { applyDamage, carEffects } from './effects.js';
import { updateGhost } from './ghost.js';
import { updateHud } from './hud.js';
import { probeStep } from './lighting.js';
import { isDriving } from './progress.js';
import { viewDirection } from './renderer.js';
import { stepReplay, updateReplayUi } from './replay-view.js';
import { settings } from './settings.js';
import { PHYSICS_STEP, simulate, unsimulatedTime } from './simulation.js';
import { updateSound } from './soundscape.js';
import { state } from './state.js';
import { $, formatTime } from './utils.js';
import { lampsNeeded, updateWeather } from './weather.js';

const NEUTRAL_LAMPS = { x: 1, y: 1 };
let lastFrame = 0;
let frameTime = 0.0167;
let canvasFilter = '';

const inPhotoMode = () => !!state.photo?.on;

/** 0 in photo mode, slower or paused in the replay. */
function gameTime(dt) {
  if (inPhotoMode()) {
    return 0;
  }
  if (state.screen !== 'replay') {
    return dt;
  }

  return state.replay.playing ? dt * state.replay.speed : 0;
}

/** Falls back while the chosen camera is still loading: helicopter to chase, cockpit to bonnet. */
function chooseCamera() {
  if (state.screen !== 'race') {
    return 0;
  }
  if (settings.camera === 4 && !state.helicopter) {
    return 0;
  }

  return settings.camera === 3 && !state.playerModel?.cockpit ? 2 : settings.camera;
}

/** Moves the cars and returns the position at which the player's car is drawn. */
function moveCars(dt) {
  const { player, screen } = state;

  if (screen === 'race') {
    if (!inPhotoMode()) {
      simulate(dt);
    }

    const ahead = unsimulatedTime();
    return {
      x: player.x + player.vx * ahead,
      y: player.y + player.vy * ahead,
      z: player.z + player.vz * ahead,
    };
  }

  if (screen !== 'replay') {
    // In the menu the car stands on its springs.
    player.step(PHYSICS_STEP);
    if (!state.race) {
      player.input.throttle = 0;
    }
  }

  return { x: player.x, y: player.y, z: player.z };
}

function syncCars(dt, at) {
  const { player, playerModel, rival, rivalModel } = state;
  player.axes();
  applyDamage(player, playerModel, dt);
  if (rival) {
    applyDamage(rival, rivalModel, dt);
  }

  playerModel.sync(player, at.x, at.y, at.z);
  playerModel.lampPod.visible = lampsNeeded() && !isCockpitView();

  if (rival) {
    const ahead = state.screen === 'race' ? unsimulatedTime() : 0;
    rival.axes();
    rivalModel.sync(
      rival,
      rival.x + rival.vx * ahead,
      rival.y + rival.vy * ahead,
      rival.z + rival.vz * ahead
    );
    rivalModel.lampPod.visible = lampsNeeded();
    if (dt) {
      carEffects(rival, rivalModel, dt, state.rivalTracks, false);
    }
  }

  if (state.screen === 'race') {
    updateGhost();
  }
  if (dt) {
    carEffects(player, playerModel, dt, state.playerTracks, true);
  }
}

function updateHelicopter(dt) {
  const { environment, helicopter, screen } = state;

  if (helicopter?.update) {
    helicopter.update(dt, state.player, {
      rain: environment.rain,
      night: environment.night,
      menu: screen === 'menu',
      camera: state.cameraMode === 4 || (screen === 'replay' && state.replay.shot === 'helicopter'),
    });
  }
}

function updateWipers(dt) {
  const { audio, environment, playerModel, rivalModel } = state;
  const wipers = playerModel.wipers;

  if (wipers) {
    wipers.updateWipers(dt, isDriving() ? environment.rain : 0);
    if (wipers.clicks) {
      wipers.clicks = 0;
      if (audio?.wiper && state.audioReady && state.cameraMode !== 4) {
        audio.wiper(clamp(0.55 + environment.rain * 0.45, 0, 1));
      }
    }
  }

  rivalModel?.wipers?.updateWipers(dt, environment.rain);
}

/** Time and split shown on the display in the car. */
function dashboardTimes() {
  const { race, replay, screen } = state;
  const time = screen === 'replay' ? clamp(replay.time, 0, race.time) : race.time;
  const passed = race.splits.filter(split => split <= time);
  const last = passed[passed.length - 1];
  let delta = '';

  if (passed.length && race.referenceSplits && time - last < 6) {
    const difference = last - race.referenceSplits[passed.length - 1];
    delta = (difference < 0 ? '-' : '+') + Math.abs(difference).toFixed(1);
  }

  return { time: formatTime(time), delta };
}

function updateCockpit(dt) {
  const { camera, environment, particles, player, playerModel, race, track } = state;
  const inside = isCockpitView();
  playerModel.interior?.(inside);
  updateWipers(dt);

  if (inside) {
    const towardsSun = camera.getWorldDirection(scratch).dot(uniforms.uSunDirection.value);
    const glare = Math.max(0, towardsSun) ** 6 * clamp(environment.sunIntensity / 3, 0, 1);

    playerModel.cockpit.update(dt, player, {
      portrait: camera.aspect < 1,
      rain: environment.rain,
      night: environment.night,
      mud: track.def.col.mud,
      light: particles.uniforms.uL.value,
      glare: environment.night ? 0 : glare,
      neutral: race.phase === 'countdown',
      ...dashboardTimes(),
      distance: (Math.max(0, track.finishS - player.s) / 1000).toFixed(2),
      total: ((track.finishS - track.startS) / 1000).toFixed(2) + ' KM',
    });
    playerModel.cockpit.glassUniforms.uHit.value = playerModel.uniforms.uHit.value;
  }

  // No raindrops inside the car.
  state.rain.uniforms.uNearCut.value = inside ? 1.5 : 0.5;
}

function updateParticles(dt) {
  const { environment, helicopter, lensOverlay, particles, player, rain } = state;

  // Spray between the camera and the car is thinned so the car stays visible.
  particles.uniforms.uClearZone.value.set(
    player.x,
    player.y + 0.75,
    player.z,
    state.cameraMode < 2 && state.screen !== 'menu' ? 1 : 0
  );

  // The searchlight of the helicopter lights up dust and rain.
  const beam = particles.uniforms.uBeamOrigin.value;
  if (helicopter?.lampPosition && helicopter.cone.visible) {
    const { uAxis, uCone } = helicopter.beamUniforms;
    const { x, y, z } = helicopter.lampPosition;
    beam.set(x, y, z, 0.85);
    particles.uniforms.uBeamDirection.value.set(uAxis.value.x, uAxis.value.y, uAxis.value.z, uCone.value.x);
  } else {
    beam.w = 0;
  }

  particles.update(dt, state.camera, state.height * state.pixelRatio, state.fogDensity, environment.wind);
  rain.update(dt, scratch.set(player.vx, player.vy, player.vz));
  lensOverlay.update(dt, state.width / state.height);
}

/** The sharp shadow map follows the car, in whole texels so the edges do not shimmer. */
function moveSun({ x, y, z }) {
  const { player, quality, screen } = state;
  const { sun } = state.lights;
  const direction = uniforms.uSunDirection.value;
  const texel = (34 * 2) / (quality.shadow || 1024);
  const ahead = screen === 'race' && !inPhotoMode() ? 14 : screen === 'replay' ? 6 : 0;
  const centerX = Math.round((x + Math.sin(player.yaw) * ahead) / texel) * texel;
  const centerZ = Math.round((z + Math.cos(player.yaw) * ahead) / texel) * texel;
  sun.target.position.set(centerX, y, centerZ);
  sun.position.set(centerX + direction.x * 130, y + direction.y * 130, centerZ + direction.z * 130);
}

/** One spotlight stands for all lamps: a broken headlight makes it weaker and moves it to one side. */
function moveHeadlights({ x, y, z }) {
  const { environment, playerModel, spot } = state;
  uniforms.uHeadlights.value = 0;
  if (!spot.visible) {
    return;
  }

  const brightness = environment.night > 0.5 ? 1 : lampsNeeded() ? 0.28 : 0;
  const lamps = playerModel.uniforms?.uLampHealth?.value || NEUTRAL_LAMPS;
  const working = lamps.x + lamps.y;
  const side = lamps.x - lamps.y;
  uniforms.uHeadlights.value = brightness ? 1 : 0;
  spot.intensity = 900 * brightness * (working > 1 ? 1 : working > 0 ? 0.62 : 0.34);

  const { quaternion } = playerModel.chassis;
  const from = vec3(side * 0.45, 0.95, 1.9).applyQuaternion(quaternion);
  const to = vec3(side * 1.2, -2.2, 22).applyQuaternion(quaternion);
  spot.position.set(x + from.x, y + from.y, z + from.z);
  spot.target.position.set(x + to.x, y + to.y, z + to.z);
}

function updateWorld(dt) {
  const { camera, environment, quality, world } = state;
  if (!world) {
    return;
  }

  world.construction?.motion(dt, camera.position, state.particles, state.wetness);
  world.update(camera.position, quality.shadow > 0, camera.getWorldDirection(viewDirection));

  if (world.farShadows && quality.shadow) {
    // Under broken clouds the sunlight on the ground varies; not at night or in the rain.
    uniforms.uFarShadow.value.w =
      environment.night || environment.rain
        ? 0
        : clamp((environment.cloud - 0.3) * 1.1, 0, 0.42) * clamp(environment.sunIntensity / 3, 0, 1);
    world.farShadows.update(camera.position, viewDirection);
  } else {
    uniforms.uFarShadow.value.set(0, 0, 0, 0);
  }
}

function updateRaceDisplay(dt) {
  if (state.screen !== 'race' || inPhotoMode()) {
    return;
  }

  updateHud(dt);
  if (state.messageTimer > 0 && (state.messageTimer -= dt) <= 0) {
    $('message').innerHTML = '';
  }
}

/** Advances the game by `dt` seconds. Returns false when nothing changed (paused). */
export function tick(realTime) {
  if (state.screen === 'race' && state.race.paused && !inPhotoMode()) {
    return false;
  }

  const dt = gameTime(realTime);
  frameTime = realTime;
  uniforms.uTime.value += dt;

  if (state.screen === 'replay') {
    stepReplay(dt);
    updateReplayUi(realTime);
  } else {
    state.cameraMode = chooseCamera();
  }

  const at = moveCars(dt);
  updateWeather(dt);
  syncCars(dt, at);
  updateHelicopter(dt);
  updateCamera(state.screen === 'replay' ? dt : realTime, at.x, at.y, at.z);
  updateCockpit(dt);
  updateParticles(dt);
  moveSun(at);
  moveHeadlights(at);
  updateWorld(dt);
  updateRaceDisplay(dt);

  if (dt && state.audio && state.audioReady) {
    updateSound(dt);
  }

  // Gear changes and landings are reported once.
  state.player.shifted = 0;
  state.player.land = 0;
  return true;
}

/** Distance from the camera to the player's car, for the focus of the lens. */
function distanceToCar() {
  const { camera, player } = state;
  return camera.position.distanceTo(scratch.set(player.x, player.y + 0.6, player.z));
}

/** Settings of the film look for the current frame. */
function describeFrame(inCockpit) {
  const { environment, photo, playerModel, race, replay, screen } = state;
  const night = environment.night;
  const isMoving = screen === 'race' ? !race.paused : screen === 'replay' && replay.playing;
  const sunBrightness = Math.max(...environment.sun);
  const lowSun = 1 - clamp((environment.dir[1] - 0.1) / 0.7, 0, 1);
  const inReplay = screen === 'replay' && !inPhotoMode();

  const lightRays =
    clamp(environment.fog * 60, 0.26, 0.62) * clamp(sunBrightness * 1.5, 0, 1) * (0.8 + 0.9 * lowSun);
  const showBars = inReplay && replay.idleTime > 3.6 && state.width > state.height;
  const softBackdrop = inReplay && /roadside|front|wheel/.test(replay.shot);

  return {
    glass: inCockpit ? playerModel.cockpit : null,
    blur: isMoving && !inPhotoMode() ? (inCockpit ? 0.75 : 1) : 0,
    dt: frameTime,
    car: playerModel.chassis.matrixWorld,
    ssr: 0.94,
    mud: state.lensOverlay.uniforms.uColor.value,
    cinematic: state.quality.cinematic,
    contactShadow: night ? 0 : clamp(environment.sunIntensity / 3.4, 0, 1),
    rays: night ? 0 : lightRays,
    streaks: night ? 0.55 : 0.06 + 0.3 * lowSun * clamp(sunBrightness * 1.4, 0, 1),
    film: getFilmLook(settings.timeOfDay, environment),
    // Black bars, as in the cinema, once the replay controls are hidden.
    tape: showBars ? 0.055 * clamp((replay.idleTime - 3.6) * 2, 0, 1) : 0,
    backdrop: softBackdrop
      ? { f: Math.max(1.5, distanceToCar() - 0.8), k: replay.shot === 'roadside' ? 0.85 : 0.5 }
      : null,
    dof:
      inPhotoMode() && photo.blur > 0.02 ? { k: photo.blur, f: Math.max(1.2, distanceToCar() - 0.9) } : null,
  };
}

export function draw() {
  const { camera, lensOverlay, post, quality, renderer, scene, screen } = state;
  const inCockpit = isCockpitView();
  const showDrops =
    screen === 'race' && lensOverlay.enabled && !inCockpit && !inPhotoMode() && state.cameraMode !== 4;
  const lens = showDrops ? lensOverlay : null;
  renderer.info.reset();

  if (isDriving() && !inPhotoMode() && !(screen === 'replay' && !state.replay.playing)) {
    probeStep();
  }

  // Without the film look (low quality) the browser adds the brightness.
  const filter = post && quality.post ? '' : 'saturate(1.22) brightness(1.07)';
  if (filter !== canvasFilter) {
    canvasFilter = filter;
    renderer.domElement.style.filter = filter;
  }

  if (post && quality.post) {
    post.render(scene, camera, lens, describeFrame(inCockpit));
    return;
  }

  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(scene, camera);
  if (lens) {
    renderer.clearDepth();
    renderer.render(lens.scene, lens.camera);
  }
}

export function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = (now - lastFrame) / 1000;
  lastFrame = now;

  if (!state.player || !state.world || state.holdFrames || state.stopped) {
    return;
  }

  if (tick(clamp(elapsed, 0.001, 0.055))) {
    draw();
    adaptQuality(Math.min(elapsed, 0.1));
  }
}
