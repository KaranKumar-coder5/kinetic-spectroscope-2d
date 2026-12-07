import { AudioEngine } from "./audio.js";
import { Game } from "./game.js";
import { Input } from "./input.js";
import { ParticleSystem } from "./particles.js";
import { Renderer } from "./renderer.js";
import { UI } from "./ui.js";

const canvas = document.getElementById("stage-canvas");
const stage = document.getElementById("stage");

const ui = new UI(document);
const audio = new AudioEngine();
const renderer = new Renderer(canvas);
const particles = new ParticleSystem();
const input = new Input(canvas);
const game = new Game({ ui, audio, renderer, particles, input });

renderer.resize();

const observer = new ResizeObserver(() => renderer.resize());
observer.observe(stage);
window.addEventListener("resize", () => renderer.resize());
window.addEventListener("orientationchange", () => {
  window.setTimeout(() => renderer.resize(), 80);
});

game.init();

// Small hook for automated verification and curious tinkerers.
window.kineticSpectroscope = {
  game,
  renderer,
  ui,
  audio,
  get state() {
    return game.state;
  },
  get level() {
    return game.level;
  },
  get mechanism() {
    return game.mechanism;
  },
  get gust() {
    return game.gust;
  }
};

window.requestAnimationFrame(() => ui.hideBoot());
