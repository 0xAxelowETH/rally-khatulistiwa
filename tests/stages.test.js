import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getStage } from '../src/track/reverse.js';
import { STAGES } from '../src/track/stages.js';
import { Track } from '../src/track/track.js';

const variants = STAGES.flatMap((_, index) => [false, true].map(reversed => getStage(index, reversed)));

test('every stage has its own id, also in reverse', () => {
  const ids = variants.map(stage => stage.id);
  assert.equal(new Set(ids).size, STAGES.length * 2);
});

for (const stage of variants) {
  test(`${stage.id}: the road and its scenery are complete`, () => {
    const track = new Track(stage);
    const items = track.populate(1);
    const length = track.finishS - track.startS;

    assert.ok(length > 2000 && length < 4000, `unexpected length: ${length} m`);
    assert.ok([track.x, track.z, track.h].every(values => values.every(Number.isFinite)));
    assert.ok(items.length > 1000, 'too little scenery');

    for (const item of items) {
      assert.ok(Number.isFinite(item.x) && Number.isFinite(item.z), `${item.t} has no position`);
    }
  });

  test(`${stage.id}: pace notes are in order and nothing blocks the road`, () => {
    const track = new Track(stage);
    track.populate(1);

    track.notes.forEach((note, i) => {
      assert.ok(note.e >= note.s, 'a note ends before it begins');
      assert.ok(i === 0 || note.s >= track.notes[i - 1].s, 'notes are out of order');
      assert.ok(note.ex || note.dir === 'left' || note.dir === 'right', 'a note without a meaning');
    });

    for (const cell of track.colliders.values()) {
      for (const obstacle of cell) {
        const { dist, s } = track.locate(obstacle.x, obstacle.z);
        const isOnRoad = dist + obstacle.r < track.halfWidth * 0.6;
        assert.ok(!isOnRoad, `${obstacle.kind} on the road at ${Math.round(s)} m`);
      }
    }
  });
}
