import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLegacySave } from '../src/game/legacy-save.js';

const reader = files => key => files[key] || {};

test('a save from before version 1.0 keeps its records and settings', () => {
  const result = readLegacySave(
    reader({
      'rally-khatulistiwa-1': {
        car: 2,
        trk: 4,
        wx: 'badai',
        tm: 'malam',
        mode: 'juara',
        q: 'tinggi',
        ban: 'lumpur',
        vol: { mesin: 0.5, ban: 0.6, alam: 0.7 },
        buka: { badak: 1 },
        bahasa: 'id',
        best: { 'sawit-b': { t: 118.2, sp: [30, 60, 90], car: 2, m: 1 }, unknown: { t: 1 } },
      },
      'rally-khatulistiwa-1-hantu': { rimba: { car: 0, d: [1, 2, 3] } },
    })
  );

  assert.equal(result.settings.stage, 4);
  assert.equal(result.settings.weather, 'storm');
  assert.equal(result.settings.timeOfDay, 'night');
  assert.equal(result.settings.mode, 'championship');
  assert.equal(result.settings.quality, 'high');
  assert.equal(result.settings.tyres, 'mud');
  assert.deepEqual(result.settings.volume, { engine: 0.5, tyres: 0.6, nature: 0.7 });
  assert.deepEqual(result.settings.unlocked, { badak: 1 });
  assert.deepEqual(result.settings.best, {
    'palm-reversed': { time: 118.2, splits: [30, 60, 90], medal: 1, car: 2 },
  });
  assert.deepEqual(result.ghosts, { jungle: { car: 0, samples: [1, 2, 3] } });
});

test('without an old save there is nothing to convert', () => {
  assert.equal(readLegacySave(reader({})), null);
});
