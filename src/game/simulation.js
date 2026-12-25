// One frame of a race: physics steps, countdown, split times, finish.
import { CoDriver } from '../audio/co-driver.js';
import { translate } from '../core/i18n.js';
import { clamp } from '../core/math.js';
import { CarPhysics } from '../physics/car-physics.js';
import { view } from './camera.js';
import { controls, readInput } from './controls.js';
import { dentFallbackCar } from './effects.js';
import { showMessage } from './hud.js';
import { respawn } from './pause.js';
import { endRace } from './race.js';
import { showResults } from './results.js';
import { say } from './sound.js';
import { state } from './state.js';
import { $ } from './utils.js';

export const PHYSICS_STEP = 1 / 120;

/** Time that has passed but is not simulated yet; the cars are drawn this much ahead. */
let accumulator = 0;

export function unsimulatedTime() {
  return accumulator;
}

function drivePlayer(input) {
  const { player, race } = state;

  if (state.autopilot && race.phase !== 'finished') {
    state.autopilot.think(PHYSICS_STEP);
  } else if (input) {
    Object.assign(player.input, input);
  } else {
    // After the finish the car rolls out on its own and stops.
    state.cooldownBot.think(PHYSICS_STEP);
    if (race.finishedFor > 2.2) {
      player.input.throttle = 0;
      player.input.brake = player.speed > 1 ? 0.7 : 0;
    }
  }

  player.step(PHYSICS_STEP);
}

function driveRival() {
  const { player, race, rival, track } = state;

  if (rival.s < track.finishS + 24) {
    state.bot.think(PHYSICS_STEP);
  } else {
    Object.assign(rival.input, { throttle: 0, brake: rival.speed > 1 ? 0.8 : 0 });
  }

  rival.step(PHYSICS_STEP);
  CarPhysics.pair(player, rival);

  if (rival.s > track.finishS && !race.rivalTime) {
    race.rivalTime = race.time;
  }
}

function runPhysics(dt) {
  const { race } = state;
  const input = race.phase === 'finished' ? null : readInput(dt);
  let steps = 0;
  accumulator += dt;

  while (accumulator >= PHYSICS_STEP && steps++ < 8) {
    accumulator -= PHYSICS_STEP;
    drivePlayer(input);
    if (state.rival) {
      driveRival();
    }

    if (race.phase === 'running') {
      race.time += PHYSICS_STEP;
    }
    if (race.phase !== 'countdown') {
      race.clock += PHYSICS_STEP;
    }
  }

  // Too slow to keep up: skip the backlog instead of falling further behind.
  if (steps > 7) {
    accumulator = 0;
  }
}

/** The replay covers the race and the first seconds after the finish. */
function recordReplay() {
  const { race, recording } = state;

  if (race.phase !== 'countdown' && race.clock - (race.time || 0) < 3) {
    recording.me.record(state.player, race.clock);
    if (state.rival) {
      recording.rival.record(state.rival, race.clock);
    }
  }
}

function setStartLights(color) {
  [...$('start-lights').children].forEach((lamp, i) => {
    lamp.className = color(i);
  });
}

function updateCountdown(dt) {
  const { audio, race } = state;
  const previous = race.countdown;
  race.countdown -= dt;
  const before = Math.ceil(previous);
  const now = Math.ceil(race.countdown);

  $('start-lights').hidden = race.countdown > 3.05;
  setStartLights(i => (race.countdown < 3 - i ? 'red' : ''));

  if (audio && now < before && now < 3 && now >= 0) {
    audio.tone(440, 0.16, 0.2);
  }
  if (audio && previous > 3 && race.countdown <= 3) {
    audio.tone(440, 0.16, 0.2);
  }
  if (now < before && now > 0 && now < 4) {
    say(['count' + now]);
  }

  if (race.countdown <= 0) {
    startRunning();
  }
}

function startRunning() {
  const { audio, player, race, rival } = state;
  race.phase = 'running';
  player.locked = false;
  if (rival) {
    rival.locked = false;
  }

  setStartLights(() => 'green');
  setTimeout(() => {
    $('start-lights').hidden = true;
  }, 700);

  if (audio) {
    audio.tone(880, 0.55, 0.22);
  }

  showMessage(translate('Go!'), 0.9);
  say(CoDriver.start(state.track));
  player.input.throttle = controls.throttle;
}

/** Ten samples per second: position, then yaw, pitch and roll. */
function recordGhost(dt) {
  const { player, race } = state;

  if ((race.ghostTimer -= dt) > 0) {
    return;
  }

  race.ghostTimer += 0.1;
  if (race.ghostSamples.length < 24000) {
    race.ghostSamples.push(
      ...[player.x, player.y, player.z].map(v => +v.toFixed(2)),
      ...[player.yaw, player.pitch, player.roll].map(v => +v.toFixed(3))
    );
  }
}

