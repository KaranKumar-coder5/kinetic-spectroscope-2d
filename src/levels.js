import { deepFreeze } from "./utils.js";

/*
  Content-only level definitions.

  A spectral ring's absorption line position is its crank angle normalized to
  0..1. A lock is valid when that position falls within `tolerance` of its
  `target` on the circular spectrum. Each ring drives exactly one lock, so the
  instrument reads as one light path per elemental signature.
*/

export const SCORING = deepFreeze({
  latchBase: 200,
  latchPrecision: 250,
  timeBonusPerSecond: 4,
  cleanMechanismBonus: 250
});

export const LEVELS = deepFreeze([
  {
    id: "calibration-chamber",
    number: 1,
    codename: "Windward Calibration",
    title: "The Calibration Chamber",
    eyebrow: "Stage 01 · Controlled calibration",
    difficulty: "Tutorial",
    timeLimit: 150,
    stallGrace: 20,
    tutorial: true,
    briefing: [
      "A stolen spectroscope hangs in the old aviary, still warm from the watch-lamps. One elemental signature remains in the brass ledger: Aurum.",
      "Charge the flywheel, let the gear train carry momentum into the spectral ring, and seal the Aurum line before the instrument comes to rest."
    ],
    cards: [
      {
        label: "Objective",
        copy: "Align Ring I's dark absorption line inside the Aurum bracket, then latch it."
      },
      {
        label: "Momentum",
        copy: "The crank stores momentum in the flywheel. It bleeds away when you stop; tap S to brake with precision."
      },
      {
        label: "First gust",
        copy: "A training gust will sweep through after the calibration begins. Its warning is always telegraphed."
      }
    ],
    rings: [
      {
        id: "au-ring",
        label: "I",
        name: "Aurum spectral ring",
        color: "#e8b45a",
        glow: "#ffdd9a",
        driveRatio: 0.062,
        startAngle: 0.3,
        friction: 0.22,
        coulomb: 0.08
      }
    ],
    locks: [
      {
        id: "au-lock",
        element: "Aurum",
        symbol: "Au",
        ringIndex: 0,
        target: 0.62,
        tolerance: 0.055,
        color: "#e8b45a",
        glow: "#ffdd9a",
        lineName: "Aurum signature"
      }
    ],
    gust: {
      enabled: true,
      initialCalm: 18,
      warn: 5,
      lull: 3.2,
      calm: 18,
      drain: 1.8,
      ringDrain: 1.0,
      inputScale: 0.55
    }
  },
  {
    id: "gust-tower",
    number: 2,
    codename: "The Gust Tower",
    title: "The Gust Tower",
    eyebrow: "Stage 02 · High-pressure finale",
    difficulty: "Hard",
    timeLimit: 165,
    stallGrace: 9,
    tutorial: false,
    briefing: [
      "Three rings, three stolen signatures, one heist. The tower breathes in violent lulls that drink momentum from the whole gear train.",
      "Cuprum, Ferrum, and Aurum must all be sealed in one sustained run. Use the calm windows. Brace through the lulls. Do not let the mechanism stall."
    ],
    cards: [
      {
        label: "Objective",
        copy: "Seal all three elemental locks before the stage timer expires."
      },
      {
        label: "Coupled gears",
        copy: "Each ring answers the flywheel at a different ratio, and neighbouring rings trade momentum."
      },
      {
        label: "Gust lulls",
        copy: "Warnings appear before every lull. Momentum drains fast, but a lull can brake a runaway line."
      }
    ],
    rings: [
      {
        id: "cu-ring",
        label: "I",
        name: "Cuprum spectral ring",
        color: "#dd8358",
        glow: "#ffb083",
        driveRatio: 0.05,
        startAngle: 0.62,
        friction: 0.2,
        coulomb: 0.07
      },
      {
        id: "fe-ring",
        label: "II",
        name: "Ferrum spectral ring",
        color: "#8ec4d9",
        glow: "#c9f2ff",
        driveRatio: 0.072,
        startAngle: 5.15,
        friction: 0.22,
        coulomb: 0.08
      },
      {
        id: "au-ring",
        label: "III",
        name: "Aurum spectral ring",
        color: "#e8b45a",
        glow: "#ffdd9a",
        driveRatio: 0.06,
        startAngle: 1.1,
        friction: 0.2,
        coulomb: 0.07
      }
    ],
    locks: [
      {
        id: "cu-lock",
        element: "Cuprum",
        symbol: "Cu",
        ringIndex: 0,
        target: 0.8,
        tolerance: 0.033,
        color: "#dd8358",
        glow: "#ffb083",
        lineName: "Cuprum signature"
      },
      {
        id: "fe-lock",
        element: "Ferrum",
        symbol: "Fe",
        ringIndex: 1,
        target: 0.29,
        tolerance: 0.035,
        color: "#8ec4d9",
        glow: "#c9f2ff",
        lineName: "Ferrum signature"
      },
      {
        id: "au-lock",
        element: "Aurum",
        symbol: "Au",
        ringIndex: 2,
        target: 0.56,
        tolerance: 0.033,
        color: "#e8b45a",
        glow: "#ffdd9a",
        lineName: "Aurum signature"
      }
    ],
    gust: {
      enabled: true,
      initialCalm: 9,
      warn: 3.6,
      lull: 3.4,
      calm: 9.5,
      drain: 2.8,
      ringDrain: 1.6,
      inputScale: 0.3
    }
  }
]);

export const TOTAL_STAGES = LEVELS.length;

export function getLevel(index) {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, index))];
}

export function lockForRing(level, ringIndex) {
  return level.locks.find((lock) => lock.ringIndex === ringIndex) ?? null;
}
