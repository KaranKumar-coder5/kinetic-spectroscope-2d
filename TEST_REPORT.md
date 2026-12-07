# Test Report — G0848: Kinetic Spectroscope

Date: 2026-12-07
Platform: Windows 10.0.26200 (x64)
Runtime: Node.js 22.23.1, Google Chrome 158.0.8127.88 (headless)
Command: `npm test`

## 1. Automated simulation tests

Result: **24 / 24 passing**, 0 failures, 0 skipped (161.6 ms test-runner time).

The simulation modules are DOM-free, so the suite exercises the exact torque, friction, gearing, gust, and latch code used by the browser.

| File | Tests | Coverage |
| --- | --- | --- |
| `tests/physics.test.js` | 13 | Forward/reverse crank torque; flywheel drag and full stop; brake advantage over coasting; ring follow ratio; neighbour momentum exchange; successful latch; rejected latch; double-latch rejection; tolerance wrap at the spectrum edge; stall build-up and lull freeze; stall recovery; reset; maximum flywheel speed clamp |
| `tests/gust.test.js` | 6 | Calm → warning → lull → calm order; warning always precedes its lull; drain and crank weakening only during a lull; deterministic repeated cycles; disabled gust stays off; large frame gaps still emit every transition |
| `tests/levels.test.js` | 5 | Level/lock/ring integrity; warning length and difficulty ordering; scoring constants; honest-input solvability of both stages; gust exposure during deliberate play |

### Solvability autopilot

The autopilot uses only player-available channels: crank direction, brake, ring selection, and latch. It does not read hidden state or teleport the rings. It runs the real `Mechanism` and `GustCycle` at a fixed 1/60 s step.

| Scenario | Result | Time | Lulls | Stall peak |
| --- | --- | --- | --- | --- |
| Stage 1 sprint (latch on entry) | 1/1 locks sealed | 2.6 s | 0 | 0.002 |
| Stage 1 deliberate pace, centre-trimmed latch | 1/1 locks sealed | 38.8 s | 1 | 0.061 |
| Stage 2, three rings under gust lulls | 3/3 locks sealed | 14.2 s | 1 | 0.004 |

The deliberate Stage 1 run confirms the training gust is actually encountered and survivable after the basics. The Stage 2 run confirms all three coupled locks are solvable while a lull is draining momentum and weakening the crank.

## 2. Browser end-to-end verification

A real Chromium instance loaded the game over `http://localhost:4173`, driven through the Chrome DevTools Protocol at 1440×900. A page-level error collector captured every `error` and `unhandledrejection` event.

| Step | Observed screen | Heading | Result |
| --- | --- | --- | --- |
| Load | `title` | — | Pass |
| Begin calibration | `briefing` | The Calibration Chamber | Pass |
| Start stage 1 | `playing` | — | Pass |
| Align and latch Aurum with `Space` | `level-complete` | Signature sealed | Pass |
| Enter the Gust Tower | `briefing` | The Gust Tower | Pass |
| Start stage 2 | `playing` | — | Pass |
| Select rings `1`–`3` and latch each | `victory` | The signatures are yours | Pass |
| Fresh run, expire the clock | `lost` | The watch closes in | Pass |
| Pause | `paused` | Momentum held | Pass |
| Open field manual from pause | `help` | Reading the instrument | Pass |
| Close field manual | `paused` | Momentum held | Pass |

Outcome data:

- Victory score **3,302**, two stages completed, personal best written to `localStorage` as `3,302`.
- Timer loss reported 0 sealed locks and retained the previous best.
- **0 page errors, 0 unhandled rejections** across the whole flow.

The browser run intentionally aligns rings directly to reach end states quickly; honest-input solvability is proven separately by the autopilot above. The browser run verifies state transitions, input bindings, overlay actions, score persistence, and the wait/resolve/finalize timing.

## 3. Visual QA

Screenshots were captured from headless Chromium and inspected at:

- Desktop 1440×900, DPR 1: title, briefing, play, aligned/ready state, Stage 2, stage complete.
- Mobile 390×844, DPR 2 with touch emulation: title, play, field manual, stage complete.

Checks performed:

- HUD momentum, stall, wind phase, locks, score, and timer show real values (no `NaN`, no placeholder text).
- The spectral band, tolerance brackets, absorption lines, and READY cue stay readable against the instrument backdrop.
- The gust ribbon does not overlap the coach card; the coach does not cover the crank.
- On mobile, the touch deck and coach sit below the stage, so the canvas is fully visible; all result buttons stack and remain reachable.
- The field manual has a working top close button and scrolls on short screens.
- Chapter marks, focus rings, and reduced-motion styles do not obscure gameplay.

## 4. Requirement coverage

| Requirement | Evidence |
| --- | --- |
| Momentum crank and flywheel | Physics tests 1–3; gameplay |
| Light dispersion / absorption alignment | Latch tests; renders in browser |
| Elemental locks | Level integrity; latch tests; Stage 1 and 2 runs |
| Rotating and coupled gears | Follow-ratio and neighbour-exchange tests |
| Momentum decay and braking | Coast, brake, and stall tests |
| Gust lull cycles with telegraphing | Gust suite; Stage 2 autopilot lull |
| HUD, score, timer, momentum | Browser E2E; visual QA |
| Pause, restart, instructions | Browser E2E; help close flow |
| Win and lose screens | Stage complete, victory, timer loss in E2E |
| Delta-time simulation | Fixed-step/substep physics; frame clamp in `game.js` |
| Desktop and mobile | Responsive layout; 1440×900 and 390×844 captures |
| Two designed stages | Level definitions and separate autopilot runs |
| Both completion paths | Stage 1 clear → Stage 2 victory; loss path |

## 5. Known limitations

- Audio was not audibly verified in headless Chrome; the runtime produced no audio exceptions, and all calls are guarded by the WebAudio readiness check.
- Touch input was verified with emulated coarse-pointer/touch metrics, not physical hardware.
- Only Chromium was tested; the code targets current evergreen browsers with ES modules, Canvas 2D, and WebAudio.
- Persistence is limited to the best score and mute preference; there is no mid-run save.
- The end-to-end flow reaches result screens through direct alignment to keep verification fast; full honest play is covered by the deterministic autopilot.

## 6. Reproduce

```bash
npm start            # http://localhost:4173
npm test             # 24 simulation tests
```

Browser checks were performed with headless Chrome against the local server; the harness lives outside the repository and is not part of the game build.
