import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PARTS,
  TUTORIAL_STEPS,
  TUTORIAL_TOKENS,
} from "../src/helpers/tutorialSteps.js";
import { TutorialMapScenario } from "../src/scenarios/tutorialMapScenario.js";
import { TutorialSaveScenario } from "../src/scenarios/tutorialSaveScenario.js";
import { TutorialScenario } from "../src/scenarios/tutorialScenario.js";
import { TutorialStarvationScenario } from "../src/scenarios/tutorialStarvationScenario.js";
import { TutorialTokenScenario } from "../src/scenarios/tutorialTokenScenario.js";
import { FEATURES } from "../src/settings.js";
import {
  makeFigure,
  makeGame,
  makeLizard,
  makeSpy,
  setUp,
} from "./fakeGame.js";

globalThis.document ??= new EventTarget();

const stepOf = (id) => TUTORIAL_STEPS.find((step) => step.id === id);

const makeButton = () => ({ options: {}, setLabel() {} });

const makeView = () => {
  const handlers = {};
  return {
    handlers,
    on: (event, handler) => (handlers[event] = handler),
    off() {},
  };
};

// The tutorial on a board of three tiles in a row, a lizard on the first one
// (none with `lizards: []`), brought back at the step `saved`.
const setUpTutorial = ({ saved = null, lizards = [makeLizard()] } = {}) => {
  const figures = [0, 1, 2].map((index) =>
    makeFigure({ lizard: lizards[index] ?? null }),
  );
  const slots = TUTORIAL_TOKENS.map((id) => ({
    id,
    isEmpty: false,
    plusOne: false,
    view: {},
    attachments: [],
  }));
  const world = {
    figures,
    terrainTiles: [[1], [0, 2], [1]].map((neighbors) => ({ neighbors })),
    view: makeView(),
    memento: { get: (key) => (key === "o" ? saved : undefined) },
    lizardAvatars: { getLizards: () => lizards, items: new Map() },
    tutorialTokens: {
      slots,
      slotOf: (id) => slots.find((slot) => slot.id === id),
      isPlusOne: (slot) => slot.plusOne,
    },
    tutorialHint: makeSpy({ onRead: null }),
    tutorialFinish: makeSpy({
      newGameButton: makeButton(),
      menuButton: makeButton(),
    }),
    tutorialExit: { options: {}, view: {} },
    foodMarkers: makeSpy(),
    tickMarkers: makeSpy(),
    figureContainer: {},
    sceneCamera: { findFigureAt: () => figures[1] },
    nextButton: { view: {}, isShown: false },
    propertyScreen: { isOpen: false, focused: null },
    featureInfoWindow: { isOpen: false },
  };
  const set = setUp(TutorialScenario, world);
  set.scenario.start();
  return { ...set, world, slots, figures, lizards };
};

test("tutorial: the script holds together", () => {
  const ids = TUTORIAL_STEPS.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  TUTORIAL_STEPS.forEach(({ back, resumeAt }) => {
    if (back) assert.ok(ids.includes(back.to));
    if (resumeAt) assert.ok(ids.includes(resumeAt));
  });
  const parts = TUTORIAL_STEPS.map(({ part }) => part);
  assert.deepEqual(parts, [...parts].sort());
  assert.equal(new Set(parts).size, PARTS);
  TUTORIAL_TOKENS.forEach((id) => assert.ok(FEATURES[id]));
});

test("tutorial: on to the next step only once this one is done", () => {
  const { scenario, slots } = setUpTutorial({ lizards: [] });
  scenario.advance();
  assert.equal(scenario.step.id, "flip");
  slots[0].plusOne = true;
  scenario.advance();
  assert.equal(scenario.step.id, "hatch");
  // Turned back: back a step.
  slots[0].plusOne = false;
  scenario.advance();
  assert.equal(scenario.step.id, "flip");
});

test("tutorial: a step to read waits for Got it, and puts one insect out", () => {
  const { scenario, world, figures, lizards } = setUpTutorial({
    saved: "hatch",
  });
  scenario.advance();
  assert.equal(scenario.step.id, "food");
  assert.deepEqual(figures.map(({ food }) => food), [0, 1, 0]);
  scenario.advance();
  assert.equal(scenario.step.id, "food");
  world.tutorialHint.onRead();
  scenario.advance();
  assert.equal(scenario.step.id, "steps");
  assert.equal(lizards.length, 1);
});

test("tutorial: brought back, a step doesn't set its board up again", () => {
  const { scenario, figures } = setUpTutorial({ saved: "tick" });
  assert.equal(scenario.step.id, "tick");
  assert.ok(figures.every(({ tick }) => !tick));
});

test("tutorial: saved where its window can be opened again", () => {
  assert.equal(setUpTutorial({ saved: "eat" }).scenario.save(), "eat");
  const { scenario } = setUpTutorial({ saved: "inspect" });
  scenario.goTo(stepOf("cost"));
  assert.equal(scenario.save(), "inspect");
  scenario.goTo(stepOf("read"));
  assert.equal(scenario.save(), "open");
});

test("tutorial: only the step's own press gets through", () => {
  const { scenario, world, slots } = setUpTutorial({ lizards: [] });
  const press = (view) => {
    let stopped = false;
    world.view.handlers.pointerdowncapture({
      type: "pointerdown",
      target: view,
      global: { x: 0, y: 0 },
      stopPropagation: () => (stopped = true),
    });
    return !stopped;
  };
  assert.equal(press(slots[0].view), true);
  assert.equal(press(slots[1].view), false);
  assert.equal(press(world.figureContainer), false);
  assert.equal(press(world.nextButton.view), false);
  assert.ok(world.tutorialHint.calls.some(([name]) => name === "nudge"));
  // The way out, a window to close.
  assert.equal(press({}), true);
  scenario.goTo(stepOf("next"));
  assert.equal(press(world.nextButton.view), true);
  assert.equal(press(slots[0].view), false);
});

