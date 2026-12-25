// Championship: several stages in a row.
import { STAGES } from '../track/stages.js';
import { loadStage } from './loading.js';
import { currentStage } from './progress.js';
import { startRace } from './race.js';
import { settings } from './settings.js';
import { state } from './state.js';
import { $ } from './utils.js';

export async function startCupStage() {
  const championship = state.championship;
  const i = championship.stages[championship.index];
  const d = currentStage(i);
  $('menu').hidden = true;
  $('loading').className = 'layer';
  settings.weather = STAGES[i].weather;
  settings.timeOfDay = STAGES[i].timeOfDay;

  if (state.track.def !== d) {
    await loadStage(i);
  }

  startRace();
}

export function leaveChampionship() {
  if (!state.championship) {
    return;
  }

  [settings.stage, settings.weather, settings.timeOfDay] = state.championship.previousChoice;
}
