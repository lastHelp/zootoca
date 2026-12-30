import { Container, FillGradient, Graphics, Text } from "pixi.js";
import { Scene } from "../core/scene.js";
import { ScaleBackground } from "../class/scaleBackground.js";
import { ScoreButton } from "../class/scoreButton.js";
import { TitleLogo } from "../class/titleLogo.js";
import { SoundButton } from "../class/soundButton.js";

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

    const makeButton = (label, colors = {}) =>
      new ScoreButton(Container, Graphics, Text, {
        width: BUTTON_WIDTH,
        height: BUTTON_HEIGHT,
        fontSize: 24,
        label,
        ticker: app.ticker,
        ...colors,
      });
    const newGameButton = makeButton("New game", {
      rimColor: 0x7a4a0c,
      baseColor: 0xe0922a,
      lightColor: 0xffd48a,
    });
    const continueButton = makeButton("Continue");
    const tutorialButton = makeButton("Tutorial", BLUE);
    const resumeTutorialButton = makeButton("Resume tutorial");
    const restartTutorialButton = makeButton("Start over", BLUE);
    const backButton = makeButton("Back", {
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

    this.view.addChild(
      backdrop.view,
      logo.view,
      ...buttons.map((button) => button.view),
      soundButton.view,
    );

    const layout = (width, height) => {
      backdrop.layout(width, height);
      soundButton.view.position.set(width - SOUND_MARGIN, SOUND_MARGIN);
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
    };
  }
}
