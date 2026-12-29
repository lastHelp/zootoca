import assert from "node:assert/strict";
import { test } from "node:test";
import { BurrowScenario } from "../src/scenarios/burrowScenario.js";
import { CamouflageScenario } from "../src/scenarios/camouflageScenario.js";
import { RemainsMarkers } from "../src/class/remainsMarkers.js";
import { Figure } from "../src/class/figure.js";
import { BotScenario } from "../src/scenarios/botScenario.js";
import { SniffScenario } from "../src/scenarios/sniffScenario.js";
import { FeedingScenario } from "../src/scenarios/feedingScenario.js";
import { FoodPopupScenario } from "../src/scenarios/foodPopupScenario.js";
import { HungerAlertScenario } from "../src/scenarios/hungerAlertScenario.js";
import { LightingScenario } from "../src/scenarios/lightingScenario.js";
import { LizardScenario } from "../src/scenarios/lizardScenario.js";
import { FEATURES } from "../src/settings.js";
import { MovementScenario } from "../src/scenarios/movementScenario.js";
import { PredationScenario } from "../src/scenarios/predationScenario.js";
import { ReductionScenario } from "../src/scenarios/reductionScenario.js";
import { Lizard } from "../src/class/lizard.js";
import { SelectionScenario } from "../src/scenarios/selectionScenario.js";
import { ShedScenario } from "../src/scenarios/shedScenario.js";
import { ShellScenario } from "../src/scenarios/shellScenario.js";
import { StarvationScenario } from "../src/scenarios/starvationScenario.js";
import { TailScenario } from "../src/scenarios/tailScenario.js";
import { TickScenario } from "../src/scenarios/tickScenario.js";
import { TurnScenario } from "../src/scenarios/turnScenario.js";
import { REMAINS_FOOD } from "../src/helpers/remains.js";
import { Terrain, getTerrainRules } from "../src/helpers/terrain.js";
import { TICK_FROM_PHASE } from "../src/helpers/ticks.js";
import { TURNS_PER_PHASE } from "../src/helpers/turns.js";
import { TokenScenario } from "../src/scenarios/tokenScenario.js";
import {
  makeFigure,
  makeGame,
  makeLizard,
  makeSpy,
  setUp,
} from "./fakeGame.js";

const nextLoop = () => new Promise((resolve) => setImmediate(resolve));

test("game: figureOf, claims and crawls", () => {
  const lizard = makeLizard();
  const [home, free] = [makeFigure({ lizard }), makeFigure()];
  const { game } = setUp(TailScenario, { figures: [home, free] });
  assert.equal(game.figureOf(lizard), home);
  assert.equal(game.isFree(home), false);
  assert.equal(game.isFree(free), true);
  game.claim(free);
  assert.equal(game.isFree(free), false);
  game.release(free);
  game.startCrawl([free]);
  assert.equal(game.isFree(free), false);
  game.endCrawl([free]);
  assert.equal(game.isFree(free), true);
});

test("game: a tile claimed twice is held till both let go", () => {
  const figure = makeFigure();
  const { game } = setUp(TailScenario, { figures: [figure] });
  game.claim(figure);
  game.claim(figure);
  game.release(figure);
  assert.equal(game.isClaimed(figure), true);
  game.release(figure);
  assert.equal(game.isClaimed(figure), false);
  // Let go of without a claim: nothing owed to the next one.
  game.release(figure);
  game.claim(figure);
  assert.equal(game.isClaimed(figure), true);
});

test("burrow: still held while it digs, whoever else lets go", async () => {
  let finish;
  const lizard = makeLizard({
    canBurrow: true,
    eaten: 3,
    digBurrow: () => new Promise((resolve) => (finish = resolve)),
  });
  const figure = makeFigure({ lizard });
  const { game, scenario } = setUp(BurrowScenario, { figures: [figure] });
  game.claim(figure);
  const digging = scenario.dig(figure);
  game.release(figure);
  assert.equal(game.isClaimed(figure), true);
  finish();
  await digging;
  assert.equal(game.isClaimed(figure), false);
});

