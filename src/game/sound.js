// Starts the audio engine and the co-driver.
import { AudioEngine } from '../audio/audio-engine.js';
import { CoDriver } from '../audio/co-driver.js';
import { CARS } from '../physics/cars.js';
import { settings } from './settings.js';
import { state } from './state.js';

export async function unlockAudio() {
  if (!state.audio) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) {
      return;
    }

    try {
      state.audio = new AudioEngine(new C(), settings.volume);
    } catch (_) {
      return;
    }

    prepareAudio();
  }

  if (state.audio.context.state !== 'running' && state.audio.context.state !== 'closed') {
    state.audio.context.resume().catch(() => {});
  }

  prepareCoDriver();
}

async function prepareAudio() {
  state.audioReady = false;
  const ids = [CARS[settings.car].id];

  if (state.rival) {
    ids.push(state.rival.spec.id);
  }

  await state.audio.prepare(ids);
  if (!state.audio.ready(...ids)) {
    return;
  }

  state.audioReady = true;
  startAudio();
  state.audio.mute(state.muted);
}

export function startAudio() {
  const id = CARS[settings.car].id;
  if (!state.audio.ready(id, state.rival && state.rival.spec.id)) {
    prepareAudio();
    return;
  }

  state.audio.start(id, state.rival && state.rival.spec.id);
}

function prepareCoDriver() {
  if (state.audio && !state.coDriver) {
    state.coDriver = new CoDriver(state.audio);
    state.coDriver.load('en');
  }
}

/** Co-driver: a human English recording, used for every menu language. */
export function say(code) {
  if (settings.coDriver && !state.muted && state.coDriver && state.coDriver.ready && code) {
    state.coDriver.say(code);
  }
}
