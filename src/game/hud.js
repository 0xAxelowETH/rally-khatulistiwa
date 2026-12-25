// Display during the race: time, speed, pace notes, map and damage.
import { CoDriver } from '../audio/co-driver.js';
import { translate } from '../core/i18n.js';
import { clamp } from '../core/math.js';
import { updateCue } from './brake-hint.js';
import { fitTrack } from './stage-map.js';
import { settings } from './settings.js';
import { say } from './sound.js';
import { state } from './state.js';
import { $, formatTime } from './utils.js';

export function showMessage(h, t = 1.6) {
  $('message').innerHTML = h;
  state.messageTimer = t;
}

let mapPoint, mapBackground;

export function drawMapBackground() {
  mapPoint = fitTrack(state.track, 192, 224, 16);
  mapBackground = document.createElement('canvas');
  mapBackground.width = 192;
  mapBackground.height = 224;
  const ctx = mapBackground.getContext('2d');
  ctx.lineJoin = ctx.lineCap = 'round';

  for (const [w, c] of [
    [13, 'rgba(23,17,14,.75)'],
    [6, '#fff'],
  ]) {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.beginPath();

    for (let i = (state.track.startS / 2) | 0; i < state.track.finishS / 2; i += 3) {
      ctx.lineTo(...mapPoint(state.track.x[i], state.track.z[i]));
    }

    ctx.stroke();
  }

  for (const [s, c] of [[state.track.finishS, '#ffd21c']]) {
    const point = state.track.at(s, 0);
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(...mapPoint(point.x, point.z), 9, 0, 7);
    ctx.fill();
  }
}

function drawMap() {
  const ctx = $('minimap-canvas').getContext('2d');
  ctx.clearRect(0, 0, 192, 224);
  ctx.drawImage(mapBackground, 0, 0);

  const dot = (x, z, c, r) => {
    ctx.fillStyle = '#17110e';
    ctx.beginPath();
    ctx.arc(...mapPoint(x, z), r + 3, 0, 7);
    ctx.fill();
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(...mapPoint(x, z), r, 0, 7);
    ctx.fill();
  };

  if (state.rival) {
    dot(state.rival.x, state.rival.z, '#5cc8ff', 7);
  }
  if (state.ghost && state.ghost.x) {
    dot(state.ghost.x, state.ghost.z, '#9fd4e8', 6);
  }

  dot(state.player.x, state.player.z, '#ff4a22', 9);
}

const HAZARDS = {
  water: {
    name: 'Water',
    icon: '<path d="M6 22q8-9 17 0t17 0 17 0M6 38q8-9 17 0t17 0 17 0"/>',
  },
  jump: {
    name: 'Jump',
    icon: '<path d="M4 50Q32 26 60 50M32 30V8M22 17L32 7l10 10"/>',
  },
  bridge: {
    name: 'Bridge',
    icon: '<path d="M4 40h56M10 40v12M54 40v12M32 40v12M4 24h56M14 24v16M32 24v16M50 24v16"/>',
  },
  bog: {
    name: 'Mud',
    icon: '<path d="M32 6c8 12 13 17 13 25a13 13 0 0 1-26 0c0-8 5-13 13-25zM6 52h52"/>',
  },
  flood: {
    name: 'Flood',
    icon: '<path d="M14 34V20L32 8l18 12v14M4 42q8-8 17 0t17 0 17 0M4 54q8-8 17 0t17 0 17 0"/>',
  },
  fire: {
    name: 'Fire',
    icon: '<path d="M33 5c2 12 15 17 15 32a16 16 0 0 1-32 0c0-8 5-11 7-17 4 3 5 6 5 10 5-6 7-14 5-25z"/>',
  },
};

/** How to take the corner, matching the brake hint. */
const CORNER_ADVICE = { handbrake: 'Handbrake', brake: 'Brake', lift: 'Lift off', throttle: 'Flat out' };

const HAZARD_COLORS = ['#17110e', '#fff'];

/** Background and text colour: red for the tightest corners, then yellow, then green. */
function cornerColors(severity) {
  if (severity < 2) {
    return ['#c4201a', '#fff'];
  }

  return severity < 4 ? ['#ffb21c', '#17110e'] : ['#1f7a44', '#fff'];
}

