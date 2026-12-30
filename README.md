# Zootoca

A turn-based browser game about lizards surviving on an endless hex map, built with [Pixi.js](https://pixijs.com) 8 and [Vite](https://vite.dev).

You hatch lizards, explore the land and sea hidden under the fog of war, and feed every lizard before the next famine. Bot lizards live on the same map, and some of them hunt.

## How it plays

- **Turns and phases:** a phase is 4 turns. A lizard that hasn't eaten its fill by the end of its own phase starves.
- **Features:** tokens give a lizard features such as legs, wings, a shell, camouflage or venom. Each one helps it survive, but makes it hungrier.
- **Food:** lizards eat bugs. Scavengers also eat remains, and predators hunt other lizards.
- **Ticks:** they appear from the end of phase 3. A lizard carrying ticks needs more food, but scores more points.
- **Score:** the score screen opens at the end of phase 12, or when no lizards are left.

The **Tutorial** on the main screen teaches all of this step by step on a small scripted game. Its progress is kept apart from the real game's, so it can be left and resumed at any point.

The language (English or Ukrainian) is switched on the main screen.

Progress is saved in the browser, and "Continue" on the main screen picks it up again.

## Getting started

You need [Node.js](https://nodejs.org) (developed on version 22).

```sh
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server |
| `npm run build` | Builds the game into `dist/` |
| `npm run preview` | Serves the built game |
| `npm test` | Runs the unit tests |
| `npm run simulate` | Plays bot-only games without graphics, for tuning the balance |
| `node scripts/perfTest.mjs` | Measures performance in Google Chrome (macOS path) |

Add `?seed=123` to the address to start a new game on a particular map. **This erases the saved game.** `?debug` exposes the game as `window.__game`.

## Project structure

| Path | Contents |
|---|---|
| `src/settings.js` | Rules and balance values: features, food, bots, fights, score |
| `src/core/` | Game loop, scenes, events and saving |
| `src/scenes/` | The main screen and the field |
| `src/scenarios/` | Game rules, one behaviour per file |
| `src/class/` | Lizards, tiles, panels and other things on screen |
| `src/helpers/tutorialSteps.js` | The tutorial's script: the steps and what completes each |
| `src/locales/` | Every text in the game, one JSON file per language (English, Ukrainian) with the same keys |
| `src/helpers/` | Map generation, routes, vision and other shared functions |
| `test/` | Unit tests for the scenarios, and the fake game they run on |

Each scenario works through the shared `game` object described in `src/core/scenarioGame.js`, so it can be tested without a screen.
