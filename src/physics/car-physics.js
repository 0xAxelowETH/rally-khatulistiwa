// Vehicle dynamics: suspension, tyres, drivetrain, water, collisions.
import { clamp, lerp, smoothstep } from '../core/math.js';
import { SAMPLE_STEP } from '../track/constants.js';
import { DamageRecord } from './damage-record.js';

const GEARS = [3.35, 2.25, 1.65, 1.28, 1.02, 0.84];

function torque(rpm) {
  return rpm < 1000
    ? 0.5
    : rpm < 3800
      ? lerp(0.5, 1, (rpm - 1000) / 2800)
      : rpm < 5600
        ? 1
        : lerp(1, 0.55, (rpm - 5600) / 1900);
}

const GRAVITY = 9.81;

export class CarPhysics {
  constructor(spec, track) {
    this.spec = spec;
    this.track = track;
    const s = spec;
    this.wheelX = [s.trackWidth, -s.trackWidth, s.trackWidth, -s.trackWidth];
    this.wheelZ = [s.axleZ[0], s.axleZ[0], s.axleZ[1], s.axleZ[1]];
    this.springRate = (33000 * s.mass) / 1230 / s.soft;
    this.damping = 2 * 0.42 * Math.sqrt((this.springRate * s.mass) / 4);
    this.staticCompression = (s.mass * GRAVITY) / 4 / this.springRate;
    this.wheels = [0, 1, 2, 3].map(() => ({
      compression: this.staticCompression,
      last: this.staticCompression,
      rotation: 0,
      spin: 0,
      slip: 0,
      water: 0,
      deep: 0,
      mud: 0,
      kind: 'road',
      on: true,
      y: 0,
      px: 0,
      pz: 0,
      load: 1,
    }));
    this.damageRecord = new DamageRecord();
    this.damageEffect = 0.5;
    this.tyres = { grip: 1, mudGrip: 1 };
    this.pendingImpacts = [];
    this.pendingScrape = null;
    this.sf = {};
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
    this.reset(track ? track.startS : 0);
  }

  reset(s, d = 0) {
    const point = this.track.at(s, d);
    Object.assign(this, {
      x: point.x,
      z: point.z,
      yaw: point.heading,
      pitch: 0,
      roll: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      yawRate: 0,
      pitchRate: 0,
      rollRate: 0,
      steer: 0,
      rpm: 900,
      gear: 1,
      shiftTimer: 0,
      roadIndex: point.i,
      airborne: 0,
      airTime: 0,
      throttle: 0,
      braking: 0,
      speed: 0,
      slipAngle: 0,
      wrong: 0,
      hit: 0,
      land: 0,
      slip: 0,
      s: point.i * SAMPLE_STEP,
      d,
      nx: 0,
      ny: 1,
      nz: 0,
      forwardAccel: 0,
      boost: 0,
    });
    this.damage = this.damage || 0;
    this.surfaceAt = this.track.surfaceAt(point.x, point.z, point.i, this.sf);
    this.y = this.sf.y;

    for (const wheel of this.wheels) {
      wheel.compression = wheel.last = this.staticCompression;
      wheel.spin = 0;
    }

    this.settle = 0.15;
    this.axes();
  }

  axes() {
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const sinPitch = Math.sin(this.pitch);
    const cosPitch = Math.cos(this.pitch);
    const sinRoll = Math.sin(this.roll);
    const cosRoll = Math.cos(this.roll);
    const f = (this.forward = [sin * cosPitch, sinPitch, cos * cosPitch]);
    const flatLeft = [cos, 0, -sin];
    const flatUp = [
      f[1] * flatLeft[2] - f[2] * flatLeft[1],
      f[2] * flatLeft[0] - f[0] * flatLeft[2],
      f[0] * flatLeft[1] - f[1] * flatLeft[0],
    ];
    this.left = [
      flatLeft[0] * cosRoll + flatUp[0] * sinRoll,
      flatUp[1] * sinRoll,
      flatLeft[2] * cosRoll + flatUp[2] * sinRoll,
    ];
    this.up = [
      flatUp[0] * cosRoll - flatLeft[0] * sinRoll,
      flatUp[1] * cosRoll,
      flatUp[2] * cosRoll - flatLeft[2] * sinRoll,
    ];
  }

