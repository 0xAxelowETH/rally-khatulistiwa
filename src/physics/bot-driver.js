// Computer driver used for rivals and for tests.
import { clamp, lerp, wrapAngle } from '../core/math.js';
import { SAMPLE_STEP } from '../track/constants.js';

/** Follows the racing line using the speed profile of the stage. */
export class BotDriver {
  constructor(car, skill = 1, seed = 1) {
    this.car = car;
    this.skill = skill;
    this.stuck = 0;
    this.seed = seed;
    this.back = 0;
  }

  think(dt) {
    const car = this.car;
    const track = car.track;
    const input = car.input;
    const speed = Math.max(0, car.speed);
    const count = track.n;
    const roadIndex = car.roadIndex;
    const look = Math.round((6 + speed * 0.52) / SAMPLE_STEP);
    const ahead = clamp(roadIndex + look, 0, count - 1);
    const curvature = track.curvature[clamp(roadIndex + look + 4, 0, count - 1)];
    const offset =
      clamp(-curvature * 55, -1.5, 1.5) * (track.bridgeBlend[ahead] ? 0.2 : 1) +
      Math.sin(car.s * 0.02 + this.seed) * 0.35;
    const point = track.at(ahead * SAMPLE_STEP, offset);
    const dx = point.x - car.x;
    const dz = point.z - car.z;
    const wantedHeading = Math.atan2(dx, dz);
    const travelHeading = speed > 4 ? Math.atan2(car.vx, car.vz) : car.yaw;
    const error = wrapAngle(
      wantedHeading - lerp(car.yaw, car.yaw + wrapAngle(travelHeading - car.yaw), 0.55)
    );
    input.steer = clamp(error * 3.4 - car.yawRate * 0.12, -1, 1);
    input.handbrake = 0;
    const slick = 1 - 0.1 * (track.wet || 0) - 0.13 * track.mud[clamp(roadIndex + 6, 0, count - 1)];
    let targetSpeed = 60;

    for (let q = 0; q < 5; q++) {
      targetSpeed = Math.min(targetSpeed, track.targetSpeed[clamp(roadIndex + 2 + q * 2, 0, count - 1)]);
    }

    targetSpeed *= this.skill * slick;
    if (car.off > track.halfWidth) {
      targetSpeed = Math.min(targetSpeed, 16);
    }

    const difference = targetSpeed - speed;
    input.throttle = clamp(difference * 0.55, 0, 1) * (Math.abs(car.slipAngle) > 0.5 ? 0.45 : 1);
    input.brake = difference < -1.2 ? clamp(-difference * 0.22, 0, 1) : 0;

    if (Math.abs(speed) < 1.2 && input.throttle > 0.3 && !car.locked) {
      this.stuck += dt;
    } else {
      this.stuck = Math.max(0, this.stuck - dt * 2);
    }

    if (this.stuck > 1.6) {
      this.back = 1.3;
      this.stuck = 0;
      this.tries = (this.tries || 0) + 1;
    }

    if (this.back > 0) {
      this.back -= dt;
      input.throttle = 0;
      input.brake = 1;
      input.steer *= -1;
    }

    if ((this.tries || 0) > 2 || car.off > 24) {
      this.tries = 0;
      car.reset(car.s);
      this.resets = (this.resets || 0) + 1;
    }
  }
}
