import { Scenario } from "../core/scenario.js";
import { getFeatureInfo } from "../helpers/featureInfo.js";
import { drawLeafhopper } from "../helpers/icons.js";

// The feature tokens' info window (game.featureInfoWindow): a double
// click on a feature token in the left panel ("token:inspect", see
// TokenScenario) opens it beside the token, telling what the feature does
// the way the lizard property screen does - its rules, its part in a
// fight, the food it costs. A click anywhere, Escape, or picking a token up
// closes it.
//
// Listens to: "token:inspect" ({ feature, slot }), "token:dragStart".
export class FeatureInfoScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { featureInfoWindow } = game;
    this.onRevert(() => featureInfoWindow.close());
    this.on("token:inspect", ({ feature, slot }) =>
      this.inspect(feature, slot.getGlobalCenter()),
    );
    this.on("token:dragStart", () => featureInfoWindow.close());
    this.listen(window, "keydown", (event) => {
      if (event.key === "Escape") featureInfoWindow.close();
    });
  }

  // Tells about `feature` beside its token, whose center is at screen point
  // `at` ({ x, y }).
  inspect(feature, at) {
    const { featureInfoWindow, tokenRadius } = this.game;
    featureInfoWindow.open(
      {
        ...getFeatureInfo(feature),
        // How much more food it makes a lizard need (see Lizard.hunger).
        hunger: feature.hunger ?? 0,
      },
      { x: at.x, y: at.y, size: tokenRadius * 2 },
      drawLeafhopper,
    );
  }
}
