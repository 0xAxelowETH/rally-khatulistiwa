// Keeps the screen on during a race.

let wakeLock = null;
let wantsWakeLock = false;

export async function keepScreenOn(v) {
  wantsWakeLock = v;
  try {
    if (v && !wakeLock && navigator.wakeLock && !document.hidden) {
      const j = await navigator.wakeLock.request('screen');
      if (!wantsWakeLock || wakeLock) {
        return j.release();
      }

      wakeLock = j;
      j.addEventListener('release', () => {
        if (wakeLock === j) {
          wakeLock = null;
        }
      });
    } else if (!v && wakeLock) {
      const j = wakeLock;
      wakeLock = null;
      await j.release();
    }
  } catch (_) {}
}