/** Three split times, compared with the player's record or else with the time for a gold medal. */
function updateSplits() {
  const { audio, player, race, track } = state;
  const progress = (player.s - track.startS) / (track.finishS - track.startS);
  const n = race.splits.length;

  if (n > 2 || progress <= (n + 1) / 4) {
    return;
  }

  race.splits.push(race.time);
  const reference = race.referenceSplits ? race.referenceSplits[n] : (race.medalTimes[0] * (n + 1)) / 4;
  const delta = race.time - reference;
  const label = race.referenceSplits ? 'Split {n}, vs your record' : 'Split {n}, vs gold time';
  const color = delta < 0 ? '#6df08f' : '#ff9d88';
  showMessage(
    `<small>${translate(label, { n: n + 1 })}</small>` +
      `<span style="color:${color}">${delta < 0 ? '−' : '+'}${Math.abs(delta).toFixed(1)}</span>`,
    2.2
  );

  if (audio) {
    audio.tone(660, 0.09, 0.12);
  }
}

function helpLostPlayer(dt) {
  const { player, race } = state;
  const wrongWay = Math.cos(player.yaw - player.roadHeading) < -0.35 && player.speed > 3;
  race.wrongWayTime = wrongWay ? race.wrongWayTime + dt : 0;
  if (race.wrongWayTime > 1.6) {
    showMessage(translate('Wrong way<small>Turn around or reset to track</small>'), 0.4);
  }

  const stuck = Math.abs(player.speed) < 1.2 && (controls.throttle || controls.brake);
  race.stuckTime = stuck ? race.stuckTime + dt : 0;
  if (race.stuckTime > 2.4) {
    showMessage(`<small>${translate('Stuck? Press the reset button on the left')}</small>`, 0.4);
  }

  const drowned = player.wheels[0].deep > 1.3 && player.wheels[3].deep > 1.3;
  if (player.off > 44 || drowned) {
    respawn();
  }
}

/** Spectators cheer in the villages and behind the jumps. */
function cheer() {
  const { audio, player, race, track } = state;

  for (const s of [...track.villages, ...track.crests.map(crest => crest + 24)]) {
    if (!race.cheeredAt[s] && Math.abs(player.s - s) < 26 && player.speed > 9) {
      race.cheeredAt[s] = 1;
      if (audio && state.audioReady) {
        audio.cheer(0.75, Math.random() - 0.5);
      }
    }
  }
}

function updateRunning(dt) {
  const { player, race, track } = state;
  recordGhost(dt);
  race.topSpeed = Math.max(race.topSpeed, player.speed * 3.6);
  race.longestJump = Math.max(race.longestJump, player.airTime);
  updateSplits();

  if (player.s >= track.finishS) {
    endRace();
  }

  helpLostPlayer(dt);
  cheer();
}

function updateFinished(dt) {
  const { race } = state;
  race.finishedFor += dt;

  if (race.finishedFor > 2.6 && !race.resultsShown) {
    race.resultsShown = 1;
    showResults();
  }
}

/** Shake, sound, debris and vibration when the player hits something. */
function feelImpact(strength) {
  const { audio, particles, player } = state;
  view.shake = Math.max(view.shake, clamp(strength / 9, 0.25, 1));

  if (audio && state.audioReady) {
    const wooden = player.hitKind === 'rail' || (player.hitKind === 'tree' && strength < 5);
    audio.hit(strength, wooden ? 'wood' : '');
  }

  const [x, z] = player.hitAt;
  dentFallbackCar(player, state.playerModel, strength);

  for (let i = 0; i < 9; i++) {
    particles.add(
      x,
      player.y + 0.5,
      z,
      (Math.random() - 0.5) * 5 + player.vx * 0.3,
      Math.random() * 3.5,
      (Math.random() - 0.5) * 5 + player.vz * 0.3,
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

  navigator.vibrate?.(clamp(strength * 12, 20, 120));
}

function handleImpacts() {
  const { player, rival } = state;

  if (player.hit > 0) {
    const strength = player.hit;
    player.hit = 0;
    if (strength > 1.8) {
      feelImpact(strength);
    }
  }

  if (rival && rival.hit > 0) {
    const strength = rival.hit;
    rival.hit = 0;
    if (strength > 2 && rival.hitAt) {
      dentFallbackCar(rival, state.rivalModel, strength);
    }
  }

  if (player.land > 0.2) {
    view.shake = Math.max(view.shake, player.land * 0.7);
  }
}

export function simulate(dt) {
  runPhysics(dt);
  recordReplay();

  const { phase } = state.race;
  if (phase === 'countdown') {
    updateCountdown(dt);
  } else if (phase === 'running') {
    updateRunning(dt);
  } else {
    updateFinished(dt);
  }

  handleImpacts();
}
