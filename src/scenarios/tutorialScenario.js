import { NewGameTap } from "../helpers/newGame.js";
import { PARTS, TUTORIAL_STEPS } from "../helpers/tutorialSteps.js";
import { FEATURES } from "../settings.js";
import { isKillingFeature } from "../helpers/fightOdds.js";
import { Scenario } from "../core/scenario.js";

// How far round the lizards the insects of the last part lie, in rings.
const INSECT_RINGS = 3;
// A tile the prompt points at that has been out of view this long is brought
// back into it.
const LOST_MS = 1500;
// Room between a thing and the ring round it.
const SPOT_PADDING = 6;

// The tutorial: takes the player through TUTORIAL_STEPS (see
// helpers/tutorialSteps.js) one by one, on a board where all the usual rules
// work. Every frame it asks the current step whether it's done and goes on to
// the next one, keeps the prompt (game.tutorialHint) by what it's about - and
// lets through only the taps the step allows (see gate): anything else would
// use up what a later step needs. A tap it stops just makes the prompt
// shake. The way back to the main screen is always open.
//
// After the last step: game.tutorialFinish, with a new game or the main
// screen to choose.
//
// The last scenario of all: it starts once the others have brought the saved
// board back. This is game.tutorial, for TutorialTokenScenario to ask what
// may be dropped where.
//
// Saved as "o": the id of the step it's at - with the board, so the two
// always match.
//
// Listens to: "scene:ready", "update", "drag:start", "drag:end",
// "memento:save", "tutorial:spared" (lizard), "fight:open" ({ screen, wait }),
// "fight:turn" ({ isPlayers }), "fight:over" (winner).
// Emits: "tutorial:finished", "game:leave", "field:changed", "lizard:spawn"
// (figure, features, { bot: true }), "lizard:focus" (lizard).
export class TutorialScenario extends Scenario {
  apply(game) {
    super.apply(game);
    game.tutorial = this;
    const saved = game.memento?.get("o");
    this.step = TUTORIAL_STEPS.find(({ id }) => id === saved) ?? null;
    this.isRunning = false;
    this.isDragging = false;
    this.isFinished = false;
    // "Got it" was pressed on this step.
    this.isRead = false;
    this.lostFor = 0;
    // A lizard was let off starving (see TutorialStarvationScenario).
    this.wasSpared = false;
    // The fight going on - { screen, isPlayers (whose turn it is, null before
    // the first one), begin() (lets it start) } - or null; and how the last
    // one ended: "won", "ran" (the player's got away) or "lost" (the other
    // one did).
    this.fight = null;
    this.outcome = null;

    const { view, tutorialHint, tutorialFinish, tutorialExit, state } = game;
    tutorialHint.onRead = () => {
      this.isRead = true;
    };
    // The house in the corner is under the property screen: one over it.
    tutorialExit.options.onTap = () => this.leave();
    this.newGame = new NewGameTap(state, tutorialFinish.newGameButton);
    this.onRevert(() => this.newGame.cancel());
    tutorialFinish.newGameButton.options.onTap = () => this.newGame.tap();
    tutorialFinish.menuButton.options.onTap = () => state.openScene?.("main");

    ["pointerdowncapture", "pointertapcapture"].forEach((event) =>
      this.listen(view, event, (pressed) => this.gate(pressed)),
    );
    this.on("memento:save", ({ put, busy }) => put("o", this.save(busy)));
    this.on("tutorial:spared", (lizard) => {
      if (lizard === this.lizards[0]) this.wasSpared = true;
    });
    this.on("fight:open", (opened) => this.openFight(opened));
    this.on("fight:turn", ({ isPlayers }) => {
      if (this.fight) this.fight.isPlayers = isPlayers;
    });
    this.on("fight:over", (winner) => this.endFight(winner));
    this.on("scene:ready", () => this.start());
    this.on("drag:start", () => this.setDragging(true));
    this.on("drag:end", () => this.setDragging(false));
    this.on("update", ({ deltaMS }) => this.update(deltaMS));
  }

  save(busy) {
    // Never out of a fight: it can't be gone on with from the middle.
    if (this.step?.inFight || this.step?.isUnsettled?.(this)) busy();
    return this.step?.resumeAt ?? this.step?.id;
  }

  leave() {
    // Out of the middle of a fight: it's back to before it next time.
    this.fight?.screen.abort();
    // Heard by TutorialSaveScenario, which saves on the spot.
    this.emit("game:leave");
    this.game.state.openScene?.("main");
  }

  setDragging(isDragging) {
    this.isDragging = isDragging;
  }

  // --- Going through the steps ---

  start() {
    this.isRunning = true;
    if (this.step) this.step.wake?.(this);
    else this.enter(TUTORIAL_STEPS[0]);
  }