test("burrow: an animation that fails doesn't hold the tile", async () => {
  const lizard = makeLizard({
    canBurrow: true,
    eaten: 3,
    digBurrow: () => Promise.reject(new Error("destroyed")),
  });
  const figure = makeFigure({ lizard });
  const { game, scenario } = setUp(BurrowScenario, { figures: [figure] });
  await assert.rejects(scenario.dig(figure), /destroyed/);
  assert.equal(game.isClaimed(figure), false);
});

test("burrow: a full burrower out of steps goes down", async () => {
  const lizard = makeLizard({ canBurrow: true, eaten: 3 });
  const figure = makeFigure({ lizard });
  const { game, scenario } = setUp(BurrowScenario, { figures: [figure] });
  const digging = scenario.dig(figure);
  assert.equal(game.isClaimed(figure), true);
  await digging;
  assert.deepEqual(lizard.did, ["digBurrow"]);
  assert.equal(game.isClaimed(figure), false);
});

test("burrow: no digging with steps left or in the sea", async () => {
  const lizard = makeLizard({ canBurrow: true, stepsLeft: 1 });
  const figure = makeFigure({ lizard });
  const { scenario } = setUp(BurrowScenario, { figures: [figure] });
  await scenario.dig(figure);
  lizard.stepsLeft = 0;
  figure.terrain = Terrain.SEA;
  await scenario.dig(figure);
  assert.deepEqual(lizard.did, []);
});

test("burrow: only the hungry come up", async () => {
  const hungry = makeLizard({ inBurrow: true });
  const full = makeLizard({ inBurrow: true, eaten: 3 });
  const figures = [hungry, full].map((lizard) => makeFigure({ lizard }));
  const { scenario } = setUp(BurrowScenario, { figures });
  scenario.surface();
  await nextLoop();
  assert.equal(hungry.inBurrow, false);
  assert.equal(full.inBurrow, true);
});

test("burrow: one that starves as the turn starts stays down", async () => {
  const lizard = makeLizard({ inBurrow: true });
  const figure = makeFigure({ lizard });
  const { game, scenario } = setUp(BurrowScenario, { figures: [figure] });
  scenario.surface();
  // StarvationScenario, on the same "turn:started".
  figure.lizard = null;
  await nextLoop();
  assert.deepEqual(lizard.did, []);
  assert.equal(game.isClaimed(figure), false);
});

test("burrow: told twice that it's hungry, it comes up once", async () => {
  const lizard = makeLizard({ inBurrow: true });
  const { scenario } = setUp(BurrowScenario, {
    figures: [makeFigure({ lizard })],
  });
  scenario.leaveIfHungry(lizard);
  scenario.leaveIfHungry(lizard);
  await nextLoop();
  assert.deepEqual(lizard.did, ["leaveBurrow"]);
});

test("predation: a chomp that fails spoils neither tiles nor later ones", async () => {
  const makePair = () => [
    makeFigure({ lizard: makeLizard({ isPredator: true, bitesLeft: 1 }) }),
    makeFigure({ lizard: makeLizard() }),
  ];
  const [first, second] = [makePair(), makePair()];
  const { game, scenario } = setUp(PredationScenario, {
    figures: [...first, ...second],
    remainsMarkers: makeSpy(),
  });
  scenario.chomp = () => Promise.reject(new Error("no picture"));
  await assert.rejects(scenario.attack(...first), /no picture/);
  assert.equal(game.state.field.claimedFigures.size, 0);
  scenario.chomp = () => Promise.resolve();
  assert.equal(await scenario.attack(...second), true);
});

test("burrow: reverted mid-dig, it stays quiet", async () => {
  const lizard = makeLizard({ canBurrow: true, eaten: 3 });
  const figure = makeFigure({ lizard });
  const { scenario, names } = setUp(BurrowScenario, { figures: [figure] });
  const digging = scenario.dig(figure);
  scenario.revert();
  await digging;
  assert.equal(names().includes("lizard:steps"), false);
});

