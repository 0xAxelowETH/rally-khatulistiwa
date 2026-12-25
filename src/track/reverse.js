// Road curvature from the corner list, and reversed versions of the stages.
import { translate } from '../core/i18n.js';
import { SAMPLE_STEP } from './constants.js';
import { STAGES } from './stages.js';

/** Samples of straight road before the first and after the last corner. */
export const PADDING = 30;

/** Curvature per sample from the list of corners, with a short straight at both ends. */
export function curvatureFromCorners(seq) {
  const rawCurvature = Array(PADDING).fill(0);
  for (const t of seq.split(' ')) {
    const c = t[0];
    const [a, b] = t.slice(1).split(':').map(Number);
    const len = c === 's' ? a : (a * b * Math.PI) / 180;
    const k = c === 's' ? 0 : (c === 'l' ? 1 : -1) / a;
    const n = Math.max(1, Math.round(len / SAMPLE_STEP));

    for (let i = 0; i < n; i++) {
      rawCurvature.push((k * len) / (n * SAMPLE_STEP));
    }
  }

  return rawCurvature.concat(Array(PADDING).fill(0));
}

const REVERSED_STAGES = new Map();

/**
 * The reversed stage uses the same road and terrain: start and finish swap, and every placement (mud,
 * rivers, zones, cliffs) is mirrored.
 */
function reverseStage(d) {
  const L = (curvatureFromCorners(d.seq).length - 1) * SAMPLE_STEP;
  const s = v => L - Math.round(v / SAMPLE_STEP) * SAMPLE_STEP;
  const rg = (l, ...tg) =>
    l && l.map(q => [s(q[1]), s(q[0]), ...q.slice(2).map((v, i) => (tg.includes(i) ? -v : v))]).reverse();
  return Object.defineProperty(
    {
      ...d,
      source: d,
      reversed: true,
      id: d.id + '-reversed',
      climb: -d.climb,
      climb0: d.climb,
      crest: d.crest.map(([a, ...r]) => [s(a), ...r]).reverse(),
      ford: d.ford.map(s).reverse(),
      bridge: d.bridge.map(s).reverse(),
      mud: rg(d.mud),
      zone: rg(d.zone),
      flood: d.flood && [s(d.flood[1]), s(d.flood[0])],
      wall: rg(d.wall, 0),
      high: d.high && d.high.map(([a, h]) => [L - a, h]).reverse(),
      terraces: d.terraces && { s: [s(d.terraces.s[1]), s(d.terraces.s[0])], rim: rg(d.terraces.rim, 0) },
      pond: d.pond && { ...d.pond, s: [s(d.pond.s[1]), s(d.pond.s[0])] },
      openings: rg(d.openings, 0),
      village: d.village && d.village.map(s).reverse(),
      waterfall: d.waterfall && { ...d.waterfall, s: s(d.waterfall.s), side: -d.waterfall.side },
      buildings:
        d.buildings && d.buildings.map(g => ({ ...g, f: 1 - g.f, ...(g.side && { side: -g.side }) })),
      decorations:
        d.decorations &&
        d.decorations.map(([t, a, b, r, ...q]) => [t, s(a), -b, r + Math.PI, ...q]).reverse(),
    },
    'name',
    { get: () => d.name + ' (' + translate('reverse') + ')', enumerable: true }
  );
}

// Some stages are described from bottom to top but driven downhill.
for (let i = 0; i < STAGES.length; i++) {
  const d = STAGES[i];
  if (!d.downhill) {
    continue;
  }

  const q = reverseStage(d);
  Object.defineProperty(q, 'name', { value: d.name, enumerable: true });
  Object.assign(q, { id: d.id, reversed: false });
  REVERSED_STAGES.set(
    q,
    Object.defineProperty({ ...d, id: d.id + '-reversed', reversed: true }, 'name', {
      get: () => d.name + ' (' + translate('reverse') + ')',
      enumerable: true,
    })
  );
  STAGES[i] = q;
}

/** Definition of stage `i` in the chosen direction. */
export function getStage(i, reversed) {
  const d = STAGES[i];
  if (!reversed || !d) {
    return d;
  }

  if (!REVERSED_STAGES.has(d)) {
    REVERSED_STAGES.set(d, reverseStage(d));
  }

  return REVERSED_STAGES.get(d);
}
