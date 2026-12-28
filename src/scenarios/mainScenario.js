import { Scenario } from "../core/scenario.js";
import { clearGameStorage } from "../core/memento.js";
import { BEST_SCORE_KEY } from "../helpers/score.js";
import { HISTORY_KEY } from "../helpers/stats.js";
import { MUTED_KEY } from "../core/music.js";

// How long "New game" waits for the tap that confirms it when it would
// throw a saved game away.
const CONFIRM_MS = 3000;

// What the main screen's buttons do: "Continue" opens the field with the
// saved game (see SaveScenario, which loads it from the storage), "New game"
// wipes the storage and opens a fresh field - with a saved game that takes
// a second tap within CONFIRM_MS. The title's eyes follow the pointer.
export class MainScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const {
      state,
      view,
      logo,
      newGameButton,
      continueButton,
      soundButton,
    } = game;

    // The sound switch shows and flips the music's mute.
    const { music } = state;
    soundButton.setMuted(music?.muted ?? true);
    soundButton.options.onTap = () => music?.toggle();
    if (music) this.onRevert(music.onChange((muted) => soundButton.setMuted(muted)));

    continueButton.options.onTap = () => state.openScene?.("field");

    // Running while "New game" waits for its confirming tap.
    this.confirmTimer = null;
    newGameButton.options.onTap = () => this.tapNewGame();
    this.onRevert(() => clearTimeout(this.confirmTimer));

    this.listen(view, "globalpointermove", (event) =>
      logo.setPointer(event.global.x, event.global.y),
    );
  }

  // The first tap only asks, if there's a saved game to lose.
  tapNewGame() {
    if (this.game.hasSave && !this.confirmTimer) this.askToConfirm();
    else this.startNewGame();
  }

  askToConfirm() {
    const { newGameButton } = this.game;
    newGameButton.setLabel("Erase and start?");
    this.confirmTimer = setTimeout(() => {
      this.confirmTimer = null;
      newGameButton.setLabel("New game");
    }, CONFIRM_MS);
  }

  startNewGame() {
    const { state } = this.game;
    clearTimeout(this.confirmTimer);
    this.confirmTimer = null;
    state.saves?.clear();
    // The best score, the stats and the mute choice stay.
    clearGameStorage([BEST_SCORE_KEY, HISTORY_KEY, MUTED_KEY]);
    state.openScene?.("field");
  }
}
