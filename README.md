# G0848: Kinetic Spectroscope

A stealth-puzzle heist played on a stolen brass spectroscope. Wind the flywheel, let a coupled gear train carry momentum into the spectral rings, and seal each elemental signature before the watch-lamps sweep the chamber. The gusts are the only cover you get.

Built with HTML5 Canvas, vanilla JavaScript ES modules, and CSS. No frameworks, no image assets, no audio files, no dependencies.

## Run it

```bash
npm start
```

Open <http://localhost:4173>. The project has no install step; the included server is only there because ES modules cannot be loaded from `file://`.

Run the simulation test suite with:

```bash
npm test
```

## Controls

| Action | Keyboard | Mouse / touch |
| --- | --- | --- |
| Crank the flywheel | `A` / `D` or `←` / `→` | Drag around the crank; touch deck on small screens |
| Brake / fine trim | `S` or `↓` | Brake button on the touch deck |
| Latch the selected line | `Space` or `E` | Latch button on the touch deck |
| Select a spectral ring | `1`, `2`, `3` | Click a ring or its lock |
| Pause / resume | `P` or `Esc` | Pause button in the top bar |
| Field manual | `H` | `?` button in the top bar |
| Restart stage | `R` | Pause menu |
| Mute | `M` | Speaker button in the top bar |

Touch controls appear automatically on coarse-pointer devices, below the instrument so they never cover the playfield. The layout also adapts to short landscape viewports.

## How the instrument works

### Momentum

The crank applies torque to a flywheel. Angular momentum is the resource the whole machine runs on:

- Crank torque accelerates the wheel; drag and Coulomb friction bleed it away when you stop.
- Braking is stronger than coasting and lets you trim the line with precision.
- Each spectral ring is geared to the flywheel at its own drive ratio, so the same flywheel speed moves different rings at different rates. Rings take time to follow, and they keep turning after you stop cranking.

### Spectral alignment and latches

A ring's dark absorption line moves across the spectrum as the ring turns. Each elemental lock has a target position and a tolerance bracket on the circular spectrum:

- Press the latch when the line is inside the bracket.
- Latch precision is how centred the line was: 100% at the exact target, 0% at the edge of tolerance.
- Sealing a ring stops its shaft. A share of its momentum is passed into neighbouring rings through the gear mesh, so sealing one lock nudges the others.
- The line and its tolerance wrap around the spectrum edge, so a target near 0 or 1 behaves like any other.

### Gust windows and stall pressure

The wind is a deterministic three-phase cycle: calm, telegraph, lull.

- **Warning** is always shown in full before a lull can touch the mechanism. The HUD ribbon, audio cue, and coach all announce it.
- **Lull** drains momentum from the flywheel and every ring, and weakens the crank. In exchange, stall risk is frozen, so the gust cannot kill you while you are unable to fight it.
- **Calm** returns full crank authority and lets the stall meter resume.

If the whole train comes to rest outside a lull, stall risk fills. At 100% the run ends. A sealed ring no longer contributes motion, so the finale rewards planning the order of locks.

### Scoring

| Source | Points |
| --- | --- |
| Latch base | 200 |
| Latch precision | up to 250 × precision |
| Time bonus | 4 × whole seconds remaining at stage end |
| Clean mechanism | 250 when the stage stall peak stays at or below 2% |

A seal at 85% precision or better counts as a perfect seal in the victory summary. The best total score is stored in `localStorage` under `g0848-best`.

## Stages

### Stage 01 — The Calibration Chamber (tutorial, 150 s)

One Aurum ring and one lock. The coach walks through cranking, braking, alignment, and latching. A training gust arrives 18 seconds in, with a five-second warning, so a normal calibration run feels a lull without being punished for learning.

- Aurum target `0.62`, tolerance `±0.055`
- Ring drive ratio `0.062`
- Stall grace 20 s
- Gust lull: 1.8 flywheel drain, 1.0 ring drain, 55% crank authority

### Stage 02 — The Gust Tower (hard, 165 s)

Three rings, three locks, and coupled neighbours. The first gust warning arrives after only nine seconds, and lulls recur every ~16.5 seconds. The stall grace drops to 9 seconds, so idle time is much more dangerous.

- Cuprum target `0.80`, tolerance `±0.033`, ratio `0.050`
- Ferrum target `0.29`, tolerance `±0.035`, ratio `0.072`
- Aurum target `0.56`, tolerance `±0.033`, ratio `0.060`
- Gust lull: 2.8 flywheel drain, 1.6 ring drain, 30% crank authority

## Project structure

```
index.html            App shell, HUD, stage, overlays, touch deck
css/styles.css        Design system, instrument styling, responsive layout
src/
  main.js             Bootstraps renderer, UI, audio, particles, input, game
  game.js             Session state machine, scoring, tutorial, pause, results
  levels.js           Level content, scoring constants, drive ratios
  mechanism.js        DOM-free flywheel, gear train, latching, stall physics
  gust.js             Deterministic calm / warning / lull cycle
  input.js            Unified keyboard, pointer-drag, and touch input
  layout.js           Adaptive wide/portrait geometry and hit testing
  renderer.js         Canvas scene: apparatus, spectrum, rings, locks, wind
  particles.js        Latch bursts, sparks, and drifting motes
  audio.js            Procedural WebAudio cues and ambience
  ui.js               HUD telemetry, overlays, toasts, announcements
  utils.js            Math, colour, formatting, and deterministic PRNG helpers
tests/
  physics.test.js     torque, friction, gear coupling, latching, stall
  gust.test.js        phase order, telegraphing, drain, determinism
  levels.test.js      content validation and autopilot solvability
scripts/serve.mjs     Minimal static file server
```

The simulation modules (`mechanism.js`, `gust.js`, `levels.js`, `utils.js`) are DOM-free, so the tests run the same physics the browser runs. The renderer only reads state; input is reduced to crank, brake, gust activity, and a selected ring before it reaches the mechanism.

### Frame timing

The game loop uses `requestAnimationFrame` with delta time clamped to 80 ms. Physics advances in substeps of at most 1/120 s, which keeps friction, braking, and gear follow stable across refresh rates. Gust timing is deterministic and independent of frame rate.

### Rendering and audio

Everything is generated at runtime: gradients, gear teeth, spectral bands, absorption lines, wind streaks, and particles are drawn on a DPR-aware canvas. Audio is synthesized with WebAudio (filtered noise for wind and ratchets, oscillators for tones), unlocked on the first user gesture, and persisted with the mute preference.

### Accessibility

- Overlays trap focus and restore it when closed.
- HUD state changes and stage events are announced through an ARIA live region.
- All actions are available from the keyboard; mouse and touch are optional.
- `prefers-reduced-motion` reduces decorative animation and transitions.
- The field manual is reachable from the title, briefing, pause, and play states.

## Verification

The full test report, measured autopilot results, and browser verification matrix are in [TEST_REPORT.md](TEST_REPORT.md). At the time of writing, all 24 simulation tests pass and every browser flow completes without console errors.
