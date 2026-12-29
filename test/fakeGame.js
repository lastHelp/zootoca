import { Scenario } from "../src/core/scenario.js";
import { ScenarioGame } from "../src/core/scenarioGame.js";
import { Terrain } from "../src/helpers/terrain.js";

// Stand-ins for testing one scenario at a time, with no screen:
//
//   const figure = makeFigure({ lizard: makeLizard({ canBurrow: true }) });
//   const { scenario, emitted } = setUp(BurrowScenario, { figures: [figure] });
//   await scenario.dig(figure);

// Some scenarios listen to the page's keys.
globalThis.window ??= new EventTarget();

// A ticker that runs its callbacks on its own, a second at a time, so waits
// and tweens are over at once.
const makeTicker = () => {
  const callbacks = new Set();
  const ticker = {
    deltaMS: 1000,
    add(callback) {
      if (callbacks.size === 0) setImmediate(run);
      callbacks.add(callback);
    },
    remove: (callback) => callbacks.delete(callback),
  };
  const run = () => {
    [...callbacks].forEach((callback) => callback(ticker));
    if (callbacks.size > 0) setImmediate(run);
  };
  return ticker;
};

// An object that answers any method call by just noting it down: a marker,
// an outline, a screen. calls = [[method, ...args], ...].
export const makeSpy = (known = {}) => {
  const calls = [];
  return new Proxy(
    { calls, ...known },
    {
      get: (target, key) =>
        key in target || typeof key === "symbol"
          ? target[key]
          : (...args) => {
              calls.push([key, ...args]);
            },
    },
  );
};

// A tile: `neighbors` are the tiles next to it.
export const makeFigure = ({ neighbors = [], ...rest } = {}) => ({
  terrain: Terrain.STEPPE,
  food: 0,
  remains: null,
  lizard: null,
  tick: 0,
  x: 0,
  y: 0,
  figure: { position: { x: 0, y: 0 } },
  getNeighbors: () => neighbors,
  canEnter: () => true,
  canLand: () => true,
  ...rest,
});

// A lizard with a hunger of 3 and no features: whatever a scenario asks of
// it is a plain field, to be set as the test needs. Its animations are over
// at once, and noted down in `did`.
export const makeLizard = (fields = {}) => {
  const did = [];
  const animation = (name, change) =>
    function (...args) {
      did.push(name);
      change?.call(this, ...args);
      return Promise.resolve();
    };
  return {
    did,
    features: [],
    ticks: [],
    hunger: 3,
    eaten: 0,
    fat: 0,
    stepsLeft: 0,
    maxSteps: 2,
    phaseTurn: 0,
    phaseCount: 0,
    tickShakeChance: 0,
    tickKillChance: 0,
    figure: { visible: true, position: { x: 0, y: 0 } },
    get isFull() {
      return this.eaten >= this.hunger;
    },
    get wantsFood() {
      return !this.isFull;
    },
    eat(amount) {
      const taken = Math.min(amount, this.hunger - this.eaten);
      this.eaten += taken;
      return taken;
    },
    burnFat: () => 0,
    stepCost: () => 1,
    spendSteps(steps) {
      this.stepsLeft -= steps;
    },
    refillSteps() {
      this.stepsLeft = this.maxSteps;
    },
    addTick(spot) {
      this.ticks.push(spot);
    },
    removeTick(index) {
      this.ticks.splice(index, 1);
    },
    digForFood: animation("digForFood"),
    fillPit: animation("fillPit"),
    digBurrow: animation("digBurrow", function () {
      this.inBurrow = true;
    }),
    leaveBurrow: animation("leaveBurrow", function () {
      this.inBurrow = false;
    }),
    setInShell: animation("setInShell", function (app, inShell) {
      this.inShell = inShell;
    }),
    shedSkin: animation("shedSkin", function () {
      this.ticks = [];
    }),
    crawlAlong: animation("crawlAlong"),
    jumpAlong: animation("jumpAlong"),
    camouflageTo: animation("camouflageTo"),
    tickTail: animation("tickTail"),
    ...fields,
  };
};

// The game itself, with `world` on top - only what the scenario uses.
export const makeGame = ({ state = {}, ...world } = {}) =>
  new ScenarioGame({
    app: { ticker: makeTicker() },
    state: {
      field: { claimedFigures: new Set(), crawledFigures: new Set() },
      ...state,
    },
    ...world,
  });

// `ScenarioClass` applied to a game made of `world`. `emitted` lists what
// went over the bus since, as [event, ...args]; an error in a handler fails
// the test instead of being just logged (see EventBus.emit).
export const setUp = (ScenarioClass, world) => {
  const game = makeGame(world);
  const scenario = new ScenarioClass();
  if (!(scenario instanceof Scenario)) throw new Error("Not a scenario");
  scenario.apply(game);
  const emitted = [];
  game.events.emit = (event, ...args) => {
    emitted.push([event, ...args]);
    [...(game.events.handlers.get(event) ?? [])].forEach((handler) =>
      handler(...args),
    );
  };
  const names = () => emitted.map(([event]) => event);
  return { game, scenario, emitted, names };
};
