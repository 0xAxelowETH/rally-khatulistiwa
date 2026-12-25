// Lowers the resolution and then the effects until the device keeps up; raises the resolution again later.
import { isDriving } from './progress.js';
import { resize } from './renderer.js';
import { settings } from './settings.js';
import { state } from './state.js';

const FRAMES_PER_CHECK = 50;

const INITIAL = {
  elapsed: 0,
  frames: 0,
  tooSlow: 0,
  previousAverage: 0,
  // 1: sharpness restored because the 30 fps cap seems to come from the device, 2: that did not help
  capCheck: 0,
  cinematicOff: false,
};
const adaptive = { ...INITIAL };

export function resetAdaptiveQuality() {
  Object.assign(adaptive, INITIAL);
}

function refreshAllMaterials() {
  state.scene.traverse(object => {
    if (object.material) {
      for (const material of [].concat(object.material)) {
        material.needsUpdate = true;
      }
    }
  });
}

/** Still too slow at the lowest resolution: effects are switched off one after the other. */
function dropEffects() {
  const { quality } = state;
  adaptive.tooSlow++;

  if (adaptive.tooSlow === 2 && quality.shadow) {
    quality.shadow = 0;
    state.renderer.shadowMap.enabled = false;
    state.lights.sun.castShadow = false;
    refreshAllMaterials();
  }

  if (adaptive.tooSlow === 4 && quality.post) {
    quality.post = 0;
    state.lensOverlay.mode(0);
  }

  if (adaptive.tooSlow > 5) {
    quality.drawDistance = Math.max(0.5, quality.drawDistance * 0.85);
  }
}

function adjust(average, previous) {
  const { quality } = state;
  const highest = Math.min(devicePixelRatio || 1, quality.dpr);
  const lowest = quality.cinematic ? 0.62 * quality.dpr : 0.62;

  // Phones in battery saver cap the picture at 30 fps. The sign: the load dropped a lot but frames still
  // take 33 ms. The sharpness is then restored; tried only once.
  if (adaptive.capCheck === 1) {
    if (average < 38) {
      return;
    }

    adaptive.capCheck = 2;
  }

  const looksCapped = Math.abs(average - 33.4) < 1.6 && Math.abs(average - previous) < 1.2;
  if (!adaptive.capCheck && state.pixelRatio < highest * 0.68 && looksCapped) {
    adaptive.capCheck = 1;
    state.pixelRatio = highest;
    if (adaptive.cinematicOff) {
      quality.cinematic = 1;
    }

    resize();
    return;
  }

  if (average > 23.5 && state.pixelRatio > lowest) {
    state.pixelRatio = Math.max(quality.cinematic ? lowest : 0.6, state.pixelRatio * 0.86);
    resize();
  } else if (average > 23.5 && quality.cinematic) {
    // Ambient occlusion and light shafts go first, before the image gets blurry.
    quality.cinematic = 0;
    adaptive.cinematicOff = true;
  } else if (average > 25 && state.pixelRatio <= 0.62) {
    dropEffects();
  } else if (average < 17.6 && state.pixelRatio < highest) {
    state.pixelRatio = Math.min(highest, state.pixelRatio * 1.05);
    resize();
  }
}

/** Call once per drawn frame with the real time since the previous one, in seconds. */
export function adaptQuality(dt) {
  const replayPaused = state.screen === 'replay' && !state.replay.playing;
  if (!isDriving() || settings.quality === 'high' || state.photo?.on || replayPaused) {
    return;
  }

  adaptive.elapsed += dt;
  if (++adaptive.frames < FRAMES_PER_CHECK) {
    return;
  }

  const average = (adaptive.elapsed / adaptive.frames) * 1000;
  const previous = adaptive.previousAverage;
  adaptive.elapsed = adaptive.frames = 0;
  adaptive.previousAverage = average;
  adjust(average, previous);
}
