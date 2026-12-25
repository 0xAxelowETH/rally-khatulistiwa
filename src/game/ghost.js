// Shows the player's record run as a ghost car.
import { clamp, lerp, wrapAngle } from '../core/math.js';
import { state } from './state.js';

const VALUES_PER_SAMPLE = 6;
const SAMPLES_PER_SECOND = 10;

export function updateGhost() {
  const { ghost, player, race } = state;
  if (!ghost) {
    return;
  }

  const { model, samples } = ghost;
  const count = samples.length / VALUES_PER_SAMPLE;
  const at = clamp(race.time * SAMPLES_PER_SECOND, 0, count - 1.001);
  const index = Math.floor(at);
  const blend = at - index;
  const first = index * VALUES_PER_SAMPLE;
  const next = first + VALUES_PER_SAMPLE;
  const value = i => lerp(samples[first + i], samples[next + i], blend);

  const x = value(0);
  const z = value(2);
  const yaw = samples[first + 3] + wrapAngle(samples[next + 3] - samples[first + 3]) * blend;
  ghost.x = x;
  ghost.z = z;
  model.group.position.set(x, value(1), z);
  model.chassis.rotation.set(-value(4), yaw, value(5), 'YXZ');
  model.group.visible = race.time > 0.2 && Math.hypot(x - player.x, z - player.z) > 3;

  for (const wheel of model.wheels) {
    wheel.spinGroup.rotation.x += 0.3;
  }
}
