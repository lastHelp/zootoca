import { drawLeafhopper } from "../helpers/icons.js";
import { mixColors } from "../helpers/color.js";

// Default look of a HungerBar - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  width: 72,
  height: 12, // also the size of the square food cell at its end
  cornerRadius: 3,
  emptyColor: 0x000000,
  emptyAlpha: 0.35,
  hungryColor: 0xd93a2b,
  fullColor: 0x3fae3a,
  // Fat put by (a fat reserve, see Lizard.eat) - over the green.
  fatColor: 0xf2c230,
  cellColor: 0xffffff,
  cellAlpha: 0.25,
  // Outline round the whole bar and the lines between its sections.
  lineColor: 0x1a1a1a,
  lineWidth: 1,
  // Ticker driving the animations (app.ticker). Without one every change
  // shows right away.
  ticker: null,
  // Starts out hidden until appear() - e.g. while the avatar under it is
  // still being drawn.
  hidden: false,
  appearMs: 400,
  levelMs: 500,
  iconPulseMs: 350,
  iconPulseScale: 0.35, // extra scale at the peak of the pulse
};

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
// Overshoots a little before settling, for the bar popping in.
const easeOutBack = (t) =>
  1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

// How full a lizard is (Lizard.hunger / Lizard.eaten): one solid bar,
// marked off into a section per point of hunger and filled up to what it
// has eaten, ending in a square cell with the food icon (a leafhopper) in
// it. Red while the lizard still needs food, green once it's full. Its `view` (origin at the
// bar's top-left corner) goes wherever main.js puts it - above the
// lizard's avatar.
//
// The hungry warning (the bug pulsing) is on the map now, by the lizard's
// head - see HungerAlerts.
//
// Changes glide rather than jump: the fill slides to its new length, the
// section marks slide to their new spots (a new one comes in from the
// food cell), the color fades between red and green, and the icon pulses
// whenever the lizard eats. A lizard's fat (see Lizard.fat) shows in
// yellow over the green, from the left; when it turns back into food (see
// Lizard.burnFat) the bar first empties, then the yellow draws back and the
// green follows it out.
export class HungerBar {
  constructor(Container, Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { width, height, hidden } = this.options;

    this.view = new Container();
    this.view.eventMode = "none"; // taps belong to whatever it sits on
    this.bar = new Graphics();
    this.icon = new Graphics();
    drawLeafhopper(this.icon, height * 0.9);
    this.icon.position.set(width - height / 2, height / 2);
    this.view.addChild(this.bar, this.icon);
    if (hidden) this.view.visible = false;

    // What's drawn right now - eaten and hunger as fractional values while
    // they glide, and how green it is (0 = red, 1 = green) - and where
    // each is heading. Null until the first setLevel().
    this.shown = null;
    this.target = null;
    // Running animations, by name: { from, elapsed, durationMs, onUpdate }.
    this.animations = new Map();
    this.onTick = null;
  }

  setLevel(eaten, hunger, fat = 0) {
    const target = { eaten, hunger, fat, green: eaten >= hunger ? 1 : 0 };
    const previous = this.target;
    this.target = target;
    if (!this.shown || !this.options.ticker) {
      this.shown = { ...target };
      this.draw();
      return;
    }
    const glide = (to, then) => {
      const from = { ...this.shown };
      this.animate(
        "level",
        this.options.levelMs,
        (t) => {
          const eased = easeOutCubic(t);
          Object.keys(to).forEach((key) => {
            this.shown[key] = from[key] + (to[key] - from[key]) * eased;
          });
          this.draw();
        },
        then,
      );
    };
    if (fat < previous.fat) {
      // Its fat turning into food: the food it had gone first, the fat
      // still there - then the fat draws back as the food fills in.
      glide({ ...previous, eaten: 0, green: 0, hunger }, () => {
        glide(target);
        this.pulseIcon();
      });
      return;
    }
    glide(target);
    if (eaten > previous.eaten || fat > previous.fat) this.pulseIcon();
  }

  // Pops the bar in, growing out from its left end.
  appear() {
    this.view.visible = true;
    if (!this.options.ticker) return;
    this.animate("appear", this.options.appearMs, (t) => {
      this.view.alpha = Math.min(t * 2, 1);
      this.view.scale.x = easeOutBack(t);
    });
  }

