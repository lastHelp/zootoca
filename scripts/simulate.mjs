// Headless bot-only simulation of the lizard game: how long bots live,
// by the features they have.
// Reuses the game's own logic (map, food, terrain rules, BotScenario,
// MovementScenario, FeedingScenario, BurrowScenario, ShellScenario,
// StarvationScenario); only drawing/animation is stubbed out.
//
//
// Usage: npm run simulate -- [games] [turns] [seed] [--json]
//   games  how many games to play (default 40)
//   turns  "Next" clicks per game (default 60)
//   seed   first map seed - the same seed plays out the same maps
//   --json the raw results as JSON instead of the report
// NO_REGROW=1 switches food regrowth off.
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const srcDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src",
);
const args = process.argv.slice(2);
const asJson = args.includes("--json");
const [gamesArg = "40", turnsArg = "60", seedArg = "1"] = args.filter(
  (arg) => !arg.startsWith("--"),
);
const GAMES = Number(gamesArg);
const TURNS = Number(turnsArg);
const BASE_SEED = Number(seedArg);
const FAMINE_EVERY = 4;
const REGROW_EVERY = 8;
// Real game: 3 screens per side, tiles of radius 48 (a 1440x900 display).
const SCREEN_W = 1440;
const SCREEN_H = 900;
const RADIUS = 48;

const imp = (rel) => import(pathToFileURL(path.join(srcDir, rel)).href);
const { ScenarioGame } = await imp("core/scenarioGame.js");
const { Lizard, FEATURES } = await imp("class/lizard.js");
const { TURNS_PER_PHASE } = await imp("helpers/turns.js");
const { generateTerrain } = await imp("helpers/mapGenerator.js");
const { getTerrainRules, isDeepSea } = await imp("helpers/terrain.js");
const { rollFood } = await imp("helpers/food.js");
const { rollRemains } = await imp("helpers/remains.js");
const { createRandom } = await imp("helpers/random.js");
const { PATTERN_COLS, PATTERN_ROWS } = await imp("helpers/tileArt.js");
const { BotScenario } = await imp("scenarios/botScenario.js");
const { MapScenario } = await imp("scenarios/mapScenario.js");
const REGROW = !process.env.NO_REGROW;
const { findRoutes } = await imp("helpers/routes.js");
const { MovementScenario } = await imp("scenarios/movementScenario.js");
const { FeedingScenario } = await imp("scenarios/feedingScenario.js");
const { BurrowScenario } = await imp("scenarios/burrowScenario.js");
const { ShellScenario } = await imp("scenarios/shellScenario.js");
const { StarvationScenario } = await imp("scenarios/starvationScenario.js");
const { PredationScenario } = await imp("scenarios/predationScenario.js");

// --- Map: the same grid and terrain as FieldScene/MapScenario ---------

const colSpacing = RADIUS * Math.sqrt(3);
const rowSpacing = RADIUS * 1.5;
const oddRowOffsetX = colSpacing / 2;
const neighborDistance = RADIUS * Math.sqrt(3);
const cols =
  Math.ceil((SCREEN_W * 3) / colSpacing / PATTERN_COLS) * PATTERN_COLS;
const rows =
  Math.ceil((SCREEN_H * 3) / rowSpacing / PATTERN_ROWS) * PATTERN_ROWS;
const edges = [...Array(6)].map((_, side) => {
  const out = Math.PI / 6 + (side * Math.PI) / 3 + Math.PI / 6;
  return {
    neighborX: Math.cos(out) * neighborDistance,
    neighborY: Math.sin(out) * neighborDistance,
  };
});
const mod = (v, n) => ((v % n) + n) % n;
const terrainTiles = [];
for (let row = 0; row < rows; row++) {
  for (let col = 0; col < cols; col++) {
    const x = col * colSpacing + (row % 2) * oddRowOffsetX;
    const neighbors = edges.map(({ neighborX, neighborY }) => {
      const nRow = row + Math.round(neighborY / rowSpacing);
      const nCol = Math.round(
        (x + neighborX - mod(nRow, 2) * oddRowOffsetX) / colSpacing,
      );
      return mod(nRow, rows) * cols + mod(nCol, cols);
    });
    terrainTiles.push({
      u: x / (cols * colSpacing),
      v: (row * rowSpacing) / (rows * rowSpacing),
      neighbors,
      x,
      y: row * rowSpacing,
      row,
      col,
    });
  }
}

