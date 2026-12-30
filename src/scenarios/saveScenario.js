import { LANGUAGE_KEY } from "../core/i18n.js";
import { Scenario } from "../core/scenario.js";
import { GameMemento, TUTORIAL_KEY, clearGameStorage } from "../core/memento.js";
import { BEST_SCORE_KEY } from "../helpers/score.js";
import { HISTORY_KEY } from "../helpers/stats.js";

// A while after the last change the progress is saved - again and again
// until nothing is mid-change.
const SAVE_DELAY_MS = 500;
const SAVE_EVENTS = [
  "field:changed",
  "lizard:ready",
  "lizard:arrived",
  "lizard:died",
  "lizard:steps",
  "turn:started",
];

// Saves the game's progress and brings it back (Memento, see
// core/memento.js): state.saves is the caretaker, the other scenarios are
// the originators.
//
// First of all the scenarios: on apply it loads the saved memento into
// game.memento, so each originator applied after it can start from its
// own part right away (the map from its seed, the tokens, the turn...).
// Whatever has to be heard by others (lizards hatching, tiles coming out
// of the fog) comes back on "memento:restore" (memento, wait), once every
// scenario is in place ("scene:ready") - still under the game's loader,
// which stays up until every promise handed to wait() is done.
//
// Saving: a while after anything changed (SAVE_EVENTS, any click) - and
// when the page is hidden - "memento:save" ({ put(key, part), busy() })
// collects the parts. Any originator mid-change (a lizard crawling, the bots'
// turn, a token flying...) calls busy() and the save waits for a quiet
// moment - so a save never catches the game halfway through anything.
//
// ?seed= in the URL starts that map afresh; "game:new" (the score screen's
// "New game") wipes everything the game keeps in localStorage but the
// best score and the stats. "game:leave"
// (the home button, see HomeScenario) saves at once, if it can, before the
// scene is closed.
//
// Listens to: "scene:ready", "game:new", "game:leave", SAVE_EVENTS.
// Emits: "memento:restore" (memento, wait), "memento:save" ({ put, busy }).
export class SaveScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { saves } = this;
    const fresh = this.startsAfresh();
    if (fresh) saves.clear();
    game.memento = fresh ? null : saves.load();
    this.timer = null;
    this.stopped = false;

    this.on("scene:ready", (wait) => {
      if (game.memento) this.emit("memento:restore", game.memento, wait);
    });
    // A new game starts clean: everything the game keeps in localStorage
    // goes - but the best score and every game's result (the stats).
    this.on("game:new", () => this.forget());
    this.on("game:leave", () => this.save());
    SAVE_EVENTS.forEach((event) => this.on(event, () => this.schedule()));
    this.listen(window, "pointerup", () => this.schedule());
    this.listen(window, "pagehide", () => this.save());
    this.listen(document, "visibilitychange", () => {
      if (document.hidden) this.save();
    });
    this.onRevert(() => clearTimeout(this.timer));
  }

  // The caretaker that keeps this game - the tutorial has one of its own
  // (see TutorialSaveScenario).
  get saves() {
    return this.game.state.saves;
  }

  // Whether to leave the saved game be and start another one.
  startsAfresh() {
    return new URLSearchParams(window.location.search).has("seed");
  }

  forget() {
    this.stopSaving();
    this.saves.clear();
    clearGameStorage([
      BEST_SCORE_KEY,
      HISTORY_KEY,
      LANGUAGE_KEY,
      TUTORIAL_KEY,
    ]);
  }

  stopSaving() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  schedule() {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.save()) this.schedule();
    }, SAVE_DELAY_MS);
  }

  // Collects every originator's part into a memento for the caretaker.
  // Returns false if one of them was mid-change - nothing saved then.
  save() {
    if (!this.game || this.stopped) return true;
    const { state } = this.game;
    const parts = {};
    let busy = state.field.claimedFigures.size > 0;
    this.emit("memento:save", {
      put: (key, part) => {
        parts[key] = part;
      },
      busy: () => {
        busy = true;
      },
    });
    if (busy) return false;
    this.saves.save(new GameMemento(parts));
    return true;
  }
}
