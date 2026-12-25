// Small helpers of the user interface.

export function $(id) {
  return document.getElementById(id);
}

export function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

/** Seconds as minutes and seconds, for example 83.46 -> "1:23.5". */
export function formatTime(seconds, decimals = 1) {
  if (seconds == null) {
    return '–';
  }

  // Rounded first, so that 59.97 becomes 1:00.0 and not 0:60.0.
  const rounded = Number(seconds.toFixed(decimals));
  const minutes = Math.floor(rounded / 60);
  const rest = (rounded - minutes * 60).toFixed(decimals);
  return minutes + ':' + rest.padStart(decimals ? 3 + decimals : 2, '0');
}

export const touch = matchMedia('(hover:none), (pointer:coarse)').matches;