test("feeding: eats what it needs, the tile keeps the rest", () => {
  const lizard = makeLizard();
  const figure = makeFigure({ lizard, food: 5 });
  const { scenario, emitted } = setUp(FeedingScenario, {
    figures: [figure],
    foodMarkers: makeSpy(),
  });
  scenario.eatFood(figure);
  assert.equal(lizard.eaten, 3);
  assert.equal(figure.food, 2);
  assert.deepEqual(emitted[0], ["lizard:ate", figure, 3]);
});

test("feeding: a scavenger predator eats its own fresh kill", () => {
  const lizard = makeLizard({ isScavenger: true, hunger: 10 });
  const figure = makeFigure({ lizard, remains: { killedBy: lizard } });
  const { scenario } = setUp(FeedingScenario, {
    figures: [figure],
    foodMarkers: makeSpy(),
    remainsMarkers: {
      eat: (tile) => {
        tile.remains = null;
      },
    },
  });
  scenario.eatFood(figure);
  assert.equal(lizard.eaten, REMAINS_FOOD);
  assert.equal(figure.remains, null);
});

const makeRemainsMarkers = () => ({
  eat: (tile) => {
    tile.remains = null;
  },
});

test("feeding: a scavenger eats the remains once its tile is let go of", () => {
  const lizard = makeLizard({ isScavenger: true, hunger: 10 });
  const figure = makeFigure({ lizard, remains: {} });
  const { game } = setUp(FeedingScenario, {
    figures: [figure],
    remainsMarkers: makeRemainsMarkers(),
  });
  game.claim(figure);
  game.emit("lizard:hunger", lizard);
  assert.equal(lizard.eaten, 0);
  game.release(figure);
  game.emit("lizard:ready", figure);
  assert.equal(lizard.eaten, REMAINS_FOOD);
});

test("remains: a dropped marker frees its picture", () => {
  const freed = [];
  const texture = { destroy: (all) => freed.push(all) };
  const markers = Object.create(RemainsMarkers.prototype);
  const figure = makeFigure();
  const holder = {
    children: [{ children: [{ texture }, { texture }] }],
    destroy() {},
  };
  markers.markers = new Map([[figure, { holder }]]);
  markers.drop(figure);
  assert.deepEqual(freed, [true]);
  assert.equal(markers.markers.size, 0);
});

test("starvation: the hungry die, the full and the busy go on", () => {
  const phaseTurn = TURNS_PER_PHASE - 1;
  const [hungry, full, busy] = [
    makeLizard({ phaseTurn }),
    makeLizard({ phaseTurn, eaten: 3 }),
    makeLizard({ phaseTurn, isMoving: true }),
  ];
  const figures = [hungry, full, busy].map((lizard) => makeFigure({ lizard }));
  const { scenario, emitted } = setUp(StarvationScenario, {
    figures,
    remainsMarkers: makeSpy(),
  });
  scenario.nextTurn();
  assert.deepEqual(
    figures.map(({ lizard }) => lizard),
    [null, full, busy],
  );
  assert.deepEqual(figures[0].remains, { featureIds: [] });
  assert.deepEqual(
    emitted.filter(([event]) => event === "lizard:makeHungry"),
    [
      ["lizard:makeHungry", full],
      ["lizard:makeHungry", busy],
    ],
  );
});

test("ticks: all of them jump onto the lizard that stops there", async () => {
  const lizard = makeLizard();
  const figure = makeFigure({ lizard });
  const { game, scenario } = setUp(TickScenario, {
    figures: [figure],
    tickMarkers: makeSpy(),
  });
  figure.tick = 2;
  const attaching = scenario.attach(figure);
  assert.equal(game.isClaimed(figure), true);
  await attaching;
  assert.equal(lizard.ticks.length, 2);
  assert.equal(figure.tick, 0);
  assert.equal(game.isClaimed(figure), false);
});

