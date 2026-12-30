import { mixColors } from "../helpers/color.js";

// Default look of a ScoreButton - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  width: 170,
  height: 52,
  label: "",
  fontSize: 20,
  // Like the "Next" button's greens: dark edge, face, gloss.
  rimColor: 0x145c27,
  baseColor: 0x2fae4a,
  lightColor: 0x8be89a,
  textColor: 0xffffff,
  // Ticker driving the animations (app.ticker). Required.
  ticker: null,
  breatheMs: 1800,
  shineEveryMs: 2600,
  shineMs: 650,
  rippleMs: 700,
  // A tap's effect plays this long before onTap runs.
  tapDelayMs: 260,
  followRate: 18,
  onTap: () => {},
};

// A hexagon stretched sideways: pointed at both ends, like the "Next"
// button's tile pulled wide. `grow` widens it all round.
const stretchedHexagon = (width, height, grow = 0) => {
  const hw = width / 2 + grow;
  const hh = height / 2 + grow;
  const tip = hh * 0.9;
  return [-hw, 0, -hw + tip, -hh, hw - tip, -hh, hw, 0, hw - tip, hh, -hw + tip, hh];
};

// A button in the style of the "Next" one (see NextButton): a stretched
// hexagon with a dark rim and drop shadow, a glossy face, a light band that
// sweeps across now and then and a soft glow - breathing all the time,
// growing under the pointer, squashing when pressed and sending a ring
// out when tapped (onTap follows a moment later). Its `view` has its origin
// at its center.
export class ScoreButton {
  constructor(Container, Graphics, Text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { width, height, rimColor, baseColor, lightColor, ticker } =
      this.options;
    this.view = new Container();
    this.view.eventMode = "static";
    this.view.cursor = "pointer";
    this.view.hitArea = {
      contains: (x, y) => Math.abs(x) <= width / 2 && Math.abs(y) <= height / 2,
    };

    this.glow = new Graphics()
      .poly(stretchedHexagon(width, height, 7))
      .fill({ color: lightColor });
    this.ring = new Graphics()
      .poly(stretchedHexagon(width, height))
      .stroke({ width: 3, color: lightColor });
    this.ring.visible = false;
    this.body = new Container();
    const shadow = new Graphics()
      .poly(stretchedHexagon(width, height))
      .fill({ color: 0x000000, alpha: 0.4 });
    shadow.position.set(0, height * 0.1);
    const rim = new Graphics()
      .poly(stretchedHexagon(width, height))
      .fill({ color: rimColor });
    const face = new Graphics()
      .poly(stretchedHexagon(width - 10, height - 10))
      .fill({ color: baseColor });
    // The gloss: the face's upper half, lighter, in three fading bands.
    const gloss = new Graphics();
    [0.5, 0.32, 0.16].forEach((alpha, band) => {
      gloss
        .rect(-width / 2, -height / 2, width, height * (0.5 + band * 0.12) - 5)
        .fill({ color: lightColor, alpha: alpha * 0.45 });
    });
    const faceMask = new Graphics()
      .poly(stretchedHexagon(width - 10, height - 10))
      .fill({ color: 0xffffff });
    gloss.mask = faceMask;
    this.shineBand = new Graphics()
      .poly([-12, -height, 12, -height, 2, height, -22, height])
      .fill({ color: 0xffffff, alpha: 0.45 });
    this.shineBand.visible = false;
    const shineMask = new Graphics()
      .poly(stretchedHexagon(width - 10, height - 10))
      .fill({ color: 0xffffff });
    this.shineBand.mask = shineMask;
    const label = new Text({
      text: this.options.label,
      style: {
        fontFamily: "Arial",
        fontWeight: "bold",
        fontSize: this.options.fontSize,
        fill: this.options.textColor,
        stroke: { color: rimColor, width: 4, join: "round" },
        dropShadow: {
          color: 0x000000,
          alpha: 0.4,
          blur: 2,
          distance: 2,
          angle: Math.PI / 2,
        },
      },
    });
    label.anchor.set(0.5);
    this.label = label;
    this.fitLabel();
    this.body.addChild(
      shadow,
      rim,
      face,
      gloss,
      faceMask,
      this.shineBand,
      shineMask,
      label,
    );
    this.view.addChild(this.glow, this.ring, this.body);

    this.isHovered = false;
    this.isPressed = false;
    this.hover = 0;
    this.press = 0;
    this.time = Math.random() * 1000;
    this.sinceShine = this.options.shineEveryMs * 0.5 * Math.random();
    this.shine = null;
    this.rippleAge = null;
    this.tapTimer = null;

    this.view.on("pointerover", () => (this.isHovered = true));
    this.view.on("pointerout", () => {
      this.isHovered = false;
      this.isPressed = false;
    });
    this.view.on("pointerdown", () => (this.isPressed = true));
    this.view.on("pointerup", () => (this.isPressed = false));
    this.view.on("pointerupoutside", () => (this.isPressed = false));
    this.view.on("pointertap", (event) => {
      event.stopPropagation();
      this.tap();
    });
    this.onTick = () => this.update(ticker.deltaMS);
    ticker.add(this.onTick);
  }

  setLabel(text) {
    this.label.text = text;
    this.fitLabel();
  }

  // A label too long for the button is shrunk to it.
  fitLabel() {
    const room = this.options.width - this.options.height * 0.6;
    this.label.scale.set(1);
    this.label.scale.set(Math.min(1, room / this.label.width));
  }

  tap() {
    if (this.tapTimer) return;
    this.rippleAge = 0;
    this.tapTimer = setTimeout(() => {
      this.tapTimer = null;
      this.options.onTap();
    }, this.options.tapDelayMs);
  }

  update(deltaMS) {
    const o = this.options;
    this.time += deltaMS;
    const follow = 1 - Math.exp((-o.followRate * deltaMS) / 1000);
    this.hover += ((this.isHovered ? 1 : 0) - this.hover) * follow;
    this.press += ((this.isPressed ? 1 : 0) - this.press) * follow;
    const breathe = Math.sin((this.time / o.breatheMs) * Math.PI * 2);
    const scale =
      (1 + breathe * 0.025) * (1 + 0.08 * this.hover - 0.08 * this.press);
    this.body.scale.set(scale);
    this.glow.scale.set(scale * (1 + 0.03 * (breathe + 1)));
    this.glow.alpha = 0.15 + 0.08 * (breathe + 1) + 0.25 * this.hover;

    if (this.rippleAge !== null) {
      this.rippleAge += deltaMS;
      const t = this.rippleAge / o.rippleMs;
      this.ring.visible = t < 1;
      this.ring.scale.set(1 + t * 0.35);
      this.ring.alpha = (1 - t) * 0.8;
      if (t >= 1) this.rippleAge = null;
    }

    this.sinceShine += deltaMS;
    if (this.shine === null && this.sinceShine >= o.shineEveryMs) {
      this.sinceShine = 0;
      this.shine = 0;
    }
    if (this.shine !== null) {
      this.shine += deltaMS;
      const sweep = Math.min(this.shine / o.shineMs, 1);
      this.shineBand.visible = true;
      this.shineBand.x = (sweep * 2 - 1) * (o.width / 2 + 20);
      if (sweep >= 1) {
        this.shine = null;
        this.shineBand.visible = false;
      }
    }
  }

  destroy() {
    clearTimeout(this.tapTimer);
    this.options.ticker.remove(this.onTick);
    this.view.destroy({ children: true });
  }
}
