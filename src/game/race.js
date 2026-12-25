// Start and end of a race.
import * as THREE from 'three';
import { translate } from '../core/i18n.js';
import { clamp, lerp } from '../core/math.js';
import { TyreTracks } from '../effects/tyre-tracks.js';
import { BotDriver } from '../physics/bot-driver.js';
import { BrakeCue } from '../physics/brake-cue.js';
import { CarPhysics } from '../physics/car-physics.js';
import { CARS } from '../physics/cars.js';
import { patchMaterial } from '../render/materials.js';
import { Recorder } from '../replay/recorder.js';
import { isCarReady } from '../vehicle/car-assets.js';
import { buildCar } from '../vehicle/car-model.js';
import { getPaintSchemes } from '../vehicle/paint-schemes.js';
import { showCue } from './brake-hint.js';
import { loadCockpitView, resetCamera } from './camera.js';
import { createPlayerCar, dropRival, prepareCar, useLightModel } from './cars.js';
import { updatePadLayout } from './controls.js';
import { probeFull, setEnvironment } from './lighting.js';
import { setProgress, shaderKey, waitForShaders, waitForStage, warmUp } from './loading.js';
import { medalOf, parTimes, starsNeeded, suggestTyre } from './progress.js';
import { updateView } from './renderer.js';
import { DAMAGE_EFFECT, DIFFICULTY, TYRES } from './rules.js';
import { saveGhosts, saveSettings, settings } from './settings.js';
import { startAudio } from './sound.js';
import { state } from './state.js';
import { $, wait } from './utils.js';
import { keepScreenOn } from './wake-lock.js';

let rivalCar = 0;
let rivalPaint = 0;

export function applyTyres(car, name) {
  const [, grip, mudGrip] = TYRES[name] || TYRES.mixed;
  car.tyres = { grip, mudGrip, name };
}

/** Another car than the player's, painted in another colour. */
function chooseRival() {
  const others = CARS.length - 1;
  rivalCar = (settings.car + 1 + Math.floor(Math.random() * others)) % CARS.length;

  const ownPaints = getPaintSchemes(CARS[settings.car].id);
  const paints = getPaintSchemes(CARS[rivalCar].id);
  const ownColor = ownPaints[settings.paint % ownPaints.length].mainColor;
  rivalPaint = Math.floor(Math.random() * paints.length);
  if (paints[rivalPaint].mainColor === ownColor) {
    rivalPaint = (rivalPaint + 1) % paints.length;
  }
}

/** Loads the models of the race that are not there yet. */
async function loadCars() {
  const cars = [[CARS[settings.car].id, settings.paint, false]];
  if (settings.mode === 'duel') {
    cars.push([CARS[rivalCar].id, rivalPaint, true]);
  }

  const missing = cars.filter(([id, paint, isRival]) => !isCarReady(id, paint, useLightModel(isRival)));
  if (missing.length) {
    $('menu').hidden = true;
    $('loading').className = 'layer';
    $('loading').hidden = false;
    $('loading-text').textContent = translate('Preparing the car…');
    setProgress(0.5);
    await Promise.all(missing.map(([id, paint, isRival]) => prepareCar(id, paint, isRival)));
    $('loading').hidden = true;
  }
}

function placePlayer() {
  const { championship, player, playerModel, track } = state;
  const carried = championship?.carriedDamage;
  player.damage = 0;
  playerModel.repair();
  applyTyres(player, championship ? championship.tyres : settings.tyres);

  if (carried) {
    player.damage = carried.damage;
    player.damageRecord.copies(carried.damageRecord);
    playerModel.damageVisuals?.restore(carried.damageRecord, carried.impactLog);
  }

  player.reset(track.startS, settings.mode === 'duel' ? 1.9 : 0);
  player.dirt = 0.09;
  player.locked = true;
}

function placeRival() {
  const spec = CARS[rivalCar];
  const rival = new CarPhysics(spec, state.track);
  rival.damageEffect = DAMAGE_EFFECT[settings.damage] ?? 0.5;
  rival.reset(state.track.startS, -1.9);
  rival.locked = true;
  rival.dirt = 0;
  applyTyres(rival, suggestTyre(state.track.def, settings.weather));

  state.rival = rival;
  state.rivalModel = buildCar(spec.id, rivalPaint, '27', useLightModel(1));
  state.scene.add(state.rivalModel.group);
  state.bot = new BotDriver(rival, DIFFICULTY[settings.level][1], 2.2);
  state.rivalTracks = state.rivalTracks || new TyreTracks(state.scene, 160);
  if (state.audio) {
    startAudio();
  }
}

/** Translucent car that repeats the player's record run. */
function placeGhost({ car, samples }) {
  const paint = car === settings.car ? settings.paint : 0;
  const model = buildCar(CARS[car].id, paint, '88', true);
  const material = patchMaterial(
    new THREE.MeshBasicMaterial({ color: '#9fd4e8', transparent: true, opacity: 0.26, depthWrite: false }),
    null,
    'ghost'
  );

  model.group.traverse(object => {
    if (object.isMesh && object !== model.blob) {
      object.material = material;
      object.castShadow = false;
    }
  });
  model.blob.visible = false;
  state.scene.add(model.group);
  state.ghost = { model, samples };
}

function startRecording() {
  const { championship, player, rival, track } = state;
  const carried = championship?.carriedDamage;
  const recording = {
    def: track.def,
    me: new Recorder(player.spec),
    rival: rival && new Recorder(rival.spec),
    // The replay starts with the damage from the earlier stages.
    initial: carried ? JSON.parse(JSON.stringify(carried)) : null,
  };

  state.recording = recording;
  player.impactLog = recording.me.impactLog;
  if (rival) {
    rival.impactLog = recording.rival.impactLog;
  }
}