// A tile with just what the game logic asks of a Figure. Neighbors don't
// wrap round the field's edges (line of sight works on positions).
class SimTile {
  constructor(spec) {
    this.x = spec.x;
    this.y = spec.y;
    this.radius = RADIUS;
    this.figure = { position: { x: spec.x, y: spec.y } };
    this.lizard = null;
    this.remains = null;
    this.food = 0;
    this.isExplored = false;
    this.isDisabled = false;
    this.neighbors = [];
  }
  getNeighborDistance() {
    return neighborDistance;
  }
  getNeighbors() {
    return this.neighbors;
  }
  overlooks(v) {
    return getTerrainRules(this.terrain).overlooks(this, v);
  }
  blocksView(v) {
    return getTerrainRules(this.terrain).blocksView(this, v);
  }
  canEnter(m) {
    return getTerrainRules(this.terrain).canEnter(this, m);
  }
  moveRange(m) {
    return getTerrainRules(this.terrain).moveRange(this, m);
  }
  canLand(m) {
    return getTerrainRules(this.terrain).canLand(this, m);
  }
}

const buildMap = (seed) => {
  const figures = terrainTiles.map((spec) => new SimTile(spec));
  figures.forEach((fig, i) => {
    fig.neighbors = terrainTiles[i].neighbors
      .map((n) => figures[n])
      .filter(
        (other) =>
          Math.abs(
            Math.hypot(other.x - fig.x, other.y - fig.y) - neighborDistance,
          ) <
          neighborDistance * 0.1,
      );
  });
  const terrain = generateTerrain(terrainTiles, {
    aspect: (cols * colSpacing) / (rows * rowSpacing),
    seed,
  });
  const foodRandom = createRandom(seed ^ 0x5eed);
  const remainsRandom = createRandom(seed ^ 0xdead);
  figures.forEach((fig, i) => {
    fig.terrain = terrain[i].terrain;
    fig.terrainTone = terrain[i].tone;
  });
  figures.forEach((fig) => {
    fig.food = rollFood(fig.terrain, isDeepSea(fig), foodRandom);
  });
  figures.forEach((fig) => {
    fig.remains = rollRemains(fig.terrain, remainsRandom);
  });
  return figures;
};

// --- Stand-ins for Pixi -------------------------------------------------

// A ticker that runs its callbacks in big steps until none are left -
// waits (e.g. a scavenger's meal) finish at once.
const makeTicker = () => {
  const fns = new Set();
  let scheduled = false;
  const ticker = {
    deltaMS: 1000,
    add(fn) {
      fns.add(fn);
      if (!scheduled) {
        scheduled = true;
        setImmediate(run);
      }
    },
    remove(fn) {
      fns.delete(fn);
    },
  };
  const run = () => {
    scheduled = false;
    [...fns].forEach((fn) => fn(ticker));
    if (fns.size > 0) {
      scheduled = true;
      setImmediate(run);
    }
  };
  return ticker;
};

const resolved = () => Promise.resolve();
// A Lizard without any drawing: its stats come from Lizard's own getters.
const makeLizard = (features) => {
  const lizard = Object.create(Lizard.prototype);
  Object.assign(lizard, {
    features: [...features],
    eaten: 0,
    // Ticks on it (see TickScenario) and fat put by (a fat reserve).
    ticks: [],
    fat: 0,
    fatGained: 0,
    addTick(spot) {
      this.ticks.push(spot);
    },
    removeTick(index) {
      this.ticks.splice(index, 1);
    },
    stepsSpent: 0,
    inBurrow: false,
    isDigging: false,
    inShell: false,
    isMoving: false,
    phaseTurn: 0,
    phaseCount: 0,
    isAirborne: false,
    isSniffing: false,
    isSubmerged: false,
    figure: { visible: false },
    spendSteps(steps) {
      this.leftBeforeSpend = this.stepsLeft;
      this.stepsSpent += steps;
    },
    sniff: resolved,
    setInShell(app, inShell) {
      this.inShell = inShell;
      return resolved();
    },
    jumpAlong(app, nodes, { land = true } = {}) {
      if (this.canFly) this.isAirborne = !land;
    },
    crawlAlong(app, nodes, opts) {
      this.jumpAlong(app, nodes, opts);
      return resolved();
    },
    digForFood: resolved,
    fillPit: resolved,
    digBurrow() {
      this.inBurrow = true;
      return resolved();
    },
    leaveBurrow() {
      this.inBurrow = false;
      return resolved();
    },
    stopHover() {},
    finishSinking() {},
    setSubmerged() {},
  });
  return lizard;
};