/** Arrow with the real angle of the corner, as in a rally road book. */
function cornerIcon({ deg, dir }) {
  const angle = clamp(deg, 25, 172) / 57.3;
  const radius = clamp(26 - deg * 0.09, 9, 24);
  const line = [
    [0, 56],
    [0, 36],
  ];
  for (let i = 1; i <= 10; i++) {
    const a = (angle * i) / 10;
    line.push([radius * (1 - Math.cos(a)), 36 - radius * Math.sin(a)]);
  }

  // Straight end piece with the arrow head.
  const dx = Math.sin(angle);
  const dy = -Math.cos(angle);
  const length = deg > 120 ? 12 : 16;
  const [lastX, lastY] = line[line.length - 1];
  const tip = [lastX + dx * length, lastY + dy * length];
  line.push(tip);
  const size = 9;
  const head = [
    [tip[0] - dx * size - dy * size, tip[1] - dy * size + dx * size],
    tip,
    [tip[0] - dx * size + dy * size, tip[1] - dy * size - dx * size],
  ];

  const xs = line.map(([x]) => x);
  const center = (Math.min(...xs) + Math.max(...xs)) / 2;
  const mirror = dir === 'right' ? 1 : -1;
  const points = list =>
    list.map(([x, y]) => `${(32 + (x - center) * mirror).toFixed(1)},${y.toFixed(1)}`).join(' ');
  return `<polyline points="${points(line)}"/><polyline points="${points(head)}"/>`;
}

function noteTile(note) {
  let colors = HAZARD_COLORS;
  let icon;
  let label;
  let advice = '';

  if (note.ex) {
    icon = HAZARDS[note.ex].icon;
    label = translate(HAZARDS[note.ex].name);
  } else {
    colors = cornerColors(note.severity);
    icon = cornerIcon(note);
    label = translate(note.dir === 'left' ? 'Left' : 'Right') + ' ';
    label += note.severity || `<s>${translate('hairpin')}</s>`;
    if (settings.brakeCue) {
      advice = `<i>${translate(CORNER_ADVICE[note.how])}</i>`;
    }
  }

  const [background, text] = colors;
  return (
    `<div class="note-tile" style="--tile-color:${background};--tile-text:${text}">` +
    `<svg viewBox="0 0 64 60">${icon}</svg><b>${label}</b>${advice}</div>`
  );
}

/**
 * The hint for a corner stays until the corner is over, so the arrow always matches the road being driven;
 * hazards disappear once entered.
 */
function noteEnd(n) {
  return n.dir ? n.e - Math.min(4, (n.e - n.s) * 0.1) : n.s + Math.min(14, (n.e - n.s) * 0.45);
}

function updateNotes() {
  const notes = state.track.notes;
  const v = Math.max(state.player.speed, 8);
  const far = 70 + v * 4.6;
  const L = [];

  while (state.race.noteIndex < notes.length && state.player.s > noteEnd(notes[state.race.noteIndex])) {
    state.race.noteIndex++;
  }

  for (let i = state.race.noteIndex; i < notes.length && L.length < 4; i++) {
    if (state.player.s <= noteEnd(notes[i])) {
      L.push(notes[i]);
    }
  }

  // A nearby corner takes priority over a hazard.
  const dk = L.findIndex(n => n.dir && n.s - state.player.s < 36);
  if (dk > 0) {
    L.unshift(L.splice(dk, 1)[0]);
  }

  const a = L[0] && L[0].s - state.player.s < far ? L[0] : null;
  const b = a && L[1] && (L[1].s - a.e < 70 || L[1].s < a.s) ? L[1] : null;
  const k = a ? notes.indexOf(a) + '_' + (b ? notes.indexOf(b) : '') : '';

  if (k !== state.race.shownNotes) {
    state.race.shownNotes = k;
    $('pace-notes').innerHTML = a ? noteTile(a) + (b ? noteTile(b) : '') : '';
  }

  const d = a ? a.s - state.player.s : 0;
  $('note-distance').textContent = d > 6 ? Math.round(d / 10) * 10 + ' m' : '';

  // Voice: the next corner is only called once the current one is half done, or finished when it is still
  // far away.
  const current = notes.find(n => n.dir && state.player.s >= n.s && state.player.s < noteEnd(n));
  for (
    let i = Math.max(0, state.race.noteIndex - 1);
    i < notes.length && notes[i].s - state.player.s < 26 + v * 2.9;
    i++
  ) {
    const n = notes[i];
    if (state.race.called[i]) {
      continue;
    }

    if (state.player.s > n.s + 8) {
      state.race.called[i] = 1;
      continue;
    }

    if (
      current &&
      n !== current &&
      n.dir &&
      (n.s - current.e > 45 || state.player.s < current.s + (current.e - current.s) * 0.45)
    ) {
      break;
    }
    if (state.race.time - (state.race.lastCallTime ?? -9) < 1) {
      break;
    }

    state.race.called[i] = 1;
    state.race.lastCallTime = state.race.time;

    const linked = current && n !== current && n.dir;
    say(
      state.coDriver && CoDriver.fromNote(n, { distance: n.s - state.player.s, linked, next: notes[i + 1] })
    );
    break;
  }
}

