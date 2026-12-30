import { Container, Graphics, Text } from "pixi.js";
import { HomeButton } from "../class/homeButton.js";
import { TutorialFinish } from "../class/tutorialFinish.js";
import { TutorialHint } from "../class/tutorialHint.js";
import { FieldScene } from "./fieldScene.js";

// The field as it is in the game, with the tutorial's prompt, its last word
// and a way out of its own over it (see TutorialScenario).
export class TutorialScene extends FieldScene {
  async build(app, state) {
    const world = await super.build(app, state);
    const { ticker } = app;
    const tutorialHint = new TutorialHint(Container, Graphics, Text, {
      ticker,
    });
    const tutorialFinish = new TutorialFinish(Container, Graphics, Text, {
      ticker,
    });
    const tutorialExit = new HomeButton(Container, Graphics, { ticker });
    tutorialExit.view.visible = false;
    const layers = [tutorialExit, tutorialHint, tutorialFinish];
    layers.forEach((layer) => {
      this.view.addChild(layer.view);
      this.onClose(() => layer.destroy());
    });

    // After FieldScene's own layout - the house is in its place by then.
    const layout = (width, height) => {
      tutorialExit.view.position.copyFrom(world.homeButton.view.position);
      tutorialHint.layout(width, height);
      tutorialFinish.layout(width, height);
    };
    layout(app.screen.width, app.screen.height);
    app.renderer.on("resize", layout);
    this.onClose(() => app.renderer.off("resize", layout));
    return { ...world, tutorialHint, tutorialFinish, tutorialExit };
  }
}