test("ticks: shaken off, they hop onto the next tile", async () => {
  const lizard = makeLizard({ tickShakeChance: 1 });
  const next = makeFigure();
  const figure = makeFigure({ lizard, neighbors: [next] });
  const { scenario } = setUp(TickScenario, {
    figures: [figure, next],
    tickMarkers: makeSpy(),
  });
  figure.tick = 1;
  await scenario.attach(figure);
  assert.equal(lizard.ticks.length, 0);
  assert.equal(next.tick, 1);
});

test("ticks: as a phase ends they die, hop and spawn", () => {
  const lizard = makeLizard({ tickKillChance: 1, ticks: ["spot"] });
  const home = makeFigure({ lizard });
  const [claimed, next] = [makeFigure(), makeFigure()];
  const from = makeFigure({ neighbors: [home, claimed, next] });
  const { game, scenario } = setUp(TickScenario, {
    figures: [home, claimed, next, from],
    tickMarkers: makeSpy(),
  });
  scenario.random = () => 0;
  game.claim(claimed);
  from.tick = 1;
  scenario.poisonTicks();
  assert.equal(lizard.ticks.length, 0);
  scenario.spread();
  assert.deepEqual([claimed.tick, next.tick, from.tick], [0, 1, 0]);
  scenario.endPhase(TICK_FROM_PHASE);
  assert.equal(home.tick, 0);
  assert.equal(claimed.tick, 0);
  assert.ok(next.tick + from.tick > 0);
});

test("shedding: due after its phases, leaves its ticks behind", async () => {
  const lizard = makeLizard({ canShed: true, shedIn: 1, ticks: ["spot"] });
  const [from, to] = [makeFigure({ lizard }), makeFigure()];
  const { game, scenario } = setUp(ShedScenario, {
    figures: [from, to],
    tickMarkers: makeSpy(),
  });
  assert.equal(scenario.isDue(lizard), false);
  scenario.countDown(lizard);
  assert.equal(scenario.isDue(lizard), true);
  await scenario.shed([from, to]);
  assert.equal(from.tick, 1);
  assert.equal(from.tickDormant, true);
  assert.equal(game.isClaimed(to), false);
  scenario.wake(lizard);
  assert.equal(from.tickDormant, false);
});

test("movement: the lizard changes tiles and pays for it", async () => {
  const lizard = makeLizard({ stepsLeft: 2 });
  const [from, to] = [makeFigure({ lizard }), makeFigure()];
  const { game, scenario, emitted } = setUp(MovementScenario, {
    figures: [from, to],
  });
  await scenario.moveLizard([from, to], { instant: true });
  assert.equal(from.lizard, null);
  assert.equal(to.lizard, lizard);
  assert.equal(lizard.stepsLeft, 1);
  assert.equal(game.isCrawled(to), false);
  assert.ok(
    emitted.some(([event, tile]) => event === "lizard:arrived" && tile === to),
  );
});

test("shell: hides once done, comes out with all its steps", () => {
  const lizard = makeLizard({ hasShell: true });
  const figure = makeFigure({ lizard });
  const { scenario } = setUp(ShellScenario);
  scenario.hideIfDone(figure);
  assert.equal(lizard.inShell, true);
  scenario.comeOut(lizard);
  assert.equal(lizard.inShell, true);
  lizard.refillSteps();
  scenario.comeOut(lizard);
  assert.equal(lizard.inShell, false);
});

test("camouflage and tails: only what the lizard asks for", () => {
  const plain = makeLizard();
  const hidden = makeLizard({ canCamouflage: true });
  const figures = [plain, hidden].map((lizard) => makeFigure({ lizard }));
  const { scenario: camouflage } = setUp(CamouflageScenario);
  figures.forEach((figure) => camouflage.blendIn(figure));
  const { scenario: tails } = setUp(TailScenario, { figures });
  tails.regrowTails();
  assert.deepEqual(plain.did, ["tickTail"]);
  assert.deepEqual(hidden.did, ["camouflageTo", "tickTail"]);
});

