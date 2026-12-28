import { createRandom } from "../helpers/random.js";
import {
  STONE_COLOR,
  STONE_EDGE_COLOR,
  drawStoneHexagon,
  getStoneTone,
} from "../helpers/stone.js";

// Default look of a PhaseToken - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  radius: 11,
  // How many parts the token is built from - one per turn of a lizard's
  // phase (see TURNS_PER_PHASE).
  parts: 4,
  // The unbuilt part: a dark hexagon behind the stone.
  ghostColor: 0x1a1a1a,
  ghostAlpha: 0.55,
  edgeColor: STONE_EDGE_COLOR,
  // Seed of its stone; random by default.
  stoneSeed: null,
  // Ticker driving the animations (app.ticker). Without one every change
  // shows right away.
  ticker: null,
  fillMs: 320,
  // Starts out hidden until appear() - e.g. while the avatar under it is
  // still being drawn.
  hidden: false,
};

const START_ANGLE = -Math.PI / 2;

const easeInOut = (t) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

// A mini feature token without an icon on a lizard's avatar (see
// AvatarScenario): a stone hexagon that is built like a clock face as the
// lizard's phase goes on - one part (a quarter, sweeping clockwise from
// the top) per turn. Once all the parts are in, the token is whole.
// Its `view` has its origin at the hexagon's middle; it takes no taps.
export class PhaseToken {
  constructor(Container, Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { radius, ghostColor, ghostAlpha, edgeColor, hidden } = this.options;
    this.progress = 0; // parts built, shown
    this.sweep = null; // the running animation's stop()

    this.view = new Container();
    this.view.eventMode = "none";
    const corners = Array.from({ length: 6 }, (_, corner) => {
      const angle = Math.PI / 6 + (corner * Math.PI) / 3;
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    });
    const ghost = new Graphics();
    ghost
      .poly(corners.flat())
      .fill({ color: ghostColor, alpha: ghostAlpha })
      .stroke({ width: 1.5, color: edgeColor, alpha: 0.8 });

    const random = createRandom(
      this.options.stoneSeed ?? Math.floor(Math.random() * 0x100000000),
    );
    this.stone = new Graphics();
    drawStoneHexagon(this.stone, radius, random, {
      tone: getStoneTone(STONE_COLOR, random),
      edgeColor,
    });
    this.wedge = new Graphics();
    this.stone.mask = this.wedge;

    // Where the parts meet, so the clock can be read at a glance.
    const ticks = new Graphics();
    for (let part = 0; part < this.options.parts; part += 1) {
      const angle = START_ANGLE + (part * Math.PI * 2) / this.options.parts;
      ticks
        .moveTo(0, 0)
        .lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ticks.stroke({ width: 1, color: edgeColor, alpha: 0.7 });

    this.view.addChild(ghost, this.stone, this.wedge, ticks);
    this.draw(0);
    if (hidden) this.view.visible = false;
  }

  appear() {
    this.view.visible = true;
  }

  // The stone shown up to `parts` parts (fractions included).
  draw(parts) {
    const { radius, parts: total } = this.options;
    const fraction = Math.max(0, Math.min(1, parts / total));
    this.stone.visible = fraction > 0;
    this.wedge.clear();
    if (fraction <= 0) return;
    this.wedge
      .moveTo(0, 0)
      .arc(0, 0, radius * 2, START_ANGLE, START_ANGLE + fraction * Math.PI * 2)
      .closePath()
      .fill(0xffffff);
  }

  // Builds up to `parts` parts - sweeping on from where it is. Resolves
  // when done (right away if stopped by another call, or destroyed).
  setProgress(parts, { animate = true } = {}) {
    this.stopSweep();
    const { ticker, fillMs } = this.options;
    const from = this.progress;
    this.progress = parts;
    if (!animate || !ticker || from === parts) {
      this.draw(parts);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let elapsed = 0;
      const stop = () => {
        ticker.remove(onTick);
        this.sweep = null;
        resolve();
      };
      const onTick = () => {
        elapsed = Math.min(elapsed + ticker.deltaMS, fillMs);
        this.draw(from + (parts - from) * easeInOut(elapsed / fillMs));
        if (elapsed >= fillMs) stop();
      };
      this.sweep = stop;
      ticker.add(onTick);
    });
  }

  stopSweep() {
    this.sweep?.();
  }

  // The token's middle on screen.
  getGlobalCenter() {
    return this.view.getGlobalPosition();
  }

  destroy() {
    this.stopSweep();
  }
}
