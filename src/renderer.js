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