test("food popup: the food first, then what went into fat", () => {
  const figure = makeFigure({ lizard: makeLizard({ fatGained: 1 }) });
  const foodPopups = makeSpy();
  const { scenario } = setUp(FoodPopupScenario, { foodPopups });
  scenario.showMeal(figure, 3);
  assert.deepEqual(
    foodPopups.calls.map(([, tile, amount]) => [tile, amount]),
    [
      [figure, 2],
      [figure, 1],
    ],
  );
  assert.equal(figure.lizard.fatGained, 0);
});

test("hunger alert: once per focus", () => {
  const lizard = makeLizard({ phaseTurn: TURNS_PER_PHASE - 1 });
  const hungerAlerts = makeSpy();
  const { scenario } = setUp(HungerAlertScenario, { hungerAlerts });
  scenario.focus(lizard);
  scenario.focus(lizard);
  assert.deepEqual(hungerAlerts.calls, [["show", lizard, true]]);
});

test("lighting: a turn moves the day on, toggle is remembered", () => {
  const lighting = makeSpy({ enabled: true });
  const { game, scenario } = setUp(LightingScenario, { lighting });
  scenario.nextTurn();
  scenario.toggle();
  assert.equal(game.state.lighting, false);
  assert.deepEqual(lighting.calls.slice(1), [
    ["setTimeOfDay", 1],
    ["setEnabled", false],
  ]);
});

test("selection: tap selects, tap again deselects, a bot never", () => {
  const lizard = makeLizard();
  const own = makeFigure({ lizard });
  const bot = makeFigure({ lizard: makeLizard({ isBot: true }) });
  const { scenario, emitted } = setUp(SelectionScenario, {
    figures: [own, bot],
    figureContainer: makeSpy(),
    reachableOutline: makeSpy(),
    preyOutline: makeSpy(),
  });
  scenario.tap(own);
  assert.equal(scenario.selectedFigure, own);
  assert.deepEqual(emitted.at(-1), ["selection:changed", lizard]);
  scenario.tap(own);
  assert.equal(scenario.selectedFigure, null);
  scenario.tap(bot);
  scenario.tap(undefined);
  assert.equal(scenario.selectedFigure, null);
});

test("selection: the next lizard waits until the spent one is done digging", async () => {
  const spent = makeLizard({ stepsLeft: 0 });
  const next = makeLizard({ stepsLeft: 2 });
  const spentFigure = makeFigure({ lizard: spent });
  const nextFigure = makeFigure({ lizard: next });
  const { game, scenario } = setUp(SelectionScenario, {
    figures: [spentFigure, nextFigure],
    figureContainer: makeSpy(),
    reachableOutline: makeSpy(),
    preyOutline: makeSpy(),
    sceneCamera: makeSpy(),
    lizardAvatars: { getLizards: () => [spent, next] },
  });
  game.claim(spentFigure);
  scenario.arrive(spentFigure);
  for (let i = 0; i < 5; i += 1) await nextLoop();
  assert.equal(scenario.selectedFigure, null);
  game.release(spentFigure);
  for (let i = 0; i < 2; i += 1) await nextLoop();
  assert.equal(scenario.selectedFigure, nextFigure);
});

test("turn: waits for the bots, then refills the player's steps", async () => {
  const lizard = makeLizard();
  const { game, scenario, names } = setUp(TurnScenario, {
    figures: [makeFigure({ lizard })],
    nextButton: makeSpy({ view: makeSpy() }),
    phaseCounter: makeSpy(),
    lizardAvatars: { getFirstLizard: () => lizard },
  });
  let finishBots;
  game.on("turn:bots", (wait) =>
    wait(new Promise((resolve) => (finishBots = resolve))),
  );
  const turn = scenario.nextTurn();
  await nextLoop();
  assert.equal(lizard.stepsLeft, 0);
  finishBots();
  await turn;
  assert.equal(lizard.stepsLeft, lizard.maxSteps);
  assert.equal(names().at(-1), "lizard:focus");
});

