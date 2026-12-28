import { Scenario } from "../core/scenario.js";
import { REMAINS_FOOD } from "../helpers/remains.js";

// A lizard arriving on a tile ("lizard:arrived") eats what it still needs
// of the tile's food - the tile keeps the rest, and its leaves go with what
// was eaten. A scavenger (Lizard.isScavenger) that isn't full first eats the
// lizard remains on its tile (figure.remains - see rollRemains), REMAINS_FOOD
// of food from them, and they're gone - whatever they are: a dune's, dug up,
// a starved lizard's or a killed one's. One standing on remains it couldn't
// eat (it was full, or they were its own kill of this turn - see
// PredationScenario) eats them as soon as it can: when it goes hungry, a new
// turn starts, or its tile is let go of (just hatched on them, say, or just
// grown into a scavenger - see LizardScenario.release). Not a flyer still up in the air (over
// water it can't swim in - see Lizard.setAirborne): it eats only once it's
// down - on land, or on water it swims in (see Figure.canLand).
//
// Listens to: "lizard:arrived" (figure), "lizard:hunger" (lizard),
// "lizard:ready" (figure), "turn:started", "lizard:born" (lizard),
// "memento:save".
// Emits: "lizard:hunger" (lizard), "lizard:ate" (figure, amount) - one for
// the whole meal, remains and food together.
export class FeedingScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.on("lizard:arrived", (figure) => this.eatFood(figure));
    this.on("lizard:hunger", (lizard) => {
      const figure = this.game.figureOf(lizard);
      if (figure) this.eatWhereItStands(figure);
    });
    this.on("lizard:ready", (figure) => this.eatWhereItStands(figure));
    this.on("turn:started", () => this.startTurn());
    // Originator (see SaveScenario): "e" = this turn's kills, as [tile of
    // the remains, tile of the killer] - so a killer still leaves its own
    // alone once it's back. Set as the killer hatches back, before it's told
    // it's hungry.
    this.savedKills = game.memento?.get("e") ?? [];
    this.on("lizard:born", (lizard) => this.restoreKills(lizard));
    this.on("memento:save", ({ put }) => put("e", this.saveKills()));
  }

  saveKills() {
    const { figures } = this.game;
    return figures.flatMap((figure, index) => {
      const killer = figure.remains?.killedBy;
      const tile = figures.findIndex(({ lizard }) => lizard === killer);
      return killer && tile >= 0 ? [[index, tile]] : [];
    });
  }

  restoreKills(lizard) {
    if (this.savedKills.length === 0) return;
    const { figures } = this.game;
    this.savedKills = this.savedKills.filter(([index, tile]) => {
      if (figures[tile]?.lizard !== lizard) return true;
      const { remains } = figures[index];
      if (remains) remains.killedBy = lizard;
      return false;
    });
  }

  startTurn() {
    const { figures } = this.game;
    // A kill of last turn is just remains from now on, for its killer too.
    figures.forEach((figure) => {
      if (figure.remains) figure.remains.killedBy = null;
    });
    figures.forEach((figure) => this.eatWhereItStands(figure));
  }

  // A scavenger already on `figure` eats the remains there - if it's hungry
  // and settled (not crawling, not busy digging, not up in the air).
  eatWhereItStands(figure) {
    const { lizard } = figure;
    if (!lizard || !figure.remains || lizard.isAirborne || lizard.isMoving) {
      return;
    }
    if (this.game.isClaimed(figure)) return;
    const taken = this.eatRemains(figure);
    if (taken > 0) this.emit("lizard:ate", figure, taken);
  }

  eatFood(figure) {
    const { lizard } = figure;
    if (lizard.isAirborne) return;
    const fromRemains = this.eatRemains(figure);
    const taken = lizard.eat(figure.food);
    if (fromRemains + taken > 0) {
      this.emit("lizard:ate", figure, fromRemains + taken);
    }
    if (taken === 0) return;
    figure.food -= taken;
    this.game.foodMarkers.setFood([figure]);
    this.emit("lizard:hunger", lizard);
  }

  // The remains on the tile - if the lizard is a scavenger, and still
  // hungry - go down it whole, whatever it can still take of them.
  // Returns how much food it got from them.
  eatRemains(figure) {
    const { lizard } = figure;
    if (!figure.remains || !lizard.isScavenger || !lizard.wantsFood) return 0;
    // Not its own kill, just eaten its fill of (see PredationScenario).
    if (figure.remains.killedBy === lizard) return 0;
    const taken = lizard.eat(REMAINS_FOOD);
    this.game.remainsMarkers.eat(figure);
    this.emit("lizard:hunger", lizard);
    return taken;
  }
}
