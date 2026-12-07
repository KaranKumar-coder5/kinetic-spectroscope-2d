import { clamp01 } from "./utils.js";

/*
  Deterministic phase clock: calm -> warning -> lull -> calm ...
  Warning is always shown in full before a lull can touch the mechanism, so the
  player is never surprised by losing momentum.
*/

export const GUST_PHASE = Object.freeze({
  OFF: "off",
  CALM: "calm",
  WARNING: "warning",
  LULL: "lull"
});

const PHASE_ORDER = [GUST_PHASE.CALM, GUST_PHASE.WARNING, GUST_PHASE.LULL];

export class GustCycle {
  constructor(config = {}) {
    this.config = config;
    this.enabled = Boolean(config.enabled);
    this.reset();
  }

  reset() {
    this.phase = this.enabled ? GUST_PHASE.CALM : GUST_PHASE.OFF;
    this.duration = this.enabled ? Math.max(0.1, this.config.initialCalm ?? 20) : Infinity;
    this.timer = this.duration;
    this.cycle = 0;
    this.events = [];
  }

  get isActive() {
    return this.phase === GUST_PHASE.LULL;
  }

  get isWarning() {
    return this.phase === GUST_PHASE.WARNING;
  }

  get inputScale() {
    return this.isActive ? clamp01(this.config.inputScale ?? 0.35) : 1;
  }

  get drain() {
    return this.isActive ? Math.max(0, this.config.drain ?? 2) : 0;
  }

  get ringDrain() {
    return this.isActive ? Math.max(0, this.config.ringDrain ?? 1) : 0;
  }

  // 0 at the start of this phase, 1 when it ends.
  get progress() {
    if (!Number.isFinite(this.duration) || this.duration <= 0) return 0;
    return clamp01(1 - this.timer / this.duration);
  }

  get timeToPhaseEnd() {
    return this.timer;
  }

  update(dt) {
    this.events = [];
    if (!this.enabled || !Number.isFinite(dt) || dt <= 0) return this.snapshot();

    let remaining = dt;
    while (remaining > 0) {
      const step = Math.min(remaining, this.timer);
      this.timer -= step;
      remaining -= step;
      if (this.timer <= 1e-6) {
        this.advance();
        if (remaining <= 1e-6) break;
      }
    }
    return this.snapshot();
  }

  advance() {
    if (this.phase === GUST_PHASE.CALM) {
      this.duration = Math.max(0.1, this.config.warn ?? 4);
      this.phase = GUST_PHASE.WARNING;
      this.events.push({ type: "gust-warning", duration: this.duration });
    } else if (this.phase === GUST_PHASE.WARNING) {
      this.duration = Math.max(0.1, this.config.lull ?? 3.5);
      this.phase = GUST_PHASE.LULL;
      this.cycle += 1;
      this.events.push({ type: "gust-lull", duration: this.duration, cycle: this.cycle });
    } else if (this.phase === GUST_PHASE.LULL) {
      this.duration = Math.max(0.1, this.config.calm ?? 12);
      this.phase = GUST_PHASE.CALM;
      this.events.push({ type: "gust-clear", duration: this.duration });
    }
    this.timer = this.duration;
    return this.phase;
  }

  snapshot() {
    return {
      phase: this.phase,
      active: this.isActive,
      warning: this.isWarning,
      inputScale: this.inputScale,
      drain: this.drain,
      ringDrain: this.ringDrain,
      progress: this.progress,
      remaining: this.timer,
      duration: this.duration,
      cycle: this.cycle,
      events: this.events
    };
  }

  get phaseIndex() {
    const index = PHASE_ORDER.indexOf(this.phase);
    return index < 0 ? 0 : index;
  }
}
