import { computeLayout } from "./layout.js";
import {
  PALETTE,
  TAU,
  clamp,
  clamp01,
  lerp,
  mixColor,
  mulberry32,
  seedRange,
  withAlpha
} from "./utils.js";

/*
  Canvas renderer. Everything is drawn in CSS pixel coordinates after a single
  device-pixel-ratio transform, so the scene stays crisp on retina displays and
  adapts to both wide and portrait stage shapes.
*/

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.level = null;
    this.layout = null;
    this.background = null;
    this.time = 0;
    this.haze = [];
  }

  setLevel(level) {
    this.level = level;
    this.rebuildLayout();
    this.buildBackground();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    if (width === this.w && height === this.h && dpr === this.dpr) return;

    this.w = width;
    this.h = height;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));

    this.rebuildLayout();
    this.buildBackground();
  }

  rebuildLayout() {
    if (!this.level || this.w <= 0 || this.h <= 0) return;
    this.layout = computeLayout(this.w, this.h, this.level);
    this.seedHaze();
  }

  seedHaze() {
    const random = mulberry32(0x0848 + Math.round(this.w) * 13 + Math.round(this.h) * 7);
    this.haze = Array.from({ length: this.layout?.compact ? 22 : 40 }, () => ({
      x: random(),
      y: random(),
      r: seedRange(random, 0.5, 2.2),
      speed: seedRange(random, 0.006, 0.025),
      drift: seedRange(random, 0.002, 0.012),
      phase: random() * TAU
    }));

    this.windSeeds = Array.from({ length: this.layout?.compact ? 18 : 30 }, () => ({
      x: random(),
      y: seedRange(random, 0.03, 0.94),
      speed: seedRange(random, 0.08, 0.24),
      length: seedRange(random, 0.04, 0.16),
      width: seedRange(random, 0.5, 1.8),
      alpha: seedRange(random, 0.15, 0.7),
      slope: seedRange(random, -0.14, 0.04)
    }));
  }

  buildBackground() {
    if (!this.layout || this.w <= 0 || this.h <= 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(this.w * this.dpr));
    canvas.height = Math.max(1, Math.round(this.h * this.dpr));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paintBackground(ctx);
    this.background = canvas;
  }

  render(scene) {
    if (!this.layout) return;
    this.time = scene.time ?? 0;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    ctx.save();
    if (scene.effects?.shake > 0.01) {
      const amount = scene.effects.shake;
      const shakeX = Math.sin(this.time * 57) * amount;
      const shakeY = Math.cos(this.time * 43) * amount * 0.6;
      ctx.translate(shakeX, shakeY);
    }

    this.drawBackdrop(ctx);
    this.drawWorkshopLight(ctx);
    this.drawLamp(ctx, scene);
    this.drawPrismAndFan(ctx, scene);
    this.drawInstrumentBase(ctx, scene);
    this.drawProjectionBeams(ctx, scene);
    this.drawSpectrum(ctx, scene);
    this.drawLocks(ctx, scene);
    this.drawDriveTrain(ctx, scene);
    this.drawRings(ctx, scene);
    this.drawCouplingGears(ctx, scene);
    this.drawCrank(ctx, scene);
    this.drawWind(ctx, scene);
    scene.particles?.draw(ctx);
    ctx.restore();
  }

  drawWind(ctx, scene) {
    const gust = scene.gust;
    if (!gust || (gust.phase !== "warning" && gust.phase !== "lull")) return;

    const { w, h } = this.layout;
    const warning = gust.phase === "warning";
    const strength = warning ? 0.35 + gust.progress * 0.75 : 1;
    const color = warning ? "232, 180, 90" : "176, 242, 232";
    const time = scene.time ?? 0;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    // A cold breath over the edges of the stage during a lull.
    if (!warning) {
      const breath = ctx.createLinearGradient(0, 0, w, h);
      breath.addColorStop(0, "rgba(87, 215, 200, 0.055)");
      breath.addColorStop(0.45, "rgba(87, 215, 200, 0.012)");
      breath.addColorStop(1, "rgba(160, 230, 220, 0.05)");
      ctx.fillStyle = breath;
      ctx.fillRect(0, 0, w, h);
    }

    for (const seed of this.windSeeds || []) {
      const travel = (seed.x + time * seed.speed * (warning ? 1.1 : 2.1)) % 1.18;
      const x = travel * w - w * 0.09;
      const y = seed.y * h + Math.sin(time * 1.2 + seed.y * 17) * h * 0.018;
      const length = seed.length * w;
      const endX = x + Math.cos(seed.slope) * length;
      const endY = y + Math.sin(seed.slope) * length;
      const fade = Math.sin(Math.min(1, travel / 0.12) * Math.PI * 0.5) * (1 - Math.min(1, travel / 1.12) * 0.35);
      const alpha = seed.alpha * strength * fade * (warning ? 0.5 : 0.8);

      const streak = ctx.createLinearGradient(x, y, endX, endY);
      streak.addColorStop(0, `rgba(${color}, 0)`);
      streak.addColorStop(0.45, `rgba(${color}, ${alpha})`);
      streak.addColorStop(1, `rgba(${color}, 0)`);
      ctx.strokeStyle = streak;
      ctx.lineWidth = seed.width * (warning ? 0.9 : 1.25);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }

    if (!warning) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.1);
      const edge = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      edge.addColorStop(0, "rgba(0, 0, 0, 0)");
      edge.addColorStop(0.72, "rgba(20, 72, 64, 0.07)");
      edge.addColorStop(1, `rgba(64, 140, 126, ${0.05 + pulse * 0.04})`);
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  drawDriveTrain(ctx, scene) {
    const { crank, rings } = this.layout;
    const { mechanism, time } = scene;
    if (rings.length === 0) return;

    const target = rings[Math.floor((rings.length - 1) / 2)];
    const pulse = clamp01(mechanism.momentumRatio * 1.4);

    ctx.save();
    ctx.lineCap = "round";

    // Heavy shaft from the flywheel into the ring bank.
    ctx.strokeStyle = "rgba(77, 59, 32, 0.75)";
    ctx.lineWidth = clamp(crank.r * 0.075, 3, 8);
    ctx.beginPath();
    ctx.moveTo(crank.x, crank.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();

    ctx.strokeStyle = `rgba(201, 161, 95, ${0.2 + pulse * 0.28})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(crank.x, crank.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();

    // Moving drive marks.
    ctx.strokeStyle = `rgba(242, 215, 157, ${0.22 + pulse * 0.45})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([9, 13]);
    ctx.lineDashOffset = -(mechanism.flywheel.spin * 7) % 22;
    ctx.beginPath();
    ctx.moveTo(crank.x, crank.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Idler pinion on the shaft.
    const midX = lerp(crank.x, target.x, 0.58);
    const midY = lerp(crank.y, target.y, 0.58);
    this.drawSpurGear(ctx, {
      x: midX,
      y: midY,
      r: clamp(crank.r * 0.22, 9, 24),
      teeth: 10,
      rotation: -mechanism.flywheel.spin * 0.55,
      fillA: "#4a3a21",
      fillB: "#171009",
      stroke: "rgba(201, 161, 95, 0.42)",
      spokes: 0
    });

    // Belt run beneath neighbouring rings.
    for (let index = 0; index < rings.length - 1; index += 1) {
      const left = rings[index];
      const right = rings[index + 1];
      const y = Math.max(left.y, right.y) + Math.min(left.r, right.r) * 0.9;
      const midX = (left.x + right.x) * 0.5;
      const transfer = Math.max(
        mechanism.rings[index]?.transferPulse ?? 0,
        mechanism.rings[index + 1]?.transferPulse ?? 0
      );

      ctx.strokeStyle = `rgba(115, 88, 48, 0.38)`;
      ctx.lineWidth = Math.max(2, left.r * 0.045);
      ctx.beginPath();
      ctx.moveTo(left.x, y);
      ctx.quadraticCurveTo(midX, y + left.r * 0.08, right.x, y);
      ctx.stroke();

      ctx.strokeStyle = `rgba(242, 215, 157, ${0.16 + transfer * 0.5})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 9]);
      ctx.lineDashOffset = -((mechanism.flywheel.spin * 5 + time * 6) % 14);
      ctx.beginPath();
      ctx.moveTo(left.x, y);
      ctx.quadraticCurveTo(midX, y + left.r * 0.08, right.x, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  drawSpurGear(ctx, options) {
    const {
      x,
      y,
      r,
      teeth = 24,
      rotation = 0,
      fillA = "#6e542f",
      fillB = "#241a0e",
      stroke = "rgba(242, 215, 157, 0.35)",
      spokes = 6,
      lineWidth = 1.2,
      glow = null
    } = options;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);

    const root = r * 0.84;
    const steps = teeth * 4;

    ctx.beginPath();
    for (let index = 0; index < steps; index += 1) {
      const angle = (index / steps) * TAU;
      const radius = index % 4 < 2 ? root : r;
      const px = Math.cos(angle) * radius;
      const py = Math.sin(angle) * radius;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    const metal = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.05, 0, 0, r);
    metal.addColorStop(0, fillA);
    metal.addColorStop(0.58, fillB);
    metal.addColorStop(1, mixColor(fillB, "#000000", 0.35));
    ctx.fillStyle = metal;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();

    if (glow) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = withAlpha(glow, 0.28);
      ctx.lineWidth = lineWidth * 4;
      ctx.stroke();
      ctx.restore();
    }

    // Rim.
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, TAU);
    ctx.strokeStyle = "rgba(201, 161, 95, 0.28)";
    ctx.lineWidth = Math.max(1, r * 0.02);
    ctx.stroke();

    // Spokes are cut-outs with a bright bevel.
    if (spokes > 0) {
      for (let index = 0; index < spokes; index += 1) {
        const angle = (index / spokes) * TAU + Math.PI / spokes;
        ctx.save();
        ctx.rotate(angle);
        ctx.fillStyle = "rgba(4, 10, 8, 0.67)";
        roundRect(ctx, r * 0.25, -r * 0.05, r * 0.46, r * 0.1, r * 0.05);
        ctx.fill();
        ctx.strokeStyle = "rgba(201, 161, 95, 0.18)";
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Hub.
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, TAU);
    const hub = ctx.createRadialGradient(-r * 0.06, -r * 0.06, 1, 0, 0, r * 0.24);
    hub.addColorStop(0, "#a88957");
    hub.addColorStop(0.55, "#4d3b23");
    hub.addColorStop(1, "#1b140b");
    ctx.fillStyle = hub;
    ctx.fill();
    ctx.strokeStyle = "rgba(242, 215, 157, 0.3)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.075, 0, TAU);
    ctx.fillStyle = "rgba(4, 9, 8, 0.8)";
    ctx.fill();

    ctx.restore();
  }

  drawRings(ctx, scene) {
    const { mechanism, time, hover } = scene;
    const { rings, compact } = this.layout;

    for (const ring of rings) {
      const state = mechanism.rings[ring.index];
      if (!state) continue;
      const alignment = mechanism.getAlignment(ring.index);
      const selected = ring.index === mechanism.selectedIndex;
      const hovered = hover?.type === "ring" && hover.index === ring.index;
      const inside = Boolean(alignment?.inside) && !state.sealed;
      const pulse = 0.5 + 0.5 * Math.sin(time * (inside ? 6 : 2.2) + ring.index);

      // Halo.
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const halo = ctx.createRadialGradient(ring.x, ring.y, ring.r * 0.3, ring.x, ring.y, ring.r * 1.45);
      halo.addColorStop(0, withAlpha(state.color, state.sealed ? 0.08 : inside ? 0.17 : selected ? 0.1 : 0.035));
      halo.addColorStop(0.7, withAlpha(state.color, state.sealed ? 0.03 : selected ? 0.05 : 0.015));
      halo.addColorStop(1, withAlpha(state.color, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r * 1.45, 0, TAU);
      ctx.fill();
      ctx.restore();

      // Outer gear body. Adjacent wheels turn in alternating directions to read
      // as a meshed train; the absorption projection remains tied to mechanism theta.
      const visualDirection = ring.index % 2 === 0 ? 1 : -1;
      this.drawSpurGear(ctx, {
        x: ring.x,
        y: ring.y,
        r: ring.r,
        teeth: Math.round(clamp(ring.r / 3.4, 18, 36)),
        rotation: state.spin * visualDirection,
        fillA: "#7a5c33",
        fillB: "#21170c",
        stroke: selected || inside ? withAlpha(state.glow, 0.65) : "rgba(201, 161, 95, 0.32)",
        spokes: 7,
        glow: inside || selected ? state.color : null
      });

      // Rotating coloured track.
      ctx.save();
      ctx.translate(ring.x, ring.y);
      ctx.rotate(state.spin * visualDirection);
      ctx.beginPath();
      ctx.arc(0, 0, ring.r * 0.63, 0, TAU);
      ctx.strokeStyle = withAlpha(state.color, state.sealed ? 0.6 : 0.28 + pulse * 0.15);
      ctx.lineWidth = Math.max(2, ring.r * 0.035);
      ctx.stroke();

      const arcLength = TAU * 0.32;
      ctx.beginPath();
      ctx.arc(0, 0, ring.r * 0.63, -Math.PI / 2, -Math.PI / 2 + arcLength);
      ctx.strokeStyle = withAlpha(state.glow, state.sealed ? 0.95 : inside ? 1 : 0.58);
      ctx.shadowColor = state.glow;
      ctx.shadowBlur = inside ? 16 : 8;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Mechanical index notch.
      ctx.beginPath();
      ctx.moveTo(ring.r * 0.7, 0);
      ctx.lineTo(ring.r * 0.8, 0);
      ctx.strokeStyle = withAlpha(state.glow, 0.8);
      ctx.lineWidth = Math.max(1.5, ring.r * 0.022);
      ctx.stroke();
      ctx.restore();

      // Hub label.
      ctx.save();
      ctx.translate(ring.x, ring.y);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `600 ${Math.round(ring.r * 0.3)}px "Palatino Linotype", Georgia, serif`;
      ctx.fillStyle = state.sealed ? "#c8f5df" : withAlpha(state.glow, 0.8);
      ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
      ctx.shadowBlur = 4;
      ctx.fillText(ring.label, 0, 0);
      ctx.restore();

      // Selected wheel gets a rotating bracket.
      if (selected || hovered) {
        ctx.save();
        ctx.translate(ring.x, ring.y);
        ctx.rotate(time * 0.28 + ring.index * 0.6);
        ctx.strokeStyle = withAlpha(state.glow, 0.55 + pulse * 0.25);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([ring.r * 0.4, ring.r * 0.22]);
        ctx.beginPath();
        ctx.arc(0, 0, ring.r * 1.09, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (inside) {
        ctx.save();
        ctx.strokeStyle = withAlpha(state.glow, 0.6 + pulse * 0.3);
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, ring.r * 0.9, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Sealed clamp.
      if (state.sealed) {
        const angle = -Math.PI * 0.72;
        const cx = ring.x + Math.cos(angle) * ring.r * 0.9;
        const cy = ring.y + Math.sin(angle) * ring.r * 0.9;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle + Math.PI / 2);
        ctx.fillStyle = "rgba(36, 29, 15, 0.96)";
        ctx.strokeStyle = "rgba(116, 214, 166, 0.55)";
        ctx.lineWidth = 1.2;
        roundRect(ctx, -ring.r * 0.15, -ring.r * 0.07, ring.r * 0.3, ring.r * 0.14, 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#74d6a6";
        ctx.beginPath();
        ctx.arc(0, 0, ring.r * 0.035, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      // Small caption below the gear (wide layout only).
      if (!compact) {
        ctx.save();
        ctx.textAlign = "center";
        ctx.font = `600 ${Math.max(8, Math.round(ring.r * 0.09))}px "Segoe UI", sans-serif`;
        ctx.fillStyle = withAlpha(state.color, selected ? 0.85 : 0.5);
        ctx.fillText(
          `${state.name.toUpperCase()}${state.sealed ? " · SEALED" : ""}`,
          ring.x,
          ring.y + ring.r * 1.28
        );
        ctx.restore();
      }
    }
  }

  drawCouplingGears(ctx, scene) {
    const { rings } = this.layout;
    const { mechanism, time } = scene;

    for (let index = 0; index < rings.length - 1; index += 1) {
      const left = rings[index];
      const right = rings[index + 1];
      const x = (left.x + right.x) * 0.5;
      const y = (left.y + right.y) * 0.5;
      const gap = Math.hypot(right.x - left.x, right.y - left.y) - left.r - right.r;
      const radius = clamp(Math.max(gap * 0.85, left.r * 0.19), 7, left.r * 0.3);
      const transfer = Math.max(
        mechanism.rings[index]?.transferPulse ?? 0,
        mechanism.rings[index + 1]?.transferPulse ?? 0
      );

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius * 3);
      glow.addColorStop(0, `rgba(242, 215, 157, ${0.06 + transfer * 0.2})`);
      glow.addColorStop(1, "rgba(242, 215, 157, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, radius * 3, 0, TAU);
      ctx.fill();
      ctx.restore();

      this.drawSpurGear(ctx, {
        x,
        y,
        r: radius,
        teeth: 9,
        rotation: -mechanism.flywheel.spin * 0.8 + time * 0.3,
        fillA: transfer > 0.15 ? "#b08a4e" : "#6d552f",
        fillB: "#1b130a",
        stroke: `rgba(242, 215, 157, ${0.25 + transfer * 0.5})`,
        spokes: 0,
        lineWidth: 1
      });
    }
  }

  drawCrank(ctx, scene) {
    const { crank } = this.layout;
    const { mechanism, time, hover } = scene;
    const fly = mechanism.flywheel;
    const ratio = mechanism.momentumRatio;
    const rotation = fly.spin * 0.55;
    const selected = hover?.type === "crank";
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.6);

    // Housing plate.
    ctx.save();
    ctx.translate(crank.x, crank.y);
    ctx.beginPath();
    ctx.arc(0, 0, crank.r * 1.16, 0, TAU);
    ctx.fillStyle = "rgba(10, 18, 15, 0.82)";
    ctx.fill();
    ctx.strokeStyle = "rgba(201, 161, 95, 0.26)";
    ctx.lineWidth = 1;
    ctx.stroke();

    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * TAU;
      ctx.fillStyle = "rgba(201, 161, 95, 0.35)";
      ctx.beginPath();
      ctx.arc(
        Math.cos(angle) * crank.r * 1.08,
        Math.sin(angle) * crank.r * 1.08,
        clamp(crank.r * 0.015, 1, 2.2),
        0,
        TAU
      );
      ctx.fill();
    }
    ctx.restore();

    // Momentum halo.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const halo = ctx.createRadialGradient(crank.x, crank.y, crank.r * 0.5, crank.x, crank.y, crank.r * 1.7);
    halo.addColorStop(0, `rgba(87, 215, 200, ${ratio * 0.12})`);
    halo.addColorStop(0.6, `rgba(232, 180, 90, ${ratio * 0.06})`);
    halo.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(crank.x, crank.y, crank.r * 1.7, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Flywheel body.
    this.drawSpurGear(ctx, {
      x: crank.x,
      y: crank.y,
      r: crank.r,
      teeth: Math.round(clamp(crank.r / 2.9, 18, 40)),
      rotation,
      fillA: "#8a6b3d",
      fillB: "#22180c",
      stroke: selected ? "rgba(242, 215, 157, 0.8)" : "rgba(201, 161, 95, 0.45)",
      spokes: 8,
      glow: ratio > 0.4 ? PALETTE.teal : null,
      lineWidth: 1.4
    });

    // Heavy spokes and handle.
    ctx.save();
    ctx.translate(crank.x, crank.y);
    ctx.rotate(rotation);
    const spokeWidth = Math.max(2, crank.r * 0.055);
    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * TAU;
      ctx.save();
      ctx.rotate(angle);
      ctx.strokeStyle = "rgba(128, 96, 54, 0.9)";
      ctx.lineWidth = spokeWidth;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(crank.r * 0.17, 0);
      ctx.lineTo(crank.r * 0.82, 0);
      ctx.stroke();

      ctx.strokeStyle = "rgba(242, 215, 157, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(crank.r * 0.17, -spokeWidth * 0.36);
      ctx.lineTo(crank.r * 0.82, -spokeWidth * 0.36);
      ctx.stroke();
      ctx.restore();
    }

    // Crank arm and handle knob.
    ctx.fillStyle = "#8f7244";
    ctx.strokeStyle = "rgba(242, 215, 157, 0.28)";
    ctx.lineWidth = 1;
    roundRect(ctx, crank.r * 0.02, -crank.r * 0.12, crank.r * 0.98, crank.r * 0.24, crank.r * 0.1);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(crank.r * 1.02, 0, crank.r * 0.12, 0, TAU);
    const knob = ctx.createRadialGradient(-crank.r * 0.03, -crank.r * 0.03, 1, 0, 0, crank.r * 0.14);
    knob.addColorStop(0, "#f1ddb0");
    knob.addColorStop(0.55, "#a17c47");
    knob.addColorStop(1, "#3a2a15");
    ctx.fillStyle = knob;
    ctx.fill();
    ctx.strokeStyle = "rgba(0, 0, 0, 0.4)";
    ctx.stroke();
    ctx.restore();

    // Speed arcs.
    ctx.save();
    ctx.translate(crank.x, crank.y);
    ctx.globalCompositeOperation = "lighter";
    for (let index = 0; index < 3; index += 1) {
      const start = rotation * 0.6 + (index / 3) * TAU;
      const alpha = 0.07 + ratio * 0.18;
      ctx.strokeStyle = `rgba(87, 215, 200, ${alpha})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, crank.r * (1.2 + index * 0.04), start, start + 0.5);
      ctx.stroke();
    }
    ctx.restore();

    // Brake shoe.
    if (fly.braking) {
      const angle = -Math.PI * 0.76;
      ctx.save();
      ctx.translate(crank.x + Math.cos(angle) * crank.r * 1.1, crank.y + Math.sin(angle) * crank.r * 1.1);
      ctx.rotate(angle + Math.PI / 2);
      ctx.fillStyle = "rgba(224, 107, 91, 0.8)";
      ctx.shadowColor = "rgba(224, 107, 91, 0.8)";
      ctx.shadowBlur = 14;
      roundRect(ctx, -crank.r * 0.12, -crank.r * 0.08, crank.r * 0.24, crank.r * 0.16, 3);
      ctx.fill();
      ctx.restore();
    }

    // Input direction arrows.
    if (mechanism.isCranking) {
      const direction = mechanism.flywheel.inputTorque > 0 ? 1 : -1;
      ctx.save();
      ctx.translate(crank.x, crank.y);
      ctx.strokeStyle = `rgba(255, 241, 198, ${0.5 + pulse * 0.3})`;
      ctx.lineWidth = 2;
      for (let index = 0; index < 3; index += 1) {
        const angle = direction * rotation + direction * index * 0.55;
        const px = Math.cos(angle) * crank.r * 1.3;
        const py = Math.sin(angle) * crank.r * 1.3;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(angle + direction * Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(-4, -5);
        ctx.lineTo(2, 0);
        ctx.lineTo(-4, 5);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // Label.
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = `700 ${Math.max(7, Math.round(crank.r * 0.1))}px "Segoe UI", sans-serif`;
    ctx.fillStyle = "rgba(201, 161, 95, 0.68)";
    ctx.fillText("MOMENTUM CRANK", crank.x, crank.y - crank.r * 1.24);
    ctx.restore();
  }

  drawBackdrop(ctx) {
    if (this.background) {
      ctx.drawImage(this.background, 0, 0, this.w, this.h);
      return;
    }
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(0, 0, this.w, this.h);
  }

  paintBackground(ctx) {
    const { w, h, wide } = this.layout;
    const random = mulberry32(0x848 + (wide ? 2 : 1));

    const base = ctx.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, "#0a1816");
    base.addColorStop(0.42, "#081311");
    base.addColorStop(1, "#030908");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    // Warm pool of light around the optical bench.
    const warm = ctx.createRadialGradient(
      w * 0.48,
      h * 0.34,
      w * 0.02,
      w * 0.48,
      h * 0.36,
      w * 0.62
    );
    warm.addColorStop(0, "rgba(64, 116, 96, 0.22)");
    warm.addColorStop(0.45, "rgba(30, 64, 54, 0.1)");
    warm.addColorStop(1, "rgba(4, 10, 9, 0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, w, h);

    // Blueprint rings, very faint, for the scientific-instrument feel.
    ctx.save();
    ctx.strokeStyle = "rgba(201, 161, 95, 0.055)";
    ctx.lineWidth = 1;
    const cx = w * 0.62;
    const cy = h * 0.48;
    for (let index = 1; index <= 5; index += 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(w, h) * 0.12 * index, 0, TAU);
      ctx.stroke();
    }
    ctx.setLineDash([2, 10]);
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(w, h) * 0.7, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Riveted wall seams.
    ctx.save();
    ctx.strokeStyle = "rgba(201, 161, 95, 0.06)";
    ctx.lineWidth = 1;
    const seamCount = wide ? 4 : 3;
    for (let index = 0; index < seamCount; index += 1) {
      const y = h * (0.14 + index * 0.24);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(201, 161, 95, 0.12)";
    for (let index = 0; index < 18; index += 1) {
      const x = seedRange(random, 0.01, 0.99) * w;
      const y = seedRange(random, 0.05, 0.95) * h;
      ctx.beginPath();
      ctx.arc(x, y, 1.15, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // Decorative pipework along the left and right edges.
    this.paintPipes(ctx, random);

    // Giant ghost gear silhouettes.
    this.paintGhostGear(
      ctx,
      w * 0.02,
      h * 0.98,
      Math.min(w, h) * 0.38,
      18,
      0.16,
      "rgba(5, 12, 10, 0.55)"
    );
    this.paintGhostGear(
      ctx,
      w * 0.98,
      h * 0.12,
      Math.min(w, h) * 0.26,
      14,
      -0.2,
      "rgba(5, 12, 10, 0.42)"
    );

    // A distant arched window with cold wind-light.
    this.paintWindow(ctx, random, wide);

    // Floor haze.
    const floor = ctx.createLinearGradient(0, h * 0.62, 0, h);
    floor.addColorStop(0, "rgba(2, 7, 6, 0)");
    floor.addColorStop(1, "rgba(2, 7, 6, 0.72)");
    ctx.fillStyle = floor;
    ctx.fillRect(0, h * 0.6, w, h * 0.4);

    // Edge vignette baked into the backdrop.
    const vignette = ctx.createRadialGradient(w * 0.5, h * 0.48, h * 0.18, w * 0.5, h * 0.48, Math.max(w, h) * 0.78);
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(0.68, "rgba(0, 0, 0, 0.16)");
    vignette.addColorStop(1, "rgba(0, 0, 0, 0.55)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }

  paintPipes(ctx, random) {
    const { w, h, wide } = this.layout;
    ctx.save();
    ctx.lineCap = "round";
    const pipeAlpha = 0.18;
    ctx.strokeStyle = `rgba(126, 98, 55, ${pipeAlpha})`;
    ctx.lineWidth = Math.max(4, w * 0.0045);
    ctx.beginPath();
    if (wide) {
      ctx.moveTo(w * 0.012, h * 0.18);
      ctx.lineTo(w * 0.012, h * 0.82);
      ctx.lineTo(w * 0.055, h * 0.82);
    } else {
      ctx.moveTo(w * 0.015, h * 0.1);
      ctx.lineTo(w * 0.015, h * 0.55);
      ctx.lineTo(w * 0.065, h * 0.55);
    }
    ctx.stroke();

    ctx.strokeStyle = "rgba(201, 161, 95, 0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.985, h * 0.06);
    ctx.lineTo(w * 0.985, h * 0.62);
    ctx.lineTo(w * 0.93, h * 0.62);
    ctx.stroke();

    // Valve wheels on the pipe run.
    ctx.strokeStyle = "rgba(201, 161, 95, 0.16)";
    for (let index = 0; index < 2; index += 1) {
      const x = wide ? w * 0.012 : w * 0.015;
      const y = h * (0.34 + index * 0.23);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(seedRange(random, 0, TAU));
      ctx.lineWidth = 1.5;
      for (let spoke = 0; spoke < 5; spoke += 1) {
        ctx.rotate(TAU / 5);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(w * 0.018, 0);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, w * 0.019, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  paintGhostGear(ctx, x, y, radius, teeth, rotation, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.beginPath();
    for (let index = 0; index < teeth * 2; index += 1) {
      const angle = (index / (teeth * 2)) * TAU;
      const r = index % 2 === 0 ? radius : radius * 0.92;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = "rgba(201, 161, 95, 0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.58, 0, TAU);
    ctx.fillStyle = "rgba(3, 9, 8, 0.65)";
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  paintWindow(ctx, random, wide) {
    const { w, h } = this.layout;
    const x = wide ? w * 0.84 : w * 0.72;
    const y = h * 0.055;
    const windowW = wide ? w * 0.11 : w * 0.2;
    const windowH = wide ? h * 0.23 : h * 0.16;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y + windowH);
    ctx.lineTo(x, y + windowW * 0.4);
    ctx.quadraticCurveTo(x + windowW * 0.5, y - windowW * 0.18, x + windowW, y + windowW * 0.4);
    ctx.lineTo(x + windowW, y + windowH);
    ctx.closePath();
    ctx.clip();

    const sky = ctx.createLinearGradient(x, y, x, y + windowH);
    sky.addColorStop(0, "rgba(68, 110, 103, 0.32)");
    sky.addColorStop(0.6, "rgba(34, 67, 61, 0.22)");
    sky.addColorStop(1, "rgba(16, 38, 33, 0.12)");
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, windowW, windowH);

    for (let index = 0; index < 4; index += 1) {
      const cloudY = y + windowH * (0.18 + index * 0.18);
      ctx.beginPath();
      ctx.ellipse(
        x + windowW * seedRange(random, 0.25, 0.8),
        cloudY,
        windowW * seedRange(random, 0.3, 0.55),
        windowH * 0.05,
        -0.08,
        0,
        TAU
      );
      ctx.fillStyle = "rgba(105, 145, 136, 0.07)";
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = "rgba(201, 161, 95, 0.17)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + windowH);
    ctx.lineTo(x, y + windowW * 0.4);
    ctx.quadraticCurveTo(x + windowW * 0.5, y - windowW * 0.18, x + windowW, y + windowW * 0.4);
    ctx.lineTo(x + windowW, y + windowH);
    ctx.stroke();

    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(201, 161, 95, 0.11)";
    ctx.beginPath();
    ctx.moveTo(x + windowW * 0.5, y);
    ctx.lineTo(x + windowW * 0.5, y + windowH);
    ctx.moveTo(x, y + windowH * 0.55);
    ctx.lineTo(x + windowW, y + windowH * 0.55);
    ctx.stroke();
    ctx.restore();
  }

  drawWorkshopLight(ctx) {
    const { w, h } = this.layout;
    const time = this.time;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const glow = ctx.createRadialGradient(
      w * 0.53,
      h * 0.38,
      0,
      w * 0.53,
      h * 0.38,
      Math.min(w, h) * 0.46
    );
    glow.addColorStop(0, "rgba(255, 218, 152, 0.045)");
    glow.addColorStop(0.55, "rgba(72, 131, 114, 0.025)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    for (const mote of this.haze) {
      const x = ((mote.x + time * mote.speed) % 1) * w;
      const y = (mote.y + Math.sin(time * 0.3 + mote.phase) * mote.drift) * h;
      const twinkle = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(time * 1.3 + mote.phase));
      ctx.fillStyle = `rgba(238, 218, 168, ${0.05 * twinkle})`;
      ctx.beginPath();
      ctx.arc(x, y, mote.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawLamp(ctx, scene) {
    const { lamp, prism } = this.layout;
    const time = this.time;
    const flicker = 0.92 + Math.sin(time * 6.1) * 0.035 + Math.sin(time * 13.7) * 0.018;

    // Light cone from lamp to prism.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const angle = Math.atan2(prism.y - lamp.y, prism.x - lamp.x);
    const beamLength = Math.hypot(prism.x - lamp.x, prism.y - lamp.y);
    const beamWidth = lamp.r * 0.55;
    const spread = lamp.r * 1.1;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const px = -dy;
    const py = dx;
    const endX = lamp.x + dx * beamLength;
    const endY = lamp.y + dy * beamLength;

    const beam = ctx.createLinearGradient(lamp.x, lamp.y, endX, endY);
    beam.addColorStop(0, `rgba(255, 244, 210, ${0.5 * flicker})`);
    beam.addColorStop(0.7, `rgba(255, 219, 152, ${0.22 * flicker})`);
    beam.addColorStop(1, "rgba(255, 206, 128, 0.05)");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(lamp.x + px * beamWidth, lamp.y + py * beamWidth);
    ctx.lineTo(endX + px * spread, endY + py * spread);
    ctx.lineTo(endX - px * spread, endY - py * spread);
    ctx.lineTo(lamp.x - px * beamWidth, lamp.y - py * beamWidth);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Lantern body.
    ctx.save();
    ctx.translate(lamp.x, lamp.y);

    const halo = ctx.createRadialGradient(0, 0, lamp.r * 0.1, 0, 0, lamp.r * 2.8);
    halo.addColorStop(0, `rgba(255, 239, 198, ${0.42 * flicker})`);
    halo.addColorStop(0.35, `rgba(255, 202, 116, ${0.15 * flicker})`);
    halo.addColorStop(1, "rgba(255, 190, 96, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, lamp.r * 2.8, 0, TAU);
    ctx.fill();

    // Hanging bracket.
    ctx.strokeStyle = "rgba(201, 161, 95, 0.42)";
    ctx.lineWidth = Math.max(1.5, lamp.r * 0.09);
    ctx.beginPath();
    ctx.moveTo(0, -lamp.r * 2.7);
    ctx.lineTo(0, -lamp.r * 1.1);
    ctx.stroke();

    // Brass cage rings.
    ctx.strokeStyle = "#8f7244";
    ctx.lineWidth = Math.max(2, lamp.r * 0.12);
    ctx.beginPath();
    ctx.arc(0, 0, lamp.r * 1.02, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = "rgba(242, 215, 157, 0.7)";
    ctx.lineWidth = Math.max(1, lamp.r * 0.045);
    ctx.beginPath();
    ctx.arc(0, 0, lamp.r * 0.92, 0, TAU);
    ctx.stroke();

    // Glass and filament.
    const glass = ctx.createRadialGradient(
      -lamp.r * 0.15,
      -lamp.r * 0.2,
      lamp.r * 0.1,
      0,
      0,
      lamp.r
    );
    glass.addColorStop(0, `rgba(255, 252, 232, ${0.95 * flicker})`);
    glass.addColorStop(0.45, `rgba(255, 208, 126, ${0.55 * flicker})`);
    glass.addColorStop(1, "rgba(93, 55, 20, 0.3)");
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.arc(0, 0, lamp.r * 0.78, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 247, 220, ${0.75 * flicker})`;
    ctx.lineWidth = Math.max(1, lamp.r * 0.04);
    ctx.beginPath();
    ctx.moveTo(-lamp.r * 0.16, lamp.r * 0.36);
    ctx.quadraticCurveTo(lamp.r * 0.28, -lamp.r * 0.05, -lamp.r * 0.04, -lamp.r * 0.34);
    ctx.quadraticCurveTo(-lamp.r * 0.3, -lamp.r * 0.05, lamp.r * 0.1, lamp.r * 0.24);
    ctx.stroke();

    // Crossbars.
    ctx.strokeStyle = "rgba(66, 46, 24, 0.75)";
    ctx.lineWidth = Math.max(1, lamp.r * 0.07);
    ctx.beginPath();
    ctx.moveTo(-lamp.r * 0.98, 0);
    ctx.lineTo(lamp.r * 0.98, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -lamp.r * 1.05, lamp.r * 0.28, Math.PI, TAU);
    ctx.stroke();

    // Mount bracket at the base.
    ctx.fillStyle = "rgba(31, 24, 13, 0.9)";
    ctx.strokeStyle = "rgba(201, 161, 95, 0.45)";
    ctx.lineWidth = 1;
    roundRect(ctx, -lamp.r * 0.55, lamp.r * 0.94, lamp.r * 1.1, lamp.r * 0.34, 3);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  drawPrismAndFan(ctx, scene) {
    const { prism, band } = this.layout;
    const size = prism.size;
    const flicker = 0.94 + Math.sin(this.time * 4.7) * 0.03;

    // Dispersed fan toward the spectral plane.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const fan = ctx.createLinearGradient(band.x, 0, band.x + band.w, 0);
    fan.addColorStop(0, "rgba(123, 79, 201, 0.16)");
    fan.addColorStop(0.18, "rgba(77, 107, 214, 0.13)");
    fan.addColorStop(0.38, "rgba(73, 170, 213, 0.12)");
    fan.addColorStop(0.56, "rgba(112, 204, 132, 0.12)");
    fan.addColorStop(0.74, "rgba(226, 209, 104, 0.14)");
    fan.addColorStop(0.9, "rgba(233, 151, 80, 0.13)");
    fan.addColorStop(1, "rgba(221, 103, 82, 0.15)");
    ctx.fillStyle = fan;
    ctx.beginPath();
    ctx.moveTo(prism.x + size * 0.25, prism.y - size * 0.15);
    ctx.lineTo(band.x + band.w, band.y - band.h * 0.9);
    ctx.lineTo(band.x + band.w, band.y + band.h * 1.9);
    ctx.lineTo(band.x, band.y + band.h * 1.9);
    ctx.lineTo(band.x, band.y - band.h * 0.9);
    ctx.closePath();
    ctx.fill();

    // Ray lines fanning through the glass.
    const rayCount = 7;
    for (let index = 0; index < rayCount; index += 1) {
      const t = index / (rayCount - 1);
      const targetX = band.x + band.w * (0.08 + t * 0.84);
      ctx.strokeStyle = `rgba(255, 244, 220, ${0.06 * flicker})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(prism.x + size * 0.2, prism.y);
      ctx.lineTo(targetX, band.y + band.h * 0.5);
      ctx.stroke();
    }
    ctx.restore();

    // Pedestal.
    ctx.save();
    ctx.fillStyle = "rgba(10, 17, 14, 0.92)";
    ctx.strokeStyle = "rgba(201, 161, 95, 0.28)";
    ctx.lineWidth = 1;
    roundRect(ctx, prism.x - size * 0.78, prism.y + size * 0.78, size * 1.56, size * 0.24, 3);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(201, 161, 95, 0.14)";
    ctx.beginPath();
    ctx.moveTo(prism.x, prism.y + size * 1.02);
    ctx.lineTo(prism.x, prism.y + size * 1.6);
    ctx.stroke();
    ctx.restore();

    // The prism itself.
    ctx.save();
    ctx.translate(prism.x, prism.y);
    const glass = ctx.createLinearGradient(-size * 0.5, -size * 0.4, size * 0.55, size * 0.7);
    glass.addColorStop(0, "rgba(228, 247, 240, 0.34)");
    glass.addColorStop(0.5, "rgba(128, 190, 174, 0.18)");
    glass.addColorStop(1, "rgba(35, 71, 64, 0.22)");

    ctx.beginPath();
    ctx.moveTo(0, -size * 0.72);
    ctx.lineTo(size * 0.66, size * 0.6);
    ctx.lineTo(-size * 0.66, size * 0.6);
    ctx.closePath();
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.strokeStyle = "rgba(208, 238, 223, 0.55)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -size * 0.55);
    ctx.lineTo(size * 0.1, size * 0.44);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 1;
    ctx.stroke();

    const shimmer = 0.35 + 0.25 * Math.sin(this.time * 2.3);
    ctx.fillStyle = `rgba(255, 249, 225, ${shimmer})`;
    ctx.beginPath();
    ctx.arc(-size * 0.08, -size * 0.1, size * 0.05, 0, TAU);
    ctx.fill();
    ctx.restore();

    // A shimmering bead of light at the exit face.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const bead = ctx.createRadialGradient(
      prism.x + size * 0.24,
      prism.y + size * 0.05,
      0,
      prism.x + size * 0.24,
      prism.y + size * 0.05,
      size * 0.6
    );
    bead.addColorStop(0, `rgba(255, 245, 214, ${0.3 * flicker})`);
    bead.addColorStop(1, "rgba(255, 230, 183, 0)");
    ctx.fillStyle = bead;
    ctx.beginPath();
    ctx.arc(prism.x + size * 0.24, prism.y + size * 0.05, size * 0.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  drawProjectionBeams(ctx, scene) {
    const { mechanism, time } = scene;
    const { band } = this.layout;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const ring of this.layout.rings) {
      const state = mechanism.rings[ring.index];
      if (!state) continue;
      const position = mechanism.getLinePosition(ring.index);
      const x = this.layout.lineX(position);
      const alignment = mechanism.getAlignment(ring.index);
      const selected = ring.index === mechanism.selectedIndex;
      const inside = Boolean(alignment?.inside);
      const startX = ring.x;
      const startY = ring.y - ring.r * 0.1;
      const endX = x;
      const endY = band.y + band.h * 0.52;

      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + ring.index * 1.7);
      const strength = state.sealed ? 0.24 : inside ? 0.3 : selected ? 0.16 : 0.08;
      const beam = ctx.createLinearGradient(startX, startY, endX, endY);
      beam.addColorStop(0, withAlpha(state.color, strength * 0.2));
      beam.addColorStop(0.55, withAlpha(state.color, strength * (0.65 + pulse * 0.15)));
      beam.addColorStop(1, withAlpha(state.glow, inside ? 0.65 : strength * 0.8));

      ctx.strokeStyle = beam;
      ctx.lineWidth = (inside ? 4.5 : selected ? 2.6 : 1.6) + pulse * 0.5;
      ctx.shadowColor = withAlpha(state.glow, inside ? 0.55 : 0.2);
      ctx.shadowBlur = inside ? 16 : 7;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(
        lerp(startX, endX, 0.55),
        lerp(startY, endY, 0.5) + ring.r * 0.12,
        endX,
        endY
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSpectrum(ctx, scene) {
    const { band, compact } = this.layout;
    const { mechanism, time } = scene;
    const frame = clamp(band.h * 0.12, 3, 8);

    // Brass housing.
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.62)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, band.x - frame, band.y - frame, band.w + frame * 2, band.h + frame * 2, 5);
    const housing = ctx.createLinearGradient(0, band.y - frame, 0, band.y + band.h + frame);
    housing.addColorStop(0, "#b69155");
    housing.addColorStop(0.18, "#6d5330");
    housing.addColorStop(0.55, "#3b2c1a");
    housing.addColorStop(1, "#17120b");
    ctx.fillStyle = housing;
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRect(ctx, band.x - frame, band.y - frame, band.w + frame * 2, band.h + frame * 2, 5);
    ctx.strokeStyle = "rgba(242, 215, 157, 0.24)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Corner screws.
    const screwInset = Math.max(5, frame * 1.3);
    for (const [sx, sy] of [
      [band.x - frame + screwInset, band.y - frame + screwInset],
      [band.x + band.w + frame - screwInset, band.y - frame + screwInset],
      [band.x - frame + screwInset, band.y + band.h + frame - screwInset],
      [band.x + band.w + frame - screwInset, band.y + band.h + frame - screwInset]
    ]) {
      this.drawScrew(ctx, sx, sy, Math.max(1.5, frame * 0.24));
    }

    // Spectrum window.
    ctx.save();
    roundRect(ctx, band.x, band.y, band.w, band.h, 2);
    ctx.clip();

    const spectrum = ctx.createLinearGradient(band.x, 0, band.x + band.w, 0);
    const colors = ["#64358c", "#5a54c7", "#4b8bd6", "#52b9c7", "#7ecb8d", "#d6d06a", "#e7a151", "#dd6b52"];
    colors.forEach((color, index) => {
      spectrum.addColorStop(index / (colors.length - 1), color);
    });
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = spectrum;
    ctx.fillRect(band.x, band.y, band.w, band.h);

    const edgeShade = ctx.createLinearGradient(0, band.y, 0, band.y + band.h);
    edgeShade.addColorStop(0, "rgba(2, 9, 8, 0.62)");
    edgeShade.addColorStop(0.18, "rgba(2, 9, 8, 0.13)");
    edgeShade.addColorStop(0.5, "rgba(255, 255, 255, 0.07)");
    edgeShade.addColorStop(0.85, "rgba(2, 9, 8, 0.2)");
    edgeShade.addColorStop(1, "rgba(2, 9, 8, 0.68)");
    ctx.fillStyle = edgeShade;
    ctx.fillRect(band.x, band.y, band.w, band.h);

    const sheen = ctx.createLinearGradient(band.x, band.y, band.x + band.w * 0.45, band.y + band.h);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.18)");
    sheen.addColorStop(0.3, "rgba(255, 255, 255, 0.03)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(band.x, band.y, band.w, band.h);
    ctx.globalAlpha = 1;

    // Wavelength graticule.
    ctx.strokeStyle = "rgba(242, 232, 210, 0.17)";
    ctx.fillStyle = "rgba(255, 248, 230, 0.48)";
    ctx.lineWidth = 1;
    ctx.font = `${Math.max(7, Math.round(band.h * 0.1))}px "Cascadia Mono", monospace`;
    ctx.textAlign = "center";
    const tickCount = compact ? 5 : 9;
    for (let index = 0; index <= tickCount; index += 1) {
      const t = index / tickCount;
      const x = band.x + 10 + t * (band.w - 20);
      const tall = index % 2 === 0;
      ctx.beginPath();
      ctx.moveTo(x, band.y + band.h - (tall ? 8 : 5));
      ctx.lineTo(x, band.y + band.h - 1);
      ctx.stroke();
      if (tall && !compact && index > 0 && index < tickCount) {
        const wavelength = Math.round(380 + t * 380);
        ctx.fillText(`${wavelength}`, x, band.y + band.h - 13);
      }
    }

    // Tolerance brackets behind the absorption lines.
    for (const lock of this.layout.locks) {
      const alignment = mechanism.getAlignment(lock.ringIndex);
      if (!alignment) continue;
      const targetX = this.layout.lineX(lock.target);
      const half = this.layout.tolerancePx(lock);
      const inside = alignment.inside && !alignment.sealed;
      const sealed = alignment.sealed;
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.4 + lock.ringIndex);
      const tint = ctx.createLinearGradient(targetX - half, 0, targetX + half, 0);
      tint.addColorStop(0, "rgba(255, 255, 255, 0)");
      tint.addColorStop(0.32, withAlpha(lock.glow, sealed ? 0.2 : inside ? 0.27 : 0.09));
      tint.addColorStop(0.7, withAlpha(lock.glow, sealed ? 0.2 : inside ? 0.27 : 0.09));
      tint.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = tint;
      ctx.fillRect(targetX - half, band.y, half * 2, band.h);

      ctx.strokeStyle = withAlpha(lock.color, sealed ? 0.92 : inside ? 0.85 : 0.4);
      ctx.lineWidth = inside ? 1.6 : 1;
      ctx.setLineDash(inside || sealed ? [] : [3, 4]);
      ctx.beginPath();
      ctx.moveTo(targetX, band.y + 2);
      ctx.lineTo(targetX, band.y + band.h - 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Bracket lips at the tolerance boundary.
      ctx.strokeStyle = withAlpha(lock.glow, sealed ? 1 : inside ? 0.85 : 0.45);
      ctx.lineWidth = 1.4;
      for (const lipX of [targetX - half, targetX + half]) {
        ctx.beginPath();
        ctx.moveTo(lipX, band.y + 2);
        ctx.lineTo(lipX, band.y + band.h * 0.34);
        ctx.moveTo(lipX, band.y + band.h - 2);
        ctx.lineTo(lipX, band.y + band.h * 0.66);
        ctx.stroke();
      }

      if (inside) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const readyGlow = ctx.createLinearGradient(0, band.y, 0, band.y + band.h);
        readyGlow.addColorStop(0, withAlpha(lock.glow, 0));
        readyGlow.addColorStop(0.5, withAlpha(lock.glow, 0.2 + pulse * 0.08));
        readyGlow.addColorStop(1, withAlpha(lock.glow, 0));
        ctx.fillStyle = readyGlow;
        ctx.fillRect(targetX - half, band.y, half * 2, band.h);
        ctx.restore();
      }
    }

    // Absorption lines.
    for (const ring of this.layout.rings) {
      const state = mechanism.rings[ring.index];
      if (!state) continue;
      const position = mechanism.getLinePosition(ring.index);
      const x = this.layout.lineX(position);
      const alignment = mechanism.getAlignment(ring.index);
      const inside = Boolean(alignment?.inside);
      const selected = ring.index === mechanism.selectedIndex;
      const pulse = 0.5 + 0.5 * Math.sin(time * 4 + ring.index);
      const width = Math.max(2.2, band.h * 0.052);

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const aura = ctx.createLinearGradient(x - width * 4, 0, x + width * 4, 0);
      aura.addColorStop(0, withAlpha(state.glow, 0));
      aura.addColorStop(0.5, withAlpha(state.glow, state.sealed ? 0.4 : inside ? 0.42 : selected ? 0.26 : 0.16));
      aura.addColorStop(1, withAlpha(state.glow, 0));
      ctx.fillStyle = aura;
      ctx.fillRect(x - width * 4, band.y, width * 8, band.h);
      ctx.restore();

      ctx.fillStyle = "rgba(2, 7, 6, 0.9)";
      ctx.fillRect(x - width * 0.5, band.y + 1, width, band.h - 2);

      ctx.strokeStyle = withAlpha(state.glow, inside ? 0.95 : selected ? 0.68 : 0.42);
      ctx.lineWidth = inside ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(x - width * 0.5 - 1, band.y + 2);
      ctx.lineTo(x - width * 0.5 - 1, band.y + band.h - 2);
      ctx.moveTo(x + width * 0.5 + 1, band.y + 2);
      ctx.lineTo(x + width * 0.5 + 1, band.y + band.h - 2);
      ctx.stroke();

      if (selected) {
        ctx.fillStyle = withAlpha(state.glow, 0.9);
        ctx.beginPath();
        ctx.arc(x, band.y - 1.5, 2 + pulse * 0.6, 0, TAU);
        ctx.arc(x, band.y + band.h + 1.5, 2 + pulse * 0.6, 0, TAU);
        ctx.fill();
      }
    }

    // Glass glare over the entire strip.
    const glare = ctx.createLinearGradient(band.x, band.y, band.x + band.w * 0.35, band.y + band.h);
    glare.addColorStop(0, "rgba(255, 255, 255, 0.11)");
    glare.addColorStop(0.32, "rgba(255, 255, 255, 0.025)");
    glare.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = glare;
    ctx.fillRect(band.x, band.y, band.w, band.h);
    ctx.restore();

    // Printed calibration caption just beneath the housing.
    ctx.save();
    ctx.font = `600 ${Math.max(7, Math.round(band.h * 0.105))}px "Segoe UI", sans-serif`;
    ctx.letterSpacing = "2px";
    ctx.fillStyle = "rgba(201, 161, 95, 0.55)";
    ctx.textAlign = "left";
    ctx.fillText("SPECTRAL DISPERSION · LAB 0848", band.x, band.y + band.h + frame + Math.max(12, band.h * 0.22));
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(146, 168, 158, 0.45)";
    ctx.fillText(`${mechanism.sealedCount}/${mechanism.locks.length} SIGNATURES SEALED`, band.x + band.w, band.y + band.h + frame + Math.max(12, band.h * 0.22));
    ctx.restore();
  }

  drawLocks(ctx, scene) {
    const { mechanism, time, hover } = scene;
    const { band, compact } = this.layout;

    for (const lock of this.layout.locks) {
      const alignment = mechanism.getAlignment(lock.ringIndex);
      if (!alignment) continue;
      const selected = lock.ringIndex === mechanism.selectedIndex;
      const hovered = hover?.type === "lock" && hover.index === lock.ringIndex;
      const sealed = lock.sealed;
      const ready = alignment.inside && !sealed;
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.2 + lock.ringIndex * 1.2);
      const radius = lock.r;
      const stemTop = lock.y + radius * 0.72;
      const stemBottom = band.y - 2;

      // Stem into the spectral plane.
      ctx.save();
      ctx.strokeStyle = withAlpha(lock.color, sealed ? 0.75 : ready ? 0.6 : 0.24);
      ctx.lineWidth = sealed ? 2 : 1.2;
      ctx.setLineDash(sealed ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(lock.x, stemTop);
      ctx.lineTo(lock.x, stemBottom);
      ctx.stroke();
      ctx.setLineDash([]);

      // Glow halo.
      ctx.globalCompositeOperation = "lighter";
      const halo = ctx.createRadialGradient(lock.x, lock.y, 0, lock.x, lock.y, radius * 3.3);
      const haloStrength = sealed ? 0.34 : ready ? 0.34 + pulse * 0.12 : selected ? 0.16 : 0.07;
      halo.addColorStop(0, withAlpha(lock.glow, haloStrength));
      halo.addColorStop(0.5, withAlpha(lock.color, haloStrength * 0.35));
      halo.addColorStop(1, withAlpha(lock.color, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(lock.x, lock.y, radius * 3.3, 0, TAU);
      ctx.fill();
      ctx.restore();

      // Hexagonal medallion.
      ctx.save();
      ctx.translate(lock.x, lock.y);
      drawHexagon(ctx, radius, Math.PI / 6);
      const metal = ctx.createLinearGradient(0, -radius, 0, radius);
      metal.addColorStop(0, sealed ? "#d7f6e5" : "#b99a63");
      metal.addColorStop(0.42, "#4e3c23");
      metal.addColorStop(1, "#15100a");
      ctx.fillStyle = metal;
      ctx.fill();
      ctx.strokeStyle = sealed ? "rgba(158, 244, 201, 0.9)" : withAlpha(lock.color, ready ? 0.95 : 0.6);
      ctx.lineWidth = ready || sealed || selected || hovered ? 1.8 : 1.1;
      ctx.stroke();

      drawHexagon(ctx, radius * 0.72, Math.PI / 6);
      ctx.fillStyle = sealed
        ? "rgba(116, 214, 166, 0.28)"
        : withAlpha(lock.color, ready ? 0.24 : selected ? 0.14 : 0.08);
      ctx.fill();
      ctx.strokeStyle = withAlpha(lock.color, 0.34);
      ctx.lineWidth = 1;
      ctx.stroke();

      // Element glyph.
      ctx.font = `600 ${Math.round(radius * (compact ? 0.8 : 0.86))}px "Palatino Linotype", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = sealed ? "#eafff3" : withAlpha(lock.glow, ready ? 1 : 0.82);
      ctx.fillText(lock.symbol, 0, radius * 0.03);

      if (sealed) {
        ctx.beginPath();
        ctx.arc(radius * 0.58, -radius * 0.6, radius * 0.24, 0, TAU);
        ctx.fillStyle = "#74d6a6";
        ctx.fill();
        ctx.strokeStyle = "#0b2b1e";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(radius * 0.48, -radius * 0.62);
        ctx.lineTo(radius * 0.56, -radius * 0.54);
        ctx.lineTo(radius * 0.69, -radius * 0.7);
        ctx.stroke();
      }
      ctx.restore();

      // Name and status readout above the medallion.
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.font = `600 ${Math.max(8, Math.round(radius * 0.56))}px "Segoe UI", sans-serif`;
      ctx.fillStyle = sealed ? "rgba(197, 246, 221, 0.9)" : withAlpha(lock.color, ready ? 0.95 : 0.66);
      ctx.fillText(lock.element.toUpperCase(), lock.x, lock.y - radius - Math.max(9, radius * 0.52));

      if (ready && !compact) {
        ctx.font = `700 ${Math.max(7, Math.round(radius * 0.46))}px "Cascadia Mono", monospace`;
        ctx.fillStyle = `rgba(255, 241, 195, ${0.7 + pulse * 0.3})`;
        ctx.fillText("READY — LATCH", lock.x, lock.y + radius + Math.max(11, radius * 0.62));
      }
      ctx.restore();

      // Selection bracket.
      if (selected || hovered) {
        ctx.save();
        ctx.translate(lock.x, lock.y);
        ctx.strokeStyle = withAlpha(lock.glow, 0.6 + pulse * 0.25);
        ctx.lineWidth = 1.2;
        const bracketR = radius + Math.max(4, radius * 0.38);
        for (let index = 0; index < 4; index += 1) {
          ctx.save();
          ctx.rotate((index / 4) * TAU + Math.PI / 4);
          ctx.beginPath();
          ctx.moveTo(bracketR, -bracketR * 0.34);
          ctx.lineTo(bracketR, -bracketR);
          ctx.lineTo(bracketR * 0.34, -bracketR);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
    }
  }

  drawScrew(ctx, x, y, radius) {
    ctx.save();
    ctx.fillStyle = "rgba(24, 18, 10, 0.9)";
    ctx.strokeStyle = "rgba(242, 215, 157, 0.28)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(201, 161, 95, 0.5)";
    ctx.beginPath();
    ctx.moveTo(x - radius * 0.55, y);
    ctx.lineTo(x + radius * 0.55, y);
    ctx.stroke();
    ctx.restore();
  }

  drawInstrumentBase(ctx, scene) {
    const { band, w, h } = this.layout;

    // Brass support rail behind the spectrum.
    ctx.save();
    const railY = band.y + band.h + Math.max(8, band.h * 0.18);
    const rail = ctx.createLinearGradient(0, railY - 3, 0, railY + 6);
    rail.addColorStop(0, "rgba(201, 161, 95, 0.26)");
    rail.addColorStop(0.55, "rgba(112, 85, 46, 0.22)");
    rail.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = rail;
    ctx.fillRect(band.x - 14, railY, band.w + 28, Math.max(3, band.h * 0.08));

    ctx.strokeStyle = "rgba(201, 161, 95, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(band.x - 18, railY);
    ctx.lineTo(band.x + band.w + 18, railY);
    ctx.stroke();

    for (const side of [-1, 1]) {
      const x = side < 0 ? band.x - 16 : band.x + band.w + 16;
      ctx.strokeStyle = "rgba(201, 161, 95, 0.22)";
      ctx.beginPath();
      ctx.moveTo(x, railY);
      ctx.lineTo(x, railY + h * 0.045);
      ctx.stroke();
    }

    // Under-stage shadow ellipse.
    const shadow = ctx.createRadialGradient(w * 0.58, h * 0.85, 0, w * 0.58, h * 0.85, w * 0.34);
    shadow.addColorStop(0, "rgba(0, 0, 0, 0.4)");
    shadow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = shadow;
    ctx.fillRect(0, h * 0.6, w, h * 0.4);
    ctx.restore();
  }
}

// ------------------------------------------------------------
// Local drawing helpers
// ------------------------------------------------------------

export function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width * 0.5, height * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawHexagon(ctx, radius, rotation = 0) {
  ctx.beginPath();
  for (let index = 0; index < 6; index += 1) {
    const angle = rotation + (index / 6) * TAU;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}