const tick = () => new Promise((r) => setImmediate(r));

// --- One game -----------------------------------------------------------

// A progress bar on stderr (so --json output stays clean), only when it's a
// terminal. Redrawn at most every PROGRESS_REDRAW_MS.
const PROGRESS_WIDTH = 30;
const PROGRESS_REDRAW_MS = 100;
function createProgress(total, started) {
  const out = process.stderr;
  const shown = out.isTTY;
  let done = 0;
  let drawnAt = 0;
  const time = (ms) => {
    const s = Math.round(ms / 1000);
    return s < 60
      ? `${s}s`
      : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
  };
  const draw = () => {
    const share = done / total;
    const filled = Math.round(share * PROGRESS_WIDTH);
    const elapsed = Date.now() - started;
    const left = done ? (elapsed / done) * (total - done) : 0;
    out.write(
      `\r[${"#".repeat(filled)}${"-".repeat(PROGRESS_WIDTH - filled)}] ` +
        `${(share * 100).toFixed(1)}%  game ${progress.game}/${GAMES}  ` +
        `${time(elapsed)} elapsed, ~${time(left)} left   `,
    );
  };
  const progress = {
    game: 0,
    tick() {
      done++;
      if (!shown) return;
      const now = Date.now();
      if (now - drawnAt < PROGRESS_REDRAW_MS && done < total) return;
      drawnAt = now;
      draw();
    },
    done() {
      if (shown) out.write("\r\x1b[K");
    },
  };
  return progress;
}

