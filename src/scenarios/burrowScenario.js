import { Scenario } from "../core/scenario.js";
import { Terrain } from "../helpers/terrain.js";
import { canDigIn, rollDigFind, STONE_DIG_ODDS } from "../helpers/food.js";
import { digUpRemains, REMAINS_FOOD } from "../helpers/remains.js";

// Fewer steps than this left counts as none (step costs can be fractions,
// see Lizard.stepCost).
const STEPS_EPSILON = 1e-9;

// The dirt a burrower throws up, by terrain.
const DIRT_COLORS = {
  [Terrain.DESERT]: 0xd8b475,
  [Terrain.STEPPE]: 0x8f6b45,
};
const DEFAULT_DIRT = 0x8f6b45;

// How long a burrower that's turned up remains takes over them, ms.
const REMAINS_MEAL_MS = 2000;

export const getDirtColor = (terrain) => DIRT_COLORS[terrain] ?? DEFAULT_DIRT;

// Burrowers (Lizard.canBurrow) - on a tile that can be dug (desert or
// steppe, see canDigIn):
// - one that arrives with no steps left (or settles down for the turn where
//   it is, "lizard:settle") digs for food there (see
//   Lizard.digForFood) - unless it's full already - and finds one thing
//   (rollDigFind): food it eats, or, in the desert's sand, buried lizard
//   remains (see digUpRemains) that show up on the tile; a scavenger
//   (Lizard.isScavenger)
//   that isn't full eats them, REMAINS_MEAL_MS later, as it eats any others;
// - full (then or already), it digs a burrow and climbs in (see
//   Lizard.digBurrow) and stays down there - no steps (see
//   Lizard.stepsLeft) - for as long as it's full;
// - hungry again (its phase ended, see StarvationScenario, or a new
//   feature), it comes out (see Lizard.leaveBurrow).
// - saved from a fight by its burrow (see FIGHT_SUCCESS), it goes down too
//   - on the fight screen, where the lizard digs in itself, or, in a fight
//   nobody sees, here ("lizard:burrow") - hungry or not, and comes out as
//   a new turn starts ("turn:started") if it isn't full by then.
// Its tile is claimed (ScenarioGame.claim) while it's at it, so it
// can't be selected or grow anything halfway through.
//
// Listens to: "lizard:arrived" (figure), "lizard:settle" (figure),
// "lizard:hunger" (lizard), "lizard:burrow" (figure), "turn:started",
// "lizard:makeHungry" (lizard).
// Emits: "rock:found" (figure) - a dig turned up a feature stone (see
// STONE_DIG_ODDS), "lizard:hunger" (lizard), "lizard:ate" (figure, amount),
// "lizard:steps" (lizard), "field:changed".
export class BurrowScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.on("lizard:arrived", (figure) => this.dig(figure));
    // Done for the turn where it stands (a bot - see BotScenario).
    this.on("lizard:settle", (figure) => this.dig(figure));
    this.on("lizard:hunger", (lizard) => this.leaveIfHungry(lizard));
    this.on("lizard:makeHungry", (lizard) => this.makeHungry(lizard));
    this.on("lizard:burrow", (figure) => this.goToGround(figure));
    // A new turn: the hungry ones come up (the full ones stay down).
    this.on("turn:started", () => this.surface());
  }

  // Every hungry lizard down its burrow comes up.
  surface() {
    this.game.figures.forEach(({ lizard }) => {
      if (lizard) this.leaveIfHungry(lizard);
    });
  }

  // The lizard on `figure` digs in and goes down its burrow, wherever it
  // is on its tile - saved from a fight nobody saw (see
  // PredationScenario.burrow).
  async goToGround(figure) {
    const { lizard } = figure;
    if (!lizard?.canBurrow || lizard.inBurrow || lizard.isDigging) return;
    if (!canDigIn(figure.terrain)) return;
    await this.whileClaimed(figure, () =>
      lizard.digBurrow(this.game.app, getDirtColor(figure.terrain)),
    );
  }

  // Whether the lizard on `figure` digs there once it's done moving - see
  // ShellScenario, which leaves it be.
  static willDig(figure) {
    const { lizard } = figure;
    return (
      Boolean(lizard?.canBurrow) &&
      canDigIn(figure.terrain) &&
      lizard.stepsLeft <= STEPS_EPSILON
    );
  }

  async dig(figure) {
    if (!BurrowScenario.willDig(figure)) return;
    const color = getDirtColor(figure.terrain);
    await this.whileClaimed(figure, () => this.digHere(figure, color));
  }

  // The dig itself (see dig): for food first, unless it's full, then down
  // a burrow if that filled it - or the pit filled in again.
  async digHere(figure, color) {
    const { lizard } = figure;
    const { app } = this.game;
    if (!lizard.isFull) {
      await lizard.digForFood(app, color);
      const find = rollDigFind(figure.terrain);
      const dug = lizard.eat(find.food);
      if (dug > 0) {
        this.emit("lizard:ate", figure, dug);
        this.emit("lizard:hunger", lizard);
      }
      if (find.remains) await this.findRemains(figure);
      if (Math.random() < STONE_DIG_ODDS) this.emit("rock:found", figure);
    }
    if (lizard.isFull) await lizard.digBurrow(app, color);
    else await lizard.fillPit(app);
  }

  // A dig that turned up remains buried in the sand: they come up out of it
  // on the tile (unless there are some there already) - and a scavenger that
  // isn't full takes over them after REMAINS_MEAL_MS: they go, and it gets
  // REMAINS_FOOD of food.
  async findRemains(figure) {
    const { lizard } = figure;
    const { remainsMarkers } = this.game;
    if (figure.remains) return;
    figure.remains = digUpRemains();
    remainsMarkers.reveal(figure);
    if (!lizard.isScavenger || lizard.isFull) return;
    await this.animator.wait(REMAINS_MEAL_MS);
    this.emit("lizard:ate", figure, lizard.eat(REMAINS_FOOD));
    remainsMarkers.eat(figure);
    this.emit("lizard:hunger", lizard);
  }

  // The end of its phase (see StarvationScenario): whatever it has
  // eaten is gone - and its fat, if it has put any by, takes its place (see
  // Lizard.burnFat; the hunger bar shows that happen, see HungerBar).
  makeHungry(lizard) {
    lizard.eaten = 0;
    lizard.burnFat();
    this.emit("lizard:hunger", lizard);
  }

  async leaveIfHungry(lizard) {
    if (!lizard.inBurrow || lizard.isFull || lizard.isDigging) return;
    const figure = this.game.figureOf(lizard);
    if (!figure) return;
    // After whoever made it hungry is done - a grown feature lets go of its
    // tile right after (see LizardScenario.release).
    await Promise.resolve();
    // Starved meanwhile (see StarvationScenario), or told twice and on its
    // way out already.
    if (!this.game || figure.lizard !== lizard) return;
    if (!lizard.inBurrow || lizard.isDigging) return;
    await this.whileClaimed(figure, () => lizard.leaveBurrow(this.game.app));
  }

  // Holds `figure` while its lizard is at `animate()` - and lets go of it
  // even if that fails: a tile held for good would stop the game from ever
  // being saved (see SaveScenario).
  async whileClaimed(figure, animate) {
    const { lizard } = figure;
    this.claim(figure);
    try {
      await animate();
      if (this.game) this.emit("lizard:steps", lizard);
    } finally {
      if (this.game) this.release(figure);
    }
  }

  claim(figure) {
    this.game.claim(figure);
    this.emit("field:changed");
  }

  release(figure) {
    this.game.release(figure);
    this.emit("field:changed");
  }
}
