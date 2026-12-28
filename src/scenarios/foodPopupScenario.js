import { Scenario } from "../core/scenario.js";
import { isInPlayerView } from "../helpers/vision.js";

// How long after the green "+N" the yellow one (the fat) follows, ms.
const FAT_POPUP_DELAY_MS = 350;

// Shows how much a lizard has just eaten: "+N" floating up from its
// tile (see FoodPopups) on every "lizard:ate" - from FeedingScenario and
// BurrowScenario alike - what of it went into fat (see Lizard.eat) in
// yellow, just after.
//
// Listens to: "lizard:ate" (figure, amount).
export class FoodPopupScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.on("lizard:ate", (figure, amount) => this.showMeal(figure, amount));
  }

  // The lizard on `figure` has just eaten `amount`.
  showMeal(figure, amount) {
    const { state, foodPopups } = this.game;
    // What of it went into fat - counted up by Lizard.eat since the last
    // time.
    const { lizard } = figure;
    const fat = Math.min(amount, lizard?.fatGained ?? 0);
    if (lizard) lizard.fatGained = 0;
    if (amount <= 0) return;
    // A bot eating out of the player's sight goes unnoticed.
    if (lizard?.isBot && !isInPlayerView(figure, state.fogOfWar)) return;
    if (amount > fat) foodPopups.add(figure, amount - fat);
    if (fat > 0) {
      foodPopups.add(figure, fat, {
        fat: true,
        delayMs: amount > fat ? FAT_POPUP_DELAY_MS : 0,
      });
    }
  }
}