  /**
   * One physics step. If the numbers ever break down (wedged between obstacles) the car returns to its
   * last safe position.
   */
  step(dt) {
    this.integrate(dt);
    const q =
      this.x +
      this.y +
      this.z +
      this.vx +
      this.vy +
      this.vz +
      this.yaw +
      this.pitch +
      this.roll +
      this.yawRate +
      this.pitchRate +
      this.rollRate +
      this.steer;

    if (q - q !== 0) {
      const locked = this.locked;
      const damage = this.damage;

      for (const wheel of this.wheels) {
        wheel.rotation = wheel.slip = 0;
        wheel.load = 1;
      }

      this.reset(this.safeS ?? this.track.startS, 0);
      this.locked = locked;
      this.damage = damage - damage === 0 ? damage : 0;
      this.dirt = this.dirt - this.dirt === 0 ? this.dirt : 0;
    } else if (this.airborne < 0.1 && Math.abs(this.d) < this.track.halfWidth) {
      this.safeS = this.s;
    }
  }

  integrate(dt) {
    const spec = this.spec;
    const track = this.track;
    const input = this.input;
    const mass = spec.mass;
    const wheels = this.wheels;
    this.axes();
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const forwardSpeed = this.vx * sin + this.vz * cos;
    const sideSpeed = this.vx * cos - this.vz * sin;
    const speed = Math.hypot(this.vx, this.vz);
    this.speed = forwardSpeed;
    this.slipAngle = speed > 2 ? Math.atan2(sideSpeed, Math.abs(forwardSpeed)) : 0;

    // Steering: the angle shrinks with speed and is helped by the slide direction
    const maxSteer = lerp(0.6, 0.17, smoothstep(4, 38, speed)) * spec.turn;
    const counterSteer = speed > 4 && forwardSpeed > 0 ? clamp(this.slipAngle * 0.62, -0.5, 0.5) : 0;
    this.steer += clamp(
      clamp(
        input.steer * maxSteer +
          counterSteer +
          this.damageEffect * this.damageRecord.steering * Math.min(1, speed / 6),
        -0.66,
        0.66
      ) - this.steer,
      -4.2 * dt,
      4.2 * dt
    );

    // Engine and gearbox
    let throttle = input.throttle;
    let brake = input.brake;
    const inReverse = this.gear < 0;

    if (!inReverse && brake > 0.1 && forwardSpeed < 0.8 && throttle < 0.1 && !this.locked) {
      this.reverseTimer = (this.reverseTimer || 0) + dt;
      if (this.reverseTimer > 0.22) {
        this.gear = -1;
      }
    } else {
      this.reverseTimer = 0;
    }

    if (inReverse) {
      [throttle, brake] = [brake, throttle];
      if (input.throttle > 0.1 && forwardSpeed > -1.5) {
        this.gear = 1;
      }
    }

    this.throttle = lerp(this.throttle, throttle, 1 - Math.exp(-dt * 9));
    this.braking = brake;
    const ratio = (inReverse ? 3.4 : GEARS[this.gear - 1]) * spec.final;
    const wheelSpeed =
      wheels.reduce((angle, w, i) => angle + (i > 1 || spec.rear < 1 ? w.spin : 0), 0) /
      (spec.rear < 1 ? 4 : 2);
    const targetRpm = clamp(Math.abs(wheelSpeed) * ratio * 9.55, 950, 7600);
    this.rpm +=
      (Math.max(
        targetRpm,
        this.airborne > 0.8 && this.throttle > 0.5
          ? 7300
          : this.locked
            ? 950 + this.throttle * 5600
            : 950 + this.throttle * 1500
      ) -
        this.rpm) *
      Math.min(1, dt * 14);
    this.shiftTimer -= dt;

    if (!inReverse && this.shiftTimer < 0) {
      const rpmPerRatio = (Math.abs(forwardSpeed) / spec.r) * 9.55 * spec.final;
      this.overRevTime = this.rpm > 7000 ? (this.overRevTime || 0) + dt : 0;

      if (
        (rpmPerRatio * GEARS[this.gear - 1] > 6500 ||
          (this.overRevTime > 0.35 && rpmPerRatio * GEARS[this.gear - 1] > 3600)) &&
        this.gear < 6
      ) {
        this.gear++;
        this.shiftTimer = 0.2;
        this.shifted = 1;
      } else if (this.gear > 1 && rpmPerRatio * GEARS[this.gear - 2] < 4700) {
        this.gear--;
        this.shiftTimer = 0.14;
      }
    }

    let drive =
      (this.throttle *
        torque(this.rpm) *
        345 *
        spec.power *
        (1 - 0.5 * this.damageEffect * this.damageRecord.engine) *
        ratio *
        0.86) /
      spec.r;
    if (this.shiftTimer > 0.08) {
      drive *= 0.1;
    }

    if (this.rpm > 7400) {
      drive *= 0.15;
    }
    if (inReverse) {
      drive *= -0.6;
    }

    if (this.locked) {
      drive = 0;
    }

    const engineBrake =
      (1 - this.throttle) * 420 * Math.sign(forwardSpeed) * Math.min(1, Math.abs(forwardSpeed) / 3);

    // Wheels
    let lift = 0;
    let pitchTorque = 0;
    let rollTorque = 0;
    let forceX = 0;
    let forceZ = 0;
    let yawTorque = 0;
    let grounded = 0;
    let lateralForce = 0;
    let driveForce = 0;
    let slipMax = 0;
    const heights = [];

    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const x = this.wheelX[i];
      const z = this.wheelZ[i];
      const contact = [
        this.x + this.left[0] * x + this.forward[0] * z,
        this.y + this.left[1] * x + this.forward[1] * z,
        this.z + this.left[2] * x + this.forward[2] * z,
      ];
      const surface = track.surfaceAt(contact[0], contact[2], this.roadIndex, this.sf);

      if (i === 0) {
        this.pf = surface.p;
      }

      heights.push(surface.y);
      w.y = surface.y;
      w.px = contact[0];
      w.pz = contact[2];
      w.kind = surface.kind;
      w.water = surface.water;
      w.deep = surface.deep;
      w.mud = surface.mud;
      w.rut = surface.p.d;
      const isFlat = this.damageEffect > 0.9 && this.damageRecord.tyres[i];
      const compression = clamp(
        this.staticCompression + surface.y - (isFlat ? 0.055 : 0) - contact[1],
        0,
        0.42
      );
      const compressionSpeed = clamp((compression - w.last) / dt, -4, 4);
      w.last = w.compression = compression;
      w.on = compression > 0;
      const springForce =
        compression > 0
          ? Math.max(
              0,
              this.springRate * compression +
                this.damping * (compressionSpeed > 0 ? 0.9 : 1.15) * compressionSpeed +
                (compression > 0.24 ? (compression - 0.24) * 190000 : 0)
            )
          : 0;
      const load = Math.min(springForce, mass * GRAVITY * 1.7);
      w.load = load;
      lift += load;
      pitchTorque += load * z;
      rollTorque += load * x;

      if (!w.on) {
        w.spin = lerp(
          w.spin,
          (i > 1 || spec.rear < 1) && this.throttle > 0.2 && !inReverse ? 95 : w.spin,
          dt * 4
        );
        w.slip = 0;
        continue;
      }

      grounded++;

      // Surface friction: dry tyres grip better on hard ground, mud tyres bite in the bog.
      const tyres = this.tyres;
      const mudGrip = spec.mudGrip * tyres.mudGrip;
      const wet = clamp(track.wet || 0, 0, 1);
      const slick = surface.mud * (0.35 + 0.65 * Math.max(wet, surface.mud));
      let friction =
        surface.kind === 'road'
          ? 0.97 - 0.1 * wet
          : surface.kind === 'sand'
            ? 0.9 + 0.03 * wet
            : surface.kind === 'wood'
              ? 0.95 - 0.22 * wet
              : (track.def.sea ? 0.7 : 0.74) - 0.1 * wet;
      friction *= 1 - 0.27 * clamp(slick / mudGrip, 0, 1);
      friction *= 1 - (0.2 * surface.water) / mudGrip;
      friction *= lerp(tyres.grip, 1, Math.min(1, slick * 1.5 + wet * 0.55));
      friction *=
        spec.grip *
        (i < 2 ? 1.05 : 0.965 - 0.05 * surface.mud) *
        (1 - 0.18 * this.damageEffect * this.damageRecord.suspension[i]) *
        (isFlat ? 0.72 : 1);
      const steer = i < 2 ? this.steer : 0;
      const angle = this.yaw + steer;
      const dirX = Math.sin(angle);
      const dirZ = Math.cos(angle);
      const offsetX = contact[0] - this.x;
      const offsetZ = contact[2] - this.z;
      const wheelVx = this.vx + this.yawRate * offsetZ;
      const wheelVz = this.vz - this.yawRate * offsetX;
      const rollSpeed = wheelVx * dirX + wheelVz * dirZ;
      const slideSpeed = wheelVx * dirZ - wheelVz * dirX;
      const maxForce = friction * load;
      const axle = i < 2 ? (1 - spec.rear) / 2 : spec.rear / 2;
      const brakeForce = brake * mass * 11.2 * (i < 2 ? 0.31 : 0.19);
      let driveDemand =
        (drive * axle - engineBrake * axle - brakeForce * clamp(rollSpeed * 1.4, -1, 1)) /
        Math.max(maxForce, 1);
      const wantedDrive = driveDemand;
      driveDemand = Math.min(
        driveDemand,
        spec.rear === 1 ? lerp(1.02, 0.72, clamp(Math.abs(this.slipAngle) * 2.2, 0, 1)) : 1.12
      );
      const slipAngle = Math.atan2(slideSpeed, Math.abs(rollSpeed) + 1.1);
      let sideDemand = -Math.sin(1.32 * Math.atan(9.2 * slipAngle));
      let handbrakeOn = 0;

      if (i > 1 && input.handbrake && Math.abs(rollSpeed) + Math.abs(slideSpeed) > 0.4) {
        const norm = Math.hypot(rollSpeed, slideSpeed);
        driveDemand = (-rollSpeed / norm) * 0.75;
        sideDemand = (-slideSpeed / norm) * 0.62;
        handbrakeOn = 1;
      }

      const demand = Math.hypot(driveDemand, sideDemand);
      const limit = demand > 1 ? 1 / demand : 1;
      let along = driveDemand * limit * maxForce;
      let across = sideDemand * limit * maxForce;
      const maxAcross = ((Math.abs(slideSpeed) * mass * 0.25) / dt) * 0.32;
      across = clamp(across, -maxAcross, maxAcross);

      // Rolling and water resistance.
      const rollResistance =
        (isFlat ? 420 : 0) +
        (surface.kind === 'grass'
          ? 330
          : surface.kind === 'sand'
            ? 95
            : 55 + (120 * surface.mud * slick) / mudGrip) +
        Math.abs(rollSpeed) * (surface.kind === 'grass' ? 13 : 1.5) +
        (surface.water * Math.abs(rollSpeed) * (20 + 80 * Math.min(surface.deep, 0.4))) / mudGrip;
      along -= rollResistance * clamp(rollSpeed * 0.8, -1, 1);
      const fx = along * dirX + across * dirZ;
      const fz = along * dirZ - across * dirX;
      forceX += fx;
      forceZ += fz;
      yawTorque += offsetZ * fx - offsetX * fz;
      const targetSpin = handbrakeOn
        ? 0
        : rollSpeed / spec.r +
          (Math.abs(wantedDrive) > 1
            ? Math.sign(wantedDrive) *
              Math.min(34, (Math.abs(wantedDrive) - 1) * 26 + 4) *
              (wantedDrive < 0 ? 0.5 : 1)
            : 0);
      w.spin = lerp(w.spin, targetSpin, Math.min(1, dt * 16));
      w.slip = clamp(
        Math.abs(slipAngle) * Math.min(1, speed / 5) * 1.7 +
          (Math.abs(wantedDrive) > 1 ? Math.min(1, (Math.abs(wantedDrive) - 1) * 1.4) : 0) +
          handbrakeOn * 0.8,
        0,
        1.6
      );
      slipMax = Math.max(slipMax, w.slip);
      w.lo = rollSpeed;
      w.la = slideSpeed;
      lateralForce += across;
      driveForce += along;
    }

