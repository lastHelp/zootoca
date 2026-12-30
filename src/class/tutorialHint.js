import { tr } from "../core/i18n.js";
import { createLabel } from "../helpers/labels.js";
import { ScoreButton } from "./scoreButton.js";

// Default look of a TutorialHint - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  width: 290,
  padding: 14,
  cornerRadius: 12,
  titleSize: 18,
  textSize: 14,
  backgroundColor: 0x14110d,
  backgroundAlpha: 0.88,
  color: 0xffd54a,
  textColor: 0xffffff,
  // Between the bubble and what it points at - its tail fills it.
  gap: 20,
  // Round the screen's edges.
  margin: 12,
  // The rings round what it's about, breathing.
  ringWidth: 4,
  ringGrow: 7,
  ringMs: 1100,
  // The hand showing a drag: once along the way, then a pause.
  handMs: 1500,
  handPauseMs: 500,
  // After a tap that isn't let through (see nudge).
  nudgeMs: 450,
  nudgeReach: 9,
  fadeMs: 180,
  faintAlpha: 0.35,
  followRate: 14,
  // Ticker driving the button (app.ticker). Required.
  ticker: null,
};

const TAIL = 11; // half the tail's base

const overlap = (a, b) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

const centerOf = ({ x, y, width, height }) => ({
  x: x + width / 2,
  y: y + height / 2,
});

const easeInOut = (t) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

// The tutorial's prompt: a small bubble with a few words by the thing it's
// about, its tail pointing there, a breathing ring round each such thing,
// and - for something to be dragged - a hand showing the way. The player
// never has to stop for it: taps go right through, but for its "Got it"
// button (onRead), there only when there's nothing to do but read. Knows
// nothing of the game: it gets places on the screen, anew every frame, so it
// follows whatever moves. Its `view` goes over everything.
export class TutorialHint {
  constructor(Container, Graphics, Text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { titleSize, textSize, textColor, color, width, padding, ticker } =
      this.options;
    this.onRead = () => {};
    this.screen = { width: 0, height: 0 };
    this.shownKey = null;
    this.size = { width, height: 0 };
    // Which side of its thing the bubble is on.
    this.side = null;
    this.time = 0;
    this.handTime = 0;
    this.nudgedFor = null;

    this.view = new Container();
    this.view.visible = false;
    this.view.alpha = 0;
    this.rings = new Graphics();
    this.rings.eventMode = "none";
    this.hand = new Graphics()
      .circle(0, 0, 15)
      .fill({ color, alpha: 0.35 })
      .circle(0, 0, 8)
      .fill({ color: textColor, alpha: 0.9 })
      .stroke({ width: 2, color: 0x000000, alpha: 0.5 });
    this.hand.eventMode = "none";
    this.bubble = new Container();
    this.tail = new Graphics();
    this.background = new Graphics();
    const label = (size, bold, tint) => {
      const text = createLabel(Text, "", {
        size,
        bold,
        color: tint,
        wrapWidth: width - padding * 2,
      });
      text.anchor.set(0, 0);
      return text;
    };
    this.progress = label(12, false, color);
    this.title = label(titleSize, true, textColor);
    this.body = label(textSize, false, textColor);
    this.body.alpha = 0.85;
    [this.tail, this.background, this.progress, this.title, this.body].forEach(
      (part) => (part.eventMode = "none"),
    );
    this.button = new ScoreButton(Container, Graphics, Text, {
      width: 116,
      height: 38,
      fontSize: 16,
      label: tr("tutorial.gotIt"),
      ticker,
      tapDelayMs: 120,
      onTap: () => this.onRead(),
    });
    this.bubble.addChild(
      this.tail,
      this.background,
      this.progress,
      this.title,
      this.body,
      this.button.view,
    );
    this.view.addChild(this.rings, this.bubble, this.hand);
  }

  layout(width, height) {
    this.screen = { width, height };
    this.side = null;
  }

  // What it says - `progress` a small line over the title, `hasButton`
  // whether it waits for "Got it". The same again changes nothing.
  show(content) {
    const key = JSON.stringify(content);
    this.isShown = true;
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.fill(content);
    // A new prompt comes up in its place, it doesn't fly over there.
    this.view.alpha = 0;
    this.side = null;
    this.handTime = 0;
  }

  hide() {
    this.isShown = false;
    this.shownKey = null;
    this.view.visible = false;
    this.view.alpha = 0;
  }

  // A tap that wasn't let through: look here.
  nudge() {
    this.nudgedFor = 0;
  }

  fill({ progress, title, body, hasButton }) {
    const { width, padding, cornerRadius, color } = this.options;
    const { backgroundColor, backgroundAlpha } = this.options;
    let y = padding;
    const put = (label, text, gap) => {
      label.visible = Boolean(text);
      if (!text) return;
      label.text = text;
      label.position.set(padding, y);
      y += label.height + gap;
    };
    put(this.progress, progress, 0);
    put(this.title, title, 4);
    put(this.body, body, 4);
    this.button.view.visible = hasButton;
    if (hasButton) {
      const { height } = this.button.options;
      this.button.view.position.set(width / 2, y + 12 + height / 2);
      y += 12 + height + 4;
    }
    this.size = { width, height: y + padding - 4 };
    this.background
      .clear()
      .roundRect(0, 0, width, this.size.height, cornerRadius)
      .fill({ color: backgroundColor, alpha: backgroundAlpha })
      .stroke({ width: 2, color, alpha: 0.9 });
  }

