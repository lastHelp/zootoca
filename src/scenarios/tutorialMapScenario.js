import { Terrain } from "../helpers/terrain.js";
import { MapScenario } from "./mapScenario.js";

// The tutorial's map: steppe all over, so wherever the first lizard hatches
// it's on steppe with steppe round it - and not a single insect, but the
// ones TutorialScenario puts there.
export class TutorialMapScenario extends MapScenario {
  rollTerrain(tiles, options) {
    return super
      .rollTerrain(tiles, options)
      .map((tile) => ({ ...tile, terrain: Terrain.STEPPE }));
  }

  rollFoodOn() {
    return 0;
  }

  // No other map halfway through the lesson.
  rerollMap() {}
}
