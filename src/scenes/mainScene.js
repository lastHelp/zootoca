import { Container, FillGradient, Graphics, Text } from "pixi.js";
import { Scene } from "../core/scene.js";
import { ScaleBackground } from "../class/scaleBackground.js";
import { ScoreButton } from "../class/scoreButton.js";
import { TitleLogo } from "../class/titleLogo.js";
import { SoundButton } from "../class/soundButton.js";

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
// a saved game) and "New game" under it. What the buttons do is up to the
// scenarios (see MainScenario).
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
    continueButton.view.visible = hasSave;
    this.onClose(() => {
      newGameButton.destroy();
      continueButton.destroy();
    });

    const soundButton = new SoundButton(Container, Graphics, {
      ticker: app.ticker,
    });
    this.onClose(() => soundButton.destroy());

    this.view.addChild(
      backdrop.view,
      logo.view,
      continueButton.view,
      newGameButton.view,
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
      const rows = hasSave ? [continueButton, newGameButton] : [newGameButton];
      rows.forEach((button, row) => {
        button.view.position.set(
          width / 2,
          buttonsTop + BUTTON_HEIGHT / 2 + row * (BUTTON_HEIGHT + BUTTON_GAP),
        );
      });
    };
    layout(app.screen.width, app.screen.height);
    app.renderer.on("resize", layout);
    this.onClose(() => app.renderer.off("resize", layout));

    return {
      hasSave,
      logo,
      newGameButton,
      continueButton,
      soundButton,
    };
  }
}
