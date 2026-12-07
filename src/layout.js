import { clamp } from "./utils.js";

/*
  Pure geometry for the stage. The renderer draws from this, and pointer input
  hit-tests the same structures, so what the player sees is what they can grab.
  Two compositions are supported: a wide optical bench and a stacked portrait
  instrument.
*/

export function computeLayout(width, height, level) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const wide = w / h >= 1.25;
  const compact = w < 720 || h < 460;
  const ringCount = level.rings.length;
  const ringLabels = level.rings.map((ring) => ring.label);

  let band;
  let lamp;
  let prism;
  let crank;
  let rings;

  if (wide) {
    const bandHeight = clamp(h * 0.105, 46, 90);
    band = {
      x: w * 0.255,
      y: h * 0.29,
      w: w * 0.685,
      h: bandHeight
    };

    lamp = {
      x: w * 0.068,
      y: band.y + band.h * 0.48,
      r: clamp(w * 0.028, 16, 42)
    };

    prism = {
      x: w * 0.166,
      y: band.y + band.h * 0.56,
      size: clamp(w * 0.032, 22, 48)
    };

    const ringRadius = clamp(Math.min(w * 0.078, h * 0.195), 42, 122);
    const groupCenterX = w * 0.66;
    const spacing = Math.min(ringRadius * 2.3, w * 0.21);
    const ringY = h * 0.71;
    rings = Array.from({ length: ringCount }, (_, index) => ({
      index,
      label: ringLabels[index],
      x: groupCenterX + (index - (ringCount - 1) / 2) * spacing,
      y: ringY,
      r: ringRadius
    }));

    crank = {
      x: w * 0.118,
      y: h * 0.72,
      r: clamp(Math.min(w * 0.085, h * 0.185), 44, 116)
    };
  } else {
    const bandHeight = clamp(h * 0.078, 34, 60);
    band = {
      x: w * 0.075,
      y: h * 0.285,
      w: w * 0.85,
      h: bandHeight
    };

    lamp = {
      x: w * 0.075,
      y: h * 0.105,
      r: clamp(w * 0.045, 14, 30)
    };

    prism = {
      x: w * 0.215,
      y: h * 0.18,
      size: clamp(w * 0.06, 22, 40)
    };

    const ringRadius = clamp(Math.min(w * 0.12, h * 0.088), 28, 68);
    const spacing = Math.min(ringRadius * 2.34, w * 0.255);
    const ringY = h * 0.565;
    rings = Array.from({ length: ringCount }, (_, index) => ({
      index,
      label: ringLabels[index],
      x: w * 0.5 + (index - (ringCount - 1) / 2) * spacing,
      y: ringY,
      r: ringRadius
    }));

    crank = {
      x: w * 0.5,
      y: h * 0.79,
      r: clamp(Math.min(w * 0.15, h * 0.07), 26, 56)
    };
  }

  band.innerX = band.x + Math.max(9, band.w * 0.012);
  band.innerW = band.w - Math.max(18, band.w * 0.024);

  const lockOffset = clamp(band.h * 0.72, 26, 58);
  const lockRadius = clamp(ringCount > 2 ? 15 : 18, 13, 22);

  const locks = level.locks.map((lock) => ({
    ...lock,
    x: band.innerX + lock.target * band.innerW,
    y: band.y - lockOffset,
    r: lockRadius
  }));

  return {
    w,
    h,
    wide,
    compact,
    band,
    lamp,
    prism,
    crank,
    rings,
    locks,
    lineX: (position) => band.innerX + position * band.innerW,
    tolerancePx: (lock) => lock.tolerance * band.innerW
  };
}

export function hitTestLayout(layout, x, y) {
  let best = null;
  let bestDistance = Infinity;

  for (const ring of layout.rings) {
    const distance = Math.hypot(x - ring.x, y - ring.y);
    if (distance <= ring.r * 1.06 && distance < bestDistance) {
      best = { type: "ring", index: ring.index, distance };
      bestDistance = distance;
    }
  }

  if (best) return best;

  for (const lock of layout.locks) {
    const distance = Math.hypot(x - lock.x, y - lock.y);
    if (distance <= lock.r * 1.3 && distance < bestDistance) {
      best = { type: "lock", index: lock.ringIndex, lockId: lock.id, distance };
      bestDistance = distance;
    }
  }

  if (best) return best;

  const crankDistance = Math.hypot(x - layout.crank.x, y - layout.crank.y);
  if (crankDistance <= layout.crank.r * 1.04) {
    return { type: "crank", index: 0, distance: crankDistance };
  }

  return null;
}
