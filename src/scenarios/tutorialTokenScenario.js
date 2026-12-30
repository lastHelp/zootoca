import { TUTORIAL_REWARD, TUTORIAL_TOKENS } from "../helpers/tutorialSteps.js";
import { TokenScenario } from "./tokenScenario.js";

// The tutorial's tokens: always the same ones (TUTORIAL_TOKENS), going only
// where the step the tutorial is at lets them (game.tutorial, see
// TutorialScenario) - one used up some other way would leave the player with
// nothing to go on with.
export class TutorialTokenScenario extends TokenScenario {
  apply(game) {
    super.apply(game);
    // Which token is where - for TutorialScenario.
    game.tutorialTokens = this;
  }

  dealFaces() {
    return TUTORIAL_TOKENS.map((id) => this.faceOf(id));
  }

  faceOf(id) {
    return this.featureFaces.find(({ feature }) => feature?.id === id);
  }

  // The token a lizard earns - the one the lesson goes on with.
  pickFeatureFace() {
    return this.faceOf(TUTORIAL_REWARD);
  }

  // The slot of the token dealt with the feature `id` - used up or not.
  slotOf(id) {
    return this.slots.find(({ faces }) => faces[0].feature?.id === id) ?? null;
  }

  // Whether the token in `slot` shows its "+1".
  isPlusOne(slot) {
    return !slot.isEmpty && !slot.isFlipping && slot.face === this.spawnFace;
  }

  canSpawnOn(figure, slot) {
    return (
      super.canSpawnOn(figure, slot) &&
      this.game.tutorial.allowsDrop("hatch", slot, figure)
    );
  }

  canGrowOn(figure, feature) {
    return (
      super.canGrowOn(figure, feature) &&
      this.game.tutorial.allowsDrop("grow", this.slotOf(feature.id), figure)
    );
  }
}
