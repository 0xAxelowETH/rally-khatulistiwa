// Replay after the finish.
import { translate } from '../core/i18n.js';
import { clamp } from '../core/math.js';
import { CarPhysics } from '../physics/car-physics.js';
import { ReplayDirector } from '../replay/replay-director.js';
import { loadCockpitView, resetCamera, view } from './camera.js';
import { closePhotoMode, openPhotoMode } from './photo-mode.js';
import { applyTyres } from './race.js';
import { updateView } from './renderer.js';
import { showResults } from './results.js';
import { startAudio } from './sound.js';
import { state } from './state.js';
import { $, formatTime } from './utils.js';
import { syncDynamicWeather } from './weather.js';

const REPLAY_ICONS = {
  main: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14" stroke-width="4"/></svg>',
  replay: '<svg viewBox="0 0 24 24"><path d="M5 12a7 7 0 1 0 2.4-5.3M5 4v4h4"/></svg>',
};

/** Places both cars and their damage at time t. */
function applyReplayFrame(t, dt) {
  const U = state.replay;
  const tt = clamp(t, 0, U.end);
  let jumped = false;

  for (const [c, m, r, i] of [
    [state.player, state.playerModel, state.recording.me, 0],
    [state.rival, state.rivalModel, state.recording.rival, 1],
  ]) {
    if (!c || !r) {
      continue;
    }

    let n = 0;
    while (n < r.impactLog.length && r.impactLog[n][0] <= t) {
      n++;
    }

    if (m.damageVisuals) {
      if (n < U.appliedImpacts[i] || U.appliedImpacts[i] < 0) {
        m.repair();
        if (!i && state.recording.initial) {
          m.damageVisuals.restore(state.recording.initial.damageRecord, state.recording.initial.impactLog);
        }

        U.appliedImpacts[i] = 0;
      }

      if (n > U.appliedImpacts[i]) {
        const K = r.impactLog.slice(U.appliedImpacts[i], n);
        if (dt > 0 && K.length < 6) {
          for (const [, q, gs] of K) {
            if (gs) {
              m.damageVisuals.scrape(q);
            } else {
              m.damageVisuals.press(q);
              if (q.f > 2.5) {
                replayImpact(c, q, !i);
              }
            }
          }
        } else {
          m.damageVisuals.restore(null, K);
        }

        U.appliedImpacts[i] = n;
      }

      c.damageRecord = m.damageVisuals.damageRecord;
    }

    if (r.apply(c, tt, dt) && !i) {
      jumped = true;
    }
    if (!i && t < 0) {
      c.wheels.forEach(w => {
        w.spin = w.slip = 0;
      });
    }
  }

  return jumped;
}

function replayImpact(c, q, isPlayer) {
  const sin = Math.sin(c.yaw);
  const cos = Math.cos(c.yaw);
  const x = c.x + q.x * cos + q.z * sin;
  const z = c.z - q.x * sin + q.z * cos;

  if (isPlayer && state.audio && state.audioReady) {
    state.audio.hit(q.f, q.k === 'rail' ? 'wood' : '');
  }
  if (state.replay.cameraMode) {
    view.shake = Math.max(view.shake, clamp(q.f / 9, 0.25, 1));
  }

  for (let i = 0; i < 9; i++) {
    state.particles.add(
      x,
      c.y + 0.5,
      z,
      (Math.random() - 0.5) * 5 + c.vx * 0.3,
      Math.random() * 3.5,
      (Math.random() - 0.5) * 5 + c.vz * 0.3,
      {
        life: 0.7,
        size: 0.05 + Math.random() * 0.09,
        col: [0.35, 0.27, 0.18],
        a: 1,
        kind: 1,
        g: 9.8,
        spin: 14,
      }
    );
  }
}

function seekReplay(t) {
  const U = state.replay;
  U.time = clamp(t, -1, U.end);
  applyReplayFrame(U.time, 0);
  state.playerTracks.clear();

  if (state.rivalTracks) {
    state.rivalTracks.clear();
  }

  state.particles.clear();
  U.director.cut();
  syncDynamicWeather();
  state.probeS = -1e9;
  state.probeActive = 0;

  if (state.helicopter && state.helicopter.jump) {
    state.helicopter.jump(state.player);
  }
}

export function stepReplay(dt) {
  const U = state.replay;
  if (!(dt > 0)) {
    return;
  }

  U.time += dt;
  if (U.time >= U.end) {
    U.time = U.end;
    U.playing = false;
    U.ended = true;
    updateReplayButtons();
  }

  if (applyReplayFrame(U.time, dt)) {
    state.playerTracks.clear();
    U.director.cut();
  }
}