  // Every frame while it's shown. `spots` - what it's about, places on the
  // screen ({ x, y, width, height, isRound, frame - the place of the whole
  // thing it's a part of, for the bubble not to cover }), the bubble by the
  // first one;
  // `path` - [from, to], the way of a drag, or null; `isFaint` - out of the
  // way for now.
  update(deltaMS, { spots, path = null, isFaint = false }) {
    const o = this.options;
    this.time += deltaMS;
    const isNew = !this.view.visible || this.view.alpha === 0;
    this.view.visible = true;
    const alpha = isFaint ? o.faintAlpha : 1;
    const change = deltaMS / o.fadeMs;
    this.view.alpha =
      this.view.alpha < alpha
        ? Math.min(alpha, this.view.alpha + change)
        : Math.max(alpha, this.view.alpha - change);
    this.drawRings(spots);
    this.moveHand(deltaMS, path);
    this.placeBubble(deltaMS, spots, path, isNew);
  }

  drawRings(spots) {
    const { ringWidth, ringGrow, ringMs, color } = this.options;
    const breath = (1 - Math.cos((this.time / ringMs) * Math.PI * 2)) / 2;
    this.rings.clear();
    spots.forEach((spot) => {
      const grow = ringGrow * breath;
      const { x, y } = centerOf(spot);
      if (spot.isRound) this.rings.circle(x, y, spot.width / 2 + grow);
      else {
        this.rings.roundRect(
          spot.x - grow,
          spot.y - grow,
          spot.width + grow * 2,
          spot.height + grow * 2,
          10,
        );
      }
      this.rings.stroke({ width: ringWidth, color, alpha: 1 - breath * 0.5 });
    });
  }

  moveHand(deltaMS, path) {
    this.hand.visible = Boolean(path);
    if (!path) return;
    const { handMs, handPauseMs } = this.options;
    this.handTime = (this.handTime + deltaMS) % (handMs + handPauseMs);
    const t = Math.min(this.handTime / handMs, 1);
    const [from, to] = path.map(centerOf);
    const eased = easeInOut(t);
    this.hand.position.set(
      from.x + (to.x - from.x) * eased,
      from.y + (to.y - from.y) * eased,
    );
    // Fades in as it picks the thing up, out once it's there.
    this.hand.alpha =
      t < 1
        ? Math.min(1, t * 6)
        : 1 - (this.handTime - handMs) / handPauseMs;
  }

  // Where the bubble would be on `side` of `spot`, kept on the screen.
  boxOn(side, spot) {
    const { gap, margin } = this.options;
    const { width, height } = this.size;
    const center = centerOf(spot);
    // Clear of the whole thing the spot is a part of.
    const frame = spot.frame ?? spot;
    const box = {
      right: { x: frame.x + frame.width + gap, y: center.y - height / 2 },
      left: { x: frame.x - gap - width, y: center.y - height / 2 },
      above: { x: center.x - width / 2, y: frame.y - gap - height },
      below: { x: center.x - width / 2, y: frame.y + frame.height + gap },
    }[side];
    return {
      x: clamp(box.x, margin, this.screen.width - width - margin),
      y: clamp(box.y, margin, this.screen.height - height - margin),
      width,
      height,
    };
  }

  // The side where it covers the least of what it's about (and of where a
  // drag goes) - the one it's on already if that's as good.
  pickSide(spots, path) {
    const inTheWay = [
      ...spots.map((spot) => spot.frame ?? spot),
      ...(path ?? []),
    ];
    const cost = (side) => {
      const box = this.boxOn(side, spots[0]);
      return (
        inTheWay.reduce((sum, spot) => sum + overlap(box, spot), 0) -
        (side === this.side ? 1 : 0)
      );
    };
    return ["right", "left", "above", "below"].reduce((best, side) =>
      cost(side) < cost(best) ? side : best,
    );
  }

  placeBubble(deltaMS, spots, path, isNew) {
    const { followRate, nudgeMs, nudgeReach, color } = this.options;
    const [spot] = spots;
    this.side = this.pickSide(spots, path);
    const box = this.boxOn(this.side, spot);
    const follow = isNew ? 1 : 1 - Math.exp((-followRate * deltaMS) / 1000);
    this.at ??= { x: box.x, y: box.y };
    this.at.x += (box.x - this.at.x) * follow;
    this.at.y += (box.y - this.at.y) * follow;
    let shake = 0;
    if (this.nudgedFor !== null) {
      this.nudgedFor += deltaMS;
      const t = this.nudgedFor / nudgeMs;
      if (t >= 1) this.nudgedFor = null;
      else shake = Math.sin(t * Math.PI * 6) * nudgeReach * (1 - t);
    }
    this.bubble.position.set(this.at.x + shake, this.at.y);

    // The tail: from the bubble's edge toward the thing.
    const { width, height } = this.size;
    const { x, y } = centerOf(spot);
    const { cornerRadius, gap } = this.options;
    const inset = cornerRadius + TAIL;
    const alongX = clamp(x - this.at.x, inset, width - inset);
    const alongY = clamp(y - this.at.y, inset, height - inset);
    const reach = gap - 6;
    const tail = {
      right: [0, alongY - TAIL, -reach, alongY, 0, alongY + TAIL],
      left: [width, alongY - TAIL, width + reach, alongY, width, alongY + TAIL],
      above: [alongX - TAIL, height, alongX, height + reach, alongX + TAIL, height],
      below: [alongX - TAIL, 0, alongX, -reach, alongX + TAIL, 0],
    }[this.side];
    this.tail.clear().poly(tail).fill({ color });
  }

  destroy() {
    this.button.destroy();
    this.view.destroy({ children: true });
  }
}
