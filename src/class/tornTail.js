import { Container, Graphics } from "pixi.js";
import { mixColors } from "../helpers/color.js";

// A lizard's torn-off tail, held in a predator's jaws, face on (see
// FrontHead.hold, PredationScenario.chompTail): its torn end in the mouth,
// the rest hanging out of the corner of it, drooping and wriggling - as a
// dropped tail does for a while. In the colors of the lizard it was torn
// off (see Lizard.createTailFill), banded if its tail is, lit from the
// upper left like the head.
//
// Drawn in the head's own units (its width - 1), from where its torn end
// is - the holder (`view`) is scaled up to the head's FRONT_UNIT.

// In the head's units: how long it is, how thick (half its width) at the
// torn end and at the tip, where its torn end sits (left of the mouth's
// middle) and which way it leaves it (radians, 0 - to the right, down
// positive), and how far it droops down along its length.
const LENGTH = 0.85;
const BASE_HALF_WIDTH = 0.055;
const TIP_HALF_WIDTH = 0.006;
const START_X = -0.14;
const START_ANGLE = 0.12;
const DROOP = 1.15;
// The wriggle: how far it swings (radians, at the tip), how many waves run
// along it and how fast (ms a wave).
const WRIGGLE = 0.9;
const WAVES = 1.3;
const WAVE_MS = 260;
// How many steps it's drawn in, how far apart its scales' rings are (in
// the head's units) and every how many rings a dark band comes on a banded
// tail.
const SAMPLES = 28;
const RING_GAP = 0.034;
const BAND_EVERY = 4;
// The raw torn end, and the outline's width (in the head's units).
const FLESH_COLOR = 0xc4505e;
const OUTLINE = 0.009;

export class TornTail {
  constructor(lizard, unit) {
    const base = lizard.getBodyColorAt({ x: 0, y: lizard.rearY });
    const lightest = lizard.bodyGradient.colorStops[0].color;
    this.colors = {
      base,
      tip: mixColors(base, lightest, 0.3),
      dark: mixColors(base, lizard.outline.color, 0.45),
      light: mixColors(base, 0xffffff, 0.35),
      outline: lizard.outline.color,
      band: lizard.isVenomous ? lizard.venomColor : lizard.outline.color,
    };
    this.banded = lizard.isVenomous || Boolean(lizard.tailProportions?.banded);
    this.taper = lizard.getTailTaper?.() ?? 1;
    this.view = new Container();
    this.view.scale.set(unit);
    this.graphics = new Graphics();
    this.view.addChild(this.graphics);
    this.update(0, 0);
  }

  // Its midline `elapsed` ms in, wriggling `wriggle` (0..1) of its most:
  // { x, y, nx, ny (the normal to its right), w (half its width), s (0 at
  // the torn end .. 1 at the tip) } at each step.
  centerline(elapsed, wriggle) {
    const step = LENGTH / SAMPLES;
    const phase = (Math.PI * 2 * elapsed) / WAVE_MS;
    let x = START_X;
    let y = 0;
    const points = [];
    for (let i = 0; i <= SAMPLES; i += 1) {
      const s = i / SAMPLES;
      // Drooping more toward the tip, the wave running down it, growing
      // toward the tip (the torn end is held fast).
      const angle =
        START_ANGLE +
        DROOP * s * s +
        WRIGGLE * wriggle * s * Math.sin(Math.PI * 2 * WAVES * s - phase);
      const w = Math.max(
        TIP_HALF_WIDTH,
        BASE_HALF_WIDTH * Math.pow(1 - s, this.taper),
      );
      points.push({ x, y, nx: -Math.sin(angle), ny: Math.cos(angle), w, s });
      x += Math.cos(angle) * step;
      y += Math.sin(angle) * step;
    }
    return points;
  }

  // Its outline along `points`, as one closed path, `widthK` of its width,
  // shifted `shift` of its width along the normal (negative - up, toward
  // the light) - from its torn end down one side, round the tip and back.
  path(g, points, widthK, shift = 0, grow = 0) {
    const side = (sign) =>
      points.map(({ x, y, nx, ny, w }) => ({
        x: x + nx * (w * (widthK * sign + shift) + grow * sign),
        y: y + ny * (w * (widthK * sign + shift) + grow * sign),
      }));
    const left = side(-1);
    const right = side(1).reverse();
    const tip = points[points.length - 1];
    const before = points[points.length - 2];
    const length = Math.hypot(tip.x - before.x, tip.y - before.y) || 1;
    const bulge = (tip.w + grow) * 2;
    g.moveTo(left[0].x, left[0].y);
    left.slice(1).forEach(({ x, y }) => g.lineTo(x, y));
    g.quadraticCurveTo(
      tip.x + ((tip.x - before.x) / length) * bulge,
      tip.y + ((tip.y - before.y) / length) * bulge,
      right[0].x,
      right[0].y,
    );
    right.slice(1).forEach(({ x, y }) => g.lineTo(x, y));
    return g.closePath();
  }

  // Redraws it `elapsed` ms in, wriggling `wriggle` (0..1): the outline, a
  // shadowed underside, its color, a sheen toward the light, its scales'
  // rings (and bands), paling toward the tip, the raw torn end.
  update(elapsed, wriggle) {
    const { graphics: g, colors } = this;
    const points = this.centerline(elapsed, wriggle);
    g.clear();
    this.path(g, points, 1, 0, OUTLINE).fill({ color: colors.outline });
    this.path(g, points, 1).fill({ color: colors.dark });
    this.path(g, points, 0.78, -0.18).fill({ color: colors.base });
    // Paling toward the tip.
    const tipward = points.slice(Math.floor(SAMPLES * 0.55));
    this.path(g, tipward, 0.78, -0.18).fill({ color: colors.tip, alpha: 0.5 });
    this.path(g, points, 0.22, -0.5).fill({ color: colors.light, alpha: 0.5 });
    // Rings of scales across it, every RING_GAP along - and bands.
    const step = LENGTH / SAMPLES;
    let ring = 0;
    for (let arc = RING_GAP; arc < LENGTH * 0.96; arc += RING_GAP) {
      const { x, y, nx, ny, w } = points[Math.round(arc / step)];
      ring += 1;
      if (this.banded && ring % BAND_EVERY === 0) {
        g.moveTo(x - nx * w, y - ny * w)
          .lineTo(x + nx * w, y + ny * w)
          .stroke({ width: w * 0.9, color: colors.band, alpha: 0.55 });
      } else {
        g.moveTo(x - nx * w * 0.95, y - ny * w * 0.95)
          .lineTo(x + nx * w * 0.95, y + ny * w * 0.95)
          .stroke({ width: 0.004, color: colors.outline, alpha: 0.28 });
      }
    }
    // The torn end - raw, red.
    const [end] = points;
    g.ellipse(end.x, end.y, end.w * 0.45, end.w * 0.95).fill({
      color: FLESH_COLOR,
    });
  }

  destroy() {
    this.view.destroy({ children: true });
  }
}
