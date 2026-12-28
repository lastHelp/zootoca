import { Scenario } from "../core/scenario.js";
import { TURNS_PER_PHASE, phaseOfTurn } from "../helpers/turns.js";
import { FOOD_REGROW_EVERY_TURNS } from "../settings.js";

// Fewer steps than this left counts as none (step costs can be fractions,
// see Lizard.stepCost).
const STEPS_EPSILON = 1e-9;

// Turns: the "Next" button (game.nextButton) shows up once no lizard on
// the field has a step left (Lizard.stepsLeft) - there's nothing to do but
// go on - and gives every lizard its steps back (Lizard.refillSteps) for the
// next turn, which hides it again - and picks the first lizard in the
// panel's list to go on with, flying the camera over to it like clicking
// its avatar would ("lizard:focus"). Only the player's lizards count - bots
// (see BotScenario) take their turn in between: "Next" first lets every
// scenario that wants to ("turn:bots", with a `wait(promise)` to hand back
// what it's doing) play out, and the player's lizards get their steps back
// once all of that is done. The button stays down meanwhile. There is no
// famine for everyone at once: every lizard lives out phases of its own,
// see StarvationScenario ("turn:started" counts its turns). The phase
// counter (game.phaseCounter) shows which phase the game is in
// (phaseOfTurn).
//
// Listens to: "lizard:steps" (lizard), "lizard:ready" (figure),
// "lizard:hunger" (lizard).
// Every FOOD_REGROW_EVERY_TURNS-th "Next" the food grows back too
// ("turn:regrow"), before the bots go.
//
// Every "Next" starts with "turn:started" - before the bots
// (torn-off tails grow back, see TailScenario).
//
// Emits: "turn:started", "turn:phase" (the phase that ended), "turn:regrow", "turn:bots" (wait), "lizard:steps" (lizard), "field:changed",
// "lizard:focus" (lizard).
export class TurnScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // The bots are taking their turn - see nextTurn.
    this.botsPlaying = false;
    // How many times "Next" has been clicked.
    this.turns = 0;
    // Originator (see SaveScenario): "t" = turns. Never saved mid-turn.
    this.turns = game.memento?.get("t") ?? 0;
    this.on("memento:save", ({ put, busy }) => {
      if (this.botsPlaying) busy();
      put("t", this.turns);
    });
    this.listen(game.nextButton.view, "pointertap", () => this.nextTurn());
    this.on("lizard:steps", () => this.updateButton());
    // A new lizard comes with its steps, and a new feature (legs, wings...)
    // may add some - see Lizard.maxSteps.
    this.on("lizard:ready", () => this.updateButton());
    this.on("lizard:hunger", () => this.updateButton());
    this.updateButton();
    this.game.phaseCounter.setPhase(phaseOfTurn(this.turns));
    this.updateLiquid();
  }

  // The "Next" button's liquid is how much of the game's phase is left:
  // full for the phase's first turn, a TURNS_PER_PHASE-th less with each
  // one, the last turn on its final share. When a phase has just ended the
  // new one starts full - after the vessel has drained empty.
  updateLiquid() {
    const turn = this.turns % TURNS_PER_PHASE;
    this.game.nextButton.setLiquid(
      (TURNS_PER_PHASE - turn) / TURNS_PER_PHASE,
      {
        drainFirst: this.turns > 0 && turn === 0,
      },
    );
  }

  // The player's lizards on the field (no bots) - a crawling one counts as
  // on its destination.
  getLizards() {
    return this.game.figures
      .filter((figure) => figure.lizard && !figure.lizard.isBot)
      .map((figure) => figure.lizard);
  }

  async nextTurn() {
    if (this.botsPlaying) return;
    this.botsPlaying = true;
    this.updateButton();
    this.turns += 1;
    this.updateLiquid();
    this.emit("turn:started");
    this.game.phaseCounter.setPhase(phaseOfTurn(this.turns));
    if (this.turns % FOOD_REGROW_EVERY_TURNS === 0) this.emit("turn:regrow");
    // The phase that has just ended - the bots grow and hatch for it (see
    // BotScenario).
    if (this.turns % TURNS_PER_PHASE === 0) {
      this.emit("turn:phase", this.turns / TURNS_PER_PHASE);
    }
    const pending = [];
    this.emit("turn:bots", (promise) => pending.push(promise));
    await Promise.allSettled(pending);
    // Reverted while the bots were at it.
    if (!this.game) return;
    this.botsPlaying = false;
    this.getLizards().forEach((lizard) => {
      lizard.refillSteps();
      this.emit("lizard:steps", lizard);
    });
    // The selected lizard can reach further again.
    this.emit("field:changed");
    const first = this.game.lizardAvatars.getFirstLizard();
    if (first) this.emit("lizard:focus", first);
  }

  // Up only once there are lizards and none of them can move - and not
  // while the bots are taking their turn.
  updateButton() {
    const lizards = this.getLizards();
    this.game.nextButton.setShown(
      !this.botsPlaying &&
        lizards.length > 0 &&
        lizards.every((lizard) => lizard.stepsLeft <= STEPS_EPSILON),
    );
  }
}
