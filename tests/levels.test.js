import test from "node:test";
import assert from "node:assert/strict";

import { Mechanism } from "../src/mechanism.js";
import { GustCycle } from "../src/gust.js";
import { LEVELS, SCORING, TOTAL_STAGES } from "../src/levels.js";
import { angleDelta, clamp, TAU } from "../src/utils.js";

// A deterministic autopilot that only uses the same input channels a player has:
// crank direction, brake, ring selection and the latch action. `pace` caps the
// ring speed, and `centerZone` / `latchSpeed` model a player who trims the line
// to the middle of the bracket before sealing it.
function autopilot(level, {
  dt = 1 / 60,
  maxTime = level.timeLimit,
  pace = 1.6,
  latchSpeed = Infinity,
  centerZone = 1
} = {}) {
  const mechanism = new Mechanism(level);
  const gust = new GustCycle(level.gust);
  const control = { crank: 0, brake: false };

  let time = 0;
  let lulls = 0;
  let stallPeak = 0;

  while (time < maxTime && !mechanism.allSealed && !mechanism.isStalled) {
    const wind = gust.update(dt);
    lulls += wind.events.filter((event) => event.type === "gust-lull").length;

    let ringIndex = mechanism.rings.findIndex((ring) => !ring.sealed);
    if (ringIndex < 0) ringIndex = 0;
    mechanism.selectRing(ringIndex);

    const ring = mechanism.rings[ringIndex];
    const alignment = mechanism.getAlignment(ringIndex);
    const centered =
      alignment?.inside &&
      alignment.distance <= alignment.tolerance * centerZone &&
      Math.abs(ring.omega) <= latchSpeed;

    if (centered) {
      mechanism.tryLatch(ringIndex);
    } else {
      const lock = mechanism.getLock(ringIndex);
      const error = angleDelta(ring.theta, lock.target * TAU);
      const toleranceAngle = lock.tolerance * TAU;
      const desiredRingOmega = clamp(error / toleranceAngle, -1, 1) * pace;
      const desiredFlywheel = desiredRingOmega / ring.driveRatio;
      const difference = desiredFlywheel - mechanism.flywheel.omega;

      control.crank = 0;
      control.brake = false;
      if (Math.abs(difference) > 0.5) {
        if (mechanism.flywheel.omega * difference < 0) {
          control.brake = true; // moving away from the target speed, shed momentum
        } else {
          control.crank = Math.sign(difference);
        }
      }
    }

    mechanism.step(dt, {
      ...control,
      gustActive: wind.active,
      gustInputScale: wind.inputScale
    });

    stallPeak = Math.max(stallPeak, mechanism.stall);
    time += dt;
  }

  return {
    solved: mechanism.allSealed,
    stalled: mechanism.isStalled,
    time,
    lulls,
    stallPeak,
    sealed: mechanism.sealedCount
  };
}

test("both levels ship with complete, consistent definitions", () => {
  assert.equal(TOTAL_STAGES, 2);
  assert.equal(LEVELS.length, 2);

  const ids = new Set();
  for (const level of LEVELS) {
    assert.ok(!ids.has(level.id), `duplicate level id ${level.id}`);
    ids.add(level.id);

    assert.ok(level.timeLimit > 0);
    assert.ok(level.stallGrace > 0);
    assert.ok(level.rings.length > 0);
    assert.equal(level.locks.length, level.rings.length, "each ring drives one lock");
    assert.equal(level.briefing.length, 2);
    assert.equal(level.cards.length, 3);

    for (const lock of level.locks) {
      const ring = level.rings[lock.ringIndex];
      assert.ok(ring, `${lock.id} must reference a real ring`);
      assert.ok(lock.target >= 0 && lock.target < 1);
      assert.ok(lock.tolerance > 0 && lock.tolerance < 0.1);
      assert.ok(lock.element && lock.symbol);
    }

    const ratios = new Set(level.rings.map((ring) => ring.driveRatio));
    assert.ok(ratios.size > 0);
    assert.ok(level.gust.enabled);
    assert.ok(level.gust.warn >= 3, "gust warnings must be telegraphed long enough to react");
    assert.ok(level.gust.lull > 0);
    assert.ok(level.gust.inputScale > 0 && level.gust.inputScale < 1);
  }

  assert.equal(LEVELS[0].tutorial, true);
  assert.equal(LEVELS[0].locks.length, 1);
  assert.equal(LEVELS[1].tutorial, false);
  assert.ok(LEVELS[1].locks.length >= 3);
  assert.ok(LEVELS[1].stallGrace < LEVELS[0].stallGrace, "the finale punishes idling harder");
});

test("scoring constants are positive and rewards scale with precision", () => {
  assert.ok(SCORING.latchBase > 0);
  assert.ok(SCORING.latchPrecision > 0);
  assert.ok(SCORING.timeBonusPerSecond > 0);
  assert.ok(SCORING.cleanMechanismBonus > 0);
});

test("level 1 is solvable with honest input", () => {
  const level = LEVELS[0];
  const outcome = autopilot(level);
  console.log(`    calibration chamber sprint: ${outcome.time.toFixed(1)}s, ` +
    `${outcome.sealed}/${level.locks.length} sealed, stall peak ${outcome.stallPeak.toFixed(3)}`);

  assert.equal(outcome.stalled, false);
  assert.equal(outcome.solved, true);
  assert.equal(outcome.sealed, level.locks.length);
  assert.ok(outcome.time < level.timeLimit);
});

test("a deliberate calibration run weathers the training gust and completes", () => {
  const level = LEVELS[0];
  const outcome = autopilot(level, { pace: 0.12, latchSpeed: 0.3, centerZone: 0.5 });
  console.log(`    calibration chamber careful: ${outcome.time.toFixed(1)}s, ` +
    `${outcome.lulls} lull(s), stall peak ${outcome.stallPeak.toFixed(3)}`);

  assert.equal(outcome.stalled, false);
  assert.equal(outcome.solved, true);
  assert.equal(outcome.lulls, 1, "the training gust should arrive during a deliberate run");
});

test("level 2 is solvable through a gust lull", () => {
  const level = LEVELS[1];
  const outcome = autopilot(level, { pace: 0.35, latchSpeed: 0.4, centerZone: 0.6 });
  console.log(`    gust tower: ${outcome.time.toFixed(1)}s, ` +
    `${outcome.sealed}/${level.locks.length} sealed, ` +
    `${outcome.lulls} lull(s), stall peak ${outcome.stallPeak.toFixed(3)}`);

  assert.equal(outcome.stalled, false);
  assert.equal(outcome.solved, true);
  assert.equal(outcome.sealed, level.locks.length);
  assert.ok(outcome.time < level.timeLimit);
  assert.ok(outcome.lulls >= 1, "the finale must actually hit the player with gust lulls");
});
