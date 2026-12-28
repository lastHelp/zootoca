import { Scenario } from "../core/scenario.js";

// "G" toggles the "field is round" bulge effect on/off, for example to
// compare it against the plain grid. Remembered in state.sphericalEffect.
export class GlobeScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.listen(window, "keydown", (event) => {
      if (event.key.toLowerCase() === "g") this.toggle();
    });
  }

  toggle() {
    const { sceneCamera, state } = this.game;
    sceneCamera.toggleSphericalEffect();
    state.sphericalEffect = sceneCamera.sphericalEffectEnabled;
  }
}