  enter(step) {
    this.goTo(step);
    step.enter?.(this);
    step.wake?.(this);
    this.emit("field:changed");
  }

  goTo(step) {
    this.step = step;
    this.isRead = false;
    this.lostFor = 0;
  }

  isDone(step) {
    return step.done ? step.done(this) : this.isRead;
  }

  advance() {
    const { step } = this;
    if (step.back?.when(this)) {
      this.goTo(TUTORIAL_STEPS.find(({ id }) => id === step.back.to));
      return;
    }
    if (!this.isDone(step)) return;
    const next = TUTORIAL_STEPS[TUTORIAL_STEPS.indexOf(step) + 1];
    if (next) this.enter(next);
    else this.finish();
  }

  finish() {
    this.isFinished = true;
    this.game.tutorialHint.hide();
    this.game.tutorialFinish.open();
    this.emit("tutorial:finished");
  }

  update(deltaMS) {
    if (!this.isRunning) return;
    const { tutorialExit, propertyScreen } = this.game;
    if (!this.isFinished) {
      this.advance();
      if (!this.isFinished) this.updateHint(deltaMS);
    }
    // Both screens cover the way out in the corner.
    tutorialExit.view.visible = propertyScreen.isOpen || Boolean(this.fight);
  }

  // --- The prompt ---

  updateHint(deltaMS) {
    const { step } = this;
    const { tutorialHint, propertyScreen } = this.game;
    const spots = step.spots(this).filter(Boolean);
    this.findLost(spots, deltaMS);
    const isAbout =
      propertyScreen.isOpen === Boolean(step.onScreen) &&
      Boolean(this.fight) === Boolean(step.inFight);
    // A fight holds both lizards' tiles till it's over.
    const isBusy = !step.inFight && this.isBusy();
    // Nothing to point at (yet), or something's playing out: no prompt.
    if (!isAbout || spots.length === 0 || isBusy) {
      tutorialHint.hide();
      return;
    }
    const textOf = (text) => (typeof text === "function" ? text(this) : text);
    tutorialHint.show({
      progress: `${step.part} / ${PARTS}`,
      title: textOf(step.title),
      body: textOf(step.body) ?? "",
      hasButton: !step.done,
    });
    const path = this.isDragging ? null : step.path?.(this);
    tutorialHint.update(deltaMS, {
      spots,
      path: path?.every(Boolean) ? path : null,
      isFaint: this.isDragging,
    });
  }

  // A lizard hatching, growing or moving, a token falling.
  isBusy() {
    return (
      this.game.state.field.claimedFigures.size > 0 ||
      this.lizards.some((lizard) => lizard.isMoving)
    );
  }

  // The player has moved the map, and the tile a prompt is about is off the
  // screen: the camera goes back to it.
  findLost(spots, deltaMS) {
    const lost = spots.find((spot) => spot.lostTile)?.lostTile;
    this.lostFor = lost && !this.isDragging ? this.lostFor + deltaMS : 0;
    if (this.lostFor < LOST_MS) return;
    this.lostFor = 0;
    this.game.sceneCamera.focusOn(lost.x, lost.y);
  }

  // --- What the player may do ---

  // Lets a press on the scene through - or stops it before it gets to
  // anything.
  gate(event) {
    if (this.isAllowed(this.identify(event))) return;
    event.stopPropagation();
    if (event.type === "pointerdown") this.game.tutorialHint.nudge();
  }

  isAllowed(thing) {
    if (thing.kind === "free") return true;
    if (!this.isRunning || this.isFinished) return false;
    return Boolean(this.step.allows?.(this, thing));
  }

  // What was pressed: { kind } - "token" (with its `slot`), "avatar" (its
  // `lizard`), "tile" (its `figure`), "next"; "free" - anything that's always
  // open: the prompt itself, the way out, windows to close, bare panels.
  identify({ target, global }) {
    const { game } = this;
    const owners = [];
    for (let view = target; view; view = view.parent) owners.push(view);
    const isIn = (view) => owners.includes(view);
    if (isIn(game.nextButton.view)) return { kind: "next" };
    if (isIn(game.figureContainer)) {
      return {
        kind: "tile",
        figure: game.sceneCamera.findFigureAt(global.x, global.y),
      };
    }
    const slot = game.tutorialTokens.slots.find(({ view }) => isIn(view));
    if (slot) return { kind: "token", slot };
    const avatar = [...game.lizardAvatars.items].find(([, view]) => isIn(view));
    if (avatar) return { kind: "avatar", lizard: avatar[0] };
    return { kind: "free" };
  }

  // Whether the token in `slot` may go on `figure` - see
  // TutorialTokenScenario.
  allowsDrop(kind, slot, figure) {
    return Boolean(this.step?.drops?.(this, kind, slot, figure));
  }

