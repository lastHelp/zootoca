import { toRoman } from "../helpers/roman.js";
import { mixColors } from "../helpers/color.js";
import { createRandom } from "../helpers/random.js";
import {
  STONE_COLOR,
  STONE_EDGE_COLOR,
  drawStoneHexagon,
  getStoneTone,
} from "../helpers/stone.js";

// Default look of a PhaseCounter - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  radius: 30,
  stoneSeed: 1707,
  // Carved numeral color by phase: green up to `calmUntil`, yellow up to
  // `warnUntil`, red after that.
  calmUntil: 3,
  warnUntil: 5,
  calmColor: 0x3fae3a,
  warnColor: 0xe3b81f,
  dangerColor: 0xd93a2b,
  // Hot metal color of a fresh cut, and of the sparks.
  hotColor: 0xffc66b,
  // Ticker driving the animations (app.ticker). Required.
  ticker: null,
  caveMs: 520,
  carveMs: 900,
  thumpMs: 320,
};

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const easeInQuad = (t) => t * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const GRAVITY = 0.0016;
const NUMERAL_FONT = "Georgia, serif";
const ZERO_FONT = '"Times New Roman", Times, serif';
// Roman numerals have no zero: the first phase is carved as 0.
const phaseLabel = (phase) => (phase === 0 ? "0" : toRoman(phase));

// The game's phase (see TURNS_PER_PHASE) on a stone hexagon like the
// tokens', the number carved into it in Roman numerals - green in the first
// phases, yellow in the middle ones, red in the last. When the phase
// changes the old numeral caves in (the groove crumbles and fills up with
// dust) and the new one is chiselled in left to right: sparks fly from the
// chisel, the fresh cut glows hot and cools, and the slab thumps at the
// end.
//
// Its `view` (origin at its center) goes wherever the scene puts it; it
// takes no taps. Pixi classes come from the caller, as everywhere else here.
export class PhaseCounter {
  constructor(Container, Graphics, Text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { ticker, radius, stoneSeed } = this.options;

    this.view = new Container();
    this.view.eventMode = "none";
    // Everything that thumps and shakes, scaled about the center.
    this.body = new Container();
    const random = createRandom(stoneSeed);
    this.tone = getStoneTone(STONE_COLOR, random);
    const stone = new Graphics();
    drawStoneHexagon(stone, radius, random, {
      tone: this.tone,
      edgeColor: STONE_EDGE_COLOR,
    });

    // The carving: lit lip, shaded wall and the groove itself, like
    // createCarving (helpers/stone.js) - kept as separate views so the
    // depth and color can be animated.
    this.carving = new Container();
    const makeText = () => {
      const text = new Text({
        text: "",
        style: {
          fontFamily: NUMERAL_FONT,
          fontWeight: "bold",
          fontSize: radius * 0.95,
          fill: 0xffffff,
        },
      });
      text.anchor.set(0.5);
      return text;
    };
    this.lip = makeText();
    this.wall = makeText();
    this.groove = makeText();
    this.lip.tint = 0xffffff;
    this.wall.tint = 0x000000;
    this.carving.addChild(this.lip, this.wall, this.groove);
    // Uncovers the numeral as the chisel moves along it.
    this.cut = new Graphics();
    this.carving.mask = this.cut;
    this.fx = new Graphics();
    this.body.addChild(stone, this.carving, this.cut, this.fx);
    this.view.addChild(this.body);

    this.phase = null;
    // Whether setPhase has been called yet - the first call doesn't animate.
    this.started = false;
    this.target = null;
    // What is carved right now: its text and color.
    this.shownText = "";
    this.shownColor = this.options.calmColor;
    // "idle" | "cave" | "carve", and the ms it has been going.
    this.stage = "idle";
    this.elapsed = 0;
    this.thump = null;
    this.particles = [];
    this.random = Math.random;

    this.onTick = () => this.update(ticker.deltaMS);
    ticker.add(this.onTick);
  }

  colorOf(phase) {
    const o = this.options;
    if (phase <= o.calmUntil) return o.calmColor;
    if (phase <= o.warnUntil) return o.warnColor;
    return o.dangerColor;
  }

  // Goes to `phase`. Phase 0 (before the first phase has ended) is not
  // shown at all; the first phase to show is just carved in. The very first
  // call just shows it; after that the old numeral caves in and the new one
  // is carved.
  setPhase(phase) {
    if (phase === this.phase) return;
    this.target = phase;
    const wasHidden = this.phase === null || this.phase === 0;
    this.phase = phase;
    this.view.visible = phase !== 0;
    if (wasHidden) {
      this.show(phaseLabel(phase), this.colorOf(phase));
      // Appearing for the first time: carved in, nothing to cave in.
      if (this.phase !== 0 && this.stage === "idle" && this.started) {
        this.applyLook(0, 0, 1);
        this.begin("carve");
      } else {
        this.applyLook(1, 1, 0);
      }
      this.started = true;
      return;
    }
    // Midway through a cave-in the target is picked up when it ends.
    if (this.stage !== "cave") this.begin("cave");
  }

  begin(stage) {
    this.stage = stage;
    this.elapsed = 0;
    if (stage === "cave") this.burst(18);
  }

