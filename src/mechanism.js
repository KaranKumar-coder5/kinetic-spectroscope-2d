import { clamp, deepFreeze, moveTowards, signOrZero, wrapAngle } from "./utils.js";

/*
  The mechanism is intentionally DOM-free so the physics can be simulated in
  Node and covered by deterministic tests. The renderer reads this state; user
  input is reduced to { crank, brake, gustActive, gustInputScale } before it
  reaches step().
*/

export const PHYSICS = deepFreeze({
  maxOmega: 26,
  crankTorque: 22,
  flywheelDrag: 0.42,
  flywheelCoulomb: 0.65,
  brakeTorque: 34,
  substep: 1 / 120
});

export class Mechanism {
  constructor(level) {
    if (!level) throw new Error("Mechanism requires a level definition");
    this.level = level;
    this.reset();
  }

  reset() {
    this.elapsed = 0;
    this.flywheel = {
      angle: 0,
      omega: 0,
      inputTorque: 0,
      braking: false
    };
    this.selectedIndex = 0;
    this.stall = 0;
    this.lastEvents = [];
  }

  get flywheelOmega() {
    return this.flywheel.omega;
  }

  get momentumRatio() {
    return clamp(Math.abs(this.flywheel.omega) / PHYSICS.maxOmega, 0, 1);
  }

  get direction() {
    return signOrZero(this.flywheel.omega, 0.04);
  }

  get isCranking() {
    return this.flywheel.inputTorque !== 0;
  }

  step(dt, controls = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    let remaining = Math.min(dt, 0.25);
    const crank = clamp(Number(controls.crank) || 0, -1, 1);
    const brake = Boolean(controls.brake);
    const gustActive = Boolean(controls.gustActive);
    const gustInputScale = gustActive
      ? clamp(Number(controls.gustInputScale ?? 1), 0, 1)
      : 1;

    this.lastEvents = [];
    this.flywheel.braking = brake;
    this.flywheel.inputTorque = brake ? 0 : crank;

    while (remaining > 0) {
      const step = Math.min(PHYSICS.substep, remaining);
      this.stepFlywheel(step, crank, brake, gustInputScale);
      this.elapsed += step;
      remaining -= step;
    }
  }

  stepFlywheel(dt, crank, brake, gustInputScale) {
    const fly = this.flywheel;

    if (brake) {
      fly.omega = moveTowards(fly.omega, 0, PHYSICS.brakeTorque * dt);
    } else if (crank !== 0) {
      fly.omega += crank * PHYSICS.crankTorque * gustInputScale * dt;
    }

    const friction = (PHYSICS.flywheelDrag * Math.abs(fly.omega) + PHYSICS.flywheelCoulomb) * dt;
    fly.omega = moveTowards(fly.omega, 0, friction);
    fly.omega = clamp(fly.omega, -PHYSICS.maxOmega, PHYSICS.maxOmega);
    fly.angle = wrapAngle(fly.angle + fly.omega * dt);
  }
}
