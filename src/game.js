import { GustCycle } from "./gust.js";
import { SCORING, TOTAL_STAGES, getLevel } from "./levels.js";
import { Mechanism, PHYSICS } from "./mechanism.js";

const BEST_KEY = "g0848-best";
const PERFECT_THRESHOLD = 0.85;

const TUTORIAL_STEPS = [
  "Hold D or → to wind the flywheel. Momentum is the only thing keeping the spectroscope alive.",
  "The Aurum ring answers the flywheel. Watch its dark absorption line climb across the band above.",
  "Ease the line into the Aurum bracket. Tap S to brake with precision; brake while reversing to back out.",
  "The bracket is ready. Press Space or E to latch the Aurum signature before it drifts."
];

const GUST_WARNING_COACH =
  "Gust front. Warnings always arrive in full. When the lull hits, momentum drains and the crank weakens — but stall risk freezes.";

const GUST_LULL_COACH =
  "Lull active. The train is bleeding momentum and the crank is weak. The stall meter is frozen, so hold your line through it.";

const TOWER_COACH =
  "Three signatures. Select rings with 1–3 or by clicking. Seal every lock before the clock; gust warnings buy you time to brace.";

export class Game {
  constructor({ ui, audio, renderer, particles, input }) {
    this.ui = ui;
    this.audio = audio;
    this.renderer = renderer;
    this.particles = particles;
    this.input = input;

    this.state = "boot";
    this.levelIndex = 0;
    this.level = null;
    this.mechanism = null;
    this.gust = null;

    this.score = 0;
    this.stageBaseScore = 0;
    this.timeLeft = 0;
    this.stageElapsed = 0;
    this.stagePrecisions = [];
    this.stagePerfect = 0;
    this.stageStallPeak = 0;
    this.stageSummary = null;
    this.completedStages = [];

    this.best = 0;
    this.time = 0;
    this.effects = { shake: 0 };
    this.pending = null;
    this.endDelay = 0;
    this.helpFrom = "title";

    this.tutorial = null;
    this.coachTimer = 0;
    this.crankTickTimer = 0;
    this.stallWarned = false;
    this.timeWarned = false;
    this.gustShown = null;
    this._initialLine = 0;
    this._frameId = 0;
    this._lastFrame = 0;

    this.frame = (timestamp) => this.onFrame(timestamp);
  }

  init() {
    this.best = this.readBest();
    this.ui.setSound(this.audio.muted);
    this.attachInput();
    this.bindChrome();
    this.bindVisibility();
    this.toTitle();
    this._frameId = window.requestAnimationFrame(this.frame);
  }

  readBest() {
    try {
      return Math.max(0, Number(localStorage.getItem(BEST_KEY)) || 0);
    } catch {
      return 0;
    }
  }

  writeBest(value) {
    const best = Math.max(this.best, Math.round(value));
    this.best = best;
    try {
      localStorage.setItem(BEST_KEY, String(best));
    } catch {
      // Best score is a convenience; storage may be unavailable.
    }
    return best;
  }

  attachInput() {
    Object.assign(this.input.callbacks, {
      onSelect: (index) => this.onSelect(index),
      onLatch: () => this.onLatch(),
      onPause: () => this.onPause(),
      onHelp: () => this.onHelp(),
      onMute: () => this.onMute(),
      onRestart: () => this.onRestart(),
      getLayout: () => this.renderer.layout
    });
    this.ui.onAction = (action) => this.onAction(action);
    this.ui.onSelectRing = (index) => this.onSelect(index);
  }

  bindChrome() {
    document.getElementById("btn-pause")?.addEventListener("click", () => {
      this.audio.click();
      this.onPause();
    });
    document.getElementById("btn-help")?.addEventListener("click", () => {
      this.audio.click();
      this.onHelp();
    });
    document.getElementById("btn-sound")?.addEventListener("click", () => this.onMute());
  }

