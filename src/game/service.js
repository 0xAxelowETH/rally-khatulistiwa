// Service park between championship stages.
import { translate } from '../core/i18n.js';
import { DamageRecord } from '../physics/damage-record.js';
import { STAGES } from '../track/stages.js';
import { startCupStage } from './championship.js';
import { damagePlan } from './hud.js';
import { currentStage, suggestTyre } from './progress.js';
import { TYRES } from './rules.js';
import { state } from './state.js';
import { $ } from './utils.js';
import { actionButton, fieldLabel, optionButtons, translateValues } from './widgets.js';

const SERVICE_BUDGET = 30;
const PENALTY_PER_MINUTE = 10;
const PANELS = ['bonnet', 'frontBumper', 'rearBumper', 'wing', 'leftMirror', 'rightMirror'];

/** Car being serviced, the jobs it needs and the ids of the chosen ones. */
let service = null;

const sum = values => values.reduce((total, value) => total + value, 0);

/** Every repair: when it is needed, how long it takes and how much of the total damage it removes. */
const REPAIRS = {
  tyres: {
    label: 'Replace flat tyre',
    isNeeded: ({ damageRecord }) => sum(damageRecord.tyres) > 0,
    minutes: ({ damageRecord }) => 4 * sum(damageRecord.tyres),
    share: 0.03,
    apply({ damageRecord }) {
      damageRecord.tyres = [0, 0, 0, 0];
    },
  },
  engine: {
    label: 'Engine and radiator',
    isNeeded: ({ damageRecord }) => damageRecord.engine > 0.03,
    minutes: ({ damageRecord }) => Math.ceil(4 + damageRecord.engine * 18),
    share: 0.22,
    apply({ damageRecord }) {
      damageRecord.engine = 0;
    },
  },
  suspension: {
    label: 'Suspension',
    isNeeded: ({ damageRecord }) => sum(damageRecord.suspension) > 0.08,
    minutes: ({ damageRecord }) => Math.ceil(3 + sum(damageRecord.suspension) * 7),
    share: 0.16,
    apply({ damageRecord }) {
      damageRecord.suspension = [0, 0, 0, 0];
    },
  },
  steering: {
    label: 'Steering alignment',
    isNeeded: ({ damageRecord }) => Math.abs(damageRecord.steering) > 0.005,
    minutes: () => 5,
    share: 0.05,
    apply({ damageRecord }) {
      damageRecord.steering = 0;
    },
  },
  lamps: {
    label: 'Lights',
    isNeeded: ({ damageRecord }) => damageRecord.lamps.some(lamp => !lamp),
    minutes: ({ damageRecord }) => 2 * damageRecord.lamps.filter(lamp => !lamp).length,
    share: 0.04,
    apply({ damageRecord }) {
      damageRecord.lamps = [1, 1, 1, 1];
      damageRecord.lampDamage = [0, 0, 0, 0];
    },
  },
  panels: {
    label: 'Bumpers, bonnet and wing',
    isNeeded: ({ damageRecord }) => PANELS.some(panel => damageRecord[panel]),
    minutes: ({ damageRecord }) => 2 + 3 * PANELS.filter(panel => damageRecord[panel]).length,
    share: 0.1,
    apply({ damageRecord }) {
      for (const panel of PANELS) {
        damageRecord[panel] = 0;
      }

      damageRecord.energy.front = Math.min(damageRecord.energy.front, 3);
      damageRecord.energy.rear = Math.min(damageRecord.energy.rear, 3);
    },
  },
  bodywork: {
    label: 'Dents and paint',
    isNeeded: ({ impactLog, damage }) => impactLog.length > 0 && damage > 0.5,
    minutes: ({ damage }) => Math.ceil(4 + damage * 0.16),
    share: 0.4,
    apply(car) {
      car.impactLog = [];
      car.damageRecord.energy.left = car.damageRecord.energy.right = 0;
    },
  },
};

function listJobs(car) {
  return Object.entries(REPAIRS)
    .filter(([, repair]) => repair.isNeeded(car))
    .map(([id, repair]) => ({ id, label: repair.label, minutes: repair.minutes(car) }));
}

/** Takes jobs in order of importance as long as they fit into the time. */
function pickRepairs() {
  let used = 0;
  service.picked = new Set();

  for (const job of service.jobs) {
    if (used + job.minutes <= SERVICE_BUDGET) {
      service.picked.add(job.id);
      used += job.minutes;
    }
  }
}

