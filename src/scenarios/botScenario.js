import { Scenario } from "../core/scenario.js";
import { FEATURES } from "../class/lizard.js";
import { Terrain, getTerrainRules } from "../helpers/terrain.js";
import { canDigIn, expectedDigFood } from "../helpers/food.js";
import { REMAINS_FOOD } from "../helpers/remains.js";
import {
  clashesWith,
  moverWith,
  NOT_AT_BIRTH,
} from "../helpers/features.js";
import { findRoutes, routeCost } from "../helpers/routes.js";
import { getTilesInView, isInPlayerView } from "../helpers/vision.js";
import { isOverView, stepReveal } from "../helpers/arrival.js";
import { pickNearestRemains, pickScentTiles } from "../helpers/scent.js";
import { canCatch, findPrey, preyFood } from "../helpers/predation.js";
import { BOTS_PER_PHASE, WAVE_FEATURES, BOT_GROW_CHANCE as GROW_CHANCE, BOT_MAX_MOVES as MAX_MOVES, BOT_REMAINS_TILES as REMAINS_TILES, BOT_ANIMATE_RANGE as ANIMATE_RANGE, BOT_MIN_GAIN as MIN_GAIN, MEAL_WEIGHT, DIG_WEIGHT, GOAL_PULL, EXPLORE_WEIGHT, WANDER_PULL, NO_LANDING, PREDATOR_FEAR, HIDE_RANGE, HIDE_WEIGHT, THREAT_MEMORY_TURNS, COVER_WEIGHT, BURROW_COVER, HIDE_PREDATOR_FEAR, COST_WEIGHT, TICK_PENALTY } from "../settings.js";

// What a bot hatching somewhere it couldn't stand may be born with on top
// (see birthFeatures): paddles for the shallows, a fin for the deep sea,
// sharp claws for a mountain - the same as the player's first lizard
// (see TokenScenario.getBirthFeatures).
const BIRTH_ENABLERS = Object.values(FEATURES).filter(
  ({ enablesBirth }) => enablesBirth,
);
// Fewer steps than this left counts as none (step costs can be fractions,
// see Lizard.stepCost).
const STEPS_EPSILON = 1e-9;
// The bots set off one after another, this far apart, not all at once.
const BOT_STAGGER_MS = 120;
// The ones out of sight take no time to play, but a few ms of work each:
// this many at a time, this far apart (about a frame) - fifty in one frame
// made a stutter every turn.
const UNSEEN_BATCH = 4;
const UNSEEN_BATCH_MS = 16;
// Longest a bot waits for its tile to be let go of (still hatching,
// digging...) before it sits the turn out.
const MAX_WAIT_MS = 20000;
// How far apart the bots of a wave hatch - see spawnWave.
const SPAWN_STAGGER_MS = 120;

const randomInt = (min, max) =>
  min + Math.floor(Math.random() * (max - min + 1));

