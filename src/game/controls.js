// Keyboard, touch and gamepad input.
import { clamp, lerp } from '../core/math.js';
import { nextCamera } from './camera.js';
import { pause, respawn } from './pause.js';
import { settings } from './settings.js';
import { unlockAudio } from './sound.js';
import { state } from './state.js';
import { $, touch } from './utils.js';

const keys = {};
const pointers = new Map();
export const controls = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

const KEY_BINDINGS = {
  ArrowLeft: 'l',
  a: 'l',
  ArrowRight: 'r',
  d: 'r',
  ArrowUp: 'g',
  w: 'g',
  ArrowDown: 'b',
  s: 'b',
  ' ': 'h',
};

addEventListener('keydown', event => {
  if (event.target.closest && event.target.closest('input')) {
    return;
  }

  const k = KEY_BINDINGS[event.key] || KEY_BINDINGS[event.key.toLowerCase()];
  if (k) {
    keys[k] = 1;
    if (state.screen === 'race') {
      event.preventDefault();
    }

    unlockAudio();
  }

  if (event.repeat || state.screen !== 'race') {
    return;
  }
  if (/^c$/i.test(event.key)) {
    nextCamera();
  }

  if (/^r$/i.test(event.key)) {
    respawn();
  }
  if (event.key === 'Escape' || /^p$/i.test(event.key)) {
    pause(!state.race.paused);
  }
});

addEventListener('keyup', event => {
  const k = KEY_BINDINGS[event.key] || KEY_BINDINGS[event.key.toLowerCase()];
  if (k) {
    keys[k] = 0;
  }
});

addEventListener('blur', () => {
  for (const k in keys) {
    keys[k] = 0;
  }

  pointers.clear();
  drawPad();
});

const PAD_BUTTONS = {
  'pad-left': 'l',
  'pad-right': 'r',
  'pad-throttle': 'g',
  'pad-brake': 'b',
  'pad-handbrake': 'h',
};
let steerSlide = 0;

export function updatePadLayout() {
  const s = settings.steer === 'slide';
  $('pad-left').hidden = $('pad-right').hidden = s;
  $('pad-slider').hidden = !s;
  $('pad-throttle').hidden = settings.autoThrottle;

  if (touch) {
    $('touch-pad').className = '';
  }
}

function padButtonAt(x, y) {
  let b = null;
  let bd = 1e9;

  for (const id in PAD_BUTTONS) {
    const el = $(id);
    if (el.hidden) {
      continue;
    }

    const r = el.getBoundingClientRect();
    if (!r.width) {
      continue;
    }

    const dx = Math.max(r.left - x, 0, x - r.right);
    const dy = Math.max(r.top - y, 0, y - r.bottom);
    const distance = Math.hypot(dx, dy);

    if (distance < 26 && distance < bd) {
      bd = distance;
      b = id;
    }
  }

  return b;
}

function drawPad() {
  const set = new Set([...pointers.values()].map(p => p.b));
  for (const id in PAD_BUTTONS) {
    $(id).classList.toggle('active', set.has(id));
  }
}

function pointerDown(e) {
  if (state.screen !== 'race' || e.target.closest('button,.dialog')) {
    return;
  }
  if (e.pointerType === 'touch') {
    $('touch-pad').className = '';
  }

  const p = { x0: e.clientX, b: null, s: false };
  if (settings.steer === 'slide') {
    const r = $('pad-slider').getBoundingClientRect();
    if (e.clientX < r.right + 40 && e.clientY > r.top - 60) {
      p.s = true;
    }
  }

  if (!p.s) {
    p.b = padButtonAt(e.clientX, e.clientY);
  }

  pointers.set(e.pointerId, p);
  drawPad();
}

function pointerMove(e) {
  const p = pointers.get(e.pointerId);
  if (!p) {
    return;
  }

  if (p.s) {
    steerSlide = clamp((e.clientX - p.x0) / 62, -1, 1);
  } else {
    const b = padButtonAt(e.clientX, e.clientY);
    if (b !== p.b) {
      p.b = b;
      drawPad();
    }
  }
}

function pointerUp(e) {
  const p = pointers.get(e.pointerId);
  if (p && p.s) {
    steerSlide = 0;
  }

  pointers.delete(e.pointerId);
  drawPad();
}

addEventListener('pointerdown', event => {
  unlockAudio();
  pointerDown(event);
});

addEventListener('pointermove', pointerMove);
addEventListener('pointerup', pointerUp);
addEventListener('pointercancel', pointerUp);
addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener(
  'touchmove',
  event => {
    if (state.screen === 'race' && event.target.type !== 'range' && !event.target.closest('.dialog')) {
      event.preventDefault();
    }
  },
  { passive: false }
);
document.addEventListener('gesturestart', event => event.preventDefault());

export function readInput(dt) {
  const T = {};
  for (const p of pointers.values()) {
    if (p.b) {
      T[PAD_BUTTONS[p.b]] = 1;
    }
  }

  const l = keys.l || T.l;
  const r = keys.r || T.r;
  let g = keys.g || T.g ? 1 : 0;
  let b = keys.b || T.b ? 1 : 0;
  let h = keys.h || T.h ? 1 : 0;
  let an = null;

  if (settings.steer === 'slide' && steerSlide) {
    an = -steerSlide;
  }

  const gp = navigator.getGamepads && [...navigator.getGamepads()].find(Boolean);
  if (gp) {
    const a = gp.axes[0] || 0;
    if (Math.abs(a) > 0.12) {
      an = (-Math.sign(a) * (Math.abs(a) - 0.12)) / 0.88;
    }

    g = Math.max(g, gp.buttons[7] ? gp.buttons[7].value : 0);
    b = Math.max(b, gp.buttons[6] ? gp.buttons[6].value : 0);

    if (gp.buttons[0] && gp.buttons[0].pressed) {
      h = 1;
    }
  }

  if (settings.autoThrottle && !b && state.race && state.race.phase !== 'finished') {
    g = 1;
  }

  const t = an != null ? an : (l ? 1 : 0) - (r ? 1 : 0);
  controls.steer =
    an != null
      ? lerp(controls.steer, t, 1 - Math.exp(-dt * 16))
      : controls.steer +
        clamp(
          t - controls.steer,
          -dt * (t && t * controls.steer >= 0 ? 3.6 : 7.5),
          dt * (t && t * controls.steer >= 0 ? 3.6 : 7.5)
        );
  controls.throttle = g;
  controls.brake = b;
  controls.handbrake = h;
  $('pad-slider').firstElementChild.style.transform = `translateX(${-controls.steer * 58}px)`;

  return controls;
}
