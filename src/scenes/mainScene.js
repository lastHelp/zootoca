import { getNextLanguage, tr } from "../core/i18n.js";
import { Container, FillGradient, Graphics, Text } from "pixi.js";
import { Scene } from "../core/scene.js";
import { ScaleBackground } from "../class/scaleBackground.js";
import { ScoreButton } from "../class/scoreButton.js";
import { TitleLogo } from "../class/titleLogo.js";
import { SoundButton } from "../class/soundButton.js";

// Each language by its own name.
const LANGUAGE_NAMES = { en: "English", uk: "Українська" };
// The tutorial's buttons.
const BLUE = { rimColor: 0x1d4468, baseColor: 0x3a86c2, lightColor: 0xa6d8f7 };
const BUTTON_WIDTH = 230;
const BUTTON_HEIGHT = 58;
const BUTTON_GAP = 22;
// The title takes at most this share of the screen's width.
const TITLE_WIDTH_SHARE = 0.92;
const TITLE_MAX_SCALE = 1.5;
// The sound switch sits in the top-right corner, this far from the edges.
const SOUND_MARGIN = 46;
// The language switch is to the left of it.
const LANGUAGE_BUTTON = { width: 150, height: 44, fontSize: 17 };
const LANGUAGE_GAP = 56;

// The first screen: the game's title on green lizard skin (the same
// backdrop as the lizard property screen), "Continue" (only when there is
// a saved game), "New game" and "Tutorial" under it - or, in their place, the
// tutorial's own menu for one left halfway (see showMenu). What the buttons
// do is up to the scenarios (see MainScenario).
export class MainScene extends Scene {
  async build(app, state) {
    const hasSave = state.saves?.load() != null;
    this.view.eventMode = "static";

    const backdrop = new ScaleBackground(Graphics);
    const logo = new TitleLogo(Container, Graphics, FillGradient, {
      ticker: app.ticker,
    });
    this.onClose(() => logo.destroy());

    // The button and the key of its label (see relabel).
    const labels = new Map();
    const makeButton = (key, colors = {}) => {
      const button = new ScoreButton(Container, Graphics, Text, {
        width: BUTTON_WIDTH,
        height: BUTTON_HEIGHT,
        fontSize: 24,
        label: tr(key),
        ticker: app.ticker,
        ...colors,
      });
      labels.set(button, key);
      return button;
    };
    const newGameButton = makeButton("menu.newGame", {
      rimColor: 0x7a4a0c,
      baseColor: 0xe0922a,
      lightColor: 0xffd48a,
    });
    const continueButton = makeButton("menu.continue");
    const tutorialButton = makeButton("menu.tutorial", BLUE);
    const resumeTutorialButton = makeButton("menu.resumeTutorial");
    const restartTutorialButton = makeButton("menu.startOver", BLUE);
    const backButton = makeButton("menu.back", {
      rimColor: 0x4a3a30,
      baseColor: 0x8a7364,
      lightColor: 0xd8c4b4,
    });
    // The buttons of each menu, top to bottom.
    const menus = {
      main: [...(hasSave ? [continueButton] : []), newGameButton, tutorialButton],
      tutorial: [resumeTutorialButton, restartTutorialButton, backButton],
    };
    const buttons = [
      continueButton,
      newGameButton,
      tutorialButton,
      resumeTutorialButton,
      restartTutorialButton,
      backButton,
    ];
    this.onClose(() => buttons.forEach((button) => button.destroy()));
    let rows = menus.main;

    const soundButton = new SoundButton(Container, Graphics, {
      ticker: app.ticker,
    });
    this.onClose(() => soundButton.destroy());

    // Named after the language it switches to, in that language.
    const languageButton = new ScoreButton(Container, Graphics, Text, {
      ...LANGUAGE_BUTTON,
      label: LANGUAGE_NAMES[getNextLanguage()],
      ticker: app.ticker,
      ...BLUE,
    });
    this.onClose(() => languageButton.destroy());
    // Every label again, in the language it is now.
    const relabel = () => {
      labels.forEach((key, button) => button.setLabel(tr(key)));
      languageButton.setLabel(LANGUAGE_NAMES[getNextLanguage()]);
    };

    this.view.addChild(
      backdrop.view,
      logo.view,
      ...buttons.map((button) => button.view),
      soundButton.view,
      languageButton.view,
    );

    const layout = (width, height) => {
      backdrop.layout(width, height);
      soundButton.view.position.set(width - SOUND_MARGIN, SOUND_MARGIN);
      languageButton.view.position.set(
        width - SOUND_MARGIN - LANGUAGE_GAP - LANGUAGE_BUTTON.width / 2,
        SOUND_MARGIN,
      );
      const { left, right, top, bottom } = logo.extent;
      const fitWidth = logo.width + left + right;
      const scale = Math.min(
        TITLE_MAX_SCALE,
        (width * TITLE_WIDTH_SHARE) / fitWidth,
        (height * 0.42) / (logo.height + top + bottom),
      );
      logo.view.scale.set(scale);
      // The extras (tails, tongue...) are lopsided - center what's visible.
      logo.view.position.set(
        width / 2 + ((left - right) / 2) * scale,
        height * 0.27 + ((top - bottom) / 2) * scale,
      );
      const buttonsTop = Math.max(height * 0.5, logo.view.y + (logo.height / 2 + bottom) * scale + 50);
      rows.forEach((button, row) => {
        button.view.position.set(
          width / 2,
          buttonsTop + BUTTON_HEIGHT / 2 + row * (BUTTON_HEIGHT + BUTTON_GAP),
        );
      });
    };
    // Puts the buttons of the menu called `name` under the title.
    const showMenu = (name) => {
      rows = menus[name];
      buttons.forEach((button) => {
        button.view.visible = rows.includes(button);
      });
      layout(app.screen.width, app.screen.height);
    };
    showMenu("main");
    app.renderer.on("resize", layout);
    this.onClose(() => app.renderer.off("resize", layout));

    return {
      hasSave,
      logo,
      newGameButton,
      continueButton,
      tutorialButton,
      resumeTutorialButton,
      restartTutorialButton,
      backButton,
      showMenu,
      soundButton,
      languageButton,
      relabel,
    };
  }
}