export function openReplay() {
  if (!state.recording || state.recording.me.frames < 60) {
    return;
  }

  const U = (state.replay = {
    time: -1,
    speed: 1,
    playing: true,
    mode: 'auto',
    cameraMode: 0,
    shot: '',
    appliedImpacts: [-1, -1],
    end: state.recording.me.duration,
    saved: [
      state.player,
      state.rival,
      state.player.damageRecord,
      state.environment,
      state.targetEnvironment,
      state.wetness,
      state.environmentFade,
    ],
    idleTime: 0,
  });
  $('results-dialog').hidden = $('hud').hidden = true;
  state.screen = 'replay';
  state.lensOverlay.clear();
  state.player = new CarPhysics(state.recording.me.spec, state.track);
  applyTyres(state.player, 'mixed');

  if (state.rival) {
    state.rival = new CarPhysics(state.recording.rival.spec, state.track);
  }
  if (state.ghost) {
    state.ghost.model.group.visible = false;
  }

  loadCockpitView();
  U.director = new ReplayDirector(state.track, state.helicopter);
  seekReplay(-1);

  // Highlights on the timeline: hard impacts and long jumps.
  const M = state.recording.me.impactLog.filter(k => !k[2] && k[1].f > 5.5).map(k => [k[0], 'impact']);
  const F = state.recording.me.jumpTimes(0.42).map(t => [t, 'jump']);
  $('replay-markers').innerHTML = [...M, ...F]
    .map(([t, j]) => `<i class="${j}" style="left:${((t / U.end) * 100).toFixed(2)}%"></i>`)
    .join('');
  $('replay-cameras').innerHTML = Object.entries(ReplayDirector.NAMES)
    .map(
      ([k, n]) =>
        `<button role="radio" data-camera="${k}" aria-checked="${k === U.mode}">${translate(n)}</button>`
    )
    .join('');
  $('replay-seek').max = U.end;
  $('replay-length').textContent = formatTime(U.end, 0);
  $('replay').hidden = false;
  $('replay').className = 'layer';
  updateReplayButtons();
  updateView();

  if (state.audio) {
    if (state.rival) {
      startAudio();
    }

    state.audio.mute(state.muted);
  }
}

function closeReplay() {
  const U = state.replay;
  if (!U) {
    return;
  }

  if (state.photo && state.photo.on) {
    closePhotoMode();
  }

  seekReplay(U.end);
  [
    state.player,
    state.rival,
    ,
    state.environment,
    state.targetEnvironment,
    state.wetness,
    state.environmentFade,
  ] = U.saved;
  state.screen = 'race';
  state.replay = null;
  $('replay').hidden = true;

  if (state.ghost) {
    state.ghost.model.group.visible = true;
  }
  if (state.audio) {
    state.audio.mute(state.muted);
  }

  resetCamera();
  showResults();
}

export function updateReplayButtons() {
  const U = state.replay;
  if (!U) {
    return;
  }

  $('btn-replay-play').innerHTML = U.ended
    ? REPLAY_ICONS.replay
    : U.playing
      ? REPLAY_ICONS.pause
      : REPLAY_ICONS.main;
  $('btn-replay-play').setAttribute('aria-label', translate(U.playing ? 'Pause' : 'Play'));
  $('btn-replay-speed').textContent = (U.speed === 1 ? '1' : U.speed === 0.5 ? '½' : '¼') + '×';

  if (state.audio) {
    state.audio.mute(state.muted || !U.playing || (U.speed < 1 && 0));
  }
}

export function updateReplayUi(dt) {
  const U = state.replay;
  if (!U.scrubbing) {
    $('replay-seek').value = U.time;
  }

  $('replay-time').textContent = formatTime(Math.max(0, U.time), 0);
  $('replay-seek').style.setProperty('--fill', clamp(U.time / U.end, 0, 1) * 100 + '%');
  U.idleTime = U.playing ? U.idleTime + dt : 0;
  $('replay').classList.toggle('idle', U.idleTime > 3.6 && !U.scrubbing);
}

$('replay').addEventListener('pointerdown', () => {
  if (state.replay) {
    state.replay.idleTime = 0;
  }
});
$('view').addEventListener('pointerdown', () => {
  if (state.screen === 'replay' && !(state.photo && state.photo.on)) {
    state.replay.idleTime = state.replay.idleTime > 3.6 ? 0 : state.replay.playing ? 9 : 0;
  }
});

$('btn-replay-play').onclick = () => {
  const U = state.replay;
  if (U.ended) {
    U.ended = false;
    seekReplay(-1);
    U.playing = true;
  } else {
    U.playing = !U.playing;
  }

  updateReplayButtons();
};

$('btn-replay-speed').onclick = () => {
  state.replay.speed = state.replay.speed === 1 ? 0.5 : state.replay.speed === 0.5 ? 0.25 : 1;
  updateReplayButtons();
};

$('btn-replay-close').onclick = closeReplay;
$('btn-replay-photo').onclick = () => openPhotoMode();

$('replay-cameras').onclick = event => {
  const b = event.target.closest('[data-camera]');
  if (!b) {
    return;
  }

  state.replay.mode = b.dataset.camera;
  state.replay.director.cut();

  for (const q of $('replay-cameras').children) {
    q.setAttribute('aria-checked', q === b);
  }

  b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
};

$('replay-seek').oninput = event => {
  const U = state.replay;
  if (!U.scrubbing) {
    U.scrubbing = 1;
    U.resumeAfterScrub = U.playing;
  }

  U.playing = false;
  U.ended = false;
  U.idleTime = 0;
  seekReplay(+event.target.value);
  $('replay-time').textContent = formatTime(Math.max(0, U.time), 0);
};

$('replay-seek').onchange = () => {
  const U = state.replay;
  if (!U.scrubbing) {
    return;
  }

  U.scrubbing = 0;
  U.playing = U.resumeAfterScrub && U.time < U.end - 0.05;
  updateReplayButtons();
};