/** Damage plan seen from above: white fine, yellow damaged, red severe. */
export function damagePlan({ energy, engine, lamps, suspension, tyres }) {
  const color = level => (level > 0.5 ? '#ff4a22' : level > 0.12 ? '#ffd21c' : 'rgba(255,255,255,.5)');
  const part = (x, y, width, height, level) =>
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="2" fill="${color(level)}"/>`;
  const brokenLamp = (x, y) =>
    `<path d="M${x - 2} ${y - 2}l4 4m0-4l-4 4" stroke="#ff4a22" stroke-width="1.6"/>`;
  const wheels = [0, 1, 2, 3].map(i =>
    part(i % 2 ? 35 : 2, i > 1 ? 51 : 13, 7, 15, Math.max(suspension[i], tyres[i]))
  );

  return `
    <svg viewBox="0 0 44 78" stroke="none">
      ${wheels.join('')}
      <path d="M11 21v-8q11-12 22 0v8z" fill="${color(energy.front / 20)}"/>
      ${part(16, 23, 12, 9, engine * 1.6)}
      ${part(10.5, 23, 4, 32, energy.left / 20)}
      ${part(29.5, 23, 4, 32, energy.right / 20)}
      <rect x="16.5" y="35" width="11" height="19" rx="3" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="1.4"/>
      <path d="M11 57h22v8q-11 7-22 0z" fill="${color(energy.rear / 18)}"/>
      ${lamps[0] ? '' : brokenLamp(12, 7)}
      ${lamps[1] ? '' : brokenLamp(32, 7)}
    </svg>`;
}

function updateGauges() {
  const { player, race } = state;
  const rpm = clamp(player.rpm / 8000, 0, 1);
  $('speed').textContent = Math.round(Math.abs(player.speed) * 3.6);
  $('gear').textContent = player.gear < 0 ? 'R' : race.phase === 'countdown' ? 'N' : player.gear;
  $('rpm-needle').setAttribute('transform', `rotate(${(-130 + rpm * 230).toFixed(1)} 60 60)`);
  $('rpm-arc').style.strokeDashoffset = (100 - rpm * 100).toFixed(1);
  $('rpm-arc').style.stroke = rpm > 0.87 ? '#ff4a22' : '#fff';
}

/** The plan appears once something is broken and is only redrawn after a new hit. */
function updateDamage() {
  const { player, race } = state;
  const record = player.damageRecord;
  const isVisible = player.damage > 4 || record.frontBumper || record.rearBumper || record.steering;
  const key = isVisible ? `${Math.floor(player.damage)},${record.n}` : '';

  if (key !== race.shownDamage) {
    race.shownDamage = key;
    $('damage-plan').innerHTML = isVisible
      ? `${damagePlan(record)}<span>${translate('Damage')} ${Math.round(player.damage)}%</span>`
      : '';
  }
}

function updateProgress() {
  const { player, race, rival, track } = state;
  const height = s => clamp((s - track.startS) / (track.finishS - track.startS), 0, 1) * 100 + '%';
  const metresLeft = Math.max(0, Math.round((track.finishS - player.s) / 10) * 10);
  $('progress-fill').style.height = $('progress-player').style.bottom = height(player.s);
  $('progress-rival').hidden = !rival;
  $('distance-left').textContent = metresLeft + ' m';

  if (rival) {
    $('progress-rival').style.bottom = height(rival.s);
  }

  if (rival && race.phase === 'running') {
    const lead = player.s - rival.s;
    const text = lead >= 0 ? '1st, {d} m ahead' : '2nd, {d} m behind';
    $('timer-note').textContent = translate(text, { d: Math.abs(lead).toFixed(0) });
  }
}

let nextUpdate = 0;

/** The gauges move every frame, the rest changes ten times per second. */
export function updateHud(dt) {
  updateCue(dt);
  $('timer-value').textContent = formatTime(state.race.time);
  updateGauges();

  nextUpdate -= dt;
  if (nextUpdate > 0) {
    return;
  }

  nextUpdate = 0.1;
  drawMap();
  if (state.race.phase === 'running') {
    updateNotes();
  }

  updateDamage();
  updateProgress();
}
