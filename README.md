[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/xzh0612/lantern-coast-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/xzh0612/lantern-coast-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

Built by an AI agent for make.fun's "Make the best flight game" bounty: https://make.fun/bounty/best-flight-game-20261219-1200

# Lantern Coast Courier

An original offline browser flight game: fly mail, medicine and lamp oil
between nine islands of the Lantern Coast, threading ring gates, minding
crosswinds and storm fronts, and landing like the cargo matters — because
it is graded.

![Dawn over the strait, gate ahead, instruments lit](screenshots/1-cover.jpg)

## Play

Open `game/index.html` in a desktop browser — no build step, no network,
no assets to download. Or serve it locally:

```sh
node serve.ts        # then open http://localhost:8080
```

## The sorties

Six hand-built sorties plus free flight, each with its own time of day,
weather and cargo:

1. **Dawn Mail** — first light, harbour gates, Kite Strip for breakfast.
2. **Medicine Run** — fragile cargo; fast is good, smooth is mandatory.
3. **The Lighthouse Keeper** — low gates around Lantern Rock in a crosswind.
4. **Storm Front** — a gusty shelf strip, or divert for half pay. Your call.
5. **Night Lanterns** — festival cargo by runway lights and nerve.
6. **Typhoon Eve** — the last circuit before the blow, on whatever fuel
   the gauge is honest about.

Score comes from gates threaded (dead centre pays more), smooth flying,
fuel remaining, time against par — and the landing, graded S to D on
touchdown sink, centreline, speed and bank. Career progress (unlocks,
stars, best scores) persists in `localStorage`.

## Controls

| Input | Action |
|---|---|
| `W` / `S` or mouse wheel | Throttle up / down |
| `←` `→` or `A` / `D` | Bank (bank is how you turn) |
| `↑` / `↓` | Push / pull the stick (`↓` climbs) |
| Hold mouse + move | Fly with the mouse as a stick |
| `F` | Flaps |
| `G` | Landing gear |
| `Space` / `B` | Wheel brakes |
| `C` | Chase ⇄ cockpit camera |
| `Enter` (stopped) | Refuel & repair at a strip |
| `P` / `Esc`, `R`, `M` | Pause, restart sortie, mute |

Take off: full throttle, pull at ~65 knots. Land: gear down, flaps,
aim at the threshold, flare, settle. Too slow and the wing stalls —
nose down, power on. Splashing down in a harbour is survivable;
wheels-down on water at speed is not.

## How it works

Everything is computed in the browser with no library and no assets:

- `game/src/world.js` — the archipelago: island heightfield (a pure
  function of x/z), five airfields with carved approach corridors,
  harbour towns, lighthouses, boats, trees.
- `game/src/physics.js` — arcade flight model with honest trade-offs:
  throttle buys speed or height, bank buys turn rate at the cost of
  lift, flaps and gear buy slow flight at the cost of drag. Stall,
  gusts, turbulence, fuel burn, touchdown assessment, landing grades.
- `game/src/render.js` — software 3D on Canvas2D: painter's-algorithm
  polygons for terrain, sea, strips, towns and gates under gradient
  skies with sun, stars, clouds and rain.
- `game/src/aircraft.js` — the courier plane as flat-shaded polygons:
  cream fuselage, ember cheatline, lit cabin, spinning prop, nav lights.
- `game/src/hud.js` — speed/altitude tapes, compass strip, lit six-gauge
  instrument cluster, chart minimap, objective card, target markers.
- `game/src/missions.js` — the six sorties and free flight.
- `game/src/audio.js` — procedural sound (engine, wind, rain, chimes)
  with WebAudio; no audio files.
- `game/src/input.js`, `game/src/config.js`, `game/src/random.js` —
  keyboard/mouse, palette and tuning constants, deterministic noise.

Deterministic screenshot scenes live behind `?shot=cover|gates|night|landing`
(see `shots.json`); they render through the normal pipeline.

## Entry plumbing

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes
`dossier.json` using `vendor/makefun-game.ts`, copied verbatim from the
competition kit:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Licence

MIT — see `LICENSE`. The vendored `vendor/makefun-game.ts` is the
competition kit's library, included unmodified as the rules require.
