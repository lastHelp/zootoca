import { Scenario } from "../core/scenario.js";
import { REMAINS_FOOD } from "../helpers/remains.js";

// A lizard arriving on a tile ("lizard:arrived") eats what it still needs
// of the tile's food - the tile keeps the rest, and its leaves go with what
// was eaten. A scavenger (Lizard.isScavenger) that isn't full first eats the
// lizard remains on its tile (figure.remains - see rollRemains), REMAINS_FOOD
// of food from them, and they're gone - whatever they are: a dune's, dug up,
// a starved lizard's or a killed one's - its own kill too: a scavenger
// predator still hungry after its kill eats the remains as it moves onto
// the tile (see PredationScenario). One standing on remains it couldn't eat
// (it was full) eats them as soon as it can: when it goes hungry, a new
// turn starts, or its tile is let go of (just hatched on them, say, or just
// grown into a scavenger - see LizardScenario.release). Not a flyer still up in the air (over
// water it can't swim in - see Lizard.setAirborne): it eats only once it's
// down - on land, or on water it swims in (see Figure.canLand).
//
// Listens to: "lizard:arrived" (figure), "lizard:hunger" (lizard),
// "lizard:ready" (figure), "turn:started".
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
  }

  startTurn() {
    this.game.figures.forEach((figure) => this.eatWhereItStands(figure));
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
    const taken = lizard.eat(REMAINS_FOOD);
    this.game.remainsMarkers.eat(figure);
    this.emit("lizard:hunger", lizard);
    return taken;
  }
}