  // --- The board, for the steps ---

  // The player's lizards, the oldest first.
  get lizards() {
    return this.game.lizardAvatars.getLizards();
  }

  get lizardsWithSteps() {
    return this.lizards.filter(({ stepsLeft }) => stepsLeft > 0);
  }

  // `lizard` is there, and done hatching, growing and moving.
  isSettled(lizard) {
    if (!lizard || lizard.isMoving) return false;
    const figure = this.game.figureOf(lizard);
    return Boolean(figure) && !this.game.isClaimed(figure);
  }

  // --- The fight ---

  // The fight screen has come up: the prompt goes over it, and it waits for
  // the player to have read what it's about (see startFight).
  openFight({ screen, wait }) {
    const { view, tutorialExit, tutorialHint } = this.game;
    view.addChild(tutorialExit.view, tutorialHint.view);
    let begin;
    wait(new Promise((resolve) => (begin = resolve)));
    this.fight = { screen, isPlayers: null, begin };
  }

  startFight() {
    this.fight?.begin();
  }

  // The player's lizard is the one that started it - on the left.
  endFight(winner) {
    this.fight = null;
    if (!winner) this.outcome = null;
    else if (winner.which === "right") this.outcome = "lost";
    else this.outcome = isKillingFeature(winner.feature) ? "won" : "ran";
  }

  slotOf(id) {
    return this.game.tutorialTokens.slotOf(id);
  }

  isPlusOne(id) {
    const slot = this.slotOf(id);
    return Boolean(slot) && this.game.tutorialTokens.isPlusOne(slot);
  }

  // Whether the token `id` is in the panel, ready to be picked up.
  hasToken(id) {
    const slot = this.slotOf(id);
    return Boolean(slot) && !slot.isEmpty && !slot.isLocked;
  }

  // Whether the "+1" of token `id` has the feature `featureId` on it.
  carries(id, featureId) {
    return (
      this.isPlusOne(id) &&
      this.slotOf(id).attachments.some(
        ({ feature }) => feature.id === featureId,
      )
    );
  }

  // The tiles next to `figure` - by the map's own grid, which holds
  // wherever the camera is.
  neighborsOf(figure) {
    const { figures, terrainTiles } = this.game;
    return terrainTiles[figures.indexOf(figure)].neighbors.map(
      (index) => figures[index],
    );
  }

  // Nobody and nothing on it.
  isBare(figure) {
    return this.game.isFree(figure) && !figure.tick && !figure.food;
  }

  get insectTile() {
    return this.game.figures.find(({ food }) => food > 0) ?? null;
  }

  get tickTile() {
    return this.game.figures.find(({ tick }) => tick > 0) ?? null;
  }

  // A tile next to the first lizard with nothing on it.
  get freeTile() {
    const home = this.game.figureOf(this.lizards[0]);
    return (
      this.neighborsOf(home).find((figure) => this.isBare(figure)) ?? null
    );
  }

  get enemyTile() {
    return this.game.figures.find(({ lizard }) => lizard?.isBot) ?? null;
  }

  // A wild lizard next to the first one, by its side at once. It has legs to
  // run with: something to fight for, but no way to kill.
  hatchEnemy() {
    const home = this.game.figureOf(this.lizards[0]);
    const free = this.neighborsOf(home).filter(
      (figure) => this.game.isFree(figure) && !figure.tick,
    );
    const tile = free.find((figure) => !figure.food) ?? free[0];
    // Held until it has hatched - see LizardScenario.
    this.game.claim(tile);
    this.emit("lizard:spawn", tile, [FEATURES.legs], { bot: true });
  }

  pickFirstLizard() {
    this.emit("lizard:focus", this.lizards[0]);
  }

  putInsect() {
    this.feed([this.freeTile]);
  }

  putTick() {
    const { freeTile } = this;
    freeTile.tick = 1;
    this.game.tickMarkers.setTicks([freeTile]);
  }

  // An insect on every bare tile round the lizards.
  scatterInsects() {
    const near = new Set(
      this.lizards.map((lizard) => this.game.figureOf(lizard)),
    );
    for (let ring = 0; ring < INSECT_RINGS; ring += 1) {
      [...near].forEach((figure) =>
        this.neighborsOf(figure).forEach((next) => near.add(next)),
      );
    }
    this.feed([...near].filter((figure) => this.isBare(figure)));
  }

  feed(figures) {
    figures.forEach((figure) => {
      figure.food = 1;
    });
    this.game.foodMarkers.setFood(figures);
  }

  // --- Where things are on screen: { x, y, width, height } - or null for
  // something that isn't there right now ---

