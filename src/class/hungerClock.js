import { drawLeaf } from "../helpers/icons.js";
import { mixColors } from "../helpers/color.js";

// Default look of a HungerClock - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  radius: 24,
  // The ring of segments round the disc - how thick, and the gap between
  // two segments (radians).
  ringWidth: 6,
  segmentGap: 0.22,
  discColor: 0x1a1a1a,
  discAlpha: 0.72,
  outline: 0x1a1a1a,
  // Turns left: green, the very last one red; gone ones dim.
  fullColor: 0x3fae3a,
  lastColor: 0xd93a2b,
  goneColor: 0x4a4a4a,
  leafColor: 0x7bd13f,
  witheredColor: 0x9a7b3c,
  textColor: 0xffffff,
  fontSize: 13,
  // Ticker driving the animations (app.ticker). Required - the last turn
  // pulses all the time.
  ticker: null,
  // The last segment's pulse, and the flash when the food runs out.
  pulseMs: 900,
  famineMs: 900,
  popMs: 380,
  popScale: 0.3,
};

// Overshoots a little before settling, for a pop.
const easeOutBack = (t) =>
  1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

// How many turns are left before every lizard goes hungry (see
// TurnScenario): a dark disc with a leaf and the number of turns left on
// it, ringed by one segment per turn of the cycle - lit green for every
// turn still left, dim for the gone ones, the very last one red and
// pulsing. When the food runs out (famine) the leaf withers for a moment,
// the disc flashes red and the ring fills up again.
//
// Its `view` (origin at its center) goes wherever the scene puts it; it
// takes no taps. Pixi classes come from the caller, as everywhere else here.
export class HungerClock {
  constructor(Container, Graphics, Text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { ticker, fontSize, textColor, outline } = this.options;

    this.view = new Container();
    this.view.eventMode = "none";
    // Everything that pops, scaled about the center.
    this.body = new Container();
    this.disc = new Graphics();
    this.ring = new Graphics();
    this.leaf = new Graphics();
    this.label = new Text({
      text: "",
      style: {
        fontFamily: "Arial",
        fontWeight: "bold",
        fontSize,
        fill: textColor,
        stroke: { color: outline, width: 3, join: "round" },
      },
    });
    this.label.anchor.set(0.5);
    this.body.addChild(this.disc, this.ring, this.leaf, this.label);
    this.view.addChild(this.body);

    this.turnsLeft = 0;
    this.total = 1;
    this.time = 0;
    // Elapsed ms of the running famine flash / pop, or null.
    this.famine = null;
    this.popping = null;

    this.onTick = () => this.update(ticker.deltaMS);
    ticker.add(this.onTick);
  }

  // `turnsLeft` of `total` turns to go before the famine. Pops when it
  // changes.
  setTurnsLeft(turnsLeft, total) {
    const changed = turnsLeft !== this.turnsLeft || total !== this.total;
    this.turnsLeft = turnsLeft;
    this.total = Math.max(1, total);
    this.label.text = String(turnsLeft);
    this.drawRing(0);
    this.drawDisc(0);
    this.drawLeaf(0);
    if (changed) this.popping = 0;
  }

  // The food has just run out: the flash, then the full ring again.
  playFamine() {
    this.famine = 0;
    this.popping = 0;
  }

  drawDisc(flash) {
    const { radius, ringWidth, discColor, discAlpha, lastColor } = this.options;
    this.disc
      .clear()
      .circle(0, 0, radius - ringWidth / 2)
      .fill({
        color: mixColors(discColor, lastColor, flash),
        alpha: discAlpha + (1 - discAlpha) * flash,
      });
  }

  // One segment per turn of the cycle, clockwise from the top: the first
  // ones gone, the rest left - the last one left red, brightening with
  // `pulse` (0..1).
  drawRing(pulse) {
    const o = this.options;
    const r = o.radius - o.ringWidth / 2;
    const slice = (Math.PI * 2) / this.total;
    const gone = this.total - this.turnsLeft;
    this.ring.clear();
    for (let i = 0; i < this.total; i += 1) {
      const start = -Math.PI / 2 + i * slice + o.segmentGap / 2;
      const end = start + slice - o.segmentGap;
      let color = o.fullColor;
      if (i < gone) color = o.goneColor;
      else if (this.turnsLeft === 1) {
        color = mixColors(o.lastColor, 0xffffff, pulse * 0.35);
      }
      this.ring
        .arc(0, 0, r, start, end)
        .stroke({ width: o.ringWidth + 2, color: o.outline, cap: "round" });
      this.ring
        .arc(0, 0, r, start, end)
        .stroke({ width: o.ringWidth, color, cap: "round" });
    }
  }

  // The leaf above the number - withering (`wither` 0..1) as the food
  // runs out.
  drawLeaf(wither) {
    const { radius, leafColor, witheredColor } = this.options;
    this.leaf.clear();
    drawLeaf(
      this.leaf,
      radius * 0.75,
      mixColors(leafColor, witheredColor, wither),
    );
    this.leaf.position.set(0, -radius * 0.28);
    this.leaf.rotation = wither * 0.6;
    this.label.position.set(0, radius * 0.24);
  }

  update(deltaMS) {
    const o = this.options;
    this.time += deltaMS;

    if (this.turnsLeft === 1) {
      const pulse = (1 - Math.cos((this.time / o.pulseMs) * Math.PI * 2)) / 2;
      this.drawRing(pulse);
    }

    if (this.famine !== null) {
      this.famine += deltaMS;
      const t = Math.min(this.famine / o.famineMs, 1);
      // Up fast, slowly back.
      const k = t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75;
      this.drawDisc(k);
      this.drawLeaf(k);
      if (t >= 1) this.famine = null;
    }

    if (this.popping !== null) {
      this.popping += deltaMS;
      const t = Math.min(this.popping / o.popMs, 1);
      const scale =
        t < 0.3
          ? 1 + o.popScale * (t / 0.3)
          : 1 + o.popScale * (1 - easeOutBack((t - 0.3) / 0.7));
      this.body.scale.set(scale);
      if (t >= 1) {
        this.body.scale.set(1);
        this.popping = null;
      }
    }
  }

  destroy() {
    this.options.ticker.remove(this.onTick);
  }
}
