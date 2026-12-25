import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CoDriver, findClip } from '../src/audio/co-driver.js';
import { SOUND_CLIPS } from '../src/audio/sound-clips.js';
import { INDONESIAN } from '../src/core/locale-id.js';
import { getStage } from '../src/track/reverse.js';
import { STAGES } from '../src/track/stages.js';
import { Track } from '../src/track/track.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function sourceFiles() {
  const entries = await readdir(join(ROOT, 'src'), { recursive: true });
  return entries.filter(name => name.endsWith('.js')).map(name => join(ROOT, 'src', name));
}

test('every fixed text has an Indonesian translation', async () => {
  const missing = new Set();
  const html = await readFile(join(ROOT, 'index.html'), 'utf8');
  const texts = [
    ...html.matchAll(/data-i18n[^>]*>([\s\S]*?)<\/(?:b|button|div|h2|label|p|small|span)>/g),
  ].map(match =>
    match[1]
      .replace(/\s+/g, ' ')
      .replace(/ ?<br \/> ?/g, '<br>')
      .trim()
  );

  for (const file of await sourceFiles()) {
    const code = await readFile(file, 'utf8');
    texts.push(...[...code.matchAll(/translate\(\s*'((?:[^'\\]|\\.)*)'/g)].map(match => match[1]));
  }

  assert.ok(texts.length > 40, 'the search for texts no longer finds them');
  for (const text of texts) {
    if (!(text in INDONESIAN)) {
      missing.add(text);
    }
  }

  assert.deepEqual([...missing], []);
});

test('placeholders are the same in both languages', () => {
  const placeholders = text => (text.match(/\{\w+\}/g) || []).sort().join();
  for (const [english, indonesian] of Object.entries(INDONESIAN)) {
    assert.equal(placeholders(indonesian), placeholders(english), english);
  }
});

test('the co-driver has a recording for every word it can say', () => {
  const clips = SOUND_CLIPS['nav-en'];
  const spoken = new Set();

  STAGES.forEach((_, index) => {
    for (const reversed of [false, true]) {
      const track = new Track(getStage(index, reversed));
      track.populate(1);
      CoDriver.start(track).forEach(word => spoken.add(word));
      track.notes.forEach((note, i) => {
        for (const linked of [false, true]) {
          const words = CoDriver.fromNote(note, { linked, next: track.notes[i + 1] });
          words.forEach(word => spoken.add(word));
        }
      });
    }
  });

  const unknown = [...spoken].filter(word => !findClip(clips, word));
  // The recording has no word for a long corner; it is left out on purpose.
  assert.deepEqual(
    unknown.filter(word => word !== 'long'),
    []
  );
});
