// Small maps of a stage for the menu and the race display.
import { Track } from '../track/track.js';

/** The menu needs the course of a stage before the stage itself is loaded. */
const tracks = new Map();

export function trackOf(stage) {
  if (!tracks.has(stage)) {
    tracks.set(stage, new Track(stage));
  }

  return tracks.get(stage);
}

/**
 * Returns a function that maps world coordinates into a box of `width` by `height` pixels. The stage is
 * turned so that it runs along the longer side.
 */
export function fitTrack(track, width, height, margin) {
  const last = track.n - 1;
  const angle =
    Math.atan2(track.x[last] - track.x[0], track.z[last] - track.z[0]) + (width > height ? Math.PI / 2 : 0);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turn = (x, z) => [-(x * cos - z * sin), -(x * sin + z * cos)];

  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 0; i <= last; i += 4) {
    const [x, y] = turn(track.x[i], track.z[i]);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }

  const scale = Math.min((width - 2 * margin) / (right - left), (height - 2 * margin) / (bottom - top));
  return (worldX, worldZ) => {
    const [x, y] = turn(worldX, worldZ);
    return [width / 2 + (x - (left + right) / 2) * scale, height / 2 + (y - (top + bottom) / 2) * scale];
  };
}

export function stageOutline(stage, width = 64, height = 46) {
  const track = trackOf(stage);
  const toMap = fitTrack(track, width, height, 5);
  const points = [];

  for (let i = 0; i < track.n; i += 12) {
    const [x, y] = toMap(track.x[i], track.z[i]);
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  return `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true"><polyline points="${points.join(' ')}"/></svg>`;
}
