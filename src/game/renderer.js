// Renderer, camera, lights and image size.
import * as THREE from 'three';
import { renderOptions } from '../core/render-options.js';
import { LensOverlay } from '../effects/lens-overlay.js';
import { Particles } from '../effects/particles.js';
import { Rain } from '../effects/rain.js';
import { TyreTracks } from '../effects/tyre-tracks.js';
import { PostProcessing } from '../render/post-processing.js';
import { createSky } from '../render/sky.js';
import { createSearchlight } from '../vehicle/helicopter-assets.js';
import { makeEnvironment, probeFull } from './lighting.js';
import { draw } from './loop.js';
import { QUALITY_PRESETS } from './quality.js';
import { settings } from './settings.js';
import { state } from './state.js';
import { $, touch } from './utils.js';

export const viewDirection = new THREE.Vector3();

export function initRenderer() {
  const big = Math.min(screen.width, screen.height) > 700;
  state.quality = {
    ...QUALITY_PRESETS[settings.quality === 'auto' ? (touch && !big ? 'medium' : 'high') : settings.quality],
  };
  state.pixelRatio = Math.min(devicePixelRatio || 1, state.quality.dpr);

  const attributes = {
    // Dust writes its density to the alpha channel, which would otherwise blend in the page background.
    alpha: false,
    // The post-processing already smooths the edges; doing it twice only wastes memory on phones.
    antialias: !(state.quality.post && window.WebGL2RenderingContext),
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
  };
  state.renderer = new THREE.WebGLRenderer({
    canvas: $('view'),
    context: $('view').getContext('webgl2', attributes) || $('view').getContext('webgl', attributes),
    ...attributes,
  });

  state.renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Checking shaders blocks the frame whenever a new material appears, so it is only enabled during
  // development.
  state.renderer.debug.checkShaderErrors = /^(localhost|127\.)/.test(location.hostname);
  state.renderer.autoClear = false;
  state.renderer.info.autoReset = false;
  state.renderer.shadowMap.enabled = state.quality.shadow > 0;
  state.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  state.scene = new THREE.Scene();
  state.scene.fog = new THREE.FogExp2(0xffffff, 0.002);
  state.camera = new THREE.PerspectiveCamera(60, 1, 0.12, 1800);
  state.sky = createSky();
  state.scene.add(state.sky);
  state.environmentScene = new THREE.Scene();
  state.environmentScene.add(createSky(true));
  // Stops three.js from compiling a new background shader each time.
  state.environmentScene.background = {};
  state.pmrem = new THREE.PMREMGenerator(state.renderer);

  {
    const original = state.pmrem._allocateTargets;
    const K = [];

    state.pmrem._allocateTargets = function () {
      if (K.length < 2) {
        K.push(original.call(this));
      } else {
        K.push(K.shift());
      }

      return K[K.length - 1];
    };
  }

  state.lights = {
    scene: state.scene,
    renderer: state.renderer,
    sun: new THREE.DirectionalLight(0xffffff, 3),
    hemi: new THREE.HemisphereLight(0xffffff, 0x888888, 2),
  };
  const shadow = state.lights.sun.shadow;
  state.lights.sun.castShadow = state.quality.shadow > 0;
  shadow.mapSize.set(state.quality.shadow || 512, state.quality.shadow || 512);
  const e = 34;
  Object.assign(shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: 1, far: 260 });
  shadow.bias = -0.0009;
  shadow.normalBias = 0.06;
  state.scene.add(state.lights.sun, state.lights.sun.target, state.lights.hemi);
  state.spot = new THREE.SpotLight(0xfff0d2, 0, 130, 0.78, 0.8, 1.0);
  state.spot.visible = false;
  state.scene.add(state.spot, state.spot.target);

  {
    const s = (state.scene.userData.searchlight = createSearchlight());
    state.scene.add(s, s.target);
  }

  state.particles = new Particles(state.scene, state.quality.parts);
  state.rain = new Rain(state.scene, state.quality.rain);
  state.playerTracks = new TyreTracks(state.scene);
  state.lensOverlay = new LensOverlay();

  if (state.renderer.capabilities.isWebGL2) {
    state.post = new PostProcessing(state.renderer, 4, state.quality.detailDistance > 40);
  }

  state.lensOverlay.mode(state.post && state.quality.post);
  state.bolt = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ color: 0xe8f0ff, fog: false, side: THREE.DoubleSide, toneMapped: false })
  );
  state.bolt.visible = false;
  state.bolt.frustumCulled = false;
  state.scene.add(state.bolt);
  resize();

  addEventListener('resize', () => {
    resize();
    if (state.screen === 'race' && state.race && state.race.paused && state.world && state.player) {
      draw();
    }
  });

  $('view').addEventListener('webglcontextrestored', () =>
    setTimeout(() => {
      if (!state.world || !state.player) {
        return;
      }

      state.environmentTarget = null;
      state.probe = null;
      state.probeActive = 0;

      if (state.post) {
        state.post = new PostProcessing(state.renderer, 4, state.quality.detailDistance > 40);
      }

      resize();
      if (state.world.farShadows) {
        state.world.farShadows.center = null;
      }

      makeEnvironment();
      probeFull();

      if (state.screen === 'race' && state.race && state.race.paused) {
        draw();
      }
    }, 80)
  );
}

export function resize() {
  state.width = innerWidth || 390;
  state.height = innerHeight || 720;
  renderOptions.viewport = { w: state.width * state.pixelRatio, h: state.height * state.pixelRatio };

  // Cached: reading the window size every frame forces the browser to lay out the page again.
  state.renderer.setPixelRatio(state.pixelRatio);
  state.renderer.setSize(state.width, state.height, false);
  state.camera.aspect = state.width / state.height;

  if (state.post) {
    state.post.size(
      Math.max(16, (state.width * state.pixelRatio) | 0),
      Math.max(16, (state.height * state.pixelRatio) | 0)
    );
  }

  updateView();
}

export function updateView() {
  const p = state.width < state.height;
  state.camera.clearViewOffset();

  if (state.screen === 'menu') {
    if (p) {
      state.camera.setViewOffset(
        state.width,
        state.height,
        0,
        state.height * 0.22,
        state.width,
        state.height
      );
    } else {
      state.camera.setViewOffset(
        state.width,
        state.height,
        Math.min(400, state.width * 0.5) / 2,
        0,
        state.width,
        state.height
      );
    }
  }

  state.camera.updateProjectionMatrix();
}

export function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
