import { LANGUAGE_KEY, tr } from "../core/i18n.js";
import { TUTORIAL_KEY, clearGameStorage } from "../core/memento.js";
import { MUTED_KEY } from "../core/music.js";
import { BEST_SCORE_KEY } from "./score.js";
import { HISTORY_KEY } from "./stats.js";

// How long a "New game" button waits for the tap that confirms it when it
// would throw a saved game away.
const CONFIRM_MS = 3000;

// Wipes the saved game and opens a fresh field. The best score, the stats,
// the mute and language choices and the tutorial's progress stay.
export const startNewGame = (state) => {
  state.saves?.clear();
  clearGameStorage([
    BEST_SCORE_KEY,
    HISTORY_KEY,
    LANGUAGE_KEY,
    MUTED_KEY,
    TUTORIAL_KEY,
  ]);
  state.openScene?.("field");
};

// What a "New game" button does (the main screen's, the end of the
// tutorial's): starts one - but with a saved game to lose, only on a second
// tap within CONFIRM_MS, the button asking for it meanwhile.
export class NewGameTap {
  constructor(state, button) {
    this.state = state;
    this.button = button;
    // Running while it waits for the confirming tap.
    this.timer = null;
  }

  tap() {
    const hasSave = this.state.saves?.load() != null;
    if (hasSave && !this.timer) this.askToConfirm();
    else {
      this.cancel();
      startNewGame(this.state);
    }
  }

  askToConfirm() {
    this.button.setLabel(tr("menu.eraseAndStart"));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.button.setLabel(tr("menu.newGame"));
    }, CONFIRM_MS);
  }

  cancel() {
    clearTimeout(this.timer);
    this.timer = null;
  }
}