  pulseIcon() {
    const { iconPulseMs, iconPulseScale } = this.options;
    this.animate("icon", iconPulseMs, (t) => {
      this.icon.scale.set(1 + iconPulseScale * Math.sin(t * Math.PI));
    });
  }

  // Runs onUpdate(t) every frame with t going 0 -> 1 over durationMs. A
  // new animation of the same name replaces the running one - each picks
  // up from whatever is shown at the moment, so nothing jumps.
  // `onDone` is called once it has run to the end - not if it's replaced.
  animate(name, durationMs, onUpdate, onDone = null) {
    const { ticker } = this.options;
    // Destroyed already (its avatar's gone, or a new game began).
    if (this.view.destroyed) return;
    this.animations.set(name, { elapsed: 0, durationMs, onUpdate, onDone });
    onUpdate(0);
    if (this.onTick) return;
    this.onTick = () => {
      if (this.view.destroyed) {
        this.destroy();
        return;
      }
      this.animations.forEach((animation, key) => {
        animation.elapsed += ticker.deltaMS;
        const t = Math.min(animation.elapsed / animation.durationMs, 1);
        animation.onUpdate(t);
        if (t < 1) return;
        this.animations.delete(key);
        animation.onDone?.();
      });
      if (this.animations.size === 0) {
        ticker.remove(this.onTick);
        this.onTick = null;
      }
    };
    ticker.add(this.onTick);
  }

  // Stops whatever animation is still running - before the bar is
  // destroyed.
  destroy() {
    if (this.onTick) this.options.ticker?.remove(this.onTick);
    this.onTick = null;
    this.animations.clear();
  }

  draw() {
    const { width, height, cornerRadius, lineColor, lineWidth } = this.options;
    const { eaten, hunger, green, fat = 0 } = this.shown;
    const barWidth = width - height; // the rest is the food cell
    const fillColor = mixColors(
      this.options.hungryColor,
      this.options.fullColor,
      green,
    );
    const fillWidth = barWidth * Math.min(Math.max(eaten / hunger, 0), 1);
    const line = { width: lineWidth, color: lineColor };

    this.bar
      .clear()
      .roundRect(0, 0, width, height, cornerRadius)
      .fill({ color: this.options.emptyColor, alpha: this.options.emptyAlpha });
    // Rounded on the left like the bar, square where it stops.
    if (fillWidth > cornerRadius) {
      this.bar
        .roundRect(0, 0, fillWidth, height, cornerRadius)
        .fill({ color: fillColor })
        .rect(cornerRadius, 0, fillWidth - cornerRadius, height)
        .fill({ color: fillColor });
    } else if (fillWidth > 0) {
      this.bar.roundRect(0, 0, fillWidth, height, fillWidth / 2).fill({
        color: fillColor,
      });
    }
    // The fat, over the food.
    const fatWidth = barWidth * Math.min(Math.max(fat / hunger, 0), 1);
    if (fatWidth > 0.5) {
      const fatColor = { color: this.options.fatColor };
      if (fatWidth > cornerRadius) {
        this.bar
          .roundRect(0, 0, fatWidth, height, cornerRadius)
          .fill(fatColor)
          .rect(cornerRadius, 0, fatWidth - cornerRadius, height)
          .fill(fatColor);
      } else {
        this.bar.roundRect(0, 0, fatWidth, height, fatWidth / 2).fill(fatColor);
      }
    }
    this.bar
      .rect(barWidth, 0, height, height)
      .fill({ color: this.options.cellColor, alpha: this.options.cellAlpha });
    // Section marks, then the line closing off the food cell. While hunger
    // glides from one whole number to the next, the marks spread out or
    // close up with it, and the one being added or taken away sits
    // somewhere in the last section until it reaches the food cell.
    for (let section = 1; section < Math.ceil(hunger); section += 1) {
      const x = (barWidth * section) / hunger;
      this.bar.moveTo(x, 0).lineTo(x, height).stroke(line);
    }
    this.bar.moveTo(barWidth, 0).lineTo(barWidth, height).stroke(line);
    this.bar.roundRect(0, 0, width, height, cornerRadius).stroke(line);
  }
}
