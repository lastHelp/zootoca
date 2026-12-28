import { Scenario } from "../core/scenario.js";
import { TURNS_PER_PHASE } from "../helpers/turns.js";

// Every lizard - the player's and the bots' alike - lives in phases of its
// own (TURNS_PER_PHASE turns each, counted from when it hatched, see
// Lizard.phaseTurn): every "Next" is one more turn of its phase. When the
// phase is over a famine comes for that lizard alone: if it hasn't eaten
// its fill by then it starves. Its body stays on its tile as lizard remains
// (figure.remains, drawn by RemainsMarkers.addCorpse: its own look, eyes
// shut, lying a little over on its side) - food for a scavenger, like any
// other remains (see FeedingScenario). One that is full survives but loses
// everything it has eaten ("lizard:makeHungry") - a full burrower comes up
// out of its burrow for it (see BurrowScenario) - and its turn count starts
// again from 0.
//
// A lizard busy right then (mid-crawl, or its tile claimed - hatching,
// digging) is let off this time, only going hungry.
//
// Listens to: "turn:started".
// Emits: "lizard:phaseTurn" (lizard) - its turn count changed,
// "lizard:makeHungry" (lizard), "lizard:died" (lizard, figure),
// "vision:update", "field:changed".
export class StarvationScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.on("turn:started", () => this.nextTurn());
  }

  // One more turn for every lizard on the field.
  nextTurn() {
    const { figures } = this.game;
    let died = false;
    figures.forEach((figure) => {
      const { lizard } = figure;
      if (!lizard) return;
      lizard.phaseTurn += 1;
      if (lizard.phaseTurn >= TURNS_PER_PHASE) {
        // Its phase is over: the famine, and a new phase from turn 0.
        lizard.phaseTurn = 0;
        lizard.phaseCount += 1;
        if (!this.famine(figure)) {
          died = true;
          return;
        }
      }
      this.emit("lizard:phaseTurn", lizard);
    });
    if (!died) return;
    // The tiles only the dead saw go out of view; whoever was selected may
    // be gone.
    this.emit("vision:update");
    this.emit("field:changed");
  }

  // The famine for the lizard on `figure`: false if it starved.
  famine(figure) {
    const { lizard } = figure;
    const busy = lizard.isMoving || this.game.isClaimed(figure);
    if (lizard.isFull || busy) {
      this.emit("lizard:makeHungry", lizard);
      return true;
    }
    this.starve(figure);
    return false;
  }

  // The lizard on `figure` is dead: off the field, its body left there as
  // remains, with the features it had.
  starve(figure) {
    const { lizard } = figure;
    const { remainsMarkers, app } = this.game;
    figure.lizard = null;
    if (lizard.isAirborne) lizard.stopHover(app);
    figure.remains = {
      featureIds: lizard.features.map((feature) => feature.id),
    };
    remainsMarkers.addCorpse(figure, lizard);
    this.emit("lizard:died", lizard, figure);
  }
}