    for (const wheel of wheels) {
      wheel.rotation += wheel.spin * dt;
    }

    this.slip = slipMax;
    this.airborne = 1 - grounded / 4;

    // Ground normal from the four contact points.
    if (grounded > 2) {
      const across = (heights[0] - heights[1] + heights[2] - heights[3]) / (4 * spec.trackWidth);
      const pitchSlope =
        (heights[0] + heights[1] - heights[2] - heights[3]) / (2 * (spec.axleZ[0] - spec.axleZ[1]));
      const norm = 1 / Math.hypot(1, across, pitchSlope);
      this.nx += ((-pitchSlope * sin - across * cos) * norm - this.nx) * 0.3;
      this.nz += ((-pitchSlope * cos + across * sin) * norm - this.nz) * 0.3;
    }

    const drag = spec.drag * speed;
    forceX -= drag * this.vx;
    forceZ -= drag * this.vz;
    forceX += lift * this.nx * 0.9;
    forceZ += lift * this.nz * 0.9;
    this.vx += (forceX / mass) * dt;
    this.vz += (forceZ / mass) * dt;
    this.vy += (lift / mass - GRAVITY) * dt;
    this.forwardAccel = driveForce / mass;
    this.lateralAccel = lateralForce / mass;

    if (grounded === 0) {
      this.airTime += dt;
    } else {
      if (this.airTime > 0.28) {
        this.land = Math.min(1, this.airTime * 1.2);
      }

      this.airTime = 0;
    }

