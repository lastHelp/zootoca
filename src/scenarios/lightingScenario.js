import { Scenario } from "../core/scenario.js";
import { TURNS_PER_PHASE } from "../helpers/turns.js";

// Light and shadows on the field (see Lighting): every lizard casts a
// shadow and lights what it sees, and the day moves on with the turns -
// one time of day per turn of a phase (morning, noon, golden hour, dusk),
// so a phase is one day. "L" switches it all off and on, remembered in
// state.lighting.
//
// Listens to: "lizard:born" (lizard), "lizard:died" (lizard),
// "turn:started".
export class LightingScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { lighting } = game;
    this.turns = game.memento?.get("t") ?? 0;
    lighting.setTimeOfDay(this.turns % TURNS_PER_PHASE, { snap: true });

    this.on("lizard:born", (lizard) => lighting.addLizard(lizard));
    this.on("lizard:died", (lizard) => lighting.removeLizard(lizard));
    this.on("turn:started", () => this.nextTurn());
    this.listen(window, "keydown", (event) => {
      if (event.key.toLowerCase() === "l") this.toggle();
    });
  }

  nextTurn() {
    this.turns += 1;
    this.game.lighting.setTimeOfDay(this.turns % TURNS_PER_PHASE);
  }

  toggle() {
    const { lighting, state } = this.game;
    state.lighting = !lighting.enabled;
    lighting.setEnabled(state.lighting);
  }
}
