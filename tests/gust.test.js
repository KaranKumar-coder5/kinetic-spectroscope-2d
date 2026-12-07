import test from "node:test";
import assert from "node:assert/strict";

import { GustCycle, GUST_PHASE } from "../src/gust.js";

const config = {
  enabled: true,
  initialCalm: 2,
  warn: 1,
  lull: 1,
  calm: 3,
  drain: 2.5,
  ringDrain: 1.4,
  inputScale: 0.35
};

test("the wind follows calm, warning, lull, calm in order", () => {
  const gust = new GustCycle(config);
  assert.equal(gust.phase, GUST_PHASE.CALM);
  assert.equal(gust.timer, 2);

  let snapshot = gust.update(2);
  assert.equal(snapshot.phase, GUST_PHASE.WARNING);
  assert.equal(gust.events[0].type, "gust-warning");

  snapshot = gust.update(1);
  assert.equal(snapshot.phase, GUST_PHASE.LULL);
  assert.equal(snapshot.active, true);
  assert.equal(snapshot.cycle, 1);
  assert.equal(gust.events[0].type, "gust-lull");

  snapshot = gust.update(1);
  assert.equal(snapshot.phase, GUST_PHASE.CALM);
  assert.equal(snapshot.active, false);
  assert.equal(gust.events[0].type, "gust-clear");
});

test("a lull is always preceded by a telegraphed warning", () => {
  const gust = new GustCycle(config);
  const events = [];
  for (let frame = 0; frame < 240; frame += 1) {
    gust.update(1 / 60);
    for (const event of gust.events) events.push(event.type);
    if (gust.phase === GUST_PHASE.LULL) break;
  }

  const lullIndex = events.indexOf("gust-lull");
  const warningIndex = events.indexOf("gust-warning");
  assert.ok(warningIndex >= 0, "warning must fire before the lull");
  assert.ok(lullIndex > warningIndex, "lull must arrive after its warning");
});

test("momentum drain and crank weakening only apply during a lull", () => {
  const gust = new GustCycle(config);
  assert.equal(gust.isActive, false);
  assert.equal(gust.inputScale, 1);
  assert.equal(gust.drain, 0);
  assert.equal(gust.ringDrain, 0);

  gust.update(3);
  assert.equal(gust.phase, GUST_PHASE.LULL);
  assert.equal(gust.inputScale, config.inputScale);
  assert.equal(gust.drain, config.drain);
  assert.equal(gust.ringDrain, config.ringDrain);

  gust.update(1);
  assert.equal(gust.isActive, false);
  assert.equal(gust.inputScale, 1);
  assert.equal(gust.drain, 0);
});

test("cycles repeat indefinitely with deterministic timing", () => {
  const gust = new GustCycle(config);
  const twin = new GustCycle(config);
  const dt = 1 / 60;

  for (let frame = 0; frame < Math.round(28 / dt); frame += 1) {
    gust.update(dt);
    twin.update(dt);
  }

  assert.ok(gust.cycle >= 3, "28 seconds should contain several gusts");
  assert.equal(gust.phase, twin.phase);
  assert.equal(gust.timer, twin.timer);
  assert.equal(gust.cycle, twin.cycle);
});

test("a disabled gust stays calmly off", () => {
  const gust = new GustCycle({ enabled: false });
  const snapshot = gust.update(500);
  assert.equal(snapshot.phase, GUST_PHASE.OFF);
  assert.equal(snapshot.active, false);
  assert.equal(snapshot.warning, false);
  assert.equal(gust.inputScale, 1);
  assert.equal(gust.drain, 0);
});

test("large updates still emit every phase transition", () => {
  const gust = new GustCycle(config);
  gust.update(4.5); // 2 s calm + 1 s warning + 1 s lull + 0.5 s calm

  assert.equal(gust.cycle, 1);
  assert.equal(gust.phase, GUST_PHASE.CALM);
  assert.equal(gust.timer, 2.5);
  assert.deepEqual(
    gust.events.map((event) => event.type),
    ["gust-warning", "gust-lull", "gust-clear"]
  );
});
