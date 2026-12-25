// Current stage, medals, unlocked cars and tyre advice.
import { CARS } from '../physics/cars.js';
import { getStage } from '../track/reverse.js';
import { PAR_TIMES, UNLOCK_STARS } from './rules.js';
import { settings } from './settings.js';
import { state } from './state.js';

export function currentStage(i = settings.stage) {
  return getStage(i, settings.reversed);
}

export function isDriving() {
  return state.screen === 'race' || state.screen === 'replay';
}

export function parTimes(id) {
  return PAR_TIMES[id] || PAR_TIMES[id.replace(/-reversed$/, '')] || [120, 132];
}

/** Stars: gold 3, silver 2, bronze 1 for every stage and direction. */
export function medalOf(id, b) {
  return b.medal ?? [1.07, 1.17, 1.34].findIndex(k => b.time <= parTimes(id)[0] * k);
}

export function countStars() {
  return Object.entries(settings.best).reduce((a, [id, b]) => {
    const m = medalOf(id, b);
    return a + (m < 0 || m > 2 ? 0 : 3 - m);
  }, 0);
}

export function starsNeeded(i) {
  const id = CARS[i].id;
  const n = UNLOCK_STARS[id];
  return n && !settings.unlocked[id] && countStars() < n ? n : 0;
}

/** Rain to expect, from 0 to 1. */
const EXPECTED_RAIN = { rain: 0.5, storm: 0.6, dynamic: 0.32, fog: 0.1 };

/** Best tyres for the mud on a stage and its weather. */
export function suggestTyre(stage = currentStage(), weather = settings.weather) {
  const mud = stage.mud.reduce((sum, [from, to, depth]) => sum + (to - from) * depth, 0) / 2700;
  const wetness = mud + (EXPECTED_RAIN[weather] || 0);
  return wetness > 0.55 ? 'mud' : wetness > 0.22 ? 'mixed' : 'dry';
}
