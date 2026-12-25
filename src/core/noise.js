// 2D value noise in world space (never repeats).
import { createRandom, lerp } from './math.js';

const permutation = new Uint8Array(512);
const values = new Float32Array(256);

{
  const random = createRandom(77);
  for (let i = 0; i < 256; i++) {
    permutation[i] = i;
    values[i] = random();
  }
  for (let i = 255; i > 0; i--) {
    const j = (random() * (i + 1)) | 0;
    [permutation[i], permutation[j]] = [permutation[j], permutation[i]];
  }
  for (let i = 0; i < 256; i++) {
    permutation[i + 256] = permutation[i];
  }
}

const fade = t => t * t * t * (t * (t * 6 - 15) + 10);

/** Noise value from 0 to 1. */
export function noise2D(x, y) {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  const u = fade(x - cellX);
  const v = fade(y - cellY);
  const x0 = cellX & 255;
  const x1 = (cellX + 1) & 255;
  const row0 = permutation[cellY & 255];
  const row1 = permutation[(cellY + 1) & 255];
  const a = values[permutation[x0 + row0]];
  const b = values[permutation[x1 + row0]];
  const c = values[permutation[x0 + row1]];
  const d = values[permutation[x1 + row1]];
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** Several octaves of noise added together, from 0 to 1. */
export function fractalNoise(x, y, octaves) {
  let sum = 0;
  let amplitude = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * noise2D(x, y);
    total += amplitude;
    amplitude *= 0.5;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
  }
  return sum / total;
}
