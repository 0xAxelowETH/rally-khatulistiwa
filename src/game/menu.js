// Main menu.
import { formatDecimal, translate } from '../core/i18n.js';
import { CARS } from '../physics/cars.js';
import { TIMES_OF_DAY, WEATHERS } from '../render/environment.js';
import { STAGES } from '../track/stages.js';
import { getPaintSchemes } from '../vehicle/paint-schemes.js';
import { createPlayerCar, dropRival } from './cars.js';
import { startCupStage } from './championship.js';
import { probeFull, setEnvironment } from './lighting.js';
import { loadStage } from './loading.js';
import { countStars, currentStage, medalOf, starsNeeded, suggestTyre } from './progress.js';
import { startRace } from './race.js';
import { updateView } from './renderer.js';
import { DIFFICULTY, RIVALS, TYRES } from './rules.js';
import { saveSettings, settings } from './settings.js';
import { unlockAudio } from './sound.js';
import { stageOutline, trackOf } from './stage-map.js';
import { state } from './state.js';
import { $, formatTime, touch } from './utils.js';
import { keepScreenOn } from './wake-lock.js';
import { fieldLabel, optionButtons, translateValues } from './widgets.js';

const ARROW_LEFT = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
const ARROW_RIGHT = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>';
const PADLOCK =
  '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/>' +
  '<path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

const STAT_NAMES = ['Power', 'Handling', 'Mud'];

const MODES = [
  { id: 'time', title: 'Time trial', text: 'Race the ghost of your best run.' },
  { id: 'duel', title: 'Duel', text: 'Head to head with another driver.' },
  {
    id: 'championship',
    title: 'Championship',
    text: 'Several stages in a row. Damage carries over and the car is serviced between stages.',
  },
];

/** The labels of a rule table such as `{ dry: ['Dry', ...] }`. */
const namesOf = table => Object.fromEntries(Object.entries(table).map(([id, [name]]) => [id, name]));

function starRow(count) {
  const stars = [0, 1, 2].map(i => `<i class="${i < count ? 'earned' : ''}">★</i>`);
  return `<span class="stars">${stars.join('')}</span>`;
}

function lockedCard(car, starsMissing) {
  const text = translate('Collect {n} medal stars. You have {p}.', { n: starsMissing, p: countStars() });
  return `
    <div class="locked-card">
      ${PADLOCK}
      <p><b>${translate('Locked')}</b>${text}</p>
      <button data-unlock="${car.id}">${translate('Unlock now')}</button>
    </div>`;
}

function carStats(car) {
  const bars = STAT_NAMES.map(
    (name, i) => `<span>${translate(name)}</span><i><b style="width:${car.stats[i] * 10}%"></b></i>`
  );
  return `<div class="car-stats">${bars.join('')}</div>`;
}

function paintSwatches(car) {
  const swatches = getPaintSchemes(car.id).map((paint, i, all) => {
    const stripes = paint.swatch.map(color => `<i style="background:${color}"></i>`).join('');
    const isChosen = i === settings.paint % all.length;
    return `<button data-paint="${i}" aria-label="${translate(paint.name)}" aria-pressed="${isChosen}">${stripes}</button>`;
  });
  return `<div class="paint-swatches">${swatches.join('')}</div>`;
}

function carPage() {
  const car = CARS[settings.car];
  const starsMissing = starsNeeded(settings.car);
  const arrow = (step, label, icon) =>
    `<button class="icon-btn" data-car="${step}" aria-label="${translate(label)}">${icon}</button>`;

  return `
    <div class="car-picker">
      ${arrow(-1, 'Previous car', ARROW_LEFT)}
      <div><h2>${car.name}</h2><small>${translate(car.kind)}</small></div>
      ${arrow(1, 'Next car', ARROW_RIGHT)}
    </div>
    ${starsMissing ? lockedCard(car, starsMissing) : carStats(car)}
    ${paintSwatches(car)}`;
}

function stageButton({ desc }, i) {
  const stage = currentStage(i);
  const track = trackOf(stage);
  const kilometres = formatDecimal(((track.finishS - track.startS) / 1000).toFixed(1));
  const record = settings.best[stage.id];
  let result = '';

  if (record) {
    const medal = medalOf(stage.id, record);
    result = `<small>${formatTime(record.time)}</small>${starRow(medal < 0 || medal > 2 ? 0 : 3 - medal)}`;
  }

  return `
    <button data-stage="${i}" aria-pressed="${i === settings.stage}">
      ${stageOutline(stage)}
      <span><h3>${translate(stage.name)}</h3><small>${translate(desc)}</small></span>
      <span class="tabular">${kilometres} km${result}</span>
    </button>`;
}

function stagePage() {
  const directions = translateValues({ '': 'Normal', b: 'Reverse' });
  return `
    ${optionButtons(directions, settings.reversed ? 'b' : '', 'reversed', 'two-columns')}
    <div class="stage-list">${STAGES.map(stageButton).join('')}</div>`;
}

function weatherPage() {
  const tyreNames = namesOf(TYRES);
  const best = translate(tyreNames[suggestTyre()]).toLowerCase();

  return `
    ${fieldLabel('Weather')}
    ${optionButtons(translateValues(WEATHERS), settings.weather, 'weather', 'four-columns')}
    ${fieldLabel('Time of day')}
    ${optionButtons(translateValues(TIMES_OF_DAY), settings.timeOfDay, 'time', 'four-columns')}
    ${fieldLabel('Tyres')}
    ${optionButtons(translateValues(tyreNames), settings.tyres, 'tyres')}
    <p class="advice">${translate('Best for these conditions: {b}.', { b: best })}</p>`;
}

