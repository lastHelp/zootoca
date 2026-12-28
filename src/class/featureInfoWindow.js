import { FeatureInfoCard } from "./featureInfoCard.js";

// Default look of a FeatureInfoWindow - anything passed to the
// constructor's `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  width: 280,
  // A bit see-through, the field showing faintly behind it.
  alpha: 0.92,
  backgroundAlpha: 0.72,
  // Gap between the thing it tells about and the window, and round the
  // screen's edges.
  gap: 16,
  margin: 12,
  fadeMs: 150,
  // Ticker for the fade in (app.ticker) - without one it just shows.
  ticker: null,
};

// A small window telling what a feature does - the same card the lizard
// property screen shows for a focused token (see FeatureInfoCard), only
// smaller and a bit see-through - set beside whatever it's about (see
// open). While it's open a click anywhere closes it, and goes no further:
// an invisible layer over the whole screen catches it, so it never moves a
// lizard or presses a button on the way. Its `view` goes over the panels.
export class FeatureInfoWindow {
  constructor(Container, Graphics, Text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.width = 0;
    this.height = 0;
    this.fade = null;
    this.view = new Container();
    this.view.visible = false;
    this.catcher = new Container();
    this.catcher.eventMode = "static";
    this.catcher.hitArea = { contains: () => true };
    this.catcher.on("pointertap", () => this.close());
    this.card = new FeatureInfoCard(Container, Graphics, Text, {
      titleSize: 18,
      textSize: 14,
      padding: 14,
      cornerRadius: 10,
      backgroundAlpha: this.options.backgroundAlpha,
      hint: "Click anywhere to close",
    });
    this.view.addChild(this.catcher, this.card.view);
  }

  get isOpen() {
    return this.view.visible;
  }

  // Shows `feature` (see FeatureInfoCard.fill) beside `spot` ({ x, y,
  // size } on the screen - the size across of what it's about): to its
  // right, its middle level with it, kept on the screen. `foodIcon` goes
  // before the food line.
  open(feature, spot, foodIcon = null) {
    const { width, gap, margin } = this.options;
    this.card.fill(feature, width, foodIcon);
    const card = this.card.view;
    const height = card.height;
    const x = Math.min(
      spot.x + spot.size / 2 + gap,
      this.width - width - margin,
    );
    const y = Math.min(
      Math.max(spot.y - height / 2, margin),
      this.height - height - margin,
    );
    card.position.set(Math.max(x, margin), Math.max(y, margin));
    this.view.visible = true;
    this.fadeIn();
  }

  close() {
    this.stopFade();
    this.view.visible = false;
  }

  destroy() {
    this.close();
    this.view.destroy({ children: true });
  }

  // A screen of `width` x `height`: a window open for the old one closes.
  layout(width, height) {
    this.width = width;
    this.height = height;
    this.close();
  }

  fadeIn() {
    this.stopFade();
    const { ticker, fadeMs, alpha } = this.options;
    if (!ticker) {
      this.view.alpha = alpha;
      return;
    }
    let elapsed = 0;
    this.view.alpha = 0;
    this.fade = (tick) => {
      elapsed += tick.deltaMS;
      const t = Math.min(elapsed / fadeMs, 1);
      this.view.alpha = alpha * t;
      if (t >= 1) this.stopFade();
    };
    ticker.add(this.fade);
  }

  stopFade() {
    if (!this.fade) return;
    this.options.ticker?.remove(this.fade);
    this.fade = null;
  }
}