const runGame = async (seed, record) => {
  const figures = buildMap(seed);
  const ticker = makeTicker();
  const state = {
    fogOfWar: true,
    field: { claimedFigures: new Set(), crawledFigures: new Set() },
  };
  const game = new ScenarioGame({
    app: { ticker, renderer: null },
    state,
    figures,
    foodMarkers: { setFood() {} },
    remainsMarkers: {
      addCorpse() {},
      addKill() {},
      // A scavenger ate them (see FeedingScenario) - a dead bot's body
      // (see `bodies`) or remains the map started with or a burrower dug up.
      eat(fig) {
        counters.remainsEaten += 1;
        if (bodies.has(fig.remains)) counters.bodiesEaten += 1;
        fig.remains = null;
      },
      reveal() {},
    },
  });
  const { events } = game;
  let turn = 0;
  const lives = new Map();
  // LizardScenario's part: a lizard hatches on the tile at once.
  events.on("lizard:spawn", (figure, features, { bot } = {}) => {
    const lizard = makeLizard(features);
    lizard.isBot = bot;
    figure.lizard = lizard;
    game.release(figure);
    lives.set(lizard, {
      combo: features
        .map((f) => f.id)
        .sort()
        .join(" + "),
      born: turn,
      famines: 0,
    });
    events.emit("lizard:born", lizard, null);
  });
  events.on("lizard:died", (lizard) => {
    const life = lives.get(lizard);
    life.died = turn;
    record(life);
    lives.delete(lizard);
  });
  // MapScenario's part: food grows back on bare tiles at every famine
  // (its own regrowFood, run before anything else hears of the famine).
  if (REGROW) {
    const map = { game, regrowRandom: createRandom(seed ^ 0x6e0f) };
    events.on("turn:regrow", () => MapScenario.prototype.regrowFood.call(map));
  }
  const scenarios = [
    new MovementScenario(),
    new FeedingScenario(),
    new BurrowScenario(),
    new ShellScenario(),
    new StarvationScenario(),
    new PredationScenario(),
    new BotScenario(),
  ];
  scenarios.forEach((s) => s.apply(game));
  events.on("lizard:move", () => (counters.moves += 1));
  events.on("lizard:ate", (f, amount) => (counters.food += amount));
  events.on("lizard:died", (lizard, figure) => {
    counters.deaths += 1;
    if (figure?.remains) bodies.add(figure.remains);
    if (figure?.remains?.killedBy) counters.kills += 1;
    else counters.starved += 1;
  });
  events.on("lizard:attack", (hunter, prey, { instant } = {}) => {
    counters.attacks += 1;
    // Every bot here is out of sight (no player): no chomp.
    if (!instant) issues.add("bot attack with a chomp nobody sees");
  });
  const bots = scenarios[scenarios.length - 1];
  // LizardScenario's part for features grown on a bot (see growBots): the
  // feature is just added, the tile let go of.
  Object.values(FEATURES).forEach((feature) => {
    const name = feature.id[0].toUpperCase() + feature.id.slice(1);
    events.on(`lizard:grow${name}`, (figure) => {
      if (!figure.lizard.features.includes(feature)) {
        figure.lizard.features.push(feature);
        const life = lives.get(figure.lizard);
        if (life) counters.grown += 1;
      }
      game.release(figure);
      // Hungrier now - told, as LizardScenario does (a burrower comes up).
      events.emit("lizard:hunger", figure.lizard);
    });
  });
  // Lizards that went down their burrow to escape a fight this turn.
  const escapedDown = new Set();
  events.on("lizard:burrow", (figure) => escapedDown.add(figure.lizard));
  events.on("turn:started", () => escapedDown.clear());
  // LizardScenario's part on "lizard:hunger": fat put by turns into food
  // as soon as it's needed.
  events.on("lizard:hunger", (lizard) => {
    if (lizard.fat > 0 && !lizard.isFull && lizard.burnFat() > 0) {
      events.emit("lizard:hunger", lizard);
    }
  });
  // Errors inside a bot's turn are swallowed by Promise.allSettled - log them.
  const playBot = bots.playBot.bind(bots);
  bots.playBot = (...args) =>
    playBot(...args).catch((error) => {
      issues.add(`error: ${error.stack.split("\n").slice(0, 7).join(" | ")}`);
    });
  // Bots whose steps went unused while hungry with food in view (stuck).
  // A hungry bot settling down (steps unused) while food it could reach
  // and sees is there.
  events.on("lizard:settle", (home) => {
    const lizard = home.lizard;
    const memory = bots.bots.get(lizard);
    if (!memory) return;
    counters.settles += 1;
    if (lizard.isFull) return;
    counters.hungrySettles += 1;
    const spent = lizard.stepsSpent;
    lizard.stepsSpent = lizard.maxSteps - lizard.leftBeforeSpend; // as before settling
    const routes = findRoutes(home, figures, {
      isKnown: (t) => memory.known.has(t),
      isFree: (t) => game.isFree(t),
    });
    lizard.stepsSpent = spent;
    const food = [...routes.keys()].filter(
      (t) =>
        memory.view.has(t) && t.canLand(lizard) && bots.mealOn(lizard, t) > 0,
    );
    if (food.length) {
      counters.skippedFood += 1;
      const key = lizard.features
        .map((f) => f.id)
        .sort()
        .join("+");
      counters.skippedBy[key] = (counters.skippedBy[key] ?? 0) + 1;
    }
  });
  const check = () => {
    const homes = new Map();
    figures.forEach((f) => f.lizard && homes.set(f.lizard, f));
    bots.bots.forEach((memory, lizard) => {
      const home = homes.get(lizard);
      if (!home) return issues.add("bot in map has no tile");
      if (!lives.has(lizard)) issues.add("bot alive but recorded dead");
      if (!home.canEnter(lizard)) {
        issues.add(
          `bot on tile it can't enter: ${home.terrain} [${lizard.features.map((f) => f.id)}]`,
        );
      }
      // One that escaped a fight down its burrow (PredationScenario.burrow)
      // stays there till the next turn starts - hungry or not.
      if (lizard.inBurrow && !lizard.isFull && !escapedDown.has(lizard))
        issues.add("hungry bot stuck in burrow");
      if (lizard.isAirborne && home.canLand(lizard))
        issues.add("airborne over landable tile");
      if (lizard.eaten > lizard.hunger) issues.add("ate more than hunger");
    });
    homes.forEach((home, lizard) => {
      if (!bots.bots.has(lizard))
        issues.add("lizard on field not tracked as bot");
    });
    if (state.field.claimedFigures.size)
      issues.add("claimed tiles left after settle");
    if (state.field.crawledFigures.size)
      issues.add("crawled tiles left after turn");
    figures.forEach((f) => {
      if (f.food < 0) issues.add("negative food");
    });
    const size = bots.bots.size;
    counters.population[0] = Math.min(counters.population[0], size);
    counters.population[1] = Math.max(counters.population[1], size);
  };
  const settle = async () => {
    for (let i = 0; i < 1000 && state.field.claimedFigures.size > 0; i++) {
      await tick();
    }
  };
  await settle();
  // TurnScenario's part: every FAMINE_EVERY-th "Next" the famine first,
  // then the bots' turn.
  for (turn = 1; turn <= TURNS; turn++) {
    // Every lizard alive lives out a phase of its own: the ones whose
    // phase ends now go through their famine (survived or not).
    lives.forEach((life, lizard) => {
      if (lizard.phaseTurn + 1 >= FAMINE_EVERY) life.famines += 1;
    });
    events.emit("turn:started");
    if (turn % REGROW_EVERY === 0) events.emit("turn:regrow");
    // TurnScenario: the bots hatch and grow as each phase ends.
    if (turn % TURNS_PER_PHASE === 0) {
      events.emit("turn:phase", turn / TURNS_PER_PHASE);
    }
    await bots.playTurn();
    await settle();
    check();
    progress.tick();
  }
  // Still alive at the end: censored.
  lives.forEach((life) => record({ ...life, died: null }));
  scenarios.reverse().forEach((s) => s.revert());
};

