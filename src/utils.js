// Shared, DOM-free helpers used by the simulation, renderer, UI, and tests.

export const TAU = Math.PI * 2;
export const EPSILON = 1e-9;

export const PALETTE = Object.freeze({
  ink: "#07100f",
  deep: "#0b1715",
  panel: "#11201d",
  brass: "#c9a15f",
  brassBright: "#f2d79d",
  brassDim: "#8f7244",
  cream: "#f3e8d2",
  muted: "#92a89e",
  faint: "#5d726a",
  teal: "#57d7c8",
  gold: "#e8b45a",
  copper: "#dd8358",
  steel: "#8ec4d9",
  danger: "#e06b5b",
  success: "#74d6a6",
  violet: "#b38ad6"
});

// Violet through red, matching the visible spectrum used by the instrument.
export const SPECTRUM = Object.freeze([
  "#713b96",
  "#5d55c8",
  "#4a8fdc",
  "#53c3c1",
  "#79cd85",
  "#d5d06a",
  "#e9a251",
  "#dd6b52"
]);

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value) {
  return clamp(value, 0, 1);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function invLerp(a, b, value) {
  return Math.abs(b - a) < EPSILON ? 0 : (value - a) / (b - a);
}

export function smoothstep(edge0, edge1, value) {
  const t = clamp01(invLerp(edge0, edge1, value));
  return t * t * (3 - 2 * t);
}

export function moveTowards(current, target, maxDelta) {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

// Frame-rate independent exponential smoothing.
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function wrap(value, min, max) {
  const range = max - min;
  if (range <= 0) return min;
  return ((((value - min) % range) + range) % range) + min;
}

export function wrap01(value) {
  return wrap(value, 0, 1);
}

export function wrapAngle(angle) {
  return wrap(angle, 0, TAU);
}

// Shortest signed angular delta, in (-PI, PI].
export function angleDelta(from, to) {
  return wrap(to - from + Math.PI, 0, TAU) - Math.PI;
}

// Shortest signed distance on a 0..1 ring, in (-0.5, 0.5].
export function circularDelta(from, to) {
  return wrap(to - from + 0.5, 0, 1) - 0.5;
}

export function circularDistance(from, to) {
  return Math.abs(circularDelta(from, to));
}

export function easeOutCubic(t) {
  const p = 1 - clamp01(t);
  return 1 - p * p * p;
}

export function easeInCubic(t) {
  const p = clamp01(t);
  return p * p * p;
}

export function easeInOutCubic(t) {
  const p = clamp01(t);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

export function easeOutBack(t, overshoot = 1.2) {
  const p = clamp01(t) - 1;
  return 1 + (overshoot + 1) * p * p * p + overshoot * p * p;
}

export function formatTime(seconds) {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

export function formatScore(score) {
  return Math.round(score).toLocaleString("en-US");
}

export function roman(value) {
  const numerals = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
  return numerals[value] || String(value + 1);
}

export function hexToRgb(hex) {
  let value = hex.replace("#", "").trim();
  if (value.length === 3) {
    value = value
      .split("")
      .map((char) => char + char)
      .join("");
  }
  const parsed = Number.parseInt(value, 16);
  if (!Number.isFinite(parsed)) return { r: 255, g: 255, b: 255 };
  return {
    r: (parsed >> 16) & 255,
    g: (parsed >> 8) & 255,
    b: parsed & 255
  };
}

export function withAlpha(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha)})`;
}

export function mixColor(hexA, hexB, amount) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = clamp01(amount);
  const toHex = (n) => Math.round(n).toString(16).padStart(2, "0");
  return `#${toHex(lerp(a.r, b.r, t))}${toHex(lerp(a.g, b.g, t))}${toHex(lerp(a.b, b.b, t))}`;
}

// Small deterministic PRNG. Used for scenery so the workshop is stable between frames.
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function seedRange(random, min, max) {
  return min + (max - min) * random();
}

export function signOrZero(value, threshold = EPSILON) {
  if (value > threshold) return 1;
  if (value < -threshold) return -1;
  return 0;
}

export function roundTo(value, step = 1) {
  return Math.round(value / step) * step;
}

// Converts a 0..1 position into a CSS-friendly percentage string.
export function percent(value) {
  return `${clamp01(value) * 100}%`;
}

export function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}
