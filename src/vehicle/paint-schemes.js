// Paint schemes of each car.
import * as THREE from 'three';
import { FALLBACK_PAINTS } from './fallback/body-shapes.js';

export function hexToLinear(h) {
  const color = new THREE.Color(h);
  return [color.r, color.g, color.b];
}

/** Paint schemes: display name, light, dark, main, accent, rim colour. */
export const PAINT_SCHEMES = {
  emerald: ['Emerald', '#F4F0E4', '#0A1F1B', '#0FA37A', '#FF7A2F', '#A9603A'],
  hornbill: ['Hornbill', '#EFEAE0', '#0B2B34', '#FF5418', '#18C2B0', '#ECEAE4'],
  violet: ['Violet', '#F6E9DF', '#1C1446', '#E3234E', '#FFB02A', '#A87326'],
  leaf: ['Leaf', '#F1F3EA', '#1B2124', '#A9EB12', '#F1F3EA', '#2A2F33'],
  ember: ['Ember', '#C9CCCE', '#121316', '#E4121D', '#FFFFFF', '#E6E6E6'],
  ocean: ['Ocean', '#EEF3F5', '#0A1A3A', '#0B74E0', '#2AD4DE', '#EEF1F2'],
  sun: ['Sun', '#F4F1E6', '#14181F', '#FFC01A', '#E8432A', '#22262B'],
};

/** The schemes of every car, in menu order. */
export const CAR_SCHEMES = {
  rimba: ['hornbill', 'violet', 'leaf', 'ember'],
  elang: ['violet', 'hornbill', 'ember', 'leaf'],
  badak: ['leaf', 'ocean', 'ember', 'sun'],
  kancil: ['sun', 'ember', 'ocean', 'hornbill'],
  ajag: ['emerald', 'hornbill', 'ember', 'sun'],
};

/** Per car: the three colours of a scheme that are most visible on it. */
const SWATCH_COLOR = {
  rimba: [1, 2, 3],
  elang: [2, 3, 1],
  badak: [2, 3, 1],
  kancil: [3, 2, 4],
  ajag: [3, 2, 1],
};

/** The paints a car can have: name, main colour and the colours of its button in the menu. */
export function getPaintSchemes(carId) {
  if (!CAR_SCHEMES[carId]) {
    return FALLBACK_PAINTS.map(([light, main], i) => ({
      name: `Paint ${i + 1}`,
      mainColor: main,
      swatch: [light, main],
    }));
  }

  return CAR_SCHEMES[carId].map(id => {
    const scheme = PAINT_SCHEMES[id];
    return { name: scheme[0], mainColor: scheme[3], swatch: SWATCH_COLOR[carId].map(i => scheme[i]) };
  });
}