test("tutorial: tokens go only where the step wants them", () => {
  const { scenario, figures } = setUpTutorial({ saved: "attach" });
  const may = (kind, figure = figures[1]) =>
    scenario.allowsDrop(kind, {}, figure);
  // The eye is for the "+1", not for the lizard there is.
  assert.equal(may("grow"), false);
  assert.equal(may("hatch"), false);
  scenario.goTo(stepOf("hatchAgain"));
  assert.equal(may("hatch"), true);
  assert.equal(may("grow"), false);
  figures[1].tick = 1;
  assert.equal(may("hatch"), false);
});

test("tutorial: the end, once", () => {
  const { scenario, world, names } = setUpTutorial({ saved: "defend" });
  world.tutorialHint.onRead();
  scenario.advance();
  scenario.update(16);
  assert.equal(scenario.isFinished, true);
  assert.equal(
    names().filter((name) => name === "tutorial:finished").length,
    1,
  );
  assert.ok(world.tutorialFinish.calls.some(([name]) => name === "open"));
});

test("tutorial tokens: the step's veto is on top of the usual rules", () => {
  const scenario = new TutorialTokenScenario();
  const figure = makeFigure({ isExplored: true });
  let allowed = false;
  scenario.game = makeGame({
    figures: [figure],
    tutorial: { allowsDrop: () => allowed },
  });
  assert.equal(scenario.canSpawnOn(figure, { attachments: [] }), false);
  allowed = true;
  assert.equal(scenario.canSpawnOn(figure, { attachments: [] }), true);
  figure.lizard = makeLizard();
  assert.equal(scenario.canSpawnOn(figure, { attachments: [] }), false);
});

test("tutorial map: steppe all over, no food of its own", () => {
  const scenario = new TutorialMapScenario();
  const tiles = Array.from({ length: 12 }, (_, i) => ({
    u: (i % 4) / 4,
    v: Math.floor(i / 4) / 3,
    neighbors: [(i + 1) % 12, (i + 11) % 12],
  }));
  const terrain = scenario.rollTerrain(tiles, { seed: 5 });
  assert.ok(terrain.every((tile) => tile.terrain === "steppe"));
  assert.equal(scenario.rollFoodOn("steppe", false, () => 0.99), 0);
});

test("tutorial save: the real game's is never touched", () => {
  const { scenario, game } = setUp(TutorialSaveScenario, {
    state: {
      saves: makeSpy(),
      tutorialSaves: makeSpy({ load: () => null }),
    },
  });
  assert.equal(scenario.save(), true);
  game.emit("tutorial:finished");
  scenario.save();
  scenario.revert();
  assert.deepEqual(game.state.saves.calls, []);
  assert.deepEqual(
    game.state.tutorialSaves.calls.map(([name]) => name),
    ["save", "clear"],
  );
});

test("tutorial: the earned token is told about once it's there", () => {
  const lizard = makeLizard({ phaseCount: 0, phaseTurn: 3 });
  const { scenario, slots } = setUpTutorial({
    saved: "survive",
    lizards: [lizard],
  });
  let busy = 0;
  const save = () => scenario.save(() => (busy += 1));
  scenario.advance();
  assert.equal(scenario.step.id, "survive");
  save();
  assert.equal(busy, 0);
  // The fourth turn is over, the token on its way.
  lizard.phaseCount = 1;
  slots.push({ id: "predator", isEmpty: false, isLocked: true });
  scenario.advance();
  assert.equal(scenario.step.id, "survive");
  assert.deepEqual(scenario.step.spots(scenario), []);
  save();
  assert.equal(busy, 1);
  slots.at(-1).isLocked = false;
  scenario.advance();
  assert.equal(scenario.step.id, "reward");
});

test("tutorial: a hungry lizard is spared", () => {
  const { scenario, names } = setUp(TutorialStarvationScenario, {});
  assert.equal(scenario.famine({ lizard: { isFull: false } }), true);
  assert.deepEqual(names(), ["tutorial:spared", "lizard:makeHungry"]);
});

test("tutorial: the fight waits till it has been explained", async () => {
  const { scenario, world } = setUpTutorial({ saved: "attack" });
  world.view.addChild = () => {};
  const waits = [];
  const screen = { slotWaiting: false };
  scenario.openFight({ screen, wait: (promise) => waits.push(promise) });
  let begun = false;
  waits[0].then(() => (begun = true));
  scenario.advance();
  assert.equal(scenario.step.id, "fightScale");
  let busy = false;
  assert.equal(scenario.save(() => (busy = true)), "attack");
  assert.equal(busy, true);
  ["fightChance", "fightTurns"].forEach((id) => {
    assert.equal(begun, false);
    world.tutorialHint.onRead();
    scenario.advance();
    assert.equal(scenario.step.id, id);
  });
  await waits[0];
  assert.equal(begun, true);
  scenario.endFight({ which: "left", feature: FEATURES.predator });
  assert.equal(scenario.outcome, "won");
  scenario.advance();
  assert.equal(scenario.step.id, "fightEnd");
});

test("tutorial: left at the reward with no token yet - back to earning it", () => {
  ["reward", "phases"].forEach((saved) => {
    const { scenario } = setUpTutorial({
      saved,
      lizards: [makeLizard({ phaseCount: 0 })],
    });
    scenario.advance();
    assert.equal(scenario.step.id, "survive");
  });
});
