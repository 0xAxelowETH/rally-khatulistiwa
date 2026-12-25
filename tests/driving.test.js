import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BotDriver } from '../src/physics/bot-driver.js';
import { CarPhysics } from '../src/physics/car-physics.js';
import { CARS } from '../src/physics/cars.js';
import { getStage } from '../src/track/reverse.js';
import { STAGES } from '../src/track/stages.js';
import { Track } from '../src/track/track.js';

const STEP = 1 / 120;
const TIME_LIMIT = 300;

/** Drives a stage with the computer driver and returns the time, or null if it never arrives. */
function drive(track, spec) {
  const car = new CarPhysics(spec, track);
  const bot = new BotDriver(car, 0.95);

  for (let time = 0; time < TIME_LIMIT; time += STEP) {
    bot.think(STEP);
    car.step(STEP);
    assert.ok(Number.isFinite(car.x + car.y + car.z + car.yaw), 'the car left the world of numbers');
    if (car.s >= track.finishS) {
      return time;
    }
  }

  return null;
}

STAGES.forEach((stage, index) => {
  const spec = CARS[index % CARS.length];

  test(`${spec.name} finishes ${stage.name}`, () => {
    const track = new Track(getStage(index, false));
    track.populate(1);
    const time = drive(track, spec);
    assert.ok(time, `not at the finish after ${TIME_LIMIT} s`);
    assert.ok(time > 60, `suspiciously fast: ${time.toFixed(1)} s`);
  });
});

test('a car at rest stays where it is', () => {
  const track = new Track(getStage(0, false));
  const car = new CarPhysics(CARS[0], track);
  car.locked = true;
  for (let i = 0; i < 600; i++) {
    car.step(STEP);
  }

  const { x, z } = car;
  for (let i = 0; i < 600; i++) {
    car.step(STEP);
  }

  assert.ok(Math.hypot(car.x - x, car.z - z) < 0.05);
});
