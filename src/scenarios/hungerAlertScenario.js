import { Scenario } from "../core/scenario.js";
import { TURNS_PER_PHASE } from "../helpers/turns.js";

// Warns that a lizard is running out of time to eat: when it gets the
// focus (another lizard is selected), the bug pulses by its head on the
// map for a moment (see HungerAlerts) - if it isn't full and its own phase
// is past its first turn (Lizard.phaseTurn): yellow, red on the last turn.
//
// Listens to: "selection:changed" (lizard), "lizard:died" (lizard).
export class HungerAlertScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // selection:changed also comes again for the same lizard (whenever its
    // reachable tiles are refreshed) - only a new one counts.
    this.focused = null;
    this.on("selection:changed", (lizard) => this.focus(lizard));
    this.on("lizard:died", (lizard) => game.hungerAlerts.hide(lizard));
  }

  // `lizard` (or null) is the selected one now - warned about once, not
  // every time its selection is refreshed.
  focus(lizard) {
    if (lizard === this.focused) return;
    this.focused = lizard;
    if (lizard) this.warn(lizard);
  }

  warn(lizard) {
    if (lizard.isFull || lizard.phaseTurn < 1) return;
    const danger = lizard.phaseTurn >= TURNS_PER_PHASE - 1;
    this.game.hungerAlerts.show(lizard, danger);
  }
}