test("figure: neighbors are kept until a tile moves", () => {
  class Tile extends Figure {
    getNeighborDistance() {
      return 10;
    }
    draw() {
      return this;
    }
  }
  const GraphicsStub = class {
    position = { set() {} };
  };
  const tiles = [0, 10, 30].map((x) => {
    return Object.assign(new Tile(GraphicsStub, 5), { x });
  });
  const [first, second, far] = tiles;
  let searches = 0;
  first.findNeighbors = function (figures) {
    searches += 1;
    return Figure.prototype.findNeighbors.call(this, figures);
  };
  assert.deepEqual(first.getNeighbors(tiles), [second]);
  assert.equal(first.getNeighbors(tiles), first.getNeighbors(tiles));
  assert.equal(searches, 1);
  // Round the endless field: it comes in on the other side.
  far.x = -10;
  assert.deepEqual(first.getNeighbors(tiles), [second, far]);
  second.x = 40;
  assert.deepEqual(first.getNeighbors(tiles), [far]);
});

test("bots: the unseen play a few a frame, each once", async () => {
  const lizards = Array.from({ length: 10 }, () => makeLizard({ isBot: true }));
  const figures = lizards.map((lizard) => makeFigure({ lizard }));
  const { scenario } = setUp(BotScenario, {
    figures,
    state: { fogOfWar: true },
  });
  lizards.forEach((lizard) => scenario.bots.set(lizard, {}));
  const delays = [];
  scenario.playBot = async (lizard, delay) => delays.push(delay);
  await scenario.playTurn();
  assert.deepEqual(delays, [0, 0, 0, 0, 16, 16, 16, 16, 32, 32]);
});

test("sniff: left mid-sniff, nothing is marked", async () => {
  let finish;
  const lizard = makeLizard({
    canSniff: true,
    stepsLeft: 2,
    sniff: () => new Promise((resolve) => (finish = resolve)),
  });
  const { scenario } = setUp(SniffScenario, {
    figures: [makeFigure({ lizard })],
  });
  const sniffing = scenario.sniffOnFocus(lizard);
  scenario.revert();
  finish();
  await sniffing;
});

test("sharp sight: sees farther at once, not after the blink", async () => {
  // The blink never ends here - the view must not wait for it.
  let blinkDone;
  const lizard = makeLizard({
    addSharpSight() {
      this.features.push(FEATURES.sharpSight);
      return new Promise((resolve) => (blinkDone = resolve));
    },
  });
  const figure = makeFigure({ lizard });
  const { game, scenario, names } = setUp(LizardScenario, {
    figures: [figure],
  });
  game.claim(figure);
  const growing = scenario.growSharpSight(figure);
  assert.ok(lizard.features.includes(FEATURES.sharpSight));
  assert.ok(names().includes("vision:update"));
  assert.ok(game.isClaimed(figure), "held while it blinks");
  blinkDone();
  await growing;
  assert.equal(game.isClaimed(figure), false);
});

// The lizard asked for whether it may lose a feature - Lizard.canLose on a
// stand-in with just what it reads.
const canLose = (lizard, feature, tile) =>
  Lizard.prototype.canLose.call(
    { hasFeature: (f) => lizard.features.includes(f), ...lizard },
    feature,
    tile,
  );

test("reduction: nothing taken off - the token goes back", () => {
  const lizard = makeLizard({ features: [FEATURES.legs] });
  const figure = makeFigure({ lizard });
  const slot = makeSpy();
  const { game, scenario, emitted, names } = setUp(ReductionScenario, {
    figures: [figure],
  });
  game.claim(figure);
  scenario.start(figure, slot, "face");
  const [, shown, removal] = emitted.find(([e]) => e === "lizard:inspect");
  assert.equal(shown, lizard);
  let busy = false;
  game.emit("memento:save", { put: () => {}, busy: () => (busy = true) });
  assert.equal(busy, true);
  removal.onClose(false);
  assert.deepEqual(slot.calls, [["refill", "face"]]);
  assert.equal(game.isClaimed(figure), false);
  assert.ok(names().includes("lizard:ready"));
  assert.ok(!names().includes("lizard:loseFeature"));
});

