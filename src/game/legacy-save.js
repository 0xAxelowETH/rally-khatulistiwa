// Converts saves made before version 1.0, which used other keys and field names.

const OLD_KEY = 'rally-khatulistiwa-1';
const OLD_GHOSTS_KEY = OLD_KEY + '-hantu';

const FIELDS = {
  car: 'car',
  paint: 'paint',
  trk: 'stage',
  own: 'customWeather',
  cam: 'camera',
  auto: 'autoThrottle',
  nav: 'coDriver',
  cue: 'brakeCue',
  balik: 'reversed',
  buka: 'unlocked',
  panjang: 'cupLength',
};

const CHOICES = {
  wx: [
    'weather',
    {
      cerah: 'clear',
      mendung: 'overcast',
      hujan: 'rain',
      badai: 'storm',
      kabut: 'fog',
      asap: 'smoke',
      dinamis: 'dynamic',
    },
  ],
  tm: ['timeOfDay', { pagi: 'morning', siang: 'noon', senja: 'dusk', malam: 'night' }],
  mode: ['mode', { waktu: 'time', duel: 'duel', juara: 'championship' }],
  level: ['level', { mudah: 'easy', sedang: 'medium', pro: 'pro' }],
  steer: ['steer', { tombol: 'buttons', geser: 'slide' }],
  q: ['quality', { auto: 'auto', rendah: 'low', sedang: 'medium', tinggi: 'high' }],
  rusak: ['damage', { tampilan: 'cosmetic', sedang: 'medium', nyata: 'realistic' }],
  ban: ['tyres', { kering: 'dry', campur: 'mixed', lumpur: 'mud' }],
};

const STAGE_IDS = {
  sawit: 'palm',
  merah: 'red-earth',
  teh: 'tea',
  pesisir: 'coast',
  rimba: 'jungle',
  tambang: 'quarry',
};

const newStageId = id => {
  const reversed = id.endsWith('-b');
  const name = STAGE_IDS[reversed ? id.slice(0, -2) : id];
  return name && name + (reversed ? '-reversed' : '');
};

/** Applies `convert` to every entry and files it under the new stage id. */
function convertByStage(entries, convert) {
  const result = {};
  for (const [id, entry] of Object.entries(entries || {})) {
    const stageId = newStageId(id);
    if (stageId && entry) {
      result[stageId] = convert(entry);
    }
  }
  return result;
}

/** Returns `{ settings, ghosts }` in the current format, or null if there is no old save. */
export function readLegacySave(readJson) {
  const old = readJson(OLD_KEY);
  if (!Object.keys(old).length) {
    return null;
  }

  const settings = {};
  for (const [from, to] of Object.entries(FIELDS)) {
    if (from in old) {
      settings[to] = old[from];
    }
  }

  for (const [from, [to, values]] of Object.entries(CHOICES)) {
    if (values[old[from]]) {
      settings[to] = values[old[from]];
    }
  }

  if (old.vol) {
    settings.volume = { engine: old.vol.mesin, tyres: old.vol.ban, nature: old.vol.alam };
  }

  settings.best = convertByStage(old.best, ({ t, sp, m, car }) => ({ time: t, splits: sp, medal: m, car }));
  const ghosts = convertByStage(readJson(OLD_GHOSTS_KEY), ({ car, d }) => ({ car, samples: d }));

  return { settings, ghosts };
}
