import test from "node:test";
import assert from "node:assert/strict";

import { Mechanism, PHYSICS } from "../src/mechanism.js";
import { LEVELS } from "../src/levels.js";
import { TAU } from "../src/utils.js";

const level = LEVELS[0];
const tower = LEVELS[1];

function run(mechanism, seconds, controls = {}, dt = 1 / 60) {
  const frames = Math.round(seconds / dt);
  for (let frame = 0; frame < frames; frame += 1) {
    mechanism.step(dt, controls);
  }
}

function idleMechanism(definition = level) {
  return new Mechanism(definition);
}

test("crank torque accelerates the flywheel in either direction", () => {
  const forward = idleMechanism();
  run(forward, 1, { crank: 1 });
  assert.ok(forward.flywheel.omega > 10, "forward crank should spin the wheel up");
  assert.ok(forward.flywheel.omega <= PHYSICS.maxOmega);

  const reverse = idleMechanism();
  run(reverse, 1, { crank: -1 });
  assert.ok(reverse.flywheel.omega < -10, "reverse crank should spin the wheel the other way");
});

test("the flywheel coasts down under drag and stops completely", () => {
  const mechanism = idleMechanism();
  mechanism.flywheel.omega = 8;
  run(mechanism, 1);
  assert.ok(mechanism.flywheel.omega < 8);

  run(mechanism, 6);
  assert.equal(mechanism.flywheel.omega, 0, "Coulomb friction must bring the shaft to rest");
});

test("braking sheds momentum faster than coasting", () => {
  const coasting = idleMechanism();
  const braking = idleMechanism();
  coasting.flywheel.omega = 8;
  braking.flywheel.omega = 8;

  run(coasting, 0.3);
  run(braking, 0.3, { brake: true });
  assert.ok(braking.flywheel.omega < coasting.flywheel.omega);
});

test("ring speed tracks the flywheel through its drive ratio", () => {
  const mechanism = idleMechanism(tower);
  mechanism.flywheel.omega = 20;
  mechanism.step(0.5, {});

  const ring = mechanism.rings[0];
  const expected = 20 * ring.driveRatio;
  assert.ok(ring.omega > expected * 0.5, "ring should follow the meshed flywheel");
  assert.ok(ring.omega <= PHYSICS.ringMaxOmega);
  assert.ok(Math.abs(ring.theta - tower.rings[0].startAngle) > 0.01, "ring must turn");
});

test("neighbouring rings trade momentum through the mesh", () => {
  const mechanism = idleMechanism(tower);
  mechanism.flywheel.omega = 0;
  mechanism.rings[0].omega = 6;
  mechanism.rings[1].omega = 0;
  mechanism.rings[2].omega = 0;

  mechanism.step(0.02, {});
  assert.ok(mechanism.rings[0].omega < 6, "driving ring loses momentum");
  assert.ok(mechanism.rings[1].omega > 0, "neighbour receives momentum");
});

test("a line inside the bracket latches and seals its lock", () => {
  const mechanism = idleMechanism();
  const lock = mechanism.locks[0];
  mechanism.rings[0].theta = lock.target * TAU;

  const alignment = mechanism.getAlignment(0);
  assert.ok(alignment.inside);
  assert.ok(alignment.distance < 1e-9);

  const result = mechanism.tryLatch(0);
  assert.equal(result.ok, true);
  assert.ok(result.precision > 0.99);
  assert.equal(mechanism.rings[0].sealed, true);
  assert.equal(mechanism.rings[0].omega, 0);
  assert.equal(lock.sealed, true);
  assert.equal(mechanism.sealedCount, 1);
  assert.equal(mechanism.allSealed, true);
});

test("a line outside the bracket is rejected and keeps its lock open", () => {
  const mechanism = idleMechanism();
  const lock = mechanism.locks[0];
  mechanism.rings[0].theta = (lock.target - lock.tolerance * 2) * TAU;

  const result = mechanism.tryLatch(0);
  assert.equal(result.ok, false);
  assert.equal(result.reason, "misaligned");
  assert.equal(result.direction, 1);
  assert.equal(lock.sealed, false);
  assert.equal(mechanism.allSealed, false);
});

test("a sealed ring cannot be latched twice", () => {
  const mechanism = idleMechanism();
  const lock = mechanism.locks[0];
  mechanism.rings[0].theta = lock.target * TAU;
  assert.equal(mechanism.tryLatch(0).ok, true);

  const second = mechanism.tryLatch(0);
  assert.equal(second.ok, false);
  assert.equal(second.reason, "sealed");
});

test("tolerance wraps across the 0/1 spectrum edge", () => {
  const wrappedLevel = {
    timeLimit: 60,
    stallGrace: 10,
    gust: { enabled: false },
    rings: [
      {
        id: "wrap-ring",
        label: "I",
        name: "Wrap ring",
        color: "#ffffff",
        glow: "#ffffff",
        driveRatio: 0.06,
        startAngle: 0,
        friction: 0.2,
        coulomb: 0.07
      }
    ],
    locks: [
      {
        id: "wrap-lock",
        element: "Testum",
        symbol: "Te",
        ringIndex: 0,
        target: 0.01,
        tolerance: 0.03,
        color: "#ffffff",
        glow: "#ffffff",
        lineName: "Test signature"
      }
    ]
  };

  const mechanism = new Mechanism(wrappedLevel);
  mechanism.rings[0].theta = 0.995 * TAU;
  const alignment = mechanism.getAlignment(0);
  assert.ok(alignment.inside, "0.995 is within 0.015 of the 0.01 target");
  assert.equal(mechanism.tryLatch(0).ok, true);
});

test("idling fills the stall meter and a lull freezes it", () => {
  const mechanism = idleMechanism();
  run(mechanism, 5);
  const stalled = mechanism.stall;
  assert.ok(stalled > 0.2 && stalled < 0.5, "stall should build over the grace window");

  run(mechanism, 5, { gustActive: true });
  assert.equal(mechanism.stall, stalled, "a gust lull must not add stall pressure");

  run(mechanism, 30, { gustActive: false });
  assert.equal(mechanism.isStalled, true);
});

test("restoring momentum drains the stall meter", () => {
  const mechanism = idleMechanism();
  run(mechanism, 8);
  const stalled = mechanism.stall;
  assert.ok(stalled > 0);

  mechanism.flywheel.omega = 10;
  mechanism.step(0.5, {});
  assert.ok(mechanism.stall < stalled, "a moving mechanism should recover");
});

test("reset restores an unsealed, stopped instrument", () => {
  const mechanism = idleMechanism();
  const lock = mechanism.locks[0];
  mechanism.rings[0].theta = lock.target * TAU;
  mechanism.tryLatch(0);
  run(mechanism, 1);

  mechanism.reset();
  assert.equal(mechanism.flywheel.omega, 0);
  assert.equal(mechanism.stall, 0);
  assert.equal(mechanism.sealedCount, 0);
  assert.equal(mechanism.allSealed, false);
  assert.ok(Math.abs(mechanism.rings[0].theta - level.rings[0].startAngle) < 1e-9);
});

test("flywheel speed is clamped to the physical maximum", () => {
  const mechanism = idleMechanism();
  mechanism.flywheel.omega = 500;
  mechanism.step(1 / 120, {});
  assert.ok(Math.abs(mechanism.flywheel.omega) <= PHYSICS.maxOmega);
});
