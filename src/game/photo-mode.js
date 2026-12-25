// Photo mode.
import { translate } from '../core/i18n.js';
import { clamp } from '../core/math.js';
import { PhotoCamera } from '../replay/photo-camera.js';
import { resetCamera } from './camera.js';
import { canSaveFiles, saveFile } from './host.js';
import { draw } from './loop.js';
import { resize } from './renderer.js';
import { updateReplayButtons } from './replay-view.js';
import { state } from './state.js';
import { $ } from './utils.js';

export function openPhotoMode() {
  state.photo = state.photo || new PhotoCamera();
  if (state.screen === 'replay') {
    state.replay.playing = false;
    updateReplayButtons();
    $('replay').hidden = true;
  }

  $('hud').hidden = true;
  if (state.playerModel.interior) {
    state.playerModel.interior(false);
  }

  state.photo.enter(state.camera, state.player);
  state.photo.blur = state.quality.post ? 0.35 : 0;
  $('photo-lens').value = 38;
  $('photo-tilt').value = 0;
  $('photo-blur').value = state.photo.blur;
  $('photo-blur-row').hidden = !(state.post && state.quality.post);
  $('photo-mode').hidden = false;

  if (state.audio) {
    state.audio.mute(true);
  }
}

export function closePhotoMode() {
  state.photo.leave();
  $('photo-mode').hidden = true;
  resetCamera();

  if (state.screen === 'replay') {
    $('replay').hidden = false;
    state.replay.director.cut();
    state.replay.idleTime = 0;
  } else if (state.screen === 'race') {
    $('hud').hidden = false;
    $('pause-dialog').hidden = !state.race.paused;
  }
}

$('btn-photo-close').onclick = closePhotoMode;

$('photo-lens').oninput = event => {
  state.photo.fov = +event.target.value;
};

$('photo-tilt').oninput = event => {
  state.photo.roll = -event.target.value / 57.3;
};

$('photo-blur').oninput = event => {
  state.photo.blur = +event.target.value;
};

// Redrawn sharper than the screen, then saved.
let photoBlob = null;
let photoUrl = '';

async function takePhoto() {
  const pixelRatio = state.pixelRatio;
  const sharper = clamp(Math.max(pixelRatio, 2), 1, 2600 / Math.max(state.width, state.height));
  $('btn-photo-take').disabled = true;

  if (state.audio && state.audio.shutter) {
    state.audio.mute(false);
    state.audio.shutter();
  }

  $('camera-flash').className = 'active';
  try {
    state.pixelRatio = sharper;
    resize();
    draw();
    draw();
    photoBlob = await new Promise(r => $('view').toBlob(r, 'image/jpeg', 0.93));
  } catch (_) {
    photoBlob = null;
  }

  state.pixelRatio = pixelRatio;
  resize();
  draw();
  $('camera-flash').className = '';
  $('btn-photo-take').disabled = false;

  if (!photoBlob) {
    return;
  }
  if (photoUrl) {
    URL.revokeObjectURL(photoUrl);
  }

  photoUrl = URL.createObjectURL(photoBlob);
  $('photo-image').src = photoUrl;
  $('photo-message').textContent = canSaveFiles() ? '' : translate('Long-press this picture to save it.');
  $('btn-photo-download').hidden = !canSaveFiles();
  $('photo-dialog').hidden = false;

  if (state.audio) {
    setTimeout(() => state.audio.mute(true), 400);
  }
}

$('btn-photo-take').onclick = takePhoto;

$('btn-photo-done').onclick = () => {
  $('photo-dialog').hidden = true;
};

$('btn-photo-download').onclick = async () => {
  try {
    await saveFile(photoBlob, `rally-khatulistiwa-${state.track.def.id}-${Date.now() % 1e6}.jpg`);
    $('photo-message').textContent = translate('Photo saved.');
  } catch (_) {
    $('photo-message').textContent = translate('Not saved yet. Long-press the picture to save it.');
  }
};
