// Pause dialog and reset to the track.
import { clamp } from '../core/math.js';
import { BrakeCue } from '../physics/brake-cue.js';
import { resetCamera } from './camera.js';
import { leaveChampionship } from './championship.js';
import { toMenu } from './menu.js';
import { openPhotoMode } from './photo-mode.js';
import { startRace } from './race.js';
import { state } from './state.js';
import { $ } from './utils.js';
import { keepScreenOn } from './wake-lock.js';

export function pause(v) {
  if (state.screen !== 'race' || state.race.phase === 'finished') {
    return;
  }

  state.race.paused = v;
  $('pause-dialog').hidden = !v;

  if (state.audio) {
    state.audio.mute(v || state.muted);
  }
}

$('btn-pause').onclick = () => pause(true);
$('btn-resume').onclick = () => pause(false);

$('btn-restart').onclick = () => {
  pause(false);
  startRace();
};

$('btn-quit').onclick = () => {
  pause(false);
  leaveChampionship();
  toMenu();
};

$('btn-photo-mode').onclick = () => {
  $('pause-dialog').hidden = true;
  openPhotoMode();
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (state.screen === 'race' && state.race && state.race.phase === 'running') {
      pause(true);
    }
    if (state.audio) {
      state.audio.context.suspend();
    }
  } else {
    if (state.audio) {
      state.audio.context.resume();
    }
    if (state.screen === 'race') {
      keepScreenOn(true);
    }
  }
});

export function respawn() {
  if (!state.race || state.race.phase !== 'running') {
    return;
  }

  const s = clamp(state.player.s - 4, state.track.startS, state.track.finishS);
  state.player.reset(s);
  state.player.dirt = state.player.dirt || 0;
  state.race.stuckTime = 0;
  state.race.cue = new BrakeCue(state.track);
  resetCamera();
}

$('btn-respawn').onclick = respawn;
