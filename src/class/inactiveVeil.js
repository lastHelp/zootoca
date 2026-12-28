import { RegionOutline } from "./regionOutline.js";

// The dark wash and stripes of the disabled look (tiles a lizard has seen
// but doesn't see any more, Figure.setDisabled) - laid over those tiles as
// one shape with smooth, rounded corners (a filled RegionOutline, like the
// fog), instead of tile by tile, so the edge between active and inactive
// tiles is round rather than hexagonal. The tiles themselves only turn
// black and white (see Figure.draw, Figure.disabledOverlay).
//
// A tile fading in or out of the look (Figure.disabledAmount between 0 and
// 1) is drawn on its own, as a plain hexagon of that much wash, until its
// fade is done and it joins the shape - or leaves it.
//
// Follows each tile's current on-screen transform, so update() runs every
// frame after SceneCamera.update(), like the fog.

export class InactiveVeil {
  constructor(
    Container,
    Graphics,
    BlurFilter,
    sceneCamera,
    layout,
    cornerRadius,
    { dimColor, dimAlpha, hatch, hatchColor, hatchAlpha },
  ) {
    this.view = new Container();
    this.sceneCamera = sceneCamera;
    this.dim = { color: dimColor, alpha: dimAlpha };
    this.hatchFill = (alpha) =>
      hatch && {
        texture: hatch,
        textureSpace: "global",
        color: hatchColor,
        alpha: hatchAlpha * alpha,
      };
    const fullyDisabled = (fig) => fig.disabledAmount >= 1;
    // The wash, blurred a little so its rounded edge is soft too.
    this.wash = new RegionOutline(
      Graphics,
      sceneCamera,
      layout,
      null,
      cornerRadius,
      {
        membership: fullyDisabled,
        getFill: () => this.dim,
      },
    );
    this.wash.view.filters = [new BlurFilter({ strength: 2 })];
    // The stripes, crisp - a blur would smear them away.
    this.stripes = new RegionOutline(
      Graphics,
      sceneCamera,
      layout,
      null,
      cornerRadius,
      {
        membership: fullyDisabled,
        getFill: () => this.hatchFill(1),
      },
    );
    this.fading = new Graphics();
    this.view.addChild(this.wash.view, this.stripes.view, this.fading);
    this.edgesByRadius = new Map();
  }

  getEdges(fig) {
    let edges = this.edgesByRadius.get(fig.radius);
    if (!edges) {
      edges = fig.getEdges();
      this.edgesByRadius.set(fig.radius, edges);
    }
    return edges;
  }

  update() {
    this.wash.update();
    this.stripes.update();
    const visible = this.sceneCamera.visibleFigures ?? this.sceneCamera.figures;
    const graphics = this.fading;
    graphics.clear();
    for (const fig of visible) {
      const amount = fig.disabledAmount;
      if (amount <= 0 || amount >= 1) continue;
      const { position, scale, skew, rotation } = fig.figure;
      const a = Math.cos(rotation + skew.y) * scale.x;
      const b = Math.sin(rotation + skew.y) * scale.x;
      const c = -Math.sin(rotation - skew.x) * scale.y;
      const d = Math.cos(rotation - skew.x) * scale.y;
      const points = [];
      for (const edge of this.getEdges(fig)) {
        points.push(
          position.x + a * edge.fromX + c * edge.fromY,
          position.y + b * edge.fromX + d * edge.fromY,
        );
      }
      graphics
        .poly(points)
        .fill({ color: this.dim.color, alpha: this.dim.alpha * amount });
      const stripes = this.hatchFill(amount);
      if (stripes) graphics.poly(points).fill(stripes);
    }
  }
}