/** Medal times depend on how wet the road is; split times are compared with the player's record. */
function setTargetTimes() {
  const { id } = state.track.def;
  const [dry, wet] = parTimes(id);
  const parTime = lerp(dry, wet, clamp(state.environment.wet, 0, 1));
  const splits = settings.best[id]?.splits;
  state.race.parTime = parTime;
  state.race.medalTimes = [parTime * 1.07, parTime * 1.17, parTime * 1.34];
  state.race.referenceSplits = splits?.length === 3 ? splits : null;
}

let raceId = 0;

export async function startRace() {
  const id = ++raceId;
  if (state.pendingLoad) {
    await waitForStage();
    if (id !== raceId || !state.world) {
      return;
    }
  }

  if (settings.mode === 'duel') {
    chooseRival();
  }

  await loadCars();
  if (id !== raceId) {
    return;
  }

  keepScreenOn(true);
  dropRival();
  state.screen = 'race';
  state.replay = null;
  $('menu').hidden =
    $('results-dialog').hidden =
    $('pause-dialog').hidden =
    $('replay').hidden =
    $('service-dialog').hidden =
      true;
  $('hud').hidden = false;
  $('loading').className = 'layer compact';
  setEnvironment(true);
  state.particles.clear();
  state.playerTracks.clear();
  state.lensOverlay.clear();
  createPlayerCar();
  placePlayer();

  state.race = {
    time: 0,
    clock: 0,
    phase: 'countdown',
    countdown: 3.9,
    splits: [],
    noteIndex: 0,
    called: {},
    ghostSamples: [],
    ghostTimer: 0,
    wrongWayTime: 0,
    cheeredAt: {},
    topSpeed: 0,
    longestJump: 0,
    stuckTime: 0,
    cue: new BrakeCue(state.track),
    shownCue: null,
    sinceBraking: 9,
  };

  showCue(null);
  if (settings.mode === 'duel') {
    placeRival();
  }

  const ghost = settings.ghosts[state.track.def.id];
  if (settings.mode === 'time' && ghost && settings.best[state.track.def.id]) {
    placeGhost(ghost);
  }

  startRecording();
  setTargetTimes();
  state.helicopter?.jump(state.player);
  updateView();
  resetCamera();
  $('timer-note').textContent = '';
  $('message').innerHTML = '';
  updatePadLayout();

  // The cockpit is built before the start lights: when the interior camera is selected, or at the start of
  // the countdown so it does not stutter once the car is moving.
  if (state.playerModel.ensureCockpit && !state.playerModel.cockpit) {
    state.playerModel.ensureCockpit();
  }

  const prepareCockpit =
    settings.camera === 3 && state.playerModel.ensureCockpit && !state.playerModel.cockpit;
  if (shaderKey() !== state.shaderKeyReady || prepareCockpit) {
    state.holdFrames++;
    $('loading').className = 'layer';
    $('loading').hidden = false;
    $('loading-text').textContent = translate('Preparing the graphics…');
    setProgress(0.5);

    try {
      await wait(30);
      if (prepareCockpit) {
        await Promise.race([loadCockpitView(), wait(9000)]);
      }

      if (id === raceId) {
        await waitForShaders();
      }
    } finally {
      state.holdFrames--;
      $('loading').hidden = true;
    }

    if (id !== raceId || state.screen !== 'race') {
      return;
    }
  }

  probeFull();
  warmUp();

  if (!state.playerModel.cockpit) {
    setTimeout(() => {
      if (state.screen === 'race' && id === raceId) {
        loadCockpitView();
      }
    }, 250);
  }
}

const NO_MEDAL = 9;

/** Stores the time if it is a record, and the best medal so far. */
function updateRecords() {
  const { championship, race, track } = state;
  const { id } = track.def;
  const { time } = race;
  const previous = settings.best[id];
  const previousMedal = previous ? medalOf(id, previous) : -1;

  race.medalIndex = race.medalTimes.findIndex(limit => time <= limit);
  race.isRecord = !championship && (!previous || time < previous.time);
  if (race.isRecord) {
    settings.best[id] = { time, splits: race.splits, car: settings.car };
    settings.ghosts[id] = { car: settings.car, samples: race.ghostSamples };
    saveGhosts();
  }

  if (settings.best[id]) {
    const medals = [race.medalIndex, previousMedal].map(medal => (medal < 0 ? NO_MEDAL : medal));
    settings.best[id].medal = Math.min(...medals);
  }

  saveSettings();
}

/** Adds the times of this stage and remembers the damage for the service park. */
function updateChampionship() {
  const { championship, player, race } = state;
  const [, skill] = DIFFICULTY[settings.level];
  championship.times.push(race.time);
  championship.rivalTimes.forEach((times, i) => {
    times.push((race.parTime / skill) * (1 + i * 0.035 + Math.random() * 0.06));
  });

  championship.carriedDamage = {
    damageRecord: player.damageRecord.clone(),
    impactLog: [...(championship.carriedDamage?.impactLog || []), ...(player.impactLog || [])],
    damage: player.damage,
  };
}

/** Crossed the finish line. */
export function endRace() {
  const { audio, player, race, rival, track } = state;
  race.phase = 'finished';
  race.finishedFor = 0;
  state.cooldownBot = new BotDriver(player, 0.32);

  if (audio) {
    audio.tone(880, 0.5, 0.16);
    audio.cheer(1);
  }

  const locked = CARS.filter((_, i) => starsNeeded(i));
  updateRecords();
  race.newlyUnlocked = locked.filter(car => !starsNeeded(CARS.indexOf(car))).map(car => car.name);
  race.won = !!rival && rival.s < track.finishS;

  if (state.championship) {
    updateChampionship();
  }
}