  viewSpot(view) {
    if (!view?.visible) return null;
    const { x, y, width, height } = view.getBounds();
    return {
      x: x - SPOT_PADDING,
      y: y - SPOT_PADDING,
      width: width + SPOT_PADDING * 2,
      height: height + SPOT_PADDING * 2,
    };
  }

  around({ x, y }, radius) {
    return {
      x: x - radius,
      y: y - radius,
      width: radius * 2,
      height: radius * 2,
      isRound: true,
    };
  }

  tokenSpot(id) {
    const slot = this.slotOf(id);
    if (!slot || slot.isEmpty) return null;
    return this.around(slot.getGlobalCenter(), this.game.tokenRadius * 1.3);
  }

  // One out of view has the tile itself on it, for the camera (see
  // findLost), and sits in the middle of the field meanwhile.
  tileSpot(figure) {
    if (!figure) return null;
    if (!this.isInView(figure)) {
      return { ...this.fieldSpot(), lostTile: figure };
    }
    return this.around(
      { x: figure.screenX, y: figure.screenY },
      figure.screenRadius,
    );
  }

  isInView(figure) {
    const { viewportLeft, viewportWidth, viewportHeight } =
      this.game.sceneCamera;
    // A culled tile keeps a stale place on screen.
    return (
      figure.figure.renderable &&
      figure.screenX > viewportLeft &&
      figure.screenX < viewportLeft + viewportWidth &&
      figure.screenY > 0 &&
      figure.screenY < viewportHeight
    );
  }

  lizardSpot() {
    return this.tileSpot(this.game.figureOf(this.lizards[0]));
  }

  // The middle of the field.
  fieldSpot() {
    const { viewportLeft, viewportWidth, viewportHeight } =
      this.game.sceneCamera;
    return this.around(
      { x: viewportLeft + viewportWidth / 2, y: viewportHeight / 2 },
      this.game.figureTemplate.radius,
    );
  }

  // A part of `lizard`'s icon in the panel: "avatar", "food", "steps" or
  // "token".
  gaugeSpot(part, lizard = this.lizards[0]) {
    const { avatars, hungerBars, stepsBadges, phaseTokens } =
      this.game.lizardAvatars;
    const parts = {
      avatar: avatars,
      food: hungerBars,
      steps: stepsBadges,
      token: phaseTokens,
    };
    const spot = this.viewSpot(parts[part].get(lizard)?.view);
    const { items } = this.game.lizardAvatars;
    return spot && { ...spot, frame: this.viewSpot(items.get(lizard)) };
  }

  nextSpot() {
    const { nextButton } = this.game;
    if (!nextButton.isShown) return null;
    return this.around(
      nextButton.view.getGlobalPosition(),
      nextButton.options.radius * 1.15,
    );
  }

  phaseSpot() {
    const { phaseCounter } = this.game;
    return this.around(
      phaseCounter.view.getGlobalPosition(),
      phaseCounter.options.radius * 1.2,
    );
  }

  // The scale from one lizard's face to the other's - by where they sit, not
  // by its bounds: those change with everything that glows and swings on it,
  // and the prompt would keep jumping round it.
  fightScaleSpot() {
    if (!this.fight) return null;
    const { scale, turnIcons, scaleWidth } = this.fight.screen;
    const { left, right } = turnIcons;
    const reach = right.x - scaleWidth / 2;
    const from = scale.toGlobal({ x: left.x - reach, y: -reach });
    const to = scale.toGlobal({ x: right.x + reach, y: reach * 1.5 });
    return { ...from, width: to.x - from.x, height: to.y - from.y };
  }

  // Whoever is picking: the player's traits, or the other lizard.
  fightTurnSpots() {
    if (!this.fight?.screen.slotWaiting) return [];
    const { screen, isPlayers } = this.fight;
    if (isPlayers) {
      const frame = this.viewSpot(screen.panel);
      return [{ ...this.viewSpot(screen.panelTokens), frame }];
    }
    // Clear of both lizards and the slot between them.
    const enemy = this.viewSpot(screen.fighters.right.view);
    const own = this.viewSpot(screen.fighters.left.view);
    const frame = { ...enemy, x: own.x, width: enemy.x + enemy.width - own.x };
    return [{ ...enemy, frame }];
  }

  infoFoodSpot() {
    const { card } = this.game.featureInfoWindow;
    return { ...this.viewSpot(card.food), frame: this.viewSpot(card.view) };
  }

  screenStatsSpot() {
    return this.viewSpot(this.game.propertyScreen.subtitle);
  }

  screenTokenSpot() {
    return this.viewSpot(this.game.propertyScreen.tokens[0]?.view);
  }

  screenCloseSpot() {
    return this.viewSpot(this.game.propertyScreen.closeButton);
  }
}
