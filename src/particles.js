import { clamp01, TAU, withAlpha } from "./utils.js";

/*
  Lightweight additive particle system for latch sparks, seal rings, and
  alignment motes. Visual-only, so it never feeds back into the puzzle state.
*/

const MAX_PARTICLES = 420;

export class ParticleSystem {
  constructor() {
    this.particles = [];
  }

  reset() {
    this.particles.length = 0;
  }

  get count() {
    return this.particles.length;
  }

  spawn(particle) {
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      gravity: 0,
      drag: 0.98,
      size: 2,
      life: 1,
      maxLife: 1,
      color: "#ffffff",
      glow: "#ffffff",
      kind: "spark",
      streak: 0.03,
      ...particle,
      maxLife: particle.life ?? 1
    });
  }

  burst(x, y, color, options = {}) {
    const {
      count = 18,
      speed = 140,
      life = 0.9,
      size = 2.4,
      spread = TAU,
      angle = 0,
      gravity = 80,
      glow = color
    } = options;

    for (let index = 0; index < count; index += 1) {
      const direction = angle + (Math.random() - 0.5) * spread;
      const velocity = speed * (0.35 + Math.random() * 0.9);
      const lifetime = life * (0.55 + Math.random() * 0.7);

      this.spawn({
        x,
        y,
        vx: Math.cos(direction) * velocity,
        vy: Math.sin(direction) * velocity,
        gravity,
        drag: 0.975,
        size: size * (0.6 + Math.random() * 0.8),
        life: lifetime,
        maxLife: lifetime,
        color,
        glow,
        kind: "spark",
        streak: 0.04
      });
    }
  }

  latchBurst(x, y, color, glow = color) {
    this.burst(x, y, color, {
      count: 30,
      speed: 190,
      life: 1.15,
      size: 2.6,
      gravity: 34,
      glow
    });
    this.ring(x, y, color, { radius: 54, life: 0.85, width: 2.2 });
    this.ring(x, y, glow, { radius: 30, life: 0.6, width: 1.2 });
  }

  failPuff(x, y, color) {
    this.burst(x, y, color, {
      count: 11,
      speed: 74,
      life: 0.6,
      size: 1.8,
      gravity: 20
    });
  }

  ring(x, y, color, options = {}) {
    const { radius = 40, life = 0.8, width = 2 } = options;
    this.spawn({
      x,
      y,
      size: radius,
      life,
      maxLife: life,
      color,
      glow: color,
      kind: "ring",
      width
    });
  }

  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(dt, 0.05);
    for (let index = this.particles.length - 1; index >= 0; index -= 1) {
      const particle = this.particles[index];
      particle.life -= step;
      if (particle.life <= 0) {
        this.particles.splice(index, 1);
        continue;
      }

      if (particle.kind === "spark") {
        particle.x += particle.vx * step;
        particle.y += particle.vy * step;
        particle.vy += particle.gravity * step;
        particle.vx *= Math.pow(particle.drag, step * 60);
        particle.vy *= Math.pow(particle.drag, step * 60);
      } else if (particle.kind === "mote") {
        particle.x += particle.vx * step;
        particle.y += particle.vy * step;
      }
    }
  }

  draw(ctx) {
    if (this.particles.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    for (const particle of this.particles) {
      const t = clamp01(particle.life / particle.maxLife);
      const alpha = t * t;

      if (particle.kind === "ring") {
        const progress = 1 - t;
        const radius = particle.size * (0.3 + progress * 0.9);
        ctx.strokeStyle = withAlpha(particle.color, alpha * 0.75);
        ctx.lineWidth = particle.width * (0.5 + t * 0.6);
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, radius, 0, TAU);
        ctx.stroke();
        continue;
      }

      if (particle.kind === "mote") {
        ctx.fillStyle = withAlpha(particle.color, alpha * 0.55);
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size, 0, TAU);
        ctx.fill();
        continue;
      }

      const tailX = particle.x - particle.vx * particle.streak;
      const tailY = particle.y - particle.vy * particle.streak;
      const gradient = ctx.createLinearGradient(particle.x, particle.y, tailX, tailY);
      gradient.addColorStop(0, withAlpha(particle.glow, alpha));
      gradient.addColorStop(1, withAlpha(particle.color, 0));
      ctx.strokeStyle = gradient;
      ctx.lineWidth = particle.size;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(particle.x, particle.y);
      ctx.lineTo(tailX, tailY);
      ctx.stroke();

      ctx.fillStyle = withAlpha(particle.glow, alpha * 0.9);
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size * 0.64, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }
}
