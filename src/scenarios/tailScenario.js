import { Scenario } from "../core/scenario.js";

// Tails bitten off by a predator (see Lizard.loseTail, PredationScenario):
// every lizard on the field - the player's and the bots' - that has lost its
// tail counts the turns (clicks on "Next", see TurnScenario) and grows it
// back as the 2 phases (8 turns, see TURNS_PER_PHASE) are over, before the
// bots go: it can drop it again from then on (see Lizard.tickTail,
// regrowTail).
//
// Listens to: "turn:started".
export class TailScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.on("turn:started", () => this.regrowTails());
  }

  regrowTails() {
    const { app, figures } = this.game;
    figures.forEach(({ lizard }) => {
      lizard?.tickTail(app);
    });
  }
}
