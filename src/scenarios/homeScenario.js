import { Scenario } from "../core/scenario.js";

// The house icon in the corner: a tap saves the game (see SaveScenario) and
// goes back to the main screen - where "Continue" picks it up again.
//
// Emits: "game:leave".
export class HomeScenario extends Scenario {
  apply(game) {
    super.apply(game);
    game.homeButton.options.onTap = () => this.leave();
  }

  leave() {
    // Heard by SaveScenario, which saves on the spot.
    this.emit("game:leave");
    this.game.state.openScene?.("main");
  }
}