  bindVisibility() {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.state === "playing") {
        this.pause();
      }
    });
  }

  onFrame(timestamp) {
    if (!this._lastFrame) this._lastFrame = timestamp;
    const dt = Math.min(0.08, Math.max(0, (timestamp - this._lastFrame) / 1000));
    this._lastFrame = timestamp;
    this.update(dt);
    this.render();
    this._frameId = window.requestAnimationFrame(this.frame);
  }

  update(dt) {
    this.time += dt;
    this.particles.update(dt);
    this.effects.shake *= Math.exp(-dt * 7);
    if (this.effects.shake < 0.04) this.effects.shake = 0;

    if (this.state === "playing") {
      this.updatePlaying(dt);
    } else if (this.state === "resolving") {
      this.endDelay -= dt;
      if (this.endDelay <= 0) this.finalizeStage();
    }

    this.ui.updateTelemetry({
      mechanism: this.mechanism,
      gust: this.gust,
      score: Math.round(this.score),
      timeLeft: this.timeLeft
    });
  }

  render() {
    this.renderer.render({
      time: this.time,
      level: this.level,
      mechanism: this.mechanism,
      gust: this.gust,
      particles: this.particles,
      hover: this.state === "playing" ? this.input.hover : null,
      effects: this.effects
    });
  }

  updatePlaying(dt) {
    const controls = this.input.getControls();
    const gustSnapshot = this.gust.update(dt);
    this.handleGustEvents(gustSnapshot.events);

    this.mechanism.step(dt, {
      crank: controls.crank,
      brake: controls.brake,
      gustActive: gustSnapshot.active,
      gustInputScale: gustSnapshot.inputScale
    });

    this.timeLeft = Math.max(0, this.timeLeft - dt);
    this.stageElapsed += dt;
    this.stageStallPeak = Math.max(this.stageStallPeak, this.mechanism.stall);

    this.audio.setWind(gustSnapshot.phase, gustSnapshot.progress);
    this.updateCrankSound(dt, controls);
    this.warnOnStall();
    this.warnOnTime();
    this.updateTutorial(dt);
    this.updateCoachTimer(dt);

    if (this.mechanism.allSealed) {
      this.finishStage(true);
      return;
    }
    if (this.timeLeft <= 0) {
      this.finishStage(false, "time");
      return;
    }
    if (this.mechanism.isStalled) {
      this.finishStage(false, "stall");
    }
  }

  updateCrankSound(dt, controls) {
    if (controls.crank !== 0 && !controls.brake) {
      this.crankTickTimer -= dt;
      if (this.crankTickTimer <= 0) {
        const speed = Math.abs(this.mechanism.flywheelOmega) / PHYSICS.maxOmega;
        this.audio.crankTick(speed);
        this.crankTickTimer = 0.085 + speed * 0.045;
      }
    } else {
      this.crankTickTimer = 0;
    }
  }

  handleGustEvents(events) {
    for (const event of events) {
      if (event.type === "gust-warning") {
        this.audio.gustWarning();
        this.effects.shake = Math.max(this.effects.shake, 1.6);
        if (!this.level.tutorial) {
          this.ui.toast(`Gust front — lull in ${Math.ceil(event.duration)}s. Stall risk will freeze.`, "info", 2400);
        }
        this.ui.announce(`Gust warning. Lull in ${Math.ceil(event.duration)} seconds.`);
      } else if (event.type === "gust-lull") {
        this.audio.gustLull();
        this.effects.shake = Math.max(this.effects.shake, 5);
        if (!this.level.tutorial) {
          this.ui.toast("Lull — momentum draining, crank weakened.", "danger", 2200);
        }
        this.ui.announce("Gust lull. Momentum is draining. Stall risk is frozen.");
      } else if (event.type === "gust-clear") {
        this.audio.gustClear();
        if (!this.level.tutorial) {
          this.ui.toast("Calm window — wind the flywheel.", "success", 1500);
        }
        this.ui.announce("Gust cleared. Calm window.");
      }
    }
  }

  warnOnStall() {
    const stall = this.mechanism.stall;
    if (stall > 0.68 && !this.stallWarned) {
      this.stallWarned = true;
      this.audio.stallAlarm();
      this.ui.toast("Stall imminent — get the train moving.", "danger", 2200);
      this.ui.announce("Stall imminent.");
      this.effects.shake = Math.max(this.effects.shake, 2.5);
    } else if (stall < 0.34) {
      this.stallWarned = false;
    }
  }

  warnOnTime() {
    if (!this.timeWarned && this.timeLeft <= 20) {
      this.timeWarned = true;
      this.ui.toast("Twenty seconds remain. Seal what you can.", "danger", 2200);
      this.ui.announce("Twenty seconds remain.");
    }
  }

  updateTutorial() {
    if (!this.level?.tutorial || !this.tutorial || this.tutorial.done) return;
    const tutorial = this.tutorial;
    const gust = this.gust;
    const index = tutorial.index;

    if (gust.phase === "warning" && this.gustShown !== "warning") {
      this.gustShown = "warning";
      this.ui.showCoach(GUST_WARNING_COACH, 5);
    } else if (gust.phase === "lull" && this.gustShown !== "lull") {
      this.gustShown = "lull";
      this.ui.showCoach(GUST_LULL_COACH, 5);
    } else if (gust.phase === "calm" && this.gustShown) {
      this.gustShown = null;
      if (index < 4) this.showTutorialStep(index);
    }

    const ring = this.mechanism.selectedRing;
    const alignment = this.mechanism.getAlignment(0);
    let next = index;

    if (index === 0 && Math.abs(this.mechanism.flywheelOmega) >= 2) {
      next = 1;
    } else if (index === 1) {
      const moved = Math.abs(this.mechanism.getLinePosition(0) - this._initialLine) > 0.05;
      if (alignment?.inside) next = 3;
      else if (moved || Math.abs(ring.omega) > 0.25) next = 2;
    } else if (index === 2 && alignment?.inside) {
      next = 3;
    }

    if (next !== index) {
      tutorial.index = next;
      if (!this.gustShown) this.showTutorialStep(next);
    }
  }

  showTutorialStep(index) {
    const copy = TUTORIAL_STEPS[index];
    if (copy) this.ui.showCoach(copy, index + 1);
  }

  updateCoachTimer(dt) {
    if (this.level?.tutorial || this.coachTimer <= 0) return;
    this.coachTimer -= dt;
    if (this.coachTimer <= 0) this.ui.hideCoach();
  }

  onSelect(index) {
    if (this.state !== "playing") return;
    if (this.mechanism.selectRing(index)) {
      this.audio.select();
      this.ui.announce(`Ring ${this.mechanism.selectedRing?.label} selected.`);
    }
  }

  onLatch() {
    if (this.state !== "playing") return;
    const result = this.mechanism.tryLatch(this.mechanism.selectedIndex);
    if (!result.ok) {
      this.handleLatchFailure(result);
      return;
    }

    const { lock, ring, precision } = result;
    const points = Math.round(SCORING.latchBase + SCORING.latchPrecision * precision);
    this.score += points;
    this.stagePrecisions.push(precision);
    if (precision >= PERFECT_THRESHOLD) this.stagePerfect += 1;

    this.audio.latchSuccess(precision);
    this.ui.flash("success");
    this.ui.toast(
      `${lock.element} sealed · +${points.toLocaleString("en-US")} · ${Math.round(precision * 100)}% precision`,
      "success",
      2600
    );
    this.ui.announce(`${lock.element} signature sealed with ${Math.round(precision * 100)} percent precision.`);
    this.effects.shake = Math.max(this.effects.shake, 2.4);

    const layout = this.renderer.layout;
    if (layout) {
      const lockMark = layout.locks.find((entry) => entry.ringIndex === ring.index);
      const ringMark = layout.rings[ring.index];
      if (lockMark) this.particles.latchBurst(lockMark.x, lockMark.y, lock.color, lock.glow);
      if (ringMark) this.particles.ring(ringMark.x, ringMark.y, ring.glow, { radius: 44, life: 0.8, width: 2 });
    }

    if (this.tutorial) {
      this.tutorial.index = 4;
      this.tutorial.done = true;
      this.ui.hideCoach();
    } else if (this.coachTimer > 0) {
      this.coachTimer = 0;
      this.ui.hideCoach();
    }

    if (this.mechanism.allSealed) {
      this.finishStage(true);
    }
  }

  handleLatchFailure(result) {
    if (result.reason === "sealed") {
      this.ui.toast("That signature is already sealed.", "info", 1400);
      return;
    }
    if (result.reason !== "misaligned") return;

    const { alignment } = result;
    const lock = alignment.lock;
    const layout = this.renderer.layout;
    this.audio.latchFail();
    this.ui.flash("danger");
    this.ui.toast(
      `Line is ${(alignment.distance * 100).toFixed(1)}% outside the ${lock.element} bracket.`,
      "danger",
      2200
    );
    this.ui.announce(`${lock.element} line is outside the tolerance bracket.`);
    this.effects.shake = Math.max(this.effects.shake, 2.2);
    if (layout) {
      const x = layout.lineX(alignment.position);
      const y = layout.band.y + layout.band.h * 0.5;
      this.particles.failPuff(x, y, lock.color);
    }
  }

  finishStage(success, reason = null) {
    if (this.state !== "playing") return;
    this.state = "resolving";
    this.input.setEnabled(false);
    this.audio.setWind("calm", 0);
    this.ui.hideCoach();
    this.pending = { success, reason };
    this.endDelay = success ? 0.95 : 1.15;

    if (success) {
      const latchPoints = Math.max(0, this.score - this.stageBaseScore);
      const timeBonus = Math.floor(this.timeLeft) * SCORING.timeBonusPerSecond;
      const clean = this.stageStallPeak <= 0.02;
      const cleanBonus = clean ? SCORING.cleanMechanismBonus : 0;
      this.score += timeBonus + cleanBonus;

      const precisions = this.stagePrecisions.slice();
      const precision = precisions.length
        ? precisions.reduce((total, value) => total + value, 0) / precisions.length
        : 0;

      this.stageSummary = {
        levelIndex: this.levelIndex,
        stageScore: latchPoints + timeBonus + cleanBonus,
        latchPoints,
        timeBonus,
        cleanBonus,
        clean,
        precision,
        timeLeft: this.timeLeft,
        timeUsed: this.stageElapsed,
        totalScore: this.score,
        perfect: this.stagePerfect,
        lockCount: this.level.locks.length,
        precisions
      };
      this.completedStages.push(this.stageSummary);

      this.ui.flash("success");
      this.effects.shake = Math.max(this.effects.shake, 4.5);
      this.ui.toast("All signatures sealed — extraction ready.", "success", 1300);
      this.ui.announce("All signatures sealed.");

      const layout = this.renderer.layout;
      if (layout) {
        const color = this.level.locks[this.level.locks.length - 1].color;
        this.particles.burst(layout.w * 0.62, layout.h * 0.4, color, {
          count: 46,
          speed: 210,
          life: 1.35,
          gravity: 24
        });
      }
    } else {
      this.audio.lose();
      this.ui.flash("danger");
      this.ui.toast(reason === "time" ? "The stage clock has expired." : "The mechanism has stalled.", "danger", 1400);
      this.ui.announce(reason === "time" ? "Stage time expired." : "The mechanism stalled.");
      this.effects.shake = Math.max(this.effects.shake, 6);
    }
  }

  finalizeStage() {
    const pending = this.pending;
    this.pending = null;
    if (!pending) return;

    if (pending.success) {
      this.audio.win();
      if (this.levelIndex >= TOTAL_STAGES - 1) {
        const best = this.writeBest(this.score);
        this.state = "victory";
        this.ui.showVictory(this.runStats(best));
      } else {
        this.state = "level-complete";
        this.ui.showLevelComplete(this.level, this.stageSummary);
      }
    } else {
      this.state = "lost";
      this.ui.showLose(
        this.level,
        {
          sealed: this.mechanism.sealedCount,
          total: this.level.locks.length,
          timeLeft: this.timeLeft,
          score: Math.max(0, this.score - this.stageBaseScore),
          best: this.best
        },
        pending.reason
      );
    }
  }

  runStats(best) {
    const stages = this.completedStages;
    const precisions = stages.flatMap((stage) => stage.precisions);
    const precision = precisions.length
      ? precisions.reduce((total, value) => total + value, 0) / precisions.length
      : 0;
    return {
      totalScore: this.score,
      totalTime: stages.reduce((total, stage) => total + stage.timeUsed, 0),
      precision,
      perfectSeals: stages.reduce((total, stage) => total + stage.perfect, 0),
      totalLocks: stages.reduce((total, stage) => total + stage.lockCount, 0),
      best
    };
  }

  onAction(action) {
    this.audio.click();
    switch (action) {
      case "start":
        this.newRun();
        break;
      case "begin":
        this.beginStage();
        break;
      case "help-title":
        this.openHelp("title");
        break;
      case "help-briefing":
        this.openHelp("briefing");
        break;
      case "help-paused":
        this.openHelp("paused");
        break;
      case "resume":
        this.resume();
        break;
      case "restart":
      case "retry":
      case "replay-level":
        this.restartStage();
        break;
      case "next-level":
        this.nextLevel();
        break;
      case "replay-run":
        this.newRun();
        break;
      case "quit":
        this.toTitle();
        break;
      case "close-help":
        this.closeHelp();
        break;
      default:
        break;
    }
  }

  newRun() {
    void this.audio.unlock();
    this.score = 0;
    this.stageBaseScore = 0;
    this.completedStages = [];
    this.levelIndex = 0;
    this.stageSummary = null;
    this.prepareLevel(0);
    this.ui.showBriefing(this.level, { best: this.best });
    this.ui.announce(`${this.level.title}. ${this.level.cards[0].copy}`);
  }

  nextLevel() {
    if (this.levelIndex >= TOTAL_STAGES - 1) {
      this.toTitle();
      return;
    }
    this.levelIndex += 1;
    this.prepareLevel(this.levelIndex);
    this.ui.showBriefing(this.level, { best: this.best });
    this.ui.announce(`${this.level.title}. ${this.level.cards[0].copy}`);
  }

  prepareLevel(index) {
    this.levelIndex = index;
    this.level = getLevel(index);
    this.mechanism = new Mechanism(this.level);
    this.gust = new GustCycle(this.level.gust);
    this.timeLeft = this.level.timeLimit;
    this.stageElapsed = 0;
    this.stagePrecisions = [];
    this.stagePerfect = 0;
    this.stageStallPeak = 0;
    this.stageSummary = null;
    this.pending = null;
    this.coachTimer = 0;
    this.gustShown = null;
    this.stageBaseScore = this.score;
    this.state = "briefing";

    this.renderer.setLevel(this.level);
    this.ui.setLevel(this.level);
    this.ui.hideCoach();
    this.particles.reset();
    this.input.setEnabled(false);
    this.input.hover = null;
    this.audio.setAmbient(false);
    this.audio.setWind("calm", 0);
    this.effects.shake = 0;
    this.ui.setScreen("briefing");
  }

  beginStage() {
    if (!this.level || !this.mechanism) return;
    void this.audio.unlock();

    this.completedStages = this.completedStages.filter((stage) => stage.levelIndex !== this.levelIndex);
    this.score = this.stageBaseScore;
    this.mechanism.reset();
    this.gust.reset();
    this.particles.reset();

    this.timeLeft = this.level.timeLimit;
    this.stageElapsed = 0;
    this.stagePrecisions = [];
    this.stagePerfect = 0;
    this.stageStallPeak = 0;
    this.stageSummary = null;
    this.pending = null;
    this.endDelay = 0;
    this.crankTickTimer = 0;
    this.stallWarned = false;
    this.timeWarned = false;
    this.gustShown = null;
    this._initialLine = this.mechanism.getLinePosition(0);
    this.effects.shake = 0;

    this.tutorial = this.level.tutorial ? { index: 0, done: false } : null;
    this.coachTimer = this.level.tutorial ? 0 : 8;

    this.state = "playing";
    this.input.setEnabled(true);
    this.input.hover = null;
    this.ui.close();
    this.ui.setScreen("playing");
    this.audio.setAmbient(true);
    this.audio.setWind("calm", 0);

    if (this.level.tutorial) {
      this.showTutorialStep(0);
    } else {
      this.ui.showCoach(TOWER_COACH, 1);
    }
    this.ui.announce(`Stage ${this.level.number}: ${this.level.title}.`);
  }

  restartStage() {
    if (!this.level) return;
    this.beginStage();
    this.ui.toast("Stage restarted.", "info", 1200);
  }

  pause() {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.input.setEnabled(false);
    this.audio.setWind("calm", 0);
    this.ui.showPause(this.level, this.pauseStats());
    this.ui.announce("Paused.");
  }

  resume() {
    if (this.state !== "paused") return;
    this.state = "playing";
    this.ui.close();
    this.ui.setScreen("playing");
    this.input.setEnabled(true);
    this.audio.setWind(this.gust.phase, this.gust.progress);
    this.ui.announce("Resumed.");
  }

  pauseStats() {
    return {
      score: Math.max(0, this.score - this.stageBaseScore),
      timeLeft: this.timeLeft,
      sealed: this.mechanism?.sealedCount ?? 0,
      total: this.level?.locks.length ?? 0,
      best: this.best
    };
  }

  openHelp(from) {
    if (this.state === "help") {
      this.closeHelp();
      return;
    }
    if (!["playing", "paused", "title", "briefing"].includes(from)) return;
    this.helpFrom = from;
    this.state = "help";
    this.input.setEnabled(false);
    this.audio.setWind("calm", 0);
    this.ui.showHelp(from === "playing" ? "paused" : from);
    this.ui.announce("Field manual opened.");
  }

  closeHelp() {
    if (this.state !== "help") return;
    this.audio.click();
    this.ui.close();
    if (this.helpFrom === "title") {
      this.state = "title";
      this.ui.showTitle({ best: this.best });
    } else if (this.helpFrom === "briefing") {
      this.state = "briefing";
      this.ui.showBriefing(this.level, { best: this.best });
    } else {
      this.state = "paused";
      this.ui.showPause(this.level, this.pauseStats());
    }
  }

  toTitle() {
    this.levelIndex = 0;
    this.level = getLevel(0);
    this.mechanism = new Mechanism(this.level);
    this.gust = new GustCycle(this.level.gust);
    this.timeLeft = this.level.timeLimit;
    this.score = 0;
    this.stageBaseScore = 0;
    this.stagePrecisions = [];
    this.stagePerfect = 0;
    this.stageStallPeak = 0;
    this.completedStages = [];
    this.stageSummary = null;
    this.pending = null;
    this.state = "title";

    this.renderer.setLevel(this.level);
    this.ui.setLevel(this.level);
    this.ui.hideCoach();
    this.particles.reset();
    this.input.setEnabled(false);
    this.input.hover = null;
    this.audio.setAmbient(false);
    this.audio.setWind("calm", 0);
    this.effects.shake = 0;
    this.ui.showTitle({ best: this.best });
    this.ui.announce("Kinetic Spectroscope. Press Begin calibration.");
  }

  onPause() {
    if (this.state === "help") {
      this.closeHelp();
    } else if (this.state === "playing") {
      this.pause();
    } else if (this.state === "paused") {
      this.resume();
    }
  }

  onHelp() {
    if (this.state === "help") {
      this.closeHelp();
    } else if (["playing", "paused", "title", "briefing"].includes(this.state)) {
      this.openHelp(this.state === "playing" ? "playing" : this.state);
    }
  }

  onRestart() {
    if (["playing", "paused", "lost"].includes(this.state)) {
      this.restartStage();
    }
  }

  onMute() {
    const muted = this.audio.toggleMuted();
    this.ui.setSound(muted);
    this.ui.toast(muted ? "Sound muted." : "Sound enabled.", "info", 1200);
    this.ui.announce(muted ? "Sound muted." : "Sound enabled.");
  }
}
