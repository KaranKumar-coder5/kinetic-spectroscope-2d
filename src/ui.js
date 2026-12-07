import { formatScore, formatTime } from "./utils.js";

/*
  All DOM reads/writes live here. Game states call these render methods; the
  per-frame telemetry updater only touches values that actually changed so the
  HUD stays cheap during the simulation loop.
*/

function lockChipMarkup(lock) {
  return `
    <button type="button" class="lock-chip" data-lock-index="${lock.ringIndex}" style="--lock-color:${lock.color}">
      <span class="lock-glyph">${lock.symbol}</span>
      <span class="lock-meta">
        <strong>${lock.element}</strong>
        <small>Awaiting</small>
      </span>
    </button>`;
}

function lockPillMarkup(lock) {
  return `<span class="brief-lock" style="--lock-color:${lock.color}"><i>${lock.symbol}</i>${lock.element}</span>`;
}

export class UI {
  constructor(root = document) {
    this.root = root;
    this.app = root.getElementById("app");
    this.overlay = root.getElementById("overlay");
    this.panel = root.getElementById("overlay-panel");
    this.boot = root.getElementById("boot-screen");

    this.levelLabel = root.getElementById("level-label");
    this.scoreValue = root.getElementById("score-value");
    this.timerStat = root.getElementById("timer-stat");
    this.timerValue = root.getElementById("timer-value");

    this.momentumFill = root.getElementById("momentum-fill");
    this.momentumNeedle = root.getElementById("momentum-needle");
    this.momentumValue = root.getElementById("momentum-value");
    this.momentumState = root.getElementById("momentum-state");
    this.momentumMeter = root.getElementById("momentum-meter");
    this.stallFill = root.getElementById("stall-fill");
    this.stallMeter = root.getElementById("stall-meter");

    this.windCard = root.getElementById("wind-card");
    this.windPhase = root.getElementById("wind-phase");
    this.windReadout = root.getElementById("wind-readout");
    this.windPips = Array.from(root.querySelectorAll("#wind-pips i"));

    this.lockCount = root.getElementById("lock-count");
    this.lockChips = root.getElementById("lock-chips");
    this.ringSelected = root.getElementById("ring-selected");
    this.ringDrift = root.getElementById("ring-drift");
    this.ringSpeed = root.getElementById("ring-speed");

    this.gustRibbon = root.getElementById("gust-ribbon");
    this.gustCopy = root.getElementById("gust-copy");
    this.gustTimer = root.getElementById("gust-timer");
    this.coachCard = root.getElementById("coach-card");
    this.coachIndex = root.getElementById("coach-index");
    this.coachCopy = root.getElementById("coach-copy");
    this.toastEl = root.getElementById("toast");
    this.flashEl = root.getElementById("stage-flash");
    this.liveRegion = root.getElementById("live-region");
    this.soundButton = root.getElementById("btn-sound");

    this.onAction = null;
    this.onSelectRing = null;

    this._overlayOpen = false;
    this._lastFocus = null;
    this._toastTimer = 0;
    this._flashTimer = 0;
    this._cache = {};
    this._helpReturn = "title";
    this._pendingScreen = "title";

    this.panel.addEventListener("click", (event) => {
      const button = event.target.closest("[data-action]");
      if (!button) return;
      event.preventDefault();
      this.onAction?.(button.dataset.action, button);
    });

    this.lockChips.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-lock-index]");
      if (!chip) return;
      this.onSelectRing?.(Number(chip.dataset.lockIndex));
    });

    root.addEventListener("keydown", (event) => {
      if (!this._overlayOpen || event.key !== "Tab") return;
      const focusable = Array.from(
        this.panel.querySelectorAll("button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  hideBoot() {
    this.boot?.classList.add("is-done");
    window.setTimeout(() => this.boot?.remove(), 600);
  }

  setScreen(name) {
    this.app.dataset.screen = name;
  }

  setLevel(level) {
    this.levelLabel.textContent = level.codename;
    this.lockCount.textContent = `0 / ${level.locks.length}`;
    this.lockChips.innerHTML = level.locks.map(lockChipMarkup).join("");
    this._cache = {};
  }

  setSound(muted) {
    if (!this.soundButton) return;
    this.soundButton.setAttribute("aria-pressed", muted ? "false" : "true");
    this.soundButton.setAttribute("aria-label", muted ? "Enable sound" : "Mute sound");
    this.soundButton.title = muted ? "Enable sound (M)" : "Mute sound (M)";
  }

  announce(text) {
    if (!this.liveRegion) return;
    this.liveRegion.textContent = "";
    window.setTimeout(() => {
      this.liveRegion.textContent = text;
    }, 40);
  }

  toast(message, kind = "info", duration = 2200) {
    if (!this.toastEl) return;
    window.clearTimeout(this._toastTimer);
    this.toastEl.textContent = message;
    this.toastEl.classList.remove("is-success", "is-danger");
    if (kind === "success") this.toastEl.classList.add("is-success");
    if (kind === "danger") this.toastEl.classList.add("is-danger");
    this.toastEl.classList.add("is-visible");
    this._toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove("is-visible");
    }, duration);
  }

  flash(kind = "success") {
    if (!this.flashEl) return;
    window.clearTimeout(this._flashTimer);
    this.flashEl.classList.remove("is-success", "is-danger");
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add(kind === "danger" ? "is-danger" : "is-success");
    this._flashTimer = window.setTimeout(() => {
      this.flashEl.classList.remove("is-success", "is-danger");
    }, 700);
  }

  showCoach(copy, index = 1) {
    if (!this.coachCard) return;
    this.coachIndex.textContent = String(index).padStart(2, "0");
    this.coachCopy.textContent = copy;
    this.coachCard.hidden = false;
    this.announce(`Instruction ${index}: ${copy}`);
  }

  hideCoach() {
    if (this.coachCard) this.coachCard.hidden = true;
  }

  updateTelemetry({ mechanism, gust, score, timeLeft, infiniteTime = false }) {
    if (!mechanism || !gust) return;

    const ratio = mechanism.momentumRatio;
    const percentValue = Math.round(ratio * 100);
    this._text("momentum", this.momentumValue, String(percentValue));
    this._style("momentumFill", this.momentumFill, "width", `${(ratio * 100).toFixed(1)}%`);
    this._style("momentumNeedle", this.momentumNeedle, "left", `${(ratio * 100).toFixed(1)}%`);
    this._class("momentumNeg", this.momentumFill, "is-negative", mechanism.flywheelOmega < -0.04);
    this.momentumMeter?.setAttribute("aria-valuenow", String(percentValue));

    let state = "STILL";
    if (mechanism.allSealed) state = "SEALED";
    else if (mechanism.isStalled) state = "STALLED";
    else if (mechanism.flywheel.braking) state = "BRAKE";
    else if (mechanism.isCranking) state = "WINDING";
    else if (ratio > 0.02) state = mechanism.flywheelOmega < 0 ? "REVERSE" : "DRIFT";
    this._text("momentumState", this.momentumState, state);

    const stallPercent = Math.round(mechanism.stall * 100);
    this._style("stallFill", this.stallFill, "width", `${stallPercent}%`);
    this._class("stallCritical", this.stallMeter, "is-critical", mechanism.stall > 0.62);
    this.stallMeter?.setAttribute("aria-valuenow", String(stallPercent));

    const phase = gust.phase;
    const phaseLabel = phase === "warning" ? "WARNING" : phase === "lull" ? "LULL" : phase === "off" ? "OFF" : "CALM";
    this._text("windPhase", this.windPhase, phaseLabel);
    this._class("windWarning", this.windCard, "is-warning", phase === "warning");
    this._class("windLull", this.windCard, "is-lull", phase === "lull");

    const seconds = Math.max(0, Math.ceil(gust.timeToPhaseEnd ?? gust.remaining ?? 0));
    const readout =
      phase === "warning"
        ? `Gust front · ${seconds}s to lull`
        : phase === "lull"
          ? "LULL · momentum bleeding"
          : phase === "off"
            ? "Windward offline"
            : `Calm window · ${seconds}s`;
    this._text("windReadout", this.windReadout, readout);

    const lit = phase === "warning" || phase === "lull"
      ? Math.ceil((1 - gust.progress) * this.windPips.length)
      : Math.min(this.windPips.length, Math.ceil((1 - gust.progress) * 4) + 4);
    if (this._cache.windLit !== lit) {
      this._cache.windLit = lit;
      this.windPips.forEach((pip, index) => pip.classList.toggle("is-lit", index < lit));
    }

    this.gustRibbon.hidden = phase !== "warning" && phase !== "lull";
    if (!this.gustRibbon.hidden) {
      const lull = phase === "lull";
      this.gustRibbon.classList.toggle("is-lull", lull);
      this._text("gustCopy", this.gustCopy, lull ? "Gust lull — brace the train" : "Gust front approaching");
      this._text("gustTimer", this.gustTimer, lull ? `${seconds}s` : `LULL IN ${seconds}s`);
    }

    const selectedIndex = mechanism.selectedIndex;
    const selectedRing = mechanism.selectedRing;
    const alignment = mechanism.getAlignment(selectedIndex);
    const ringLabel = selectedRing ? selectedRing.label : "—";
    this._text("ringSelected", this.ringSelected, ringLabel);
    if (alignment) {
      const drift = alignment.lock.sealed ? "LOCKED" : `${alignment.delta >= 0 ? "+" : ""}${(alignment.delta * 100).toFixed(1)}%`;
      this._text("ringDrift", this.ringDrift, drift);
      this._text("ringSpeed", this.ringSpeed, Math.abs(selectedRing.omega).toFixed(2));
    }

    this.lockCount.textContent = `${mechanism.sealedCount} / ${mechanism.locks.length}`;
    mechanism.locks.forEach((lock, index) => {
      const chip = this.lockChips.children[index];
      if (!chip) return;
      const lockAlignment = mechanism.getAlignment(lock.ringIndex);
      const sealed = lock.sealed;
      const ready = !sealed && Boolean(lockAlignment?.inside);
      chip.classList.toggle("is-sealed", sealed);
      chip.classList.toggle("is-ready", ready);
      chip.classList.toggle("is-selected", mechanism.selectedIndex === lock.ringIndex);
      const label = chip.querySelector("small");
      if (label) {
        const text = sealed
          ? `Sealed · ${Math.round(lock.precision * 100)}%`
          : ready
            ? "Ready — latch"
            : `${Math.round((lockAlignment?.distance ?? 0) * 100)}% off`;
        if (label.textContent !== text) label.textContent = text;
      }
    });

    this._text("score", this.scoreValue, formatScore(score));
    this._text("timer", this.timerValue, infiniteTime ? "∞" : formatTime(timeLeft));
    this.timerStat?.classList.toggle("is-critical", !infiniteTime && timeLeft <= 20);
  }

  _text(key, element, value) {
    if (!element || this._cache[key] === value) return;
    this._cache[key] = value;
    element.textContent = value;
  }

  _style(key, element, property, value) {
    if (!element || this._cache[key] === value) return;
    this._cache[key] = value;
    element.style[property] = value;
  }

  _class(key, element, className, active) {
    if (!element || this._cache[key] === active) return;
    this._cache[key] = active;
    element.classList.toggle(className, Boolean(active));
  }

  _open(html, { screen = "playing", wide = false, focus = true } = {}) {
    this._pendingScreen = screen;
    this._lastFocus = document.activeElement;
    this.panel.classList.toggle("wide", wide);
    this.panel.innerHTML = html;
    this.overlay.hidden = false;
    this._overlayOpen = true;
    this.setScreen(screen);
    if (focus) {
      window.requestAnimationFrame(() => {
        const first = this.panel.querySelector(".btn-primary, .btn, button");
        first?.focus({ preventScroll: true });
      });
    }
  }

  close() {
    this.overlay.hidden = true;
    this._overlayOpen = false;
    this.setScreen("playing");
    if (this._lastFocus instanceof HTMLElement) {
      this._lastFocus.focus({ preventScroll: true });
    }
  }

  get isOpen() {
    return this._overlayOpen;
  }

  showTitle({ best = 0 } = {}) {
    this._open(
      `
      <div class="screen screen-title">
        <p class="eyebrow">Stealth instrument · G0848</p>
        <div class="title-logo">
          <span class="title-code">G0848</span>
          <span class="title-name">Kinetic<br />Spectroscope</span>
        </div>
        <p class="screen-lede">
          A stolen spectroscope waits in the gust tower. Crank its flywheel, guide three dark
          absorption lines onto their elemental locks, and seal the brass ledger before the wind
          drinks your momentum and the watch-lamps find you.
        </p>
        <div class="title-meta">
          <span>Field <strong>Stealth</strong></span>
          <span>Clearance <strong>Hard</strong></span>
          <span>Stages <strong>02</strong></span>
          <span>Best <strong>${formatScore(best)}</strong></span>
        </div>
        <div class="screen-actions">
          <button type="button" class="btn btn-primary" data-action="start">Begin calibration</button>
          <button type="button" class="btn btn-ghost" data-action="help-title">Field manual</button>
        </div>
      </div>`,
      { screen: "title" }
    );
  }

  showBriefing(level, { best = 0 } = {}) {
    const last = level.number === 2;
    this._open(
      `
      <div class="screen">
        <p class="eyebrow">${level.eyebrow}</p>
        <h2>${level.title}</h2>
        <p class="screen-lede">${level.briefing[0]}</p>
        <div class="brief-grid">
          ${level.cards
            .map(
              (card) => `
            <article class="brief-card">
              <span>${card.label}</span>
              <p>${card.copy}</p>
            </article>`
            )
            .join("")}
        </div>
        <div class="brief-locks">${level.locks.map(lockPillMarkup).join("")}</div>
        <div class="hint-line">
          <span aria-hidden="true">◆</span>
          <span>${level.briefing[1]} <strong>Best score ${formatScore(best)}.</strong></span>
        </div>
        <div class="screen-actions">
          <button type="button" class="btn btn-primary" data-action="begin">${last ? "Enter the tower" : "Begin calibration"}</button>
          <button type="button" class="btn btn-ghost" data-action="help-briefing">Field manual</button>
        </div>
      </div>`,
      { screen: "briefing" }
    );
  }

  showPause(level, { score, timeLeft, sealed, total, best }) {
    this._open(
      `
      <div class="screen">
        <p class="eyebrow">Instrument halted</p>
        <h2>Momentum held</h2>
        <p class="screen-lede">The flywheel is safe while paused. Resume when you are ready to return to ${level.title}.</p>
        <div class="stat-table">
          <span>Stage score</span><strong>${formatScore(score)}</strong>
          <span>Time remaining</span><strong>${formatTime(timeLeft)}</strong>
          <span>Locks sealed</span><strong>${sealed} / ${total}</strong>
          <span>Best score</span><strong class="is-accent">${formatScore(best)}</strong>
        </div>
        <div class="screen-actions">
          <button type="button" class="btn btn-primary" data-action="resume">Resume calibration</button>
          <button type="button" class="btn" data-action="help-paused">Field manual</button>
          <button type="button" class="btn btn-ghost" data-action="restart">Restart stage</button>
          <button type="button" class="btn btn-ghost" data-action="quit">Abandon run</button>
        </div>
      </div>`,
      { screen: "paused" }
    );
  }

  showLevelComplete(level, stats) {
    const next = level.number + 1;
    this._open(
      `
      <div class="screen">
        <div class="result-mark is-success" aria-hidden="true">✓</div>
        <p class="eyebrow">Stage ${String(level.number).padStart(2, "0")} · Ledger secured</p>
        <h2>Signature sealed</h2>
        <p class="screen-lede">The instrument holds its reading. The watch-lamps have not turned. One stage remains between you and the complete ledger.</p>
        <div class="stat-table">
          <span>Stage score</span><strong>${formatScore(stats.stageScore)}</strong>
          <span>Latch precision</span><strong>${Math.round(stats.precision * 100)}%</strong>
          <span>Time remaining</span><strong>${formatTime(stats.timeLeft)}</strong>
          <span>Time bonus</span><strong>+${formatScore(stats.timeBonus)}</strong>
          <span>Clean mechanism</span><strong>${stats.clean ? `+${formatScore(stats.cleanBonus)}` : "—"}</strong>
          <span>Run total</span><strong class="is-accent">${formatScore(stats.totalScore)}</strong>
        </div>
        <div class="screen-actions">
          <button type="button" class="btn btn-primary" data-action="next-level">${next > 2 ? "Finish" : "Enter the Gust Tower"}</button>
          <button type="button" class="btn btn-ghost" data-action="replay-level">Replay stage</button>
          <button type="button" class="btn btn-ghost" data-action="quit">Abandon run</button>
        </div>
      </div>`,
      { screen: "level-complete" }
    );
  }

  showVictory(stats) {
    this._open(
      `
      <div class="screen">
        <div class="result-mark is-success" aria-hidden="true">✦</div>
        <p class="eyebrow">G0848 · Ledger complete</p>
        <h2>The signatures are yours</h2>
        <p class="screen-lede">Three elemental lines, sealed in brass. The spectroscope sings down through the tower as the gusts close over your trail.</p>
        <div class="stat-table">
          <span>Final score</span><strong class="is-accent">${formatScore(stats.totalScore)}</strong>
          <span>Total run time</span><strong>${formatTime(stats.totalTime)}</strong>
          <span>Latch precision</span><strong>${Math.round(stats.precision * 100)}%</strong>
          <span>Perfect seals</span><strong>${stats.perfectSeals} / ${stats.totalLocks}</strong>
          <span>Personal best</span><strong>${formatScore(stats.best)}</strong>
        </div>
        <div class="screen-actions">
          <button type="button" class="btn btn-primary" data-action="replay-run">Run it again</button>
          <button type="button" class="btn btn-ghost" data-action="quit">Return to title</button>
        </div>
      </div>`,
      { screen: "victory" }
    );
  }

  showLose(level, stats, reason = "stall") {
    const content = {
      stall: {
        title: "The mechanism stalls",
        copy: "The flywheel comes to rest. Without momentum the spectral lines collapse and the watch-lamps sweep the chamber. Keep the train alive — the stall meter freezes during a gust lull."
      },
      time: {
        title: "The watch closes in",
        copy: "The stage clock expires with signatures still unsealed. Tighten your crank work and use the calm windows to latch."
      },
      abort: {
        title: "Run abandoned",
        copy: "You abandon the instrument mid-reading. The brass cools, and the ledger goes dark."
      }
    }[reason] ?? {
      title: "Signal lost",
      copy: "The reading collapses and the instrument drops out of alignment."
    };

    this._open(
      `
      <div class="screen">
        <div class="result-mark is-danger" aria-hidden="true">×</div>
        <p class="eyebrow">Stage ${String(level.number).padStart(2, "0")} · Contact broken</p>
        <h2>${content.title}</h2>
        <p class="screen-lede">${content.copy}</p>
        <div class="stat-table">
          <span>Locks sealed</span><strong>${stats.sealed} / ${stats.total}</strong>
          <span>Time remaining</span><strong>${formatTime(stats.timeLeft)}</strong>
          <span>Stage score</span><strong>${formatScore(stats.score)}</strong>
          <span>Best score</span><strong>${formatScore(stats.best)}</strong>
        </div>
        <div class="screen-actions">
          <button type="button" class="btn btn-primary" data-action="retry">Retry stage</button>
          <button type="button" class="btn btn-ghost" data-action="quit">Return to title</button>
        </div>
      </div>`,
      { screen: "lost" }
    );
  }

  showHelp(context = "title") {
    this._helpReturn = context;
    this._overlayOpen = true;
    this._open(
      `
      <div class="screen">
        <div class="screen-head">
          <p class="eyebrow">G0848 · Field manual</p>
          <button type="button" class="btn btn-ghost btn-compact" data-action="close-help">Close</button>
        </div>
        <h2>Reading the instrument</h2>
        <div class="help-grid">
          <div class="help-section">
            <h3>The mechanism</h3>
            <ul class="help-list">
              <li><span class="help-icon">1</span><span>Each spectral ring turns with the flywheel. Its <strong>dark absorption line</strong> moves across the spectrum band at the top.</span></li>
              <li><span class="help-icon">2</span><span>Watch for the brass bracket marked <strong>READY</strong>. When the line is inside the elemental lock's tolerance, press <strong>Space</strong> or <strong>E</strong> to latch.</span></li>
              <li><span class="help-icon">3</span><span>Momentum bleeds away even while you steer. The <strong>stall risk</strong> fills when the whole train comes to rest; at 100% the run ends.</span></li>
              <li><span class="help-icon">4</span><span><strong>Gust warnings</strong> always arrive before a lull. Lulls drink momentum and weaken the crank, but they freeze the stall meter.</span></li>
              <li><span class="help-icon">5</span><span>Sealing a ring passes a small kick of momentum into its neighbours. In the tower, plan which lock to seal first.</span></li>
            </ul>
          </div>
          <div class="help-section">
            <h3>Controls</h3>
            <ul class="control-list">
              <li><span>Wind flywheel</span><span class="control-keys"><kbd>A</kbd><kbd>D</kbd> / <kbd>←</kbd><kbd>→</kbd></span></li>
              <li><span>Brake / fine trim</span><span class="control-keys"><kbd>S</kbd> / <kbd>↓</kbd></span></li>
              <li><span>Latch selected line</span><span class="control-keys"><kbd>Space</kbd><kbd>E</kbd></span></li>
              <li><span>Select a ring</span><span class="control-keys"><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd></span></li>
              <li><span>Pause / field manual</span><span class="control-keys"><kbd>P</kbd><kbd>H</kbd></span></li>
              <li><span>Mute / restart</span><span class="control-keys"><kbd>M</kbd><kbd>R</kbd></span></li>
              <li><span>Pointer</span><span>click a ring or lock · drag the crank</span></li>
              <li><span>Touch</span><span>use the deck beneath the stage</span></li>
            </ul>
          </div>
        </div>
        <div class="hint-line">
          <span aria-hidden="true">◆</span>
          <span><strong>Stealth rule:</strong> the gust is the alarm. Seal every lock before the stage clock and the stall meter catch you.</span>
        </div>
        <div class="help-footer">
          <button type="button" class="btn btn-primary" data-action="close-help">Back to the instrument</button>
        </div>
      </div>`,
      { screen: "help", wide: true }
    );
  }

  hideHelp() {
    this.close();
    this.setScreen(this._helpReturn);
  }

  get helpReturn() {
    return this._helpReturn;
  }
}
