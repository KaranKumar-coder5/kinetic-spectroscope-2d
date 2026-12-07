import { hitTestLayout } from "./layout.js";

/*
  One input surface for keyboard, mouse, and touch.

  Keyboard: A/D or arrows crank, S/down brakes, Space/E latches, 1..3 selects a
  ring, P/Esc pauses, H opens the manual, R restarts, M mutes.
  Mouse: click a ring/lock to select, drag around the flywheel to crank.
  Touch: on-screen crank, brake, and latch deck.
*/

const GAME_KEYS = new Set([
  "KeyA",
  "KeyD",
  "KeyS",
  "ArrowLeft",
  "ArrowRight",
  "ArrowDown",
  "Space",
  "KeyE",
  "Digit1",
  "Digit2",
  "Digit3",
  "KeyP",
  "KeyR",
  "KeyH",
  "KeyM",
  "Escape"
]);

export class Input {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.enabled = true;
    this.keys = new Set();
    this.touchCrankLeft = new Set();
    this.touchCrankRight = new Set();
    this.touchBrake = new Set();
    this.pointer = {
      dragging: false,
      pointerId: null,
      lastAngle: 0,
      direction: 0
    };
    this.hover = null;
    this._wired = false;
    this._bind();
  }

  _bind() {
    if (this._wired) return;
    this._wired = true;

    document.addEventListener("keydown", (event) => this.onKeyDown(event));
    document.addEventListener("keyup", (event) => this.onKeyUp(event));
    window.addEventListener("blur", () => this.resetHeld());

    this.canvas.addEventListener("pointerdown", (event) => this.onPointerDown(event));
    this.canvas.addEventListener("pointermove", (event) => this.onPointerMove(event));
    this.canvas.addEventListener("pointerup", (event) => this.onPointerUp(event));
    this.canvas.addEventListener("pointercancel", (event) => this.onPointerUp(event));
    this.canvas.addEventListener("pointerleave", () => {
      if (!this.pointer.dragging) {
        this.hover = null;
        this.canvas.style.cursor = "crosshair";
      }
    });

    document.querySelectorAll(".touch-btn[data-control]").forEach((button) => {
      const control = button.dataset.control;
      const release = (event) => {
        this.releaseTouch(control, event.pointerId);
        button.classList.remove("is-active");
        if (button.hasPointerCapture?.(event.pointerId)) {
          button.releasePointerCapture(event.pointerId);
        }
      };

      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        if (!this.enabled) return;
        button.setPointerCapture?.(event.pointerId);
        button.classList.add("is-active");
        if (control === "latch") {
          this.callbacks.onLatch?.();
          setTimeout(() => button.classList.remove("is-active"), 150);
          return;
        }
        this.holdTouch(control, event.pointerId);
      });
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("pointerleave", (event) => {
        if (event.buttons === 0) release(event);
      });
    });
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.resetHeld();
      this.hover = null;
    }
  }

  resetHeld() {
    this.keys.clear();
    this.touchCrankLeft.clear();
    this.touchCrankRight.clear();
    this.touchBrake.clear();
    this.pointer.dragging = false;
    this.pointer.pointerId = null;
    this.pointer.direction = 0;
  }

  holdTouch(control, pointerId) {
    if (control === "crank-left") this.touchCrankLeft.add(pointerId);
    if (control === "crank-right") this.touchCrankRight.add(pointerId);
    if (control === "brake") this.touchBrake.add(pointerId);
  }

  releaseTouch(control, pointerId) {
    this.touchCrankLeft.delete(pointerId);
    this.touchCrankRight.delete(pointerId);
    this.touchBrake.delete(pointerId);
  }

  onKeyDown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (!GAME_KEYS.has(event.code)) return;
    if (event.code === "Space" || event.code === "Enter") {
      const active = document.activeElement;
      if (active && active.tagName === "BUTTON") {
        // Let Space activate a focused dialog button instead of latching.
        if (event.code === "Space") return;
      }
    }

    const repeats = event.repeat;
    const applyDefault = () =>
      ["ArrowLeft", "ArrowRight", "ArrowDown", "Space", "Escape"].includes(event.code);
    if (!repeats) {
      if (event.code === "Space" || event.code === "KeyE") {
        if (event.code === "Space") event.preventDefault();
        this.callbacks.onLatch?.();
        return;
      }
      if (event.code === "KeyP") {
        event.preventDefault();
        this.callbacks.onPause?.();
        return;
      }
      if (event.code === "Escape") {
        this.callbacks.onPause?.();
        return;
      }
      if (event.code === "KeyH") {
        event.preventDefault();
        this.callbacks.onHelp?.();
        return;
      }
      if (event.code === "KeyM") {
        event.preventDefault();
        this.callbacks.onMute?.();
        return;
      }
      if (event.code === "KeyR") {
        event.preventDefault();
        this.callbacks.onRestart?.();
        return;
      }
      if (event.code === "Digit1" || event.code === "Digit2" || event.code === "Digit3") {
        event.preventDefault();
        this.callbacks.onSelect?.(Number(event.code.slice(-1)) - 1);
        return;
      }
    }

    if (applyDefault()) event.preventDefault();
    this.keys.add(event.code);
  }

  onKeyUp(event) {
    this.keys.delete(event.code);
  }

  getControls() {
    if (!this.enabled) return { crank: 0, brake: false };

    let crank = 0;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) crank += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) crank -= 1;
    if (this.touchCrankRight.size > 0) crank += 1;
    if (this.touchCrankLeft.size > 0) crank -= 1;
    crank += this.pointer.direction;

    const brake =
      this.keys.has("KeyS") ||
      this.keys.has("ArrowDown") ||
      this.touchBrake.size > 0;

    return { crank: Math.max(-1, Math.min(1, crank)), brake: brake && crank === 0 };
  }

  screenPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  onPointerDown(event) {
    if (!this.enabled) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const layout = this.callbacks.getLayout?.();
    if (!layout) return;
    const { x, y } = this.screenPoint(event);
    const hit = hitTestLayout(layout, x, y);
    if (!hit) return;

    if (hit.type === "ring" || hit.type === "lock") {
      this.callbacks.onSelect?.(hit.index);
      this.hover = hit;
      return;
    }

    if (hit.type === "crank") {
      event.preventDefault();
      this.pointer.dragging = true;
      this.pointer.pointerId = event.pointerId;
      this.pointer.lastAngle = Math.atan2(y - layout.crank.y, x - layout.crank.x);
      this.pointer.direction = 0;
      this.canvas.setPointerCapture?.(event.pointerId);
      this.canvas.style.cursor = "grabbing";
    }
  }

  onPointerMove(event) {
    const layout = this.callbacks.getLayout?.();
    if (!layout) return;
    const { x, y } = this.screenPoint(event);

    if (this.pointer.dragging && event.pointerId === this.pointer.pointerId) {
      const angle = Math.atan2(y - layout.crank.y, x - layout.crank.x);
      let delta = angle - this.pointer.lastAngle;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      if (Math.abs(delta) > 0.008) {
        this.pointer.direction = delta > 0 ? 1 : -1;
        this.pointer.lastAngle = angle;
      }
      return;
    }

    if (event.pointerType === "mouse") {
      const hit = hitTestLayout(layout, x, y);
      this.hover = hit;
      this.canvas.style.cursor =
        hit?.type === "crank" ? "grab" : hit ? "pointer" : "crosshair";
    }
  }

  onPointerUp(event) {
    if (event.pointerId !== this.pointer.pointerId) return;
    this.pointer.dragging = false;
    this.pointer.pointerId = null;
    this.pointer.direction = 0;
    if (this.canvas.hasPointerCapture?.(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
    this.canvas.style.cursor = "crosshair";
  }
}
