import { Scenario } from "../core/scenario.js";
import { BurrowScenario } from "./burrowScenario.js";

// Fewer steps than this left counts as none (step costs can be fractions,
// see Lizard.stepCost).
const STEPS_EPSILON = 1e-9;

// Lizards with a shell (Lizard.hasShell): one that arrives with no steps
// left this turn hides in it - its head, legs and tail drawn in (see
// Lizard.setInShell) - and stays in until it's selected again with all its
// steps back (a new turn): then it comes out.
//
// Listens to: "lizard:arrived" (figure), "lizard:settle" (figure),
// "selection:changed" (lizard | null).
export class ShellScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.on("lizard:arrived", (figure) => this.hideIfDone(figure));
    // Done for the turn where it stands (a bot - see BotScenario).
    this.on("lizard:settle", (figure) => this.hideIfDone(figure));
    this.on("selection:changed", (lizard) => this.comeOut(lizard));
  }

  // Not a burrower about to dig in instead (see BurrowScenario).
  hideIfDone(figure) {
    const { lizard } = figure;
    if (!lizard?.hasShell || lizard.stepsLeft > STEPS_EPSILON) return;
    if (BurrowScenario.willDig(figure)) return;
    lizard.setInShell(this.game.app, true);
  }

  comeOut(lizard) {
    if (!lizard?.inShell) return;
    if (lizard.stepsLeft < lizard.maxSteps - STEPS_EPSILON) return;
    lizard.setInShell(this.game.app, false);
  }
}