// --- Many games, by feature combo -------------------------------------

const stats = new Map();
// The remains each dead bot left (StarvationScenario, PredationScenario) -
// told apart from the map's own when a scavenger eats them.
const bodies = new WeakSet();
const counters = {
  moves: 0,
  grown: 0,
  food: 0,
  deaths: 0,
  // Attacks started by predator bots, and the ones that ended in a kill.
  attacks: 0,
  kills: 0,
  starved: 0,
  // Remains scavengers ate - and how many of them were dead lizards' bodies.
  remainsEaten: 0,
  bodiesEaten: 0,
  // [fewest, most] bots on the field at the end of a turn.
  population: [Infinity, -Infinity],
  settles: 0,
  hungrySettles: 0,
  skippedFood: 0,
  skippedBy: {},
};
const issues = new Map();
issues.add = (key) => issues.set(key, (issues.get(key) ?? 0) + 1);
process.on("unhandledRejection", (e) =>
  issues.add(`unhandled: ${e?.stack?.split("\n").slice(0, 3).join(" | ")}`),
);
const record = (life) => {
  const end = life.died ?? TURNS;
  const entry = stats.get(life.combo) ?? {
    combo: life.combo,
    n: 0,
    total: 0,
    max: 0,
    alive: 0,
    famines: 0,
    lifetimes: [],
  };
  const lived = end - life.born;
  entry.n += 1;
  entry.total += lived;
  entry.max = Math.max(entry.max, lived);
  entry.famines += life.famines;
  entry.lifetimes.push(lived);
  if (life.died === null) entry.alive += 1;
  stats.set(life.combo, entry);
};

