// Tiling noise images, computed once when the game loads.
// Shaders and physics share them, so the puddles you see are the puddles you feel.
import { clamp, createRandom, lerp, smoothstep } from './math.js';

const ease = t => t * t * (3 - 2 * t);
const wrap = (i, n) => ((i % n) + n) % n;

/** Tiling value noise with `cells` cells per tile; the coordinates are 0 to 1 per tile. */
function tilingNoise(cells, seed) {
  const random = createRandom(seed);
  const grid = new Float32Array(cells * cells).map(() => random());
  const at = (i, j) => grid[wrap(j, cells) * cells + wrap(i, cells)];
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = ease(x - i);
    const fy = ease(y - j);
    return lerp(lerp(at(i, j), at(i + 1, j), fx), lerp(at(i, j + 1), at(i + 1, j + 1), fx), fy);
  };
}

/** Writes the normals of a height field into two or three channels of `out`. */
function writeNormals(out, size, heights, strength, channel = 0, withUp = true) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const right = heights[y * size + ((x + 1) % size)];
      const left = heights[y * size + ((x + size - 1) % size)];
      const below = heights[((y + 1) % size) * size + x];
      const above = heights[((y + size - 1) % size) * size + x];
      const dx = (right - left) * strength;
      const dy = (below - above) * strength;
      const length = Math.hypot(dx, dy, 1);
      out[i * 4 + channel] = 127.5 - (127.5 * dx) / length;
      out[i * 4 + channel + 1] = 127.5 - (127.5 * dy) / length;
      if (withUp) {
        out[i * 4 + 2] = 127.5 + 127.5 / length;
        out[i * 4 + 3] = 255;
      }
    }
  }
}

// ---------- 256 px: R large patches, G medium patches, B pebbles, A grain ----------

export const NOISE_SIZE = 256;
export const noisePixels = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
export const noiseNormalPixels = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);

function fractalLayer(cells, octaves, seed) {
  const layers = Array.from({ length: octaves }, (_, i) => tilingNoise(cells << i, seed + i));
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  let low = 9;
  let high = -9;
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      let sum = 0;
      let amplitude = 0.5;
      for (const layer of layers) {
        sum += amplitude * layer(x / NOISE_SIZE, y / NOISE_SIZE);
        amplitude *= 0.5;
      }
      out[y * NOISE_SIZE + x] = sum;
      low = Math.min(low, sum);
      high = Math.max(high, sum);
    }
  }
  return out.map(value => (value - low) / (high - low));
}

/** Round bumps, one per cell. */
function bumpLayer(cells, seed) {
  const random = createRandom(seed);
  const bumps = Array.from({ length: cells * cells }, () => [random(), random(), 0.55 + random() * 0.45]);
  const size = NOISE_SIZE / cells;
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const cellX = Math.floor(x / size);
      const cellY = Math.floor(y / size);
      let height = 0;
      for (let j = -1; j < 2; j++) {
        for (let i = -1; i < 2; i++) {
          const [offsetX, offsetY, radius] =
            bumps[((cellY + j + cells) % cells) * cells + ((cellX + i + cells) % cells)];
          const dx = (cellX + i + offsetX) * size - x;
          const dy = (cellY + j + offsetY) * size - y;
          const distance = Math.sqrt(dx * dx + dy * dy) / (size * 0.62 * radius);
          height = Math.max(height, 1 - distance * distance);
        }
      }
      out[y * NOISE_SIZE + x] = height;
    }
  }
  return out;
}

function buildNoise() {
  const large = fractalLayer(4, 5, 11);
  const medium = fractalLayer(16, 4, 31);
  const bumps = bumpLayer(30, 5);
  const grain = fractalLayer(64, 2, 71);
  const heights = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let i = 0; i < heights.length; i++) {
    noisePixels[i * 4] = large[i] * 255;
    noisePixels[i * 4 + 1] = medium[i] * 255;
    noisePixels[i * 4 + 2] = bumps[i] * 255;
    noisePixels[i * 4 + 3] = grain[i] * 255;
    heights[i] = bumps[i] * 1.1 + medium[i] * 1.6 + grain[i] * 0.35;
  }
  writeNormals(noiseNormalPixels, NOISE_SIZE, heights, 1.6);
}

/** Reads the 256 px texture the way a shader would: bilinear, repeating, 0 to 1. */
export function sampleNoise(u, v, channel) {
  const x = u * NOISE_SIZE - 0.5;
  const y = v * NOISE_SIZE - 0.5;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const at = (a, b) => noisePixels[((b & 255) * NOISE_SIZE + (a & 255)) * 4 + channel];
  return lerp(lerp(at(i, j), at(i + 1, j), x - i), lerp(at(i, j + 1), at(i + 1, j + 1), x - i), y - j) / 255;
}

