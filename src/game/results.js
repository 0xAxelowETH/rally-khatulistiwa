// Results dialog after the finish.
import { formatDecimal, translate } from '../core/i18n.js';
import { TIMES_OF_DAY, WEATHERS } from '../render/environment.js';
import { leaveChampionship } from './championship.js';
import { toMenu } from './menu.js';
import { startRace } from './race.js';
import { openReplay } from './replay-view.js';
import { RIVALS } from './rules.js';
import { openService } from './service.js';
import { settings } from './settings.js';
import { state } from './state.js';
import { $, formatTime } from './utils.js';
import { actionButton } from './widgets.js';

const MEDALS = [
  { name: 'Gold', color: '#f3c53a' },
  { name: 'Silver', color: '#c9ced2' },
  { name: 'Bronze', color: '#d08a52' },
];

/** One line of the table: a mark or rank, a label and a value. */
function row(mark, label, value, className = '') {
  return (
    `<span class="${className}">${mark}</span>` +
    `<span class="${className}">${label}</span>` +
    `<span class="tabular ${className}">${value}</span>`
  );
}

function replayButton() {
  return state.recording?.me.frames > 60
    ? actionButton('replay', translate('Watch replay'), 'btn btn-light')
    : '';
}

function menuButton() {
  return actionButton('menu', translate('Menu'), 'btn btn-light');
}

function championshipResults() {
  const { championship, race, track } = state;
  const penalty = championship.penalty || 0;
  const total = times => times.reduce((sum, time) => sum + time, 0);
  const standings = [
    { name: translate('You'), time: total(championship.times) + penalty, isPlayer: true },
    ...RIVALS.map((name, i) => ({ name, time: total(championship.rivalTimes[i]) })),
  ].sort((a, b) => a.time - b.time);

  const position = standings.findIndex(driver => driver.isPlayer) + 1;
  const isLast = championship.index === championship.stages.length - 1;
  let title = translate('Stage {n} complete', { n: championship.index + 1 });
  let summary = translate('You are currently in position {n}.', { n: position });
  if (isLast) {
    title = position === 1 ? translate('Champion!') : translate('Rank {n}', { n: position });
    summary = translate('Final standings after {n} stages.', { n: championship.stages.length });
  }

  const rows = standings.map((driver, i) => {
    const gap = driver.time - standings[0].time;
    const time = i ? '+' + gap.toFixed(1) : formatTime(driver.time);
    return row(i + 1, driver.name, time, driver.isPlayer ? 'own-row' : '');
  });
  if (penalty) {
    rows.push(row('!', translate('Service penalty'), '+' + penalty));
  }

  return `
    <h2>${title}</h2>
    <div class="result-time">${formatTime(race.time, 2)}</div>
    <p>${translate(track.def.name)}. ${summary}</p>
    <div class="result-table">${rows.join('')}</div>
    <div class="button-row">
      ${isLast ? '' : actionButton('service', translate('To service'))}
      ${replayButton()}
      ${menuButton()}
    </div>`;
}

function raceTitle() {
  const { race } = state;
  if (settings.mode === 'duel') {
    return race.won ? 'You win!' : 'So close, try again';
  }

  return race.isRecord ? 'New record!' : 'Finish';
}

function raceResults() {
  const { race, track } = state;
  const medal = MEDALS[race.medalIndex];
  const record = settings.best[track.def.id];
  const conditions = [
    translate(track.def.name),
    translate(WEATHERS[settings.weather]).toLowerCase(),
    translate(TIMES_OF_DAY[settings.timeOfDay]).toLowerCase(),
  ];

  const medalRow = medal
    ? `<div class="medal-row">
        <i style="background:${medal.color}">${race.medalIndex + 1}</i>
        <b>${translate(medal.name + ' medal')}</b>
      </div>`
    : '';
  const unlocked = (race.newlyUnlocked || []).map(
    car => `<p class="unlocked-note">${translate('{m} unlocked!', { m: car })}</p>`
  );
  const rows = [
    ...MEDALS.map(({ name }, i) => row(i + 1, translate(name + ' time'), formatTime(race.medalTimes[i]))),
    row('★', translate('Your record'), record ? formatTime(record.time, 2) : '–'),
    row('↗', translate('Top speed'), `${Math.floor(race.topSpeed)} ${translate('km/h')}`),
    row('⤒', translate('Longest jump'), `${formatDecimal(race.longestJump.toFixed(1))} ${translate('s')}`),
  ];

  return `
    <h2>${translate(raceTitle())}</h2>
    ${medalRow}
    <div class="result-time">${formatTime(race.time, 2)}</div>
    <p>${conditions.join(', ')}</p>
    ${unlocked.join('')}
    <div class="result-table">${rows.join('')}</div>
    <div class="button-row">
      ${actionButton('retry', translate('Retry'))}
      ${replayButton()}
      ${menuButton()}
    </div>`;
}

export function showResults() {
  $('hud').hidden = true;
  $('results-body').innerHTML = state.championship ? championshipResults() : raceResults();
  $('results-dialog').hidden = false;
}

const ACTIONS = {
  retry: startRace,
  replay: openReplay,
  service: openService,
  menu() {
    leaveChampionship();
    toMenu();
  },
};

$('results-body').onclick = event => {
  const button = event.target.closest('[data-action]');
  if (button) {
    ACTIONS[button.dataset.action]();
  }
};
