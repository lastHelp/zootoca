import { SaveScenario } from "./saveScenario.js";

// Keeps the tutorial's progress the way SaveScenario keeps a game's - but
// with a caretaker of its own (state.tutorialSaves), so the player's real
// game is never touched, whatever happens here.
//
// Listens to: "tutorial:finished" - nothing to come back to any more.
export class TutorialSaveScenario extends SaveScenario {
  apply(game) {
    super.apply(game);
    this.on("tutorial:finished", () => this.forget());
  }

  get saves() {
    return this.game.state.tutorialSaves;
  }

  // ?seed= is about the real map.
  startsAfresh() {
    return false;
  }

  forget() {
    this.stopSaving();
    this.saves.clear();
  }
}
