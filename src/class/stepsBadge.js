import { drawBoot } from "../helpers/icons.js";

// Default look of a StepsBadge - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  height: 20,
  padding: 4,
  gap: 2, // between the boot and the number
  cornerRadius: 6,
  // No tag behind it - the boot and the number sit right on the avatar's
  // picture, kept readable over it by a dark outline (`outline`) instead.
  background: 0x1a1a1a,
  backgroundAlpha: 0,
  outline: 0x1a1a1a,
  // Boot and number while there are steps left, and once there are none.
  color: 0xffd166,
  textColor: 0xffffff,
  emptyColor: 0x8a8a8a,
  fontSize: 14,
  // Ticker driving the animations (app.ticker). Without one every change
  // shows right away.
  ticker: null,
  // Starts out hidden until appear() - e.g. while the avatar under it is
  // still being drawn.
  hidden: false,
  popMs: 380,
  popScale: 0.4, // extra scale at the peak of the pop
};

// Overshoots a little before settling, for the badge popping in.
const easeOutBack = (t) =>
  1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

// How many steps a lizard has left this turn (Lizard.stepsLeft): a boot
// and the number (on a rounded tag, if backgroundAlpha is above 0) - gold
// while it can still go, gray once it has none. Its `view` has its origin at the tag's top-left
// corner, so it can be pinned into the top-left corner of whatever it sits
// on (the lizard's avatar, see AvatarScenario) whatever its width.
// Pops whenever the number changes.
export class StepsBadge {
  constructor(Container, Graphics, Text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { hidden, fontSize } = this.options;

    this.view = new Container();
    this.view.eventMode = "none"; // taps belong to whatever it sits on
    // The tag itself, scaled about its own middle when it pops.
    this.tag = new Container();
    this.background = new Graphics();
    this.iconShadow = new Graphics();
    this.icon = new Graphics();
    this.label = new Text({
      text: "",
      style: {
        fontFamily: "Arial",
        fontWeight: "bold",
        fontSize,
        fill: this.options.textColor,
        stroke: { color: this.options.outline, width: 3, join: "round" },
      },
    });
    this.label.anchor.set(0, 0.5);
    this.tag.addChild(this.background, this.iconShadow, this.icon, this.label);
    this.view.addChild(this.tag);
    if (hidden) this.view.visible = false;

    this.steps = null;
    this.onTick = null;
  }

  // Shows `steps` (whole numbers as they are, fractions to one decimal).
  setSteps(steps) {
    const previous = this.steps;
    this.steps = steps;
    this.draw();
    if (previous !== null && previous !== steps) this.pop();
  }

  appear() {
    this.view.visible = true;
    this.pop();
  }

  draw() {
    const { height, padding, gap, cornerRadius } = this.options;
    const hasSteps = this.steps > 1e-9;
    const color = hasSteps ? this.options.color : this.options.emptyColor;
    const text = Number.isInteger(this.steps)
      ? String(this.steps)
      : this.steps.toFixed(1);

    this.label.text = text;
    this.label.style.fill = hasSteps
      ? this.options.textColor
      : this.options.emptyColor;
    const iconSize = height - padding * 2;
    const width = padding + iconSize + gap + this.label.width + padding;

    // Laid out from the top-left corner (the view's origin) rightward and
    // downward; the tag's own origin is its middle, to pop about.
    this.tag.position.set(width / 2, height / 2);
    this.background
      .clear()
      .roundRect(-width / 2, -height / 2, width, height, cornerRadius)
      .fill({
        color: this.options.background,
        alpha: this.options.backgroundAlpha,
      });
    // The boot over a dark copy of itself, nudged down-right - a shadow
    // that keeps it readable on any picture.
    const iconX = -width / 2 + padding + iconSize / 2;
    this.iconShadow.clear();
    drawBoot(this.iconShadow, iconSize / 2, this.options.outline);
    this.iconShadow.position.set(iconX + 1, 1);
    this.icon.clear();
    drawBoot(this.icon, iconSize / 2, color);
    this.icon.position.set(iconX, 0);
    this.label.position.set(-width / 2 + padding + iconSize + gap, 0);
  }

  // A quick bounce - bigger, then back with a little overshoot.
  pop() {
    const { ticker, popMs, popScale } = this.options;
    if (!ticker) return;
    let elapsed = 0;
    if (this.onTick) ticker.remove(this.onTick);
    this.onTick = () => {
      elapsed += ticker.deltaMS;
      const t = Math.min(elapsed / popMs, 1);
      // Up fast over the first third, then settling back down.
      const scale =
        t < 0.3
          ? 1 + popScale * (t / 0.3)
          : 1 + popScale * (1 - easeOutBack((t - 0.3) / 0.7));
      this.tag.scale.set(scale);
      if (t >= 1) {
        this.tag.scale.set(1);
        ticker.remove(this.onTick);
        this.onTick = null;
      }
    };
    ticker.add(this.onTick);
  }

  destroy() {
    if (this.onTick) this.options.ticker?.remove(this.onTick);
    this.onTick = null;
  }
}