    // Rotation.
    yawTorque -= this.yawRate * mass * (grounded ? 0.5 + speed * 0.007 : 0.05) * 1.4;
    if (Math.abs(this.slipAngle) > 0.6 && grounded) {
      yawTorque += Math.sign(this.slipAngle) * (Math.abs(this.slipAngle) - 0.6) * mass * 9;
    }

    this.yawRate += (yawTorque / (mass * 1.42)) * dt;
    this.yawRate = clamp(this.yawRate, -3.2, 3.2);
    const centreHeight = 0.42;
    pitchTorque += driveForce * centreHeight * 0.55;
    rollTorque += lateralForce * centreHeight * 0.8;
    this.pitchRate += (pitchTorque / (mass * 1.35) - this.pitchRate * (grounded ? 1.6 : 0.6)) * dt;
    this.rollRate +=
      (rollTorque / (mass * 0.62) - this.rollRate * (grounded ? 2.4 : 1.2) - (grounded ? 0 : this.roll * 3)) *
      dt;

    if (!grounded) {
      this.pitchRate += (clamp(Math.atan2(this.vy, speed + 1), -0.35, 0.2) - this.pitch) * 2.2 * dt;
    }
    if (Math.abs(this.roll) > 0.42) {
      this.rollRate -= Math.sign(this.roll) * (Math.abs(this.roll) - 0.42) * 60 * dt;
    }

