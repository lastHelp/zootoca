import { tr } from "../core/i18n.js";
import { BodySpine } from "./bodySpine.js";

// Default look of a ScoreCard - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  width: 310,
  height: 108,
  // The lizard's tile, at the card's left.
  tileRadius: 45,
  padding: 12,
  backgroundColor: 0x000000,
  backgroundAlpha: 0.62,
  barHeight: 12,
  barColor: 0x7bd13f,
  lostBarColor: 0x8a8a8a,
  barBackColor: 0xffffff,
  textColor: 0xffffff,
  // A lost lizard's card fades down to this.
  lostAlpha: 0.5,
  // The tile's corners, rounded off this much (a share of its radius).
  tileCornerRadius: 0.2,
};

// One lizard's line on the score screen (see ScoreScreen): its tile with it
// on, smaller than on the property screen and without the features, and
// beside it its score and a bar that fills with it - setProgress(0..1)
// plays it from nothing to the whole score. Knows nothing about lizards: it
// gets a picture, a tile and numbers (see the entry). Its `view` has its
// origin at the card's top-left corner.
//
// entry: { picture ({ texture, headY, tailY, halfWidth }, as
// Lizard.snapshotBody gives it), tile ({ getContext() }), score, text (the
// small line under the bar), lost (true for a dead lizard) }. `barMax` is
// the score the full bar stands for. The textures stay the caller's.
export class ScoreCard {
  constructor(Container, Graphics, Text, MeshRope, entry, barMax, options = {}) {
    this.Graphics = Graphics;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.entry = entry;
    this.barMax = Math.max(1, barMax);
    const { width, height, tileRadius, padding } = this.options;
    const isLost = entry.lost;

    this.view = new Container();
    this.view.alpha = isLost ? this.options.lostAlpha : 1;
    this.view.addChild(
      new Graphics()
        .roundRect(0, 0, width, height, 10)
        .fill({
          color: this.options.backgroundColor,
          alpha: this.options.backgroundAlpha,
        }),
    );

    // The tile and the lizard, in the lizard's local units scaled down to
    // the card's tile.
    this.stage = new Container();
    this.tileView = new Graphics(entry.tile.getContext());
    const local = this.tileView.getLocalBounds();
    const boundsHeight = local.maxY - local.minY;
    const scale = tileRadius / (boundsHeight / 2);
    const centerX = (local.minX + local.maxX) / 2;
    const centerY = (local.minY + local.maxY) / 2;
    const radius = boundsHeight / 2;
    this.tileMask = new Graphics()
      .roundPoly(
        centerX,
        centerY,
        radius,
        6,
        radius * this.options.tileCornerRadius,
      )
      .fill({ color: 0xffffff });
    this.tileView.mask = this.tileMask;
    const { picture } = entry;
    this.spine = new BodySpine(MeshRope, null, Container);
    this.spine.fit(picture.headY, picture.tailY);
    this.spine.bend(() => -Math.PI / 2);
    this.rope = new MeshRope({
      texture: picture.texture,
      points: this.spine.joints,
    });
    this.stage.addChild(this.tileView, this.tileMask, this.rope);
    this.stage.scale.set(scale);
    this.stage.position.set(-centerX * scale, -centerY * scale);
    const tileHolder = new Container();
    tileHolder.position.set(padding + tileRadius, height / 2);
    tileHolder.addChild(this.stage);
    this.view.addChild(tileHolder);

    // The score, the bar under it, and the small line under that.
    this.textX = padding * 2 + tileRadius * 2;
    this.barWidth = width - this.textX - padding;
    this.barY = height / 2 + 4;
    this.value = new Text({
      text: "0",
      style: this.textStyle(26, true),
    });
    this.value.position.set(this.textX, this.barY - 40);
    this.note = new Text({
      text: isLost ? tr("score.lost") : entry.text,
      style: this.textStyle(13, false),
    });
    this.note.alpha = 0.75;
    // Kept inside the card: a line longer than the bar is shrunk to its
    // width.
    if (this.note.width > this.barWidth) {
      this.note.scale.set(this.barWidth / this.note.width);
    }
    this.note.position.set(this.textX, this.barY + this.options.barHeight + 6);
    this.bar = new Graphics();
    this.view.addChild(this.bar, this.value, this.note);
    this.setProgress(0);
  }

  textStyle(size, bold) {
    return {
      fill: this.options.textColor,
      fontFamily: "Georgia, serif",
      fontSize: size,
      fontWeight: bold ? "bold" : "normal",
    };
  }

  // The score shown so far: `progress` (0..1) of the way from nothing to the
  // whole of it - the number counts up and the bar fills along with it.
  setProgress(progress) {
    const { barHeight, barColor, lostBarColor, barBackColor } = this.options;
    const score = this.entry.score * progress;
    this.value.text = String(Math.round(score));
    const rounding = barHeight / 2;
    this.bar
      .clear()
      .roundRect(this.textX, this.barY, this.barWidth, barHeight, rounding)
      .fill({ color: barBackColor, alpha: 0.18 });
    const filled = Math.min(1, score / this.barMax) * this.barWidth;
    if (filled > 0.5) {
      this.bar
        .roundRect(this.textX, this.barY, filled, barHeight, rounding)
        .fill({ color: this.entry.lost ? lostBarColor : barColor });
    }
  }

  // The tile's drawing changes when it's redrawn (see
  // LizardPropertyScreen.syncTile): the card switches over to the new one.
  update() {
    const context = this.entry.tile.getContext();
    if (this.tileView.context !== context) this.tileView.context = context;
  }

  destroy() {
    this.tileView.mask = null;
    // Only this view of the tile's drawing goes, and the rope - the
    // texture isn't ours.
    this.view.destroy({ children: true });
  }
}
