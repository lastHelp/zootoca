import { StarvationScenario } from "./starvationScenario.js";

// Hunger in the tutorial: a lizard that hasn't eaten its fill is let off -
// it lives on, hungry, or there would be nobody left to teach with. The
// player is told what would have happened (see TutorialScenario).
//
// Emits: "tutorial:spared" (lizard).
export class TutorialStarvationScenario extends StarvationScenario {
  famine(figure) {
    const { lizard } = figure;
    if (!lizard.isFull) this.emit("tutorial:spared", lizard);
    this.emit("lizard:makeHungry", lizard);
    return true;
  }
}