const started = Date.now();
const progress = createProgress(GAMES * TURNS, started);
for (let g = 0; g < GAMES; g++) {
  progress.game = g + 1;
  await runGame(BASE_SEED * 100003 + g * 7919, record);
}
progress.done();
const rowsOut = [...stats.values()].map((e) => {
  const sorted = [...e.lifetimes].sort((a, b) => a - b);
  return {
    combo: e.combo,
    n: e.n,
    mean: e.total / e.n,
    median: sorted[Math.floor(sorted.length / 2)],
    max: e.max,
    faminesSurvived: (e.famines - (e.n - e.alive)) / e.n,
    alivePct: (100 * e.alive) / e.n,
  };
});
const result = {
  games: GAMES,
  regrow: REGROW,
  turns: TURNS,
  grid: `${cols}x${rows}`,
  seconds: (Date.now() - started) / 1000,
  counters,
  issues: Object.fromEntries(issues),
  rows: rowsOut,
};

if (asJson) {
  console.log(JSON.stringify(result));
} else {
  // Combos seen fewer times than this are too noisy to rank.
  const MIN_LIVES = Math.max(3, Math.round(GAMES / 10));
  const lives = rowsOut.reduce((sum, r) => sum + r.n, 0);
  const meanAll = rowsOut.reduce((sum, r) => sum + r.mean * r.n, 0) / lives;
  const aliveAll =
    rowsOut.reduce((sum, r) => sum + (r.alivePct * r.n) / 100, 0) / lives;
  const ranked = rowsOut
    .filter((r) => r.n >= MIN_LIVES)
    .sort((a, b) => b.mean - a.mean);
  const line = (r, i) =>
    `${String(i + 1).padStart(3)}. ${r.combo.padEnd(28)}` +
    `${r.mean.toFixed(1).padStart(6)} turns` +
    `   median ${String(r.median).padStart(2)}` +
    `   alive at end ${r.alivePct.toFixed(0).padStart(3)}%` +
    `   (${r.n} lives)`;
  const { population } = result.counters;
  console.log(
    `\n${GAMES} games x ${TURNS} turns, ${result.grid} map, ` +
      `food regrowth ${REGROW ? "on" : "off"} - ${result.seconds.toFixed(1)}s`,
  );
  console.log(
    `${lives} bot lives, ${counters.deaths} deaths, ` +
      `bots on the field ${population[0]}-${population[1]}`,
  );
  console.log(
    `Average lifetime ${meanAll.toFixed(1)} turns, ` +
      `${(100 * aliveAll).toFixed(0)}% alive at the end\n`,
  );
  const perGame = (n) => (n / GAMES).toFixed(1);
  const share = (n, of) => (of ? `${((100 * n) / of).toFixed(0)}%` : "-");
  console.log("Hunting and scavenging (total, per game):");
  console.log(
    `  attacks       ${String(counters.attacks).padStart(6)}  ${perGame(counters.attacks).padStart(6)}` +
      `   (${counters.kills} kills - ${share(counters.kills, counters.attacks)} of attacks)`,
  );
  console.log(
    `  deaths        ${String(counters.deaths).padStart(6)}  ${perGame(counters.deaths).padStart(6)}` +
      `   (killed ${share(counters.kills, counters.deaths)}, starved ${share(counters.starved, counters.deaths)})`,
  );
  console.log(
    `  remains eaten ${String(counters.remainsEaten).padStart(6)}  ${perGame(counters.remainsEaten).padStart(6)}` +
      `   (${counters.bodiesEaten} dead bots' bodies, ` +
      `${counters.remainsEaten - counters.bodiesEaten} from the map or dug up)\n`,
  );
  console.log(`Longest-living (at least ${MIN_LIVES} lives):`);
  ranked.slice(0, 10).forEach((r, i) => console.log(line(r, i)));
  console.log("\nShortest-living:");
  ranked
    .slice(-5)
    .forEach((r, i) => console.log(line(r, ranked.length - 5 + i)));
  console.log("\nSingle features:");
  ranked
    .filter((r) => !r.combo.includes("+"))
    .forEach((r, i) => console.log(line(r, i)));
  const problems = Object.entries(result.issues);
  console.log(
    problems.length === 0
      ? "\nChecks: no errors, no broken rules."
      : `\nChecks - PROBLEMS:\n${problems
          .map(([issue, count]) => `  ${count}x ${issue}`)
          .join("\n")}`,
  );
}
