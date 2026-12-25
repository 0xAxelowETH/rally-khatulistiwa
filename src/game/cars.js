// Creates and replaces the cars in the scene.
import { CarPhysics } from '../physics/car-physics.js';
import { CARS } from '../physics/cars.js';
import { isCarReady, loadCar } from '../vehicle/car-assets.js';
import { buildCar } from '../vehicle/car-model.js';
import { Helicopter } from '../vehicle/helicopter.js';
import { loadHelicopter } from '../vehicle/helicopter-assets.js';
import { probeFull } from './lighting.js';
import { compileShaders } from './loading.js';
import { DAMAGE_EFFECT } from './rules.js';
import { settings } from './settings.js';
import { startAudio } from './sound.js';
import { state } from './state.js';
import { wait } from './utils.js';

export async function createHelicopter() {
  if (state.helicopter) {
    state.helicopter.dispose();
    state.helicopter = null;
  }

  if (!(await loadHelicopter(state.quality.shadow === 0).catch(() => false))) {
    return;
  }
  if (state.helicopter) {
    state.helicopter.dispose();
  }

  state.helicopter = new Helicopter(state.scene, state.track, state.quality);
  state.helicopter.jump(state.player);

  if (!state.holdFrames) {
    compileShaders();
  }
}

/** Light version for low quality and for the opponent's car on phones. */
export function useLightModel(opponent) {
  return opponent ? state.quality.detailDistance <= 40 : state.quality.shadow === 0;
}

export function prepareCar(id, paint, opponent, duration = 25000) {
  return Promise.race([
    loadCar(id, paint, useLightModel(opponent)).catch(() => false),
    wait(duration).then(() => false),
  ]);
}

async function upgradePlayerCar() {
  const car = settings.car;
  const paint = settings.paint;

  if (
    (await prepareCar(CARS[car].id, paint)) &&
    state.playerModel &&
    !(state.playerModel.isModelled && state.playerModel.code === car + '/' + paint) &&
    settings.car === car &&
    settings.paint === paint &&
    (state.screen === 'menu' || state.screen === 'load')
  ) {
    createPlayerCar();
    probeFull();
  }
}

export function createPlayerCar() {
  if (state.playerModel) {
    state.playerModel.dispose();
  }

  const sp = CARS[settings.car];
  state.playerModel = buildCar(sp.id, settings.paint, '88', useLightModel());
  state.playerModel.code = settings.car + '/' + settings.paint;

  if (!isCarReady(sp.id, settings.paint, useLightModel())) {
    upgradePlayerCar();
  }

  state.scene.add(state.playerModel.group);
  state.playerModel.group.traverse(o => {
    if (o.isMesh && o.castShadow) {
      o.receiveShadow = false;
    }
  });
  state.player = new CarPhysics(sp, state.track);
  state.player.damageEffect = DAMAGE_EFFECT[settings.damage] ?? 0.5;
  state.player.locked = true;
  state.player.dirt = state.screen === 'race' ? 0 : 0.05;
  state.player.reset(state.track.startS - 1, 0);

  for (let i = 0; i < 90; i++) {
    state.player.step(1 / 120);
  }

  if (state.audio && state.audioReady) {
    startAudio();
  }
}

export function dropRival() {
  if (state.rivalModel) {
    state.rivalModel.dispose();
    state.rivalModel = null;
  }

  state.rival = state.bot = null;
  if (state.ghost) {
    state.ghost.model.dispose();
    state.ghost = null;
  }

  if (state.rivalTracks) {
    state.rivalTracks.clear();
  }
}
