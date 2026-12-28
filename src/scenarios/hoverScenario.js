import { Scenario } from "../core/scenario.js";

// Gold border on the tile under the pointer. While a token is being dragged
// ("drag:start" .. "drag:end") its shadow marks the target instead.
export class HoverScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { figureContainer, sceneCamera, lizardPanel, spawnPanel } = game;
    this.hoveredFigure = null;
    this.isDragging = false;

    this.listen(figureContainer, "pointermove", ({ global }) =>
      this.hover(sceneCamera.findFigureAt(global.x, global.y)),
    );

    const clearHover = () => this.clearHover();
    this.listen(figureContainer, "pointerleave", clearHover);
    // Moving from the field onto a panel never reaches figureContainer's
    // pointerleave (the panel isn't outside the canvas), so the last hovered
    // tile would otherwise stay gold underneath it.
    this.listen(lizardPanel.view, "pointerover", clearHover);
    this.listen(spawnPanel.view, "pointerover", clearHover);

    this.on("drag:start", () => {
      this.isDragging = true;
      this.clearHover();
    });
    this.on("drag:end", () => {
      this.isDragging = false;
    });
  }

  // The pointer is over `figure` now - or, with none, past the tiles.
  hover(figure) {
    if (this.isDragging || figure === this.hoveredFigure) return;
    this.clearHover();
    if (!figure) return;
    figure.setBorderColor(0xffd700); // Gold border on hover
    this.hoveredFigure = figure;
  }

  clearHover() {
    if (this.hoveredFigure) {
      this.hoveredFigure.resetBorderColor();
      this.hoveredFigure = null;
    }
  }
}