function modePage() {
  const modes = MODES.map(
    ({ id, title, text }) => `
      <button data-mode="${id}" aria-pressed="${id === settings.mode}">
        <h3>${translate(title)}</h3>
        <small>${translate(text)}</small>
      </button>`
  );
  let options = '';

  if (settings.mode !== 'time') {
    options +=
      fieldLabel('Opponent level') +
      optionButtons(translateValues(namesOf(DIFFICULTY)), settings.level, 'level');
  }

  if (settings.mode === 'championship') {
    const lengths = [3, 4, STAGES.length].map(n => ['n' + n, translate('{n} stages', { n })]);
    options +=
      fieldLabel('Championship length') +
      optionButtons(Object.fromEntries(lengths), 'n' + settings.cupLength, 'length');
  }

  return `<div class="mode-list">${modes.join('')}</div>${options}`;
}

const PAGES = [
  { title: 'Car', render: carPage },
  { title: 'Stage', render: stagePage },
  { title: 'Weather', render: weatherPage },
  { title: 'Mode', render: modePage },
];

export function drawMenu() {
  const tabs = PAGES.map(
    ({ title }, i) =>
      `<button role="tab" data-tab="${i}" aria-selected="${i === settings.tab}">${translate(title)}</button>`
  );
  $('menu-tabs').innerHTML = tabs.join('');
  $('menu-page').innerHTML = (PAGES[settings.tab] || PAGES[0]).render();
  $('btn-start').disabled = starsNeeded(settings.car) > 0;
  $('btn-start').textContent = translate(settings.mode === 'championship' ? 'Start championship' : 'Start');
}

/** Loads the chosen stage; the menu stays open in the meantime. */
async function changeStage({ stage = settings.stage, reversed = settings.reversed }) {
  settings.reversed = reversed;

  if (stage !== settings.stage) {
    settings.stage = stage;
    if (!settings.customWeather) {
      settings.weather = STAGES[stage].weather;
      settings.timeOfDay = STAGES[stage].timeOfDay;
    }
  }

  drawMenu();
  $('loading').className = 'layer compact';
  await loadStage(settings.stage);
}

/** What the buttons of the menu do; the key is the name of their data attribute. */
const MENU_ACTIONS = {
  tab(value) {
    settings.tab = +value;
  },
  car(step) {
    settings.car = (settings.car + +step + CARS.length) % CARS.length;
    createPlayerCar();
  },
  paint(value) {
    settings.paint = +value;
    createPlayerCar();
  },
  unlock(id) {
    settings.unlocked[id] = 1;
    state.audio?.tone(880, 0.25, 0.14);
  },
  async stage(value) {
    if (+value !== settings.stage) {
      await changeStage({ stage: +value });
    }
  },
  async reversed(value) {
    if (!!value !== settings.reversed) {
      await changeStage({ reversed: !!value });
    }
  },
  weather(value) {
    settings.weather = value;
    settings.customWeather = true;
    setEnvironment(true);
    probeFull();
  },
  time(value) {
    settings.timeOfDay = value;
    settings.customWeather = true;
    setEnvironment(true);
    probeFull();
  },
  tyres(value) {
    settings.tyres = value;
  },
  mode(value) {
    settings.mode = value;
  },
  level(value) {
    settings.level = value;
  },
  length(value) {
    settings.cupLength = +value.slice(1);
  },
};

$('menu-tabs').onclick = $('menu-page').onclick = async event => {
  const button = event.target.closest('button');
  if (!button) {
    return;
  }

  unlockAudio();
  for (const [name, value] of Object.entries(button.dataset)) {
    await MENU_ACTIONS[name](value);
  }

  drawMenu();
  saveSettings();
};

export async function toMenu() {
  keepScreenOn(false);
  state.screen = 'menu';
  state.race = null;
  state.replay = null;
  state.championship = null;
  dropRival();
  state.lensOverlay.clear();
  state.particles.clear();
  state.playerTracks.clear();
  $('hud').hidden =
    $('pause-dialog').hidden =
    $('results-dialog').hidden =
    $('replay').hidden =
    $('service-dialog').hidden =
      true;
  $('menu').hidden = false;

  if (state.track.def !== currentStage()) {
    await loadStage(settings.stage);
  }
  if (state.screen !== 'menu') {
    return;
  }

  setEnvironment(true);
  createPlayerCar();
  probeFull();
  drawMenu();
  updateView();
}

function startChampionship() {
  const length = Math.min(settings.cupLength, STAGES.length);
  const all = STAGES.map((_, i) => i);
  // The short championship begins with the stage chosen in the menu.
  const order = length < 4 ? [settings.stage, ...all.filter(i => i !== settings.stage)] : all;

  state.championship = {
    index: 0,
    stages: order.slice(0, length),
    times: [],
    rivalTimes: RIVALS.map(() => []),
    carriedDamage: null,
    tyres: settings.tyres,
    previousChoice: [settings.stage, settings.weather, settings.timeOfDay],
  };
  return startCupStage();
}

$('btn-start').onclick = async () => {
  unlockAudio();
  const page = document.documentElement;
  if (touch && page.requestFullscreen && !document.fullscreenElement) {
    page.requestFullscreen().catch(() => {});
  }

  if (starsNeeded(settings.car)) {
    return;
  }

  if (settings.mode === 'championship') {
    await startChampionship();
  } else {
    startRace();
  }
};

$('btn-fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
      await screen.orientation.lock('landscape');
    }
  } catch (_) {}
};

if (!document.documentElement.requestFullscreen) {
  $('btn-fullscreen').hidden = true;
}
