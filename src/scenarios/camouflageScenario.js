import { Scenario } from "../core/scenario.js";

// Lizards with camouflage (Lizard.canCamouflage): arriving on a tile
// ("lizard:arrived") they blend into its terrain - the body, and the
// lizard's avatar with it, takes on that ground's colors, every time it's a
// different kind of ground from the one they were on (see
// Lizard.camouflageTo). How see-through they are doesn't change - that
// happens once, when they get camouflage.
//
// Listens to: "lizard:arrived" (figure).
export class CamouflageScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.on("lizard:arrived", (figure) => this.blendIn(figure));
  }

  blendIn(figure) {
    const { lizard } = figure;
    if (!lizard?.canCamouflage) return;
    lizard.camouflageTo(this.game.app, figure.terrain);
  }
}