// Bots: lizards the game plays, not the player. None at the start: when the
// first phase ends ("turn:phase") BOTS_PER_PHASE of them hatch on the
// field, and as many more after every phase (see spawnWave), each with
// random features (WAVE_FEATURES, see pickFeatures) on a random free
// tile - next to the player's lizard or in its view too. Like the player's first lizard, one that hatches
// somewhere it couldn't stand - the water, a mountain - is born with one more
// feature to stand there (see birthFeatures). And when a phase ends,
// every bot alive takes one more feature with GROW_CHANCE (see growBots).
// The dead aren't replaced. They never get an avatar, the
// player can't select them or drop tokens on them, and they don't clear
// the fog - the player sees one only while it's on (or crawling through) a
// tile in view of the player's own lizards (updateVisibility).
//
// Their turn comes after the player's: on "Next" (see TurnScenario,
// "turn:bots") every bot gets its steps back and spends them all, move by
// move. Like a player, a bot knows only what it sees: the tiles in its own
// view now (getTilesInView) and the ones it has seen before, which it may
// cross. Hungry, it goes after food (see feedScore):
// - the food on the tiles it sees, eaten on arrival (see FeedingScenario);
// - a scavenger also the remains;
// - a sniffer sniffs as the turn starts and heads for what it smelled (the
//   same tiles the player's sniffers get outlined, see pickScentTiles);
// - a burrower likes desert and steppe best: it ends its turn on one, so
//   it digs for food there (see BurrowScenario);
// - swimming, climbing, flying, legs, sharp sight work by themselves: they
//   change where it can get to and what it sees;
// - a predator kills whatever lizard it can next to it (see hunt - the
//   player's lizards too, by the same rules as the player's predators, see
//   findPrey) and goes after the ones it sees;
// - it keeps away from predators it sees, unless it's one.
// Nothing to go after, it wanders off exploring. Full, it hides (see
// hideScore): as far as it can from every lizard it sees or has seen
// lately (see look), preferably in cover - a burrower down a burrow, a
// shelled one in its shell. Whatever steps it
// has left, it settles down with where it is ("lizard:settle").
//
// Only what the player sees takes time: a bot out of the player's view
// moves at once (no crawl), without sniffing or shell animations, and
// nobody waits for it - so the player's turn comes back as soon as the
// bots in sight are done.
//
// Listens to: "turn:phase" (phase), "turn:bots" (wait), "lizard:born" (lizard, portrait),
// "lizard:move" (route), "lizard:arrived" (figure), "lizard:died"
// (lizard), "vision:update".
// Emits: "lizard:spawn" (figure, features, { bot: true }), "lizard:grow..."
// (figure - the feature's own event, see LizardScenario), "lizard:steps"
// (lizard), "lizard:move" (route, { instant }), "lizard:settle" (figure),
// "lizard:attack" (hunter's figure, prey's figure, { instant }).
export class BotScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // What each bot knows, by lizard - { known, view, scent, threats,
    // heading, passingInView }.
    this.bots = new Map();
    // The bots' turns so far - how old a remembered lizard is (see look).
    this.turn = 0;
    // Originator (see SaveScenario): "b" = turn. What each bot knew isn't
    // kept - they look around afresh.
    this.turn = game.memento?.get("b") ?? 0;
    this.on("memento:save", ({ put }) => put("b", this.turn));
    // The phase that has just ended, until the bots' turn deals with it.
    this.phaseEnded = null;
    // Each moving bot's resolve, called once it has arrived - see move.
    this.arrivals = new Map();
    // Ticker callbacks still waiting (see wait) - dropped on revert.
    this.waits = new Set();
    this.onRevert(() => {
      this.waits.forEach((tick) => game.animator.remove(tick));
      this.waits.clear();
    });

    this.on("lizard:born", (lizard) => this.adopt(lizard));
    this.on("turn:bots", (wait) => wait(this.playTurn()));
    this.on("lizard:move", (route, options) => this.startMove(route, options));
    this.on("lizard:arrived", (figure) => this.arrive(figure));
    this.on("vision:update", () => this.updateVisibility());
    this.on("lizard:died", (lizard) => this.forget(lizard));
    this.on("turn:phase", (phase) => {
      this.phaseEnded = phase;
    });
  }

  // --- Hatching ---

  // The BOTS_PER_PHASE bots hatching after `phase`, anywhere on the field.
  // One at a time, SPAWN_STAGGER_MS apart, not all in one frame: each
  // hatch builds a whole lizard and starts drawing it in - fifteen at once
  // made one long stutter. Not waited for: they play from the next turn.
  async spawnWave(phase) {
    for (let i = 0; i < BOTS_PER_PHASE; i += 1) {
      if (!this.game) return;
      this.spawnBot(phase);
      await this.wait(SPAWN_STAGGER_MS);
    }
  }

  // Hatches one bot of the wave after `phase`, with random features, on a
  // random free tile - the player's lizards' surroundings and view
  // included. It gets one more feature if it needs it to stand there (see
  // birthFeatures); a tile it couldn't stand on whatever it got is passed
  // over. Returns its tile, or null if there's nowhere to put it.
  spawnBot(phase) {
    const { game } = this;
    const features = this.pickFeatures(phase);
    const left = game.figures.filter((figure) => game.isFree(figure));
    while (left.length > 0) {
      const [figure] = left.splice(Math.floor(Math.random() * left.length), 1);
      const granted = this.birthFeatures(figure, features);
      if (!granted) continue;
      // Held until it has hatched - see LizardScenario.
      game.claim(figure);
      this.emit("lizard:spawn", figure, [...features, ...granted], {
        bot: true,
      });
      return figure;
    }
    return null;
  }

  // The features a bot with `features` needs on top to stand on `figure`:
  // none if it could already, otherwise one picked at random of those that
  // would do (and go with its own) - or null if none would.
  birthFeatures(figure, features) {
    const { canEnter } = getTerrainRules(figure.terrain);
    if (canEnter(figure, moverWith(features))) return [];
    const options = BIRTH_ENABLERS.filter(
      (feature) =>
        !features.includes(feature) &&
        !clashesWith(feature, features) &&
        canEnter(figure, moverWith([...features, feature])),
    );
    if (options.length === 0) return null;
    return [options[Math.floor(Math.random() * options.length)]];
  }

  // Every bot alive takes one more feature with GROW_CHANCE, the feature
  // grown on it the way a token's would be (see LizardScenario) - one it
  // can have: not one it has, not one that goes against what it is.
  growBots() {
    [...this.bots.keys()].forEach((lizard) => {
      if (Math.random() >= GROW_CHANCE) return;
      const figure = this.game.figureOf(lizard);
      if (!figure || this.game.isClaimed(figure) || lizard.isMoving) return;
      const options = this.growableFeatures(lizard, figure);
      if (options.length === 0) return;
      const feature = options[Math.floor(Math.random() * options.length)];
      // Held until it has grown - see LizardScenario.
      this.game.claim(figure);
      const name = feature.id[0].toUpperCase() + feature.id.slice(1);
      this.emit(`lizard:grow${name}`, figure);
    });
  }

  // The features `lizard` on `figure` can take up - each one's own rules
  // (Lizard.canTakeUp), as for the tokens' drop targets (see TokenScenario).
  growableFeatures(lizard, figure) {
    return Object.values(FEATURES).filter((feature) =>
      lizard.canTakeUp(feature, figure.terrain),
    );
  }

  // Random features that go together - by the same rules as a player's
  // "+1" (see clashesWith, NOT_AT_BIRTH) - how many depends on the phase
  // that has just ended (see WAVE_FEATURES).
  pickFeatures(phase) {
    const { count: range } = WAVE_FEATURES.find(
      ({ through }) => phase <= through,
    );
    const count = randomInt(...range);
    const features = [];
    let pool = Object.values(FEATURES).filter(
      (feature) => !NOT_AT_BIRTH.includes(feature),
    );
    while (features.length < count && pool.length > 0) {
      const feature = pool[Math.floor(Math.random() * pool.length)];
      features.push(feature);
      pool = pool.filter(
        (other) => !features.includes(other) && !clashesWith(other, features),
      );
    }
    return features;
  }

  // A bot just hatched: it starts out knowing nothing, wandering off
  // whichever way - and out of the player's sight.
  adopt(lizard) {
    if (!lizard.isBot) return;
    this.bots.set(lizard, {
      known: new Set(),
      view: new Set(),
      scent: [],
      // Other lizards it has seen: Map(lizard -> { tile, turn }) - where,
      // and on which of its turns.
      threats: new Map(),
      heading: Math.random() * Math.PI * 2,
      passingInView: false,
    });
    this.updateVisibility();
  }

  // --- The bots' turn ---

  // Every bot plays its turn. The ones the player sees (see isSeen) set off
  // a little after one another; the rest are done in no time, a few a frame.
  async playTurn() {
    this.turn += 1;
    const phase = this.phaseEnded;
    this.phaseEnded = null;
    // Before they play: the ones that grow sit this turn out or are
    // waited for (see playBot).
    if (phase) this.growBots();
    let seen = 0;
    let unseen = 0;
    const plays = [...this.bots.keys()].map((lizard) => {
      const home = this.game.figureOf(lizard);
      const delay =
        home && this.isSeen(home)
          ? seen++ * BOT_STAGGER_MS
          : Math.floor(unseen++ / UNSEEN_BATCH) * UNSEEN_BATCH_MS;
      return this.playBot(lizard, delay);
    });
    // After the list above: the new ones play from the next turn on.
    if (phase) this.spawnWave(phase);
    await Promise.allSettled(plays);
  }

  // Whether the player sees `figure` - only then is a bot there animated.
  isSeen(figure) {
    return isInPlayerView(figure, this.game.state.fogOfWar);
  }

  // Whether `figure` is a seen tile or within ANIMATE_RANGE tiles of one -
  // only there does a bot crawl, elsewhere it's just there.
  isNearSeen(figure) {
    const { figures } = this.game;
    const near = new Set([figure]);
    let ring = [figure];
    for (let step = 0; ; step += 1) {
      if (ring.some((tile) => this.isSeen(tile))) return true;
      if (step >= ANIMATE_RANGE) return false;
      const next = [];
      ring.forEach((tile) =>
        tile.getNeighbors(figures).forEach((neighbor) => {
          if (near.has(neighbor)) return;
          near.add(neighbor);
          next.push(neighbor);
        }),
      );
      ring = next;
    }
  }

  async playBot(lizard, delay) {
    await this.wait(delay);
    if (!this.game) return;
    const { app } = this.game;
    lizard.refillSteps();
    this.emit("lizard:steps", lizard);
    // Still busy on its tile (climbing out of its burrow, digging,
    // hatching): out of the player's sight it just sits this turn out -
    // nobody waits for what they can't see; in sight it's waited for.
    const start = this.game.figureOf(lizard);
    if (!start) return;
    const isBusy = this.game.isClaimed(start) || lizard.isMoving;
    if (isBusy && !this.isSeen(start)) return;
    if (!(await this.waitUntilFree(lizard))) return;
    let home = this.game.figureOf(lizard);
    // Full, down its burrow: it stays there (no steps, see Lizard.stepsLeft).
    if (!home || lizard.stepsLeft <= STEPS_EPSILON) return;
    const memory = this.bots.get(lizard);
    if (!memory) return;
    // Out of sight, nobody waits for it to come out of its shell or sniff.
    if (lizard.inShell) {
      const out = lizard.setInShell(app, false);
      if (this.isSeen(home)) await out;
    }
    this.look(lizard, home);
    if (lizard.canSniff && !lizard.isFull) {
      if (this.isSeen(home)) await lizard.sniff(app);
      if (!this.game || !this.bots.has(lizard)) return;
      this.smell(lizard, home);
    }
    // A little off its old heading every turn.
    memory.heading += (Math.random() - 0.5) * 0.8;

    for (let moves = 0; moves < MAX_MOVES; moves += 1) {
      home = this.game.figureOf(lizard);
      if (!home || lizard.stepsLeft <= STEPS_EPSILON) break;
      if (this.game.isClaimed(home)) break;
      // A kill next to it first: the most food, and no steps (see hunt).
      // Another bot may have killed this one meanwhile.
      const hunted = await this.hunt(lizard, home);
      if (!this.game || !this.bots.has(lizard)) return;
      if (hunted) continue;
      home = this.game.figureOf(lizard);
      if (!home || this.game.isClaimed(home)) break;
      const route = this.planMove(lizard, home);
      if (!route) break;
      const arrived = await this.move(route);
      if (!this.game || !this.bots.has(lizard)) return;
      this.look(lizard, arrived);
    }

    // Steps it won't use: it settles down where it is - a burrower digs
    // there, a shelled one hides (see BurrowScenario, ShellScenario).
    home = this.game.figureOf(lizard);
    const hasSteps = lizard.stepsLeft > STEPS_EPSILON;
    if (home && hasSteps && !this.game.isClaimed(home)) {
      lizard.spendSteps(lizard.stepsLeft);
      this.emit("lizard:steps", lizard);
      this.emit("lizard:settle", home);
    }
    // In sight, the player watches it finish digging, say, before their
    // own turn; out of sight it finishes in the background.
    if (home && this.isSeen(home)) await this.waitUntilFree(lizard);
  }

  // Sends it along `route`; resolves with its new tile once it's there.
  // Crawling only if any of the way is within ANIMATE_RANGE tiles of one
  // the player sees - otherwise it's just there ("instant", see
  // MovementScenario).
  move(route) {
    const { lizard } = route[0];
    const instant = !route.some((tile) => this.isNearSeen(tile));
    return new Promise((resolve) => {
      this.arrivals.set(lizard, resolve);
      this.emit("lizard:move", route, { instant });
    });
  }

  // A hungry predator with a kill left: it kills the lizard next to it that
  // gives it the most food (see findPrey, preyFood) - a meal worth more
  // than any tile's, for no steps. True once it's done and on the prey's
  // tile (see PredationScenario); false if there's nothing to kill. Out of
  // the player's sight there's no chomp - it's just there ("instant").
  async hunt(lizard, home) {
    const memory = this.bots.get(lizard);
    const prey = findPrey(home, this.game.figures, {
      isKnown: (tile) => memory.view.has(tile),
      isClaimed: (tile) => this.game.isClaimed(tile),
    });
    if (prey.length === 0) return false;
    const target = prey.reduce((best, tile) =>
      preyFood(tile.lizard) > preyFood(best.lizard) ? tile : best,
    );
    const instant = !this.isSeen(home) && !this.isSeen(target);
    let attack = Promise.resolve(false);
    this.emit("lizard:attack", home, target, {
      instant,
      wait: (promise) => (attack = promise),
    });
    if (!(await attack)) return false;
    if (!this.game || !this.bots.has(lizard)) return true;
    // In sight it's still crawling onto the prey's tile.
    if (!(await this.waitUntilFree(lizard))) return true;
    // Gone meanwhile (killed by another, say) - nothing to look from.
    const now = this.game.figureOf(lizard);
    if (now) this.look(lizard, now);
    return true;
  }

  // Starved (see StarvationScenario): its remains lie there now. Whoever
  // was waiting on its move is let go.
  forget(lizard) {
    if (!this.bots.has(lizard)) return;
    this.stopFading(lizard, this.bots.get(lizard));
    this.bots.delete(lizard);
    const resolve = this.arrivals.get(lizard);
    this.arrivals.delete(lizard);
    resolve?.(null);
  }

  arrive(figure) {
    const { lizard } = figure;
    const memory = this.bots.get(lizard);
    if (!memory) return;
    memory.passingInView = false;
    this.stopFading(lizard, memory);
    this.updateVisibility();
    const resolve = this.arrivals.get(lizard);
    this.arrivals.delete(lizard);
    resolve?.(figure);
  }

  // --- What a bot knows ---

  // What it sees from `home` now - and from then on knows its way across.
  // Smells it has seen to be gone (no meal there after all, or it's there
  // already) are forgotten. Every other lizard it sees is remembered where
  // it is - and forgotten once it's seen gone from there, or after
  // THREAT_MEMORY_TURNS.
  look(lizard, home) {
    const memory = this.bots.get(lizard);
    // The tile it has got to may not hold it (it has no lizard, or one
    // down its burrow it crossed over) - hence `lizard` itself.
    memory.view = getTilesInView(home, this.game.figures, lizard);
    memory.view.forEach((tile) => memory.known.add(tile));
    const { threats } = memory;
    threats.forEach(({ tile, turn }, other) => {
      const gone = memory.view.has(tile) && tile.lizard !== other;
      if (gone || this.turn - turn > THREAT_MEMORY_TURNS) threats.delete(other);
    });
    memory.view.forEach((tile) => {
      if (tile.lizard && tile.lizard !== lizard) {
        threats.set(tile.lizard, { tile, turn: this.turn });
      }
    });
    memory.scent = memory.scent.filter(
      (tile) =>
        tile !== home &&
        !(memory.view.has(tile) && this.mealOn(lizard, tile) === 0),
    );
  }

  // What its sniff told it (the same as a player's sniffer's outlines, see
  // SniffScenario): where the most food is - and the remains, if it eats
  // them.
  smell(lizard, home) {
    const { figures } = this.game;
    this.bots.get(lizard).scent = [
      ...pickScentTiles(home, figures),
      ...(lizard.isScavenger
        ? pickNearestRemains(home, figures, REMAINS_TILES)
        : []),
    ];
  }

  // How much there is for `lizard` to eat on `tile` - remains count only
  // for a scavenger.
  mealOn(lizard, tile) {
    const remains = lizard.isScavenger && tile.remains ? REMAINS_FOOD : 0;
    return (tile.food ?? 0) + remains;
  }

  // --- Choosing a move ---

  // The best route to take from `home` on the steps it has left - or null
  // if it's best off where it is.
  planMove(lizard, home) {
    const { figures } = this.game;
    const memory = this.bots.get(lizard);
    const routes = findRoutes(home, figures, {
      isKnown: (tile) => memory.known.has(tile),
      isFree: (tile) => this.game.isFree(tile),
      canCross: (tile) => this.game.canCross(tile),
    });
    if (routes.size === 0) return null;
    const step = home.getNeighborDistance();
    const others = [...memory.view].filter(
      (tile) => tile.lizard && tile.lizard !== lizard,
    );
    const goal = lizard.isFull ? null : this.pickGoal(lizard, memory, home);
    const rate = (tile, cost, isHome = false) =>
      lizard.isFull
        ? this.hideScore(lizard, memory, tile, cost, step, others)
        : this.feedScore(lizard, memory, {
            home,
            tile,
            cost,
            isHome,
            goal,
            others,
            step,
          });

    let best = null;
    let bestScore = rate(home, 0, true) + MIN_GAIN;
    routes.forEach((route, tile) => {
      const score = rate(tile, routeCost(route));
      if (score > bestScore) {
        best = route;
        bestScore = score;
      }
    });
    // Wandering, and nowhere to go that way: another way next time.
    if (!best && !goal && !lizard.isFull) {
      memory.heading = Math.random() * Math.PI * 2;
    }
    return best;
  }

  // The nearest food it knows of: a smell, a meal on a tile it sees and
  // could come down on - or, for a predator, a lizard it sees and could
  // kill (see canHunt).
  pickGoal(lizard, memory, home) {
    const prey = this.canHunt(lizard)
      ? [...memory.view].filter((tile) => canCatch(lizard, tile.lizard, tile))
      : [];
    const allMeals = [...memory.view].filter(
      (tile) =>
        tile !== home &&
        !tile.lizard &&
        tile.canEnter(lizard) &&
        tile.canLand(lizard) &&
        this.mealOn(lizard, tile) > 0,
    );
    // Meals without ticks first - one with ticks only if there's no other.
    const clean = allMeals.filter((tile) => !tile.tick);
    const meals = clean.length > 0 ? clean : allMeals;
    const distance = (tile) => Math.hypot(tile.x - home.x, tile.y - home.y);
    return (
      [...memory.scent, ...meals, ...prey].sort(
        (a, b) => distance(a) - distance(b),
      )[0] ?? null
    );
  }

  // Hungry: what moving to `tile` (`cost` steps) is worth - the food it
  // eats there, a burrower's dig, how much closer it gets to `goal` (or,
  // with none, how much it gets to explore), minus the danger and the cost.
  // Staying (`isHome`) eats nothing - it's eaten here already.
  feedScore(lizard, memory, { home, tile, cost, isHome, goal, others, step }) {
    const need = lizard.hunger - lizard.eaten;
    const lands = tile.canLand(lizard);
    let score = -COST_WEIGHT * cost - this.tickRisk(memory, tile, lands);
    if (!lands) score -= NO_LANDING;
    if (!isHome && lands && memory.view.has(tile)) {
      score += MEAL_WEIGHT * Math.min(this.mealOn(lizard, tile), need);
    }
    // Next to a lizard it can kill: that meal, next move (see hunt).
    if (!isHome && this.canHunt(lizard)) {
      const kill = others
        .filter(
          (other) =>
            Math.hypot(other.x - tile.x, other.y - tile.y) <= step * 1.1 &&
            canCatch(lizard, other.lizard, other),
        )
        .reduce((most, other) => Math.max(most, preyFood(other.lizard)), 0);
      score += MEAL_WEIGHT * Math.min(kill, need);
    }
    if (lizard.canBurrow && canDigIn(tile.terrain)) {
      score += DIG_WEIGHT * expectedDigFood(tile.terrain, lizard.isScavenger);
    }
    if (goal) {
      const before = Math.hypot(goal.x - home.x, goal.y - home.y);
      const after = Math.hypot(goal.x - tile.x, goal.y - tile.y);
      score += (GOAL_PULL * (before - after)) / step;
    } else if (!isHome) {
      const unknown = tile
        .getNeighbors(this.game.figures)
        .filter((neighbor) => !memory.known.has(neighbor)).length;
      const along =
        (tile.x - home.x) * Math.cos(memory.heading) +
        (tile.y - home.y) * Math.sin(memory.heading);
      score += EXPLORE_WEIGHT * unknown + (WANDER_PULL * along) / step;
    }
    if (this.nearPredator(lizard, tile, others, step)) score -= PREDATOR_FEAR;
    return score;
  }

  // Whether `tile` is next to a predator it sees (`others` - the tiles with
  // lizards in its view) - never a worry for a predator itself.
  nearPredator(lizard, tile, others, step) {
    if (lizard.isPredator) return false;
    return others.some(
      (other) =>
        other.lizard.isPredator &&
        Math.hypot(other.x - tile.x, other.y - tile.y) <= step * 1.5,
    );
  }

  // The ticks it sees on `tile`, weighed - they jump on whoever comes down
  // there (see TickScenario.attach).
  tickRisk(memory, tile, lands) {
    if (!lands || !tile.tick || !memory.view.has(tile)) return 0;
    return TICK_PENALTY * tile.tick;
  }

  // Full: how well hidden it is on `tile` - away from every lizard it
  // knows of (see look), in cover, down a burrow if it digs - minus the
  // cost of getting there.
  hideScore(lizard, memory, tile, cost, step, others) {
    let danger = 0;
    memory.threats.forEach(({ tile: spot }) => {
      const distance = Math.hypot(spot.x - tile.x, spot.y - tile.y) / step;
      danger += Math.max(0, HIDE_RANGE - distance) / HIDE_RANGE;
    });
    let score =
      -HIDE_WEIGHT * danger -
      COST_WEIGHT * cost -
      this.tickRisk(memory, tile, tile.canLand(lizard));
    if (tile.blocksView(lizard)) score += COVER_WEIGHT;
    if (lizard.canBurrow && canDigIn(tile.terrain)) score += BURROW_COVER;
    // Never next to a predator, however well hidden otherwise.
    if (this.nearPredator(lizard, tile, others, step)) {
      score -= HIDE_PREDATOR_FEAR;
    }
    return score;
  }

  // --- The player's view of them ---

  // Shown while it's crawling through a tile in the player's view - and
  // only over such tiles: it fades in as it crawls out of the fog or off
  // an inactive tile, and out as it crawls into them (see fadeWhileCrawling).
  startMove(route, { instant = false } = {}) {
    const { lizard } = route[route.length - 1];
    const memory = this.bots.get(lizard);
    if (!memory) return;
    // Already there, unseen (an instant move arrives at once - see
    // MovementScenario).
    if (instant) return;
    const { fogOfWar } = this.game.state;
    memory.passingInView = route.some((tile) => isInPlayerView(tile, fogOfWar));
    if (memory.passingInView) this.fadeWhileCrawling(lizard, memory);
    this.updateVisibility();
  }

  // Every frame of its crawl: its alpha eased toward 1 over a tile the
  // player sees, toward 0 elsewhere (see isOverView, stepReveal).
  fadeWhileCrawling(lizard, memory) {
    this.stopFading(lizard, memory);
    const { ticker, figures } = this.game;
    const { animator } = this;
    const node = lizard.figure;
    const over = () => isOverView(figures, node.position.x, node.position.y);
    let shown = over() ? 1 : 0;
    node.alpha = shown;
    const tick = () => {
      if (node.destroyed) return;
      shown = stepReveal(shown, over(), ticker.deltaMS);
      node.alpha = shown;
    };
    animator.add(tick);
    memory.fading = tick;
  }

  stopFading(lizard, memory) {
    if (!memory?.fading) return;
    this.animator.remove(memory.fading);
    memory.fading = null;
    if (!lizard.figure.destroyed) lizard.figure.alpha = 1;
  }

  // A bot shows only on a tile the player sees (an active one) - or while
  // crawling through one.
  updateVisibility() {
    if (this.bots.size === 0) return;
    const { figures, state } = this.game;
    figures.forEach((figure) => {
      const memory = this.bots.get(figure.lizard);
      if (!memory) return;
      figure.lizard.figure.visible =
        memory.passingInView || isInPlayerView(figure, state.fogOfWar);
    });
  }

  // --- Helpers ---

  // A predator that could still kill this turn: hungry, with a kill left.
  canHunt(lizard) {
    return lizard.isPredator && !lizard.isFull && lizard.bitesLeft > 0;
  }

  // Resolves `ms` later, by the game's own ticker.
  wait(ms) {
    if (ms <= 0) return Promise.resolve();
    const { ticker } = this.game;
    const { animator } = this;
    return new Promise((resolve) => {
      let passed = 0;
      const tick = () => {
        passed += ticker.deltaMS;
        if (passed < ms) return;
        animator.remove(tick);
        this.waits.delete(tick);
        resolve();
      };
      this.waits.add(tick);
      animator.add(tick);
    });
  }

  // Resolves true once the bot's tile isn't held by anything (it's done
  // hatching, digging...) - false if that takes over MAX_WAIT_MS, or it's
  // gone.
  async waitUntilFree(lizard) {
    let waited = 0;
    for (;;) {
      if (!this.game) return false;
      const home = this.game.figureOf(lizard);
      if (!home) return false;
      if (!this.game.isClaimed(home) && !lizard.isMoving) return true;
      if (waited >= MAX_WAIT_MS) return false;
      await this.wait(100);
      waited += 100;
    }
  }
}