    if (Math.abs(this.pitch) > 0.5) {
      this.pitchRate -= Math.sign(this.pitch) * (Math.abs(this.pitch) - 0.5) * 60 * dt;
    }

    this.yaw += this.yawRate * dt;
    this.pitch += this.pitchRate * dt;
    this.roll += this.rollRate * dt;

    // Gentle parking brake when stopped.
    if (speed < 0.5 && (throttle < 0.05 || this.locked) && grounded) {
      this.vx *= 0.9;
      this.vz *= 0.9;
      this.yawRate *= 0.9;
    }

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.y += this.vy * dt;
    const rpmPerRatio = Math.min(...heights);

    if (this.y < rpmPerRatio - 0.32) {
      this.y = rpmPerRatio - 0.32;
      if (this.vy < 0) {
        this.vy = 0;
      }
    }

    const located = track.locate(this.x, this.z, this.roadIndex);
    this.roadIndex = located.i;
    this.s = located.s;
    this.d = located.d;
    this.roadHeading = located.heading;
    this.off = located.dist;
    this.collide();
    this.boost = lerp(this.boost, this.throttle > 0.6 && this.rpm > 3400 ? 1 : 0, Math.min(1, dt * 3));
  }

  /** Point contact. */
  bump(nx, nz, cx, cz, depth, bounce, other, kind) {
    const mass = this.spec.mass;
    const inertia = mass * 1.42;
    this.x += nx * depth;
    this.z += nz * depth;
    const rx = cx - this.x;
    const rz = cz - this.z;
    let vx = this.vx + this.yawRate * rz;
    let vz = this.vz - this.yawRate * rx;

    if (other) {
      vx -= other.vx;
      vz -= other.vz;
    }

    const approach = vx * nx + vz * nz;
    const localPoint = (car, strength, sign) => {
      const sin = Math.sin(car.yaw);
      const cos = Math.cos(car.yaw);
      const dx = cx - car.x;
      const dz = cz - car.z;

      return {
        x: +(dx * cos - dz * sin).toFixed(3),
        z: +(dx * sin + dz * cos).toFixed(3),
        nx: +((nx * cos - nz * sin) * sign).toFixed(3),
        nz: +((nx * sin + nz * cos) * sign).toFixed(3),
        f: +strength.toFixed(2),
        k: kind,
      };
    };

    if (approach >= 0) {
      return 0;
    }

    const leverN = rz * nx - rx * nz;
    const impulse =
      (-(1 + bounce) * approach) /
      (1 / mass + (leverN * leverN) / inertia + (other ? 1 / other.spec.mass : 0));
    const tx = -nz;
    const tz = nx;
    const slide = vx * tx + vz * tz;
    const frictionImpulse = clamp(-slide * mass * 0.25, -0.3 * impulse, 0.3 * impulse);
    const leverT = rz * tx - rx * tz;
    this.vx += (nx * impulse + tx * frictionImpulse) / mass;
    this.vz += (nz * impulse + tz * frictionImpulse) / mass;
    this.yawRate += (leverN * impulse + leverT * frictionImpulse) / inertia;

    if (other) {
      other.vx -= (nx * impulse) / other.spec.mass;
      other.vz -= (nz * impulse) / other.spec.mass;
    }

    const strength = -approach;
    if (strength > 1.5) {
      this.hit = Math.max(this.hit, strength);
      this.hitAt = [cx, cz];
      this.damage = Math.min(100, this.damage + Math.max(0, strength - 3) * 0.9);
      const q = localPoint(this, strength, 1);
      this.damageRecord.hit(q);
      this.pendingImpacts.push(q);

      if (other) {
        const o = localPoint(other, strength, -1);
        other.hit = Math.max(other.hit, strength);
        other.hitAt = [cx, cz];
        other.damage = Math.min(100, other.damage + Math.max(0, strength - 3) * 0.9);
        other.damageRecord.hit(o);
        other.pendingImpacts.push(o);
      }
    } else if (Math.abs(slide) > 4) {
      this.pendingScrape = localPoint(this, 0, 1);
      this.pendingScrape.v = Math.abs(slide);
    }

    return strength;
  }

  collide() {
    const track = this.track;
    const radius = 0.88;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);

    for (const offset of [1.12, -0.05, -1.15]) {
      const cx = this.x + sin * offset;
      const cz = this.z + cos * offset;
      const gx = Math.floor(cx / 8);
      const gz = Math.floor(cz / 8);

      for (let i = -1; i < 2; i++) {
        for (let j = -1; j < 2; j++) {
          const cell = track.colliders.get((gx + i) * 65536 + gz + j);
          if (cell) {
            for (const obstacle of cell) {
              const dx = cx - obstacle.x;
              const dz = cz - obstacle.z;
              const distance = Math.hypot(dx, dz);
              const depth = radius + obstacle.r - distance;

              if (depth > 0 && distance > 0.001) {
                const strength = this.bump(
                  dx / distance,
                  dz / distance,
                  cx - (dx / distance) * radius,
                  cz - (dz / distance) * radius,
                  depth,
                  0.22,
                  null,
                  obstacle.kind
                );
                if (strength > 2) {
                  this.hitKind = obstacle.kind;
                }
              }
            }
          }
        }
      }
    }

    // Moving site vehicles.
    if (track.motion && track.motion.length) {
      for (const offset of [1.12, -0.05, -1.15]) {
        const cx = this.x + sin * offset;
        const cz = this.z + cos * offset;

        for (const obstacle of track.motion) {
          const dx = cx - obstacle.x;
          const dz = cz - obstacle.z;
          const distance = Math.hypot(dx, dz);
          const depth = radius + obstacle.r - distance;

          if (depth > 0 && distance > 0.001) {
            const strength = this.bump(
              dx / distance,
              dz / distance,
              cx - (dx / distance) * radius,
              cz - (dz / distance) * radius,
              depth,
              0.22,
              null,
              obstacle.kind
            );
            if (strength > 2) {
              this.hitKind = obstacle.kind;
            }
          }
        }
      }
    }

    // World bounds.
    if (this.off > 46) {
      const point = track.at(this.s, 0);
      const dx = point.x - this.x;
      const dz = point.z - this.z;
      const distance = Math.hypot(dx, dz);
      this.vx += (dx / distance) * 0.6;
      this.vz += (dz / distance) * 0.6;
    }
  }

  static pair(a, b) {
    for (const front of [1, -1]) {
      for (const rear of [1, -1]) {
        const ax = a.x + Math.sin(a.yaw) * front;
        const az = a.z + Math.cos(a.yaw) * front;
        const bx = b.x + Math.sin(b.yaw) * rear;
        const bz = b.z + Math.cos(b.yaw) * rear;
        const dx = ax - bx;
        const dz = az - bz;
        const distance = Math.hypot(dx, dz);

        if (distance < 1.8 && distance > 0.01) {
          const overlap = (1.8 - distance) / 2;
          b.x -= (dx / distance) * overlap;
          b.z -= (dz / distance) * overlap;
          a.bump(
            dx / distance,
            dz / distance,
            ax - (dx / distance) * 0.9,
            az - (dz / distance) * 0.9,
            overlap,
            0.2,
            b,
            'car'
          );
        }
      }
    }
  }
}
