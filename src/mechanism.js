import {
  angleDelta,
  circularDelta,
  clamp,
  clamp01,
  deepFreeze,
  moveTowards,
  signOrZero,
  TAU,
  wrap01,
  wrapAngle
} from "./utils.js";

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
  ringFollow: 3.4,
  ringBrakeTorque: 24,
  ringMaxOmega: 10,
  neighborCoupling: 0.6,
  stallOmega: 0.9,
  stallRingSpeed: 0.12,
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
      spin: 0,
      omega: 0,
      inputTorque: 0,
      braking: false
    };

    this.rings = this.level.rings.map((ring, index) => ({
      index,
      id: ring.id,
      label: ring.label,
      name: ring.name,
      color: ring.color,
      glow: ring.glow,
      driveRatio: ring.driveRatio,
      friction: ring.friction,
      coulomb: ring.coulomb,
      theta: wrapAngle(ring.startAngle),
      spin: wrapAngle(ring.startAngle),
      omega: 0,
      sealed: false,
      precision: 0,
      transferPulse: 0
    }));

    this.locks = this.level.locks.map((lock) => ({
      ...lock,
      sealed: false,
      precision: 0,
      sealPulse: 0
    }));

    this.selectedIndex = 0;
    this.stall = 0;
    this.gustActive = false;
    this.lastEvents = [];
  }

  get isStalled() {
    return this.stall >= 1;
  }

  get isMechanismIdle() {
    return (
      Math.abs(this.flywheel.omega) < PHYSICS.stallOmega &&
      this.averageRingSpeed < PHYSICS.stallRingSpeed
    );
  }

  get selectedRing() {
    return this.rings[this.selectedIndex] ?? null;
  }

  get sealedCount() {
    return this.locks.filter((lock) => lock.sealed).length;
  }

  get allSealed() {
    return this.locks.every((lock) => lock.sealed);
  }

  get averageRingSpeed() {
    if (this.rings.length === 0) return 0;
    return this.rings.reduce((total, ring) => total + Math.abs(ring.omega), 0) / this.rings.length;
  }

  selectRing(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.rings.length) return false;
    this.selectedIndex = index;
    return true;
  }

  getLock(ringIndex) {
    return this.locks.find((lock) => lock.ringIndex === ringIndex) ?? null;
  }

  // Position of a ring's dark absorption line across the spectral band, 0..1.
  getLinePosition(ringIndex = this.selectedIndex) {
    const ring = this.rings[ringIndex];
    return ring ? wrap01(ring.theta / TAU) : 0;
  }

  getAlignment(ringIndex = this.selectedIndex) {
    const ring = this.rings[ringIndex];
    if (!ring) return null;
    const lock = this.getLock(ringIndex);
    if (!lock) return null;

    const position = this.getLinePosition(ringIndex);
    const delta = circularDelta(position, lock.target);
    const distance = Math.abs(delta);
    const tolerance = lock.tolerance;

    return {
      ring,
      lock,
      position,
      delta,
      distance,
      tolerance,
      inside: distance <= tolerance,
      slack: clamp(1 - distance / tolerance, 0, 1),
      sealed: lock.sealed
    };
  }

  tryLatch(ringIndex = this.selectedIndex) {
    const ring = this.rings[ringIndex];
    const alignment = this.getAlignment(ringIndex);
    if (!ring || !alignment) {
      return { ok: false, reason: "missing" };
    }
    if (ring.sealed) {
      return { ok: false, reason: "sealed", ring, alignment };
    }
    if (!alignment.inside) {
      return {
        ok: false,
        reason: "misaligned",
        ring,
        alignment,
        direction: Math.sign(alignment.delta)
      };
    }

    const carriedMomentum = ring.omega;
    const precision = alignment.slack;

    // Snap only by the small residual error so the gear wheel does not visibly jump.
    ring.theta = wrapAngle(ring.theta + angleDelta(ring.theta, alignment.lock.target * TAU));
    ring.omega = 0;
    ring.sealed = true;
    ring.precision = precision;

    alignment.lock.sealed = true;
    alignment.lock.precision = precision;
    alignment.lock.sealPulse = 1;

    // The latch stops this shaft; the mesh passes a small share of its momentum
    // into the neighbouring wheels. This is visible as a belt pulse in the scene.
    for (const neighbourIndex of [ringIndex - 1, ringIndex + 1]) {
      const neighbour = this.rings[neighbourIndex];
      if (!neighbour || neighbour.sealed) continue;
      neighbour.omega += carriedMomentum * 0.12;
      neighbour.transferPulse = Math.min(1, Math.abs(carriedMomentum) * 0.35 + 0.25);
    }

    this.lastEvents.push({
      type: "latch",
      ringIndex,
      lock: alignment.lock,
      precision,
      distance: alignment.distance
    });

    return {
      ok: true,
      reason: "sealed",
      ring,
      lock: alignment.lock,
      alignment,
      precision,
      distance: alignment.distance,
      tolerance: alignment.tolerance
    };
  }

  distanceToTarget(ringIndex = this.selectedIndex) {
    const alignment = this.getAlignment(ringIndex);
    return alignment ? alignment.distance : Infinity;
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
    this.gustActive = gustActive;
    this.flywheel.braking = brake;
    this.flywheel.inputTorque = brake ? 0 : crank;

    while (remaining > 0) {
      const step = Math.min(PHYSICS.substep, remaining);
      this.stepFlywheel(step, crank, brake, gustInputScale, gustActive);
      this.stepRings(step, brake, gustActive);
      this.elapsed += step;
      remaining -= step;
    }

    this.stepStall(Math.min(dt, 0.25), gustActive);
  }

  stepFlywheel(dt, crank, brake, gustInputScale, gustActive) {
    const fly = this.flywheel;

    if (brake) {
      fly.omega = moveTowards(fly.omega, 0, PHYSICS.brakeTorque * dt);
    } else if (crank !== 0) {
      fly.omega += crank * PHYSICS.crankTorque * gustInputScale * dt;
    }

    const friction = (PHYSICS.flywheelDrag * Math.abs(fly.omega) + PHYSICS.flywheelCoulomb) * dt;
    fly.omega = moveTowards(fly.omega, 0, friction);

    if (gustActive) {
      const drain = Math.max(0, this.level.gust?.drain ?? 2);
      fly.omega *= Math.exp(-drain * dt);
    }

    fly.omega = clamp(fly.omega, -PHYSICS.maxOmega, PHYSICS.maxOmega);
    fly.angle = wrapAngle(fly.angle + fly.omega * dt);
    fly.spin += fly.omega * dt;
  }

  stepRings(dt, brake, gustActive) {
    for (const ring of this.rings) {
      if (ring.sealed) {
        ring.omega = 0;
        continue;
      }

      const targetOmega = this.flywheel.omega * ring.driveRatio;
      ring.omega += (targetOmega - ring.omega) * PHYSICS.ringFollow * dt;

      if (brake) {
        ring.omega = moveTowards(ring.omega, 0, PHYSICS.ringBrakeTorque * dt);
      }

      const friction = (ring.friction * Math.abs(ring.omega) + ring.coulomb) * dt;
      ring.omega = moveTowards(ring.omega, 0, friction);

      if (gustActive) {
        const ringDrain = Math.max(0, this.level.gust?.ringDrain ?? 1);
        ring.omega *= Math.exp(-ringDrain * dt);
      }

      ring.omega = clamp(ring.omega, -PHYSICS.ringMaxOmega, PHYSICS.ringMaxOmega);
      ring.theta = wrapAngle(ring.theta + ring.omega * dt);
      ring.spin += ring.omega * dt;
      ring.transferPulse = Math.max(0, ring.transferPulse - dt * 2.2);
    }

    // Neighbouring gear wheels trade angular momentum through the mesh.
    for (let index = 0; index < this.rings.length - 1; index += 1) {
      const left = this.rings[index];
      const right = this.rings[index + 1];
      if (left.sealed || right.sealed) continue;

      const exchange = (left.omega - right.omega) * PHYSICS.neighborCoupling * dt;
      if (Math.abs(exchange) < 1e-6) continue;
      left.omega -= exchange;
      right.omega += exchange;
      const pulse = clamp(Math.abs(exchange) * 14, 0, 1);
      left.transferPulse = Math.max(left.transferPulse, pulse);
      right.transferPulse = Math.max(right.transferPulse, pulse);
    }
  }

  stepStall(dt, gustActive) {
    if (this.allSealed) {
      this.stall = Math.max(0, this.stall - dt * 0.8);
      return;
    }

    // The wind owns this failure mode: a lull freezes the risk meter so the
    // player is never punished for a loss of momentum they were warned about.
    if (gustActive) return;

    if (this.isMechanismIdle) {
      const grace = Math.max(3, Number(this.level.stallGrace) || 12);
      this.stall = clamp01(this.stall + dt / grace);
    } else {
      this.stall = Math.max(0, this.stall - dt * 0.24);
    }
  }
}