// ---------- 512 px detail: R layered stones, G fine soil, B leaf litter, A grain ----------

export const DETAIL_SIZE = 512;
export const detailPixels = new Uint8Array(DETAIL_SIZE * DETAIL_SIZE * 4);
export const detailNormalPixels = new Uint8Array(DETAIL_SIZE * DETAIL_SIZE * 4);

const detailIndex = (x, y) =>
  ((Math.floor(y) + DETAIL_SIZE * 2) % DETAIL_SIZE) * DETAIL_SIZE +
  ((Math.floor(x) + DETAIL_SIZE * 2) % DETAIL_SIZE);

/** Heights of stones scattered on a grid; `density` is the chance that a cell holds a stone. */
function stoneLayer(cells, seed, density) {
  const random = createRandom(seed);
  const stones = Array.from({ length: cells * cells }, () => [
    random(),
    random(),
    Math.pow(random(), 1.7),
    random(),
  ]);
  const cell = DETAIL_SIZE / cells;
  const out = new Float32Array(DETAIL_SIZE * DETAIL_SIZE);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const [offsetX, offsetY, size, turn] = stones[j * cells + i];
      if (random() > density) {
        continue;
      }
      const centerX = (i + offsetX) * cell;
      const centerY = (j + offsetY) * cell;
      const radius = cell * (0.18 + 0.5 * size);
      const cos = Math.cos(turn * 6.28);
      const sin = Math.sin(turn * 6.28);
      const flatness = 0.55 + random() * 0.45;
      const reach = Math.ceil(radius);
      for (let y = -reach; y <= reach; y++) {
        for (let x = -reach; x <= reach; x++) {
          const u = (x * cos + y * sin) / radius;
          const v = (-x * sin + y * cos) / (radius * flatness);
          const inside = 1 - Math.pow(Math.abs(u), 2.6) - Math.pow(Math.abs(v), 2.6);
          if (inside > 0) {
            const at = detailIndex(centerX + x, centerY + y);
            out[at] = Math.max(out[at], Math.sqrt(inside) * (0.45 + 0.55 * size));
          }
        }
      }
    }
  }
  return out;
}

function leafLayer(random) {
  const out = new Float32Array(DETAIL_SIZE * DETAIL_SIZE);
  for (let k = 0; k < 900; k++) {
    const centerX = random() * DETAIL_SIZE;
    const centerY = random() * DETAIL_SIZE;
    const angle = random() * 6.28;
    const length = 7 + random() * 10;
    const width = length * (0.28 + random() * 0.2);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const shade = 0.4 + random() * 0.6;
    const reach = Math.ceil(length);
    for (let y = -reach; y <= reach; y++) {
      for (let x = -reach; x <= reach; x++) {
        const u = (x * cos + y * sin) / length;
        const v = (-x * sin + y * cos) / width;
        if (Math.abs(v) < (1 - u * u) * 0.95) {
          out[detailIndex(centerX + x, centerY + y)] = shade * (Math.abs(v) < 0.12 ? 0.7 : 1);
        }
      }
    }
  }
  return out;
}

function buildDetail() {
  const random = createRandom(303);
  const large = stoneLayer(26, 41, 0.55);
  const medium = stoneLayer(64, 42, 0.75);
  const small = stoneLayer(120, 43, 0.8);
  const leaves = leafLayer(random);
  const soil = [
    [8, 0.5],
    [17, 0.3],
    [37, 0.24],
    [79, 0.2],
    [161, 0.17],
  ].map(([cells, amplitude], i) => [tilingNoise(cells, 60 + i), amplitude]);
  const heights = new Float32Array(DETAIL_SIZE * DETAIL_SIZE);
  for (let y = 0; y < DETAIL_SIZE; y++) {
    for (let x = 0; x < DETAIL_SIZE; x++) {
      const i = y * DETAIL_SIZE + x;
      let fine = 0;
      for (const [noise, amplitude] of soil) {
        fine += noise(x / DETAIL_SIZE, y / DETAIL_SIZE) * amplitude;
      }
      fine /= 1.41;
      const stone = Math.max(large[i], medium[i] * 0.72, small[i] * 0.42);
      const grain = random();
      detailPixels[i * 4] = stone * 255;
      detailPixels[i * 4 + 1] = clamp((fine - 0.5) * 1.9 + 0.5, 0, 1) * 255;
      detailPixels[i * 4 + 2] = leaves[i] * 255;
      detailPixels[i * 4 + 3] = grain * 255;
      heights[i] = stone * 2.1 + fine * 3.4 + leaves[i] * 0.5 + grain * 0.16;
    }
  }
  writeNormals(detailNormalPixels, DETAIL_SIZE, heights, 1.15);
}