test("reduction: a feature in the slot is lost once the screen closes", () => {
  const lizard = makeLizard({ features: [FEATURES.legs, FEATURES.tail] });
  const figure = makeFigure({ lizard, canLand: () => true });
  lizard.canLose = (feature, tile) => canLose(lizard, feature, tile);
  const slot = makeSpy();
  const { scenario, emitted, names } = setUp(ReductionScenario, {
    figures: [figure],
  });
  scenario.start(figure, slot, "face");
  const [, , removal] = emitted.find(([e]) => e === "lizard:inspect");
  assert.equal(removal.canRemove("tail"), true);
  removal.onRemove("tail");
  assert.ok(!names().includes("lizard:loseFeature"));
  removal.onClose(true);
  const lost = emitted.find(([e]) => e === "lizard:loseFeature");
  assert.deepEqual(lost.slice(1), [figure, FEATURES.tail]);
  assert.deepEqual(slot.calls, []);
});

test("reduction: what it stands by or is using can't go", () => {
  // Tiles with the real terrain rules (see helpers/terrain.js).
  const tile = (terrain, terrainTone = 0) => ({
    terrain,
    terrainTone,
    canEnter(mover) {
      return getTerrainRules(terrain).canEnter(this, mover);
    },
    canLand(mover) {
      return getTerrainRules(terrain).canLand(this, mover);
    },
  });
  const [sea, land, mountain] = [
    tile(Terrain.SEA),
    tile(Terrain.STEPPE),
    tile(Terrain.MOUNTAIN),
  ];
  const swimmer = { features: [FEATURES.swimming, FEATURES.shell] };
  assert.equal(canLose(swimmer, FEATURES.swimming, sea), false);
  assert.equal(canLose(swimmer, FEATURES.swimming, land), true);
  assert.equal(canLose(swimmer, FEATURES.shell, sea), true);
  assert.equal(
    canLose({ ...swimmer, inShell: true }, FEATURES.shell, land),
    false,
  );
  assert.equal(canLose(swimmer, FEATURES.legs, land), false);
  const climber = { features: [FEATURES.climbing, FEATURES.legs] };
  assert.equal(canLose(climber, FEATURES.climbing, mountain), false);
  assert.equal(canLose(climber, FEATURES.legs, mountain), true);
  // Up in the air over the sea: anything but its wings.
  const hovering = {
    features: [FEATURES.fly, FEATURES.tail],
    isAirborne: true,
  };
  assert.equal(canLose(hovering, FEATURES.tail, sea), true);
  assert.equal(canLose(hovering, FEATURES.fly, sea), false);
  // Floating on the water: not its swimming.
  const floating = { features: [FEATURES.fly, FEATURES.swimming] };
  assert.equal(canLose(floating, FEATURES.swimming, sea), false);
  assert.equal(canLose(floating, FEATURES.fly, sea), true);
});

test("spawn: a +1 dropped on a bot's tile hatches next to it", () => {
  const free = makeFigure({ isExplored: true });
  const botTile = makeFigure({
    isExplored: true,
    lizard: makeLizard({ isBot: true }),
    neighbors: [free],
  });
  const game = makeGame({ figures: [botTile, free] });
  const emitted = [];
  game.emit = (...args) => emitted.push(args);
  const scenario = new TokenScenario();
  scenario.game = game;
  scenario.firstLizardDropped = true;
  const slot = { attachments: [] };
  assert.equal(scenario.canSpawnOn(botTile, slot), true);
  game.claim(botTile);
  scenario.dropSpawn(botTile, slot);
  assert.equal(game.isClaimed(botTile), false);
  assert.equal(game.isClaimed(free), true);
  const spawn = emitted.find(([event]) => event === "lizard:spawn");
  assert.equal(spawn[1], free);
});

test("spawn: never on the player's own lizard", () => {
  const own = makeFigure({ isExplored: true, lizard: makeLizard() });
  const scenario = new TokenScenario();
  scenario.game = makeGame({ figures: [own] });
  scenario.firstLizardDropped = true;
  assert.equal(scenario.canSpawnOn(own, { attachments: [] }), false);
});
