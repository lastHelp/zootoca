import { Scenario } from "../core/scenario.js";
import { NewGameTap } from "../helpers/newGame.js";

// What the main screen's buttons do: "Continue" opens the field with the
// saved game (see SaveScenario, which loads it from the storage), "New game"
// wipes the storage and opens a fresh field - with a saved game that takes
// a second tap (see NewGameTap). "Tutorial" opens the tutorial (see
// TutorialScenario) - one left halfway first asks whether to go on with it or
// start it over. The title's eyes follow the pointer.
export class MainScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const {
      state,
      view,
      logo,
      newGameButton,
      continueButton,
      tutorialButton,
      resumeTutorialButton,
      restartTutorialButton,
      backButton,
      soundButton,
    } = game;

    // The sound switch shows and flips the music's mute.
    const { music } = state;
    soundButton.setMuted(music?.muted ?? true);
    soundButton.options.onTap = () => music?.toggle();
    if (music) this.onRevert(music.onChange((muted) => soundButton.setMuted(muted)));

    continueButton.options.onTap = () => state.openScene?.("field");

    const newGame = new NewGameTap(state, newGameButton);
    newGameButton.options.onTap = () => newGame.tap();
    this.onRevert(() => newGame.cancel());

    tutorialButton.options.onTap = () => this.openTutorial();
    resumeTutorialButton.options.onTap = () => state.openScene?.("tutorial");
    restartTutorialButton.options.onTap = () => this.restartTutorial();
    backButton.options.onTap = () => game.showMenu("main");

    this.listen(view, "globalpointermove", (event) =>
      logo.setPointer(event.global.x, event.global.y),
    );
  }

  openTutorial() {
    const { state, showMenu } = this.game;
    if (state.tutorialSaves?.load() != null) showMenu("tutorial");
    else state.openScene?.("tutorial");
  }

  restartTutorial() {
    const { state } = this.game;
    state.tutorialSaves?.clear();
    state.openScene?.("tutorial");
  }
}
