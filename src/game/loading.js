// Loads a stage and compiles its shaders before the first frame is shown.
import * as THREE from 'three';
import { translate } from '../core/i18n.js';
import { renderOptions } from '../core/render-options.js';
import { CARS } from '../physics/cars.js';
import { precompileShaders } from '../render/shader-warmup.js';
import { skyBackdrop } from '../render/sky-backdrop.js';
import { Track } from '../track/track.js';
import { loadCockpit } from '../vehicle/cockpit-assets.js';
import { constructionAssets, initConstruction, loadConstruction } from '../world/construction-assets.js';
import { coopAssets, initCoopBuilding, loadCoopBuilding } from '../world/coop-building.js';
import { World } from '../world/world.js';
import { createHelicopter, createPlayerCar, prepareCar, useLightModel } from './cars.js';
import { drawMapBackground } from './hud.js';
import { makeEnvironment, probeFull, setEnvironment } from './lighting.js';
import { currentStage } from './progress.js';
import { settings } from './settings.js';
import { state } from './state.js';
import { $, wait } from './utils.js';

export function setProgress(v) {
  $('loading-bar').style.width = v * 100 + '%';
}

export function loadStage(i) {
  const p = (state.pendingLoad = loadStageWithRetry(i).finally(() => {
    if (state.pendingLoad === p) {
      state.pendingLoad = null;
    }
  }));
  return p;
}

export async function waitForStage() {
  $('menu').hidden = true;
  $('loading').className = 'layer';

  while (state.pendingLoad) {
    await state.pendingLoad;
  }
}

async function loadStageWithRetry(i, attempt = 0) {
  try {
    return await buildStage(i);
  } catch (error) {
    console.error(error);
    if (attempt > 1) {
      $('loading').hidden = false;
      $('loading-text').textContent = translate('The stage failed to load. Close and reopen the game.');
      return true;
    }

    await wait(900);
    return loadStageWithRetry(i, attempt + 1);
  }
}

async function buildStage(i) {
  const id = ++state.buildId;
  settings.stage = i;
  const definition = currentStage(i);
  $('loading').hidden = false;
  $('loading-text').textContent = translate('Building') + ' ' + translate(definition.name) + '…';
  setProgress(0.02);
  await wait(30);

  if (state.world) {
    state.world.dispose();
    state.world = null;
  }

  renderOptions.fineDetail = state.quality.detailDistance > 40;
  renderOptions.farShadows = state.renderer.capabilities.isWebGL2 && state.quality.shadow > 0;
  renderOptions.smoothEdges = !!(state.post && state.quality.post);
  const has = t => (definition.buildings || []).some(q => q.t === t);

  if (has('coop') && !coopAssets) {
    await Promise.race([loadCoopBuilding(state.quality.shadow === 0).catch(() => 0), wait(20000)]);
    initCoopBuilding();
  }

  if (has('construction') && !constructionAssets) {
    await Promise.race([loadConstruction(state.quality.shadow === 0).catch(() => 0), wait(20000)]);
    initConstruction();
  }

  const t = new Track(definition);
  const w = new World(t, state.renderer, state.quality);
  state.track = t;
  state.environment = null;
  skyBackdrop.small = state.quality.shadow === 0;
  skyBackdrop.isWebGL2 = state.renderer.capabilities.isWebGL2;
  const lightsReady = skyBackdrop.load(settings.timeOfDay, settings.weather, t.def.id);
  setEnvironment(true);
  await w.build(v => {
    if (id === state.buildId) {
      setProgress(v);
    }
  });
  await prepareCar(CARS[settings.car].id, settings.paint);
  await Promise.race([lightsReady, wait(9000)]);

  if (id !== state.buildId) {
    w.dispose();
    return false;
  }

  state.holdFrames++;
  try {
    state.world = w;
    skyBackdrop.approach(
      settings.timeOfDay,
      settings.weather === 'dynamic' ? 'clear' : settings.weather,
      t.def.id,
      true
    );
    skyBackdrop.step(0);
    makeEnvironment();
    state.scene.add(w.group);

    if (state.screen !== 'race') {
      w.group.updateMatrixWorld(true);
    }

    state.playerTracks.clear();
    state.particles.clear();
    drawMapBackground();
    createPlayerCar();
    await Promise.race([createHelicopter(), wait(5000)]);

    if (id === state.buildId) {
      await waitForShaders();
    }
    if (id !== state.buildId) {
      return false;
    }

    probeFull();
    warmUp();
  } finally {
    state.holdFrames--;
  }

  $('loading').hidden = true;
  if (state.screen === 'menu') {
    setTimeout(() => {
      if (state.screen === 'menu' && id === state.buildId) {
        loadCockpit(CARS[settings.car].id, useLightModel());
      }
    }, 1500);
  }

  return true;
}

export function shaderKey() {
  return [
    state.track.def.id,
    state.track.def.source ? 1 : 0,
    state.environment.night > 0.5 ? 1 : 0,
    state.spot.visible ? 1 : 0,
    state.quality.post,
    state.quality.shadow,
    state.quality.detailDistance,
  ].join();
}

const warmUpCamera = new THREE.PerspectiveCamera(5, 1, 0.1, 0.2);

export function compileShaders() {
  const t = state.renderer.getRenderTarget();
  const u = state.post && state.quality.post ? state.post.sceneTarget : null;
  state.renderer.setRenderTarget(u);
  const P = precompileShaders(state.renderer, state.scene, state.camera);

  if (u) {
    state.post.warmUp(state.lensOverlay, state.playerModel && state.playerModel.cockpit, state.camera);
  }

  state.renderer.setRenderTarget(t);
  return P;
}

export async function waitForShaders() {
  state.shaderKeyReady = shaderKey();
  compileShaders();
  state.holdFrames++;
  const t0 = performance.now();

  try {
    for (;;) {
      const programs = state.renderer.info.programs;
      const n = programs.filter(p => p.isReady()).length;

      if (n >= programs.length || performance.now() - t0 > 20000) {
        break;
      }

      setProgress(0.88 + (0.12 * n) / programs.length);
      await wait(40);
    }
  } finally {
    state.holdFrames--;
  }
}

export function warmUp() {
  const P = compileShaders();
  const t = state.renderer.getRenderTarget();
  const u = state.post && state.quality.post ? state.post.sceneTarget : null;

  // Draw the shadows once with one representative of every kind of object; the camera faces the sky, so
  // almost nothing else is drawn.
  if (state.quality.shadow) {
    const S = [];
    const change = (o, k, v) => {
      S.push([o, k, o[k]]);
      o[k] = v;
    };

    for (const o of P) {
      for (let p = o; p && p !== state.scene; p = p.parent) {
        if (!p.visible) {
          change(p, 'visible', true);
        }
      }

      change(o, 'castShadow', true);
      change(o, 'frustumCulled', false);

      if (o.isInstancedMesh && o.count > 1) {
        change(o, 'count', 1);
      }
    }

    warmUpCamera.position.set(state.player.x, state.player.y + 900, state.player.z);
    warmUpCamera.lookAt(state.player.x, state.player.y + 2000, state.player.z);
    warmUpCamera.updateMatrixWorld();
    state.renderer.setRenderTarget(u);
    state.renderer.clear();
    state.renderer.render(state.scene, warmUpCamera);

    while (S.length) {
      const [o, k, v] = S.pop();
      o[k] = v;
    }
  }

  state.renderer.setRenderTarget(t);
}