  show(text, color) {
    this.shownText = text;
    this.shownColor = color;
    // Georgia's digits are old-style - its 0 is a tiny blob - so the zero
    // is set in a font with full-height ones.
    const fontFamily = text === "0" ? ZERO_FONT : NUMERAL_FONT;
    [this.lip, this.wall, this.groove].forEach((view) => {
      view.style.fontFamily = fontFamily;
      view.text = text;
    });
    // Long numerals shrink to stay inside the hexagon.
    const maxWidth = this.options.radius * 1.25;
    const fit = Math.min(1, maxWidth / Math.max(1, this.groove.width));
    this.carving.scale.set(fit);
    this.fit = fit;
  }

  // `depth` 0..1 how deep the cut is, `reveal` 0..1 how much of the
  // numeral is cut, `heat` 0..1 how hot the groove still glows.
  applyLook(depth, reveal, heat) {
    const { radius, hotColor } = this.options;
    const offset = Math.max(0.8, radius * 0.045) * depth;
    this.lip.position.set(offset, offset);
    this.wall.position.set(-offset, -offset);
    this.lip.alpha = 0.4 * clamp01(depth * 2);
    this.wall.alpha = 0.55 * clamp01(depth * 2);
    const groove = mixColors(this.shownColor, 0x000000, 0.25);
    const filled = mixColors(groove, this.tone, 1 - clamp01(depth));
    this.groove.tint = mixColors(filled, hotColor, heat);
    this.groove.alpha = clamp01(depth * 1.5);

    const half = this.groove.width / 2 + radius * 0.3;
    const high = radius;
    // The mask lives in the slab's space, the numeral may be scaled.
    const front = (-half + 2 * half * reveal) * this.carving.scale.x;
    this.cut
      .clear()
      .rect(-radius * 2, -high, front + radius * 2, high * 2)
      .fill(0xffffff);
    this.cutFront = front;
  }

  // `count` specks of stone dust falling from the numeral.
  burst(count) {
    const w = (this.groove.width * this.carving.scale.x) / 2;
    const h = this.options.radius * 0.4;
    for (let i = 0; i < count; i += 1) {
      this.particles.push({
        x: (this.random() * 2 - 1) * w,
        y: (this.random() * 2 - 1) * h,
        vx: (this.random() - 0.5) * 0.04,
        vy: this.random() * 0.03,
        life: 0,
        max: 450 + this.random() * 350,
        size: 0.8 + this.random() * 1.6,
        color: this.random() < 0.5 ? 0xd9d3c8 : 0x4a4640,
        gravity: GRAVITY * 0.7,
      });
    }
  }

  // Sparks flying off the chisel at `x`.
  spark(x, count) {
    const h = this.options.radius * 0.35;
    for (let i = 0; i < count; i += 1) {
      this.particles.push({
        x,
        y: (this.random() * 2 - 1) * h,
        vx: 0.03 + this.random() * 0.12,
        vy: -0.05 - this.random() * 0.12,
        life: 0,
        max: 280 + this.random() * 260,
        size: 0.9 + this.random() * 1.1,
        color: this.random() < 0.5 ? 0xfff0b0 : this.options.hotColor,
        gravity: GRAVITY,
        glow: true,
      });
    }
  }

  update(deltaMS) {
    const o = this.options;
    if (this.stage === "cave") {
      this.elapsed += deltaMS;
      const t = clamp01(this.elapsed / o.caveMs);
      const p = easeInQuad(t);
      this.applyLook(1 - p, 1, 0);
      // The old numeral sinks as it fills up.
      this.carving.scale.set(this.fit * (1 - 0.12 * p));
      this.body.x = Math.sin(this.elapsed * 0.09) * 1.6 * (1 - t);
      if (this.random() < 0.7) this.burst(2);
      if (t >= 1) {
        this.body.x = 0;
        this.show(phaseLabel(this.target), this.colorOf(this.target));
        this.applyLook(0, 0, 1);
        this.begin("carve");
      }
    } else if (this.stage === "carve") {
      this.elapsed += deltaMS;
      const t = clamp01(this.elapsed / o.carveMs);
      const reveal = easeOutCubic(t);
      this.applyLook(1, reveal, 1 - t);
      // Hammering: tiny jolts while the chisel moves.
      this.body.y = Math.sin(this.elapsed * 0.11) * 0.9 * (1 - t);
      if (t < 1) this.spark(this.cutFront, 2 + Math.floor(this.random() * 2));
      if (t >= 1) {
        this.body.y = 0;
        this.stage = "idle";
        this.thump = 0;
        this.burst(14);
      }
    }

    if (this.thump !== null) {
      this.thump += deltaMS;
      const t = clamp01(this.thump / o.thumpMs);
      this.body.scale.set(1 + 0.1 * Math.sin(t * Math.PI) * (1 - t));
      if (t >= 1) {
        this.body.scale.set(1);
        this.thump = null;
      }
    }

    this.drawParticles(deltaMS);
  }

  drawParticles(deltaMS) {
    this.fx.clear();
    if (!this.particles.length) return;
    this.particles = this.particles.filter((particle) => {
      particle.life += deltaMS;
      particle.vy += particle.gravity * deltaMS;
      particle.x += particle.vx * deltaMS;
      particle.y += particle.vy * deltaMS;
      if (particle.life >= particle.max) return false;
      const fade = 1 - particle.life / particle.max;
      if (particle.glow) {
        this.fx
          .circle(particle.x, particle.y, particle.size * 2.4)
          .fill({ color: particle.color, alpha: fade * 0.25 });
      }
      this.fx
        .circle(particle.x, particle.y, particle.size)
        .fill({ color: particle.color, alpha: fade });
      return true;
    });
  }

  destroy() {
    this.options.ticker.remove(this.onTick);
  }
}