// ---------- 512 px soil: R cracks in dry soil, G folds in wet mud, B a tint per plate ----------
// The normals hold the cracks in RG and the folds in BA.

export const soilPixels = new Uint8Array(DETAIL_SIZE * DETAIL_SIZE * 4);
export const soilNormalPixels = new Uint8Array(DETAIL_SIZE * DETAIL_SIZE * 4);

/** Cracks between plates: returns the distance to the nearest crack and a random number per plate. */
function plates(cells, seed) {
  const random = createRandom(seed);
  const centers = Array.from({ length: cells * cells }, () => [random(), random(), random()]);
  const size = DETAIL_SIZE / cells;
  return (x, y) => {
    x = (x + DETAIL_SIZE * 2) % DETAIL_SIZE;
    y = (y + DETAIL_SIZE * 2) % DETAIL_SIZE;
    const cellX = (x / size) | 0;
    const cellY = (y / size) | 0;
    let nearest = 1e9;
    let second = 1e9;
    let id = 0;
    for (let j = -1; j < 2; j++) {
      for (let i = -1; i < 2; i++) {
        const [offsetX, offsetY, value] =
          centers[((cellY + j + cells) % cells) * cells + ((cellX + i + cells) % cells)];
        const dx = (cellX + i + offsetX) * size - x;
        const dy = (cellY + j + offsetY) * size - y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < nearest) {
          second = nearest;
          nearest = distance;
          id = value;
        } else if (distance < second) {
          second = distance;
        }
      }
    }
    return [(second - nearest) / size, id];
  };
}

function buildSoil() {
  const noise = (cells, seed) => {
    const sample = tilingNoise(cells, seed);
    return (x, y) => sample(wrap(x / DETAIL_SIZE, 1), wrap(y / DETAIL_SIZE, 1));
  };
  const [bendX, bendY, wobbleX, wobbleY, crackWidth] = [
    [7, 5],
    [7, 6],
    [23, 7],
    [23, 8],
    [6, 9],
  ].map(args => noise(...args));
  const [foldLarge, foldMedium, foldSmall, foldBendX, foldBendY, grain] = [
    [5, 20],
    [9, 21],
    [19, 22],
    [4, 23],
    [4, 24],
    [90, 25],
  ].map(args => noise(...args));
  const largePlates = plates(8, 81);
  const smallPlates = plates(19, 82);
  const ridge = value => 1 - Math.abs(2 * value - 1);
  const crackHeights = new Float32Array(DETAIL_SIZE * DETAIL_SIZE);
  const foldHeights = new Float32Array(DETAIL_SIZE * DETAIL_SIZE);
  for (let y = 0; y < DETAIL_SIZE; y++) {
    for (let x = 0; x < DETAIL_SIZE; x++) {
      const i = y * DETAIL_SIZE + x;
      const bentX = x + (bendX(x, y) - 0.5) * 70 + (wobbleX(x, y) - 0.5) * 22;
      const bentY = y + (bendY(x, y) - 0.5) * 70 + (wobbleY(x, y) - 0.5) * 22;
      const [edge, plate] = largePlates(bentX, bentY);
      const [fineEdge] = smallPlates(bentX, bentY);
      const deep = smoothstep(0.045 + 0.07 * crackWidth(x, y), 0.008, edge);
      const fine = smoothstep(0.075, 0.015, fineEdge) * smoothstep(0.35, 0.7, wobbleX(y, x)) * 0.62;
      const crack = Math.max(deep, fine);
      const rim = smoothstep(0.22, 0.05, edge) * 0.25;
      const u = x + (foldBendX(x, y) - 0.5) * 210;
      const v = y + (foldBendY(x, y) - 0.5) * 130;
      const fold =
        Math.pow(ridge(foldLarge(u, v * 2)), 2.2) * 0.55 +
        Math.pow(ridge(foldMedium(u, v * 2)), 2) * 0.3 +
        ridge(foldSmall(u, v * 2)) * 0.15;
      soilPixels[i * 4] = crack * 255;
      soilPixels[i * 4 + 1] = clamp(fold, 0, 1) * 255;
      soilPixels[i * 4 + 2] = plate * 255;
      soilPixels[i * 4 + 3] = 255;
      crackHeights[i] = -crack * 3.2 + rim * 1.4 + grain(x, y) * 0.35;
      foldHeights[i] = fold * 9;
    }
  }
  writeNormals(soilNormalPixels, DETAIL_SIZE, crackHeights, 0.55, 0, false);
  writeNormals(soilNormalPixels, DETAIL_SIZE, foldHeights, 0.9, 2, false);
}

buildNoise();
buildDetail();
buildSoil();
