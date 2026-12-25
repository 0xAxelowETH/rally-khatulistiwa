// Player settings and records, stored in the browser.
import { setLanguage } from '../core/i18n.js';
import { clamp } from '../core/math.js';
import { CARS } from '../physics/cars.js';
import { STAGES } from '../track/stages.js';
import { readLegacySave } from './legacy-save.js';
import { DIFFICULTY, TYRES } from './rules.js';

const SETTINGS_KEY = 'rally-khatulistiwa';

// The ghost recordings (hundreds of KB) are stored on their own, so a tap in the menu does not rewrite them.
const GHOSTS_KEY = 'rally-khatulistiwa-ghosts';

const DEFAULTS = {
  car: 0,
  paint: 0,
  stage: 0,
  reversed: false,
  weather: 'dynamic',
  timeOfDay: 'noon',
  customWeather: false,
  mode: 'time',
  level: 'medium',
  tyres: 'mixed',
  cupLength: 4,
  camera: 0,
  volume: { engine: 0.8, tyres: 0.8, nature: 0.8 },
  steer: 'buttons',
  autoThrottle: false,
  coDriver: true,
  brakeCue: true,
  quality: 'auto',
  damage: 'medium',
  language: 'en',
  unlocked: {},
  best: {},
};

const CHOICES = {
  weather: ['clear', 'overcast', 'rain', 'storm', 'fog', 'smoke', 'dynamic'],
  timeOfDay: ['morning', 'noon', 'dusk', 'night'],
  mode: ['time', 'duel', 'championship'],
  level: Object.keys(DIFFICULTY),
  tyres: Object.keys(TYRES),
  steer: ['buttons', 'slide'],
  quality: ['auto', 'low', 'medium', 'high'],
  damage: ['cosmetic', 'medium', 'realistic'],
  language: ['en', 'id'],
};

const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

function readJson(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    return isPlainObject(value) ? value : {};
  } catch (_) {
    return {};
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {
    // Private mode or full storage: the game still runs, only nothing is remembered.
  }
}

function load() {
  const saved = readJson(SETTINGS_KEY);
  if (Object.keys(saved).length) {
    return { ...saved, ghosts: readJson(GHOSTS_KEY) };
  }

  const legacy = readLegacySave(readJson);
  return legacy ? { ...legacy.settings, ghosts: legacy.ghosts } : {};
}

/** Current settings and records. `tab` is the open menu tab and is not stored. */
export const settings = { tab: 0, ghosts: {}, ...structuredClone(DEFAULTS), ...load() };

/** A damaged or outdated save must not break the game. */
function repairSettings() {
  settings.car = clamp(settings.car | 0, 0, CARS.length - 1);
  settings.paint = clamp(settings.paint | 0, 0, 40);
  settings.stage = clamp(settings.stage | 0, 0, STAGES.length - 1);
  settings.camera = clamp(settings.camera | 0, 0, 4);
  settings.cupLength = clamp(settings.cupLength | 0, 3, STAGES.length);

  for (const [name, choices] of Object.entries(CHOICES)) {
    if (!choices.includes(settings[name])) {
      settings[name] = DEFAULTS[name];
    }
  }

  for (const name of ['best', 'ghosts', 'unlocked']) {
    if (!isPlainObject(settings[name])) {
      settings[name] = {};
    }
  }

  const volume = settings.volume || {};
  settings.volume = Object.fromEntries(
    Object.entries(DEFAULTS.volume).map(([name, initial]) => [
      name,
      Number.isFinite(volume[name]) ? clamp(volume[name], 0, 1.2) : initial,
    ])
  );

  for (const [id, record] of Object.entries(settings.best)) {
    if (!record || !Number.isFinite(record.time)) {
      delete settings.best[id];
    }
  }

  for (const [id, ghost] of Object.entries(settings.ghosts)) {
    if (!ghost || !Array.isArray(ghost.samples) || ghost.samples.length < 12 || !CARS[ghost.car]) {
      delete settings.ghosts[id];
    }
  }
}

repairSettings();
setLanguage(settings.language);

export function saveSettings() {
  writeJson(SETTINGS_KEY, Object.fromEntries(Object.keys(DEFAULTS).map(name => [name, settings[name]])));
}

export function saveGhosts() {
  writeJson(GHOSTS_KEY, settings.ghosts);
}