function minutesUsed() {
  return sum(service.jobs.filter(job => service.picked.has(job.id)).map(job => job.minutes));
}

function repairView() {
  const used = minutesUsed();
  const extra = Math.max(0, used - SERVICE_BUDGET);
  const barWidth = Math.min(100, (used / SERVICE_BUDGET) * 100);
  const jobs = service.jobs.map(
    job => `
      <button role="checkbox" aria-checked="${service.picked.has(job.id)}" data-job="${job.id}">
        <i></i><span>${translate(job.label)}</span><b>${job.minutes} ${translate('min')}</b>
      </button>`
  );
  const note = [translate('{a} of {b} minutes used', { a: used, b: SERVICE_BUDGET })];
  if (extra) {
    note.push(translate('{d} second penalty', { d: extra * PENALTY_PER_MINUTE }));
  }

  return `
    <div class="service-layout">
      <div class="damage-view">${damagePlan(service.car.damageRecord)}</div>
      <div class="repair-list">${jobs.join('')}</div>
    </div>
    <div class="time-budget">
      <i style="width:${barWidth}%;${extra ? 'background:#d3200f' : ''}"></i>
    </div>
    <p class="budget-note">${note.join(', ')}</p>`;
}

function drawService() {
  const { championship } = state;
  const stageIndex = championship.stages[championship.index + 1];
  const stage = currentStage(stageIndex);
  const hasJobs = service.jobs.length > 0;
  const tyreNames = Object.fromEntries(Object.entries(TYRES).map(([id, [name]]) => [id, name]));
  const bestTyre = tyreNames[suggestTyre(stage, STAGES[stageIndex].weather)];
  const intro = hasJobs
    ? translate('You have {a} minutes. Every extra minute costs a 10-second penalty.', { a: SERVICE_BUDGET })
    : translate('Your car is in perfect shape. Nothing to repair.');

  $('service-body').innerHTML = `
    <h2>${translate('Service')}</h2>
    <p>${translate('Next: {t}', { t: translate(stage.name) })}. ${intro}</p>
    ${hasJobs ? repairView() : ''}
    ${fieldLabel('Tyres for the next stage')}
    ${optionButtons(translateValues(tyreNames), championship.tyres, 'tyres')}
    <p class="advice">
      ${translate('Best for these conditions: {b}.', { b: translate(bestTyre).toLowerCase() })}
    </p>
    <div class="button-row">
      ${actionButton('continue', translate(hasJobs ? 'Repair and continue' : 'Next stage'))}
      ${hasJobs ? actionButton('auto', translate('Auto select'), 'btn btn-light') : ''}
    </div>`;
}

export function openService() {
  const car = state.championship.carriedDamage || {
    damageRecord: new DamageRecord(),
    impactLog: [],
    damage: 0,
  };
  service = { car, jobs: listJobs(car), picked: new Set() };
  pickRepairs();
  drawService();
  $('results-dialog').hidden = true;
  $('service-dialog').hidden = false;
}

/** 0: a tool is put away, 1: a tool is picked up, 2: the work is done. */
function playSound(kind) {
  state.audio?.service?.(kind);
}

function toggleJob(id) {
  if (!service.picked.delete(id)) {
    service.picked.add(id);
  }

  playSound(service.picked.has(id) ? 1 : 0);
}

function finishService() {
  const { championship } = state;
  const { car, jobs, picked } = service;
  const extra = Math.max(0, minutesUsed() - SERVICE_BUDGET);
  const isComplete = jobs.every(job => picked.has(job.id));
  const repaired = sum([...picked].map(id => REPAIRS[id].share));

  championship.penalty = (championship.penalty || 0) + extra * PENALTY_PER_MINUTE;
  car.damage *= isComplete ? 0 : Math.max(0, 1 - repaired);
  for (const id of picked) {
    REPAIRS[id].apply(car);
  }

  championship.carriedDamage = car;
  championship.index++;
  playSound(2);
  $('service-dialog').hidden = true;
  startCupStage();
}

$('service-body').onclick = event => {
  const { dataset } = event.target.closest('button') || {};
  if (!dataset) {
    return;
  }

  if (dataset.action === 'continue') {
    finishService();
    return;
  }

  if (dataset.job) {
    toggleJob(dataset.job);
  }
  if (dataset.tyres) {
    state.championship.tyres = dataset.tyres;
  }
  if (dataset.action === 'auto') {
    pickRepairs();
  }

  drawService();
};
