// Features of the page that hosts the game. On an ordinary web server these are plain browser functions;
// inside a Claude artifact, saving files and handing the menu state to a new version go through the host.

const claude = window.claude;
let downloads = null;

if (claude?.use) {
  claude
    .use('downloads')
    .then(service => {
      downloads = service;
    })
    .catch(() => {});
}

/** False when the host blocks downloads; the player can then still save a picture with a long press. */
export function canSaveFiles() {
  return !claude || !!downloads;
}

export async function saveFile(blob, filename) {
  if (downloads) {
    await downloads.save({ filename, data: blob });
    return;
  }

  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/**
 * Calls `start` with the state that `takeSnapshot` returned in the previous version of the page, or with
 * an empty object on a normal page load.
 */
export function startWithSnapshot(takeSnapshot, start) {
  const hot = claude?.hot;
  hot?.snapshot?.(takeSnapshot);

  if (hot?.ready) {
    hot.ready(start);
  } else {
    start(hot?.data || {});
  }
}
