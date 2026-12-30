import { createLabel } from "../helpers/labels.js";
import { ScoreButton } from "./scoreButton.js";

const WIDTH = 460;
const HEIGHT = 300;
const BUTTON = { width: 196, height: 54, fontSize: 19 };

// The end of the tutorial: a word of congratulation in the middle of the
// screen, and where to go from there - newGameButton and menuButton (what
// they do is up to TutorialScenario). Nothing gets through to the board
// under it. Its `view` goes over everything.
export class TutorialFinish {
  constructor(Container, Graphics, Text, { ticker }) {
    this.view = new Container();
    this.view.visible = false;
    this.view.eventMode = "static";
    this.view.hitArea = { contains: () => true };
    this.shade = new Graphics();
    this.card = new Container();
    const background = new Graphics()
      .roundRect(-WIDTH / 2, -HEIGHT / 2, WIDTH, HEIGHT, 18)
      .fill({ color: 0x14110d, alpha: 0.94 })
      .stroke({ width: 3, color: 0xffd54a });
    const label = (text, y, size, bold) => {
      const line = createLabel(Text, text, {
        size,
        bold,
        wrapWidth: WIDTH - 60,
      });
      line.style.align = "center";
      line.position.set(0, y);
      return line;
    };
    const makeButton = (text, x, colors = {}) => {
      const button = new ScoreButton(Container, Graphics, Text, {
        ...BUTTON,
        label: text,
        ticker,
        ...colors,
      });
      button.view.position.set(x, 88);
      return button;
    };
    this.newGameButton = makeButton("New game", -108);
    this.menuButton = makeButton("Main menu", 108, {
      rimColor: 0x7a4a0c,
      baseColor: 0xe0922a,
      lightColor: 0xffd48a,
    });
    this.card.addChild(
      background,
      label("Congratulations!", -98, 34, true),
      label(
        "You've finished the tutorial. Your lizards are in good hands - enjoy the game!",
        -24,
        18,
        false,
      ),
      this.newGameButton.view,
      this.menuButton.view,
    );
    this.view.addChild(this.shade, this.card);
  }

  open() {
    this.view.visible = true;
  }

  layout(width, height) {
    this.shade
      .clear()
      .rect(0, 0, width, height)
      .fill({ color: 0x000000, alpha: 0.5 });
    this.card.position.set(width / 2, height / 2);
  }

  destroy() {
    this.newGameButton.destroy();
    this.menuButton.destroy();
    this.view.destroy({ children: true });
  }
}
