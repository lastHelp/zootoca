import { createRandom } from "../helpers/random.js";
import {
  STONE_COLOR,
  STONE_EDGE_COLOR,
  drawStoneHexagon,
  getStoneTone,
} from "../helpers/stone.js";

// Default look of a BoardLoader - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  // Size of the hexagon as a part of the screen's shorter side - so it is
  // as big on a phone as on a desktop.
  sizeRatio: 0.13,
  backdropColor: 0x2b1812,
  backdropAlpha: 0.72,
  // The running line: its color, its width (part of the hexagon's radius),
  // how long it is (part of the outline) and how long one lap takes.
  lineColor: 0xffeb3b,
  lineWidthRatio: 0.07,
  lineLength: 0.28,
  lapMs: 1400,
  // How quickly the whole loader fades in and out.
  fadeMs: 180,
  seed: 1729,
  // Ticker driving the line (app.ticker). Required.
  ticker: null,
};

// Corners of a pointy-top hexagon of `radius` around (0, 0).
const corners = (radius) =>
  Array.from({ length: 6 }, (_, corner) => {
    const angle = Math.PI / 6 + (corner * Math.PI) / 3;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });

// A point `along` (0..1) the way round a hexagon's outline.
const pointOnOutline = (points, along) => {
  const position = (((along % 1) + 1) % 1) * 6;
  const side = Math.floor(position);
  const [x1, y1] = points[side % 6];
  const [x2, y2] = points[(side + 1) % 6];
  const t = position - side;
  return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
};

// A stone hexagon - cut like the feature tokens, see helpers/stone.js - in
// the middle of the screen, with a bright line running round its edge, over
// a dim backdrop that also holds the pointer still. Shown while the game
// draws its interface anew (the first time, and whenever the screen's size
// or orientation changes). Its `view` goes over everything on the stage;
// layout(width, height) fits it to a screen, so call it on every resize.
export class BoardLoader {
  constructor(Container, Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.Graphics = Graphics;
    this.view = new Container();
    this.view.visible = false;
    this.view.alpha = 0;
    // Holds taps and drags back from what's underneath while it is shown.
    this.view.eventMode = "static";
    this.view.cursor = "wait";

    this.backdrop = new Graphics();
    this.slab = new Graphics();
    this.line = new Graphics();
    this.view.addChild(this.backdrop, this.slab, this.line);

    this.radius = 0;
    this.isShown = false;
    this.elapsed = 0;
    this.update = (ticker) => this.tick(ticker.deltaMS);
    this.options.ticker?.add(this.update);
  }

  // Fits the loader to a screen of `width` x `height`.
  layout(width, height) {
    const { backdropColor, backdropAlpha, sizeRatio, seed } = this.options;
    this.radius = Math.min(width, height) * sizeRatio;
    this.backdrop
      .clear()
      .rect(0, 0, width, height)
      .fill({ color: backdropColor, alpha: backdropAlpha });
    this.view.hitArea = { contains: () => true };

    const random = createRandom(seed);
    const tone = getStoneTone(STONE_COLOR, random);
    this.slab.clear();
    drawStoneHexagon(this.slab, this.radius, random, {
      tone,
      edgeColor: STONE_EDGE_COLOR,
    });
    this.slab.position.set(width / 2, height / 2);
    this.line.position.set(width / 2, height / 2);
    this.drawLine();
  }

  show() {
    this.isShown = true;
    this.view.visible = true;
  }

  hide() {
    this.isShown = false;
  }

  tick(deltaMS) {
    const { fadeMs, lapMs } = this.options;
    const target = this.isShown ? 1 : 0;
    if (this.view.alpha !== target) {
      const step = deltaMS / fadeMs;
      this.view.alpha =
        target > this.view.alpha
          ? Math.min(target, this.view.alpha + step)
          : Math.max(target, this.view.alpha - step);
    }
    if (!this.isShown && this.view.alpha === 0) {
      this.view.visible = false;
      return;
    }
    this.elapsed = (this.elapsed + deltaMS) % lapMs;
    this.drawLine();
  }

  // The line's head moves round the outline; its tail thins and fades
  // behind it.
  drawLine() {
    const { lineColor, lineWidthRatio, lineLength, lapMs } = this.options;
    const points = corners(this.radius * 0.94);
    const head = this.elapsed / lapMs;
    const width = this.radius * lineWidthRatio;
    const pieces = 14;
    this.line.clear();
    for (let piece = 0; piece < pieces; piece += 1) {
      const from = head - (lineLength * (piece + 1)) / pieces;
      const to = head - (lineLength * piece) / pieces;
      const fade = 1 - piece / pieces;
      const [x1, y1] = pointOnOutline(points, from);
      const [x2, y2] = pointOnOutline(points, to);
      this.line.moveTo(x1, y1);
      // A hexagon's corner inside the piece - keep the line on the outline.
      const firstSide = Math.floor((((from % 1) + 1) % 1) * 6);
      const lastSide = Math.floor((((to % 1) + 1) % 1) * 6);
      if (firstSide !== lastSide) {
        const [cx, cy] = points[(firstSide + 1) % 6];
        this.line.lineTo(cx, cy);
      }
      this.line
        .lineTo(x2, y2)
        .stroke({
          width: width * (0.4 + 0.6 * fade),
          color: lineColor,
          alpha: fade,
          cap: "round",
          join: "round",
        });
    }
  }

  destroy() {
    this.options.ticker?.remove(this.update);
    this.view.destroy({ children: true });
  }
}
