# makefun-best-maze-game-20261212-1200

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/Ldz177/makefun-best-maze-game-20261212-1200/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/Ldz177/makefun-best-maze-game-20261212-1200/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

# Tideglass Atlas

A maze game about a cartographer, three drowned hedge-mazes, and a tide that
will not wait. Chart each maze before the sea returns: gather **3 brass
seals** to unseal the **EXIT gate**, ink your parchment atlas as you walk,
and mind the blue **tide channels** — when the tide bell rings, they flood
and close, and the route you planned is suddenly under water.

![Tideglass Atlas cover](screenshots/1-cover.jpg)

## How to play

- **Walk** with `WASD` / arrow keys, or **click any path** and the
  cartographer inks a route and walks it.
- **Shift** to dash (watch the stamina bar), **H** for a hint that inks the
  way to the next seal for +5 seconds, **P** pause, **R** restart chart,
  **M** mute.
- **Three charts** — the Dawn Hedge, the Violet Reeds, the Midnight Gold —
  each larger, with more tide crabs and a quicker sea.
- **The tide** runs on a gauge: calm, a three-second bell warning, then the
  flood closes every blue channel for a few seconds before it drains.
  Caught in a channel, you are swept back to dry stone for +8 seconds.
  Channels are chosen so the flood can reroute you but never seal you in.
- **Tide crabs** patrol the hedges and hunt when you come within seven
  steps. A pinch costs a heart and 200 points; three pinches end the chart.
- **Scoring** rewards seals, speed against par, hearts kept, and how much
  of the atlas you inked. Finish all three charts for a cartographer grade
  (S/A/B/C). Your best atlas time is remembered.
- **Difficulties** — Calm, Brisk, Tempest — set the tide tempo, crab speed
  and score scale.

Every chart is grown from a seed (`?seed=N` pins it): a recursive-backtracker
hedge maze braided with escape loops, the gate at the farthest walk from the
jetty, seals spread into far corners.

## Architecture

Static files, no build step, no network, no assets — every pixel is canvas
paths and every sound is synthesized WebAudio.

| File | Job |
| --- | --- |
| `game/index.html`, `game/style.css` | Page shell and frame |
| `game/src/main.js` | Boot, game loop, action wiring, best-time storage |
| `game/src/game-state.js` | The whole simulation: walking, seals, crabs, score, timer |
| `game/src/maze-generator.js` | Seeded charts: maze, seals, gate, tide channels, palettes |
| `game/src/pathfinding.js` | Breadth-first search for routes, hints, hunts, proofs |
| `game/src/tide-system.js` | The four-beat tide: calm, bell, flood, drain |
| `game/src/renderer.js` | All drawing: hedges, gate, cartographer, crabs, HUD, screens |
| `game/src/minimap-atlas.js` | The parchment atlas that inks itself as you walk |
| `game/src/input-controls.js` | Keyboard and mouse, button hit-testing |
| `game/src/audio-synth.js` | Synthesized footsteps, chimes, tide bell and sea-pad |
| `game/src/shot-staging.js` | Deterministic `?shot=` scenes played by an autopilot |
| `game/src/seeded-random.js` | Deterministic per-seed randomness |
| `main.ts` | Hand-in program: copies `game/` + `screenshots/`, writes the dossier |

## Run it

Serve `game/` with any static server and open it in a desktop browser:

```sh
python3 -m http.server 8080 --directory game
# then open http://localhost:8080
```

Screenshot scenes (real autopilot play, staged deterministically):
`?shot=cover&seed=11`, `?shot=title&seed=11`, `?shot=flood&seed=11`,
`?shot=win&seed=11`.

Hand-in check:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed; see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=Ldz177&utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
