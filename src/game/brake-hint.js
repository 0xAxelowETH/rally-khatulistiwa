// Brake hint in front of corners.
import { translate } from '../core/i18n.js';
import { clamp } from '../core/math.js';
import { controls } from './controls.js';
import { settings } from './settings.js';
import { state } from './state.js';
import { $ } from './utils.js';

// Brake cue: signal board + highlighted button.
const BRAKE_ICON =
  '<circle cx="12" cy="12" r="6.4"/><path d="M4.2 5.4a11 11 0 0 0 0 13.2M19.8 5.4a11 11 0 0 1 0 13.2"/>';

const CUES = {
  ready: ['Get ready', BRAKE_ICON + '<path d="M12 9v3.4M12 15v.1"/>'],
  lift: ['Lift off', '<path d="M7 20h10M12 16V4M7 9l5-5 5 5"/>'],
  slight: ['Brake a little', BRAKE_ICON + '<path d="M12 9v3.4M12 15v.1"/>', 'lift'],
  brake: ['Brake!', BRAKE_ICON + '<path d="M12 9v3.4M12 15v.1"/>'],
  handbrake: ['Handbrake!', BRAKE_ICON + '<path d="M10.6 15.2V9h1.7a1.7 1.7 0 0 1 0 3.6h-1.7"/>'],
  hold: ['Easy on gas', '<path d="M4 17a9 9 0 1 1 16 0M12 14l-3-4"/>'],
  release: ['Off brakes', '<path d="M4 12h15M13 6l6 6-6 6"/>'],
};

export function showCue(k) {
  if (state.race && state.race.shownCue === k && k !== null) {
    return;
  }
  if (state.race) {
    state.race.shownCue = k;
  }

  $('brake-cue').hidden = !k;
  $('note-distance').hidden = !!k;
  $('pad-brake').classList.toggle('hint', k === 'brake' || k === 'slight');
  $('pad-handbrake').classList.toggle('hint', k === 'handbrake');
  $('pad-throttle').classList.toggle('lift', k === 'lift');
  $('pad-brake').classList.toggle('ready', k === 'ready');

  if (!k) {
    return;
  }

  const c = CUES[k];
  $('brake-cue').className = c[2] || k;
  $('brake-cue-text').textContent = translate(c[0]);
  $('brake-cue-icon').innerHTML = c[1];

  if (k === 'brake' && state.audio) {
    state.audio.tone(1040, 0.075, 0.11);
  }

  if (k === 'handbrake' && state.audio) {
    state.audio.tone(1320, 0.06, 0.11);
    setTimeout(() => state.audio.tone(1320, 0.06, 0.11), 95);
  }
}

export function updateCue(dt) {
  if (
    !settings.brakeCue ||
    state.race.phase !== 'running' ||
    state.player.speed < 4 ||
    state.race.wrongWayTime > 0.4
  ) {
    if (state.race.shownCue) {
      showCue(null);
    }

    return;
  }

  const cue = state.race.cue;
  const a = cue.update(state.player, dt);
  state.race.sinceBraking = a === 'brake' ? 0 : state.race.sinceBraking + dt;
  let k = null;

  if (a === 'brake' || a === 'handbrake') {
    k = a;
  } else if (a === 'lift') {
    k = settings.autoThrottle ? 'slight' : 'lift';
  } else if (controls.brake > 0.5 && state.race.sinceBraking < 1.3) {
    k = 'release';
  } else if (cue.ready > 0) {
    k = 'ready';
  } else if (a === 'hold' && !settings.autoThrottle && controls.throttle > 0.5) {
    k = 'hold';
  }

  showCue(k);
  if (!k) {
    return;
  }

  $('brake-cue-bar').style.transform =
    `scaleX(${(k === 'ready' || k === 'lift' ? cue.ready : k === 'brake' ? clamp((state.player.speed - cue.targetSpeed) / 14, 0, 1) : 0).toFixed(3)})`;
  if (k === 'brake') {
    $('brake-cue').classList.toggle('confirmed', controls.brake > 0.5);
  }
}
