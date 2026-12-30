import { tr } from "../core/i18n.js";
import { mixColors } from "../helpers/color.js";

// Default look of a NextButton - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  radius: 36,
  fontSize: 17,
  rimColor: 0x145c27, // dark edge and shadow
  baseColor: 0x2fae4a,
  // The empty vessel behind the green liquid (see setLiquid).
  emptyColor: 0x0e2b16,
  // What each of those turns into as the liquid drains: the whole button
  // goes grey with it, and green again as it fills up (see applyPalette).
  greyRimColor: 0x3d4441,
  greyBaseColor: 0x868d89,
  greyLightColor: 0xcdd2cf,
  greyEmptyColor: 0x1c201e,
  lightColor: 0x8be89a, // gloss and glow
  textColor: 0xffffff,
  // Ticker driving the animations (app.ticker). Required - the button is
  // animated all the time.
  ticker: null,
  // While shown, the button breathes (and hops a little with each breath),
  // a ring ripples out every rippleEveryMs and a light band sweeps across
  // every shineEveryMs.
  breatheMs: 1200,
  rippleEveryMs: 1000,
  shineEveryMs: 2200,
  rippleMs: 1300,
  shineMs: 650,
  spinMs: 450,
  // Popping in (setShown(true)) / shrinking away (setShown(false)).
  appearMs: 380,
  // How quickly hover/press follow the pointer (per second - see update).
  followRate: 18,
  // Rings that can be rippling out at once - see addRipple.
  maxRipples: 6,
  // The liquid's level follows its target at this rate (per second, see
  // update) - slowly, so it visibly drains - and how long the empty vessel
  // waits before filling up again.
  liquidRate: 1.6,
  refillWaitMs: 650,
  // Bubbles rising through the liquid, and how fast the surface sloshes.
  bubbles: 4,
  sloshMs: 1700,
};

// Corners of a pointy-top hexagon of `radius` around (0, 0) - the field's
// own tile shape, flattened to [x0, y0, x1, y1, ...].
const hexagonPoints = (radius) => {
  const points = [];
  for (let side = 0; side < 6; side += 1) {
    const angle = Math.PI / 6 + (side * Math.PI) / 3;
    points.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  return points;
};

// The green "Next" hexagon - ends the turn (see TurnScenario). Its face is
// a vessel of green liquid that shows how far the game's phase has got
// (setLiquid): full when a phase begins, draining turn by turn, empty when
// it ends - then it fills up again. Hidden
// until it's needed (setShown): it pops in, and while it's up it stays
// alive to draw the eye - it breathes and hops, rings ripple out of it and
// a light band sweeps across now and then. It grows under the pointer,
// squashes when pressed and spins like a flipped coin when clicked; told
// to hide, it finishes its spin and shrinks away.
//
// Its `view` (origin at its center) goes wherever the scene puts it; tap it
// through view's "pointertap", like any Pixi object. Pixi classes come from
// the caller, as everywhere else here.
export class NextButton {
  constructor(Container, Graphics, Text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.Graphics = Graphics;
    const { radius, ticker } = this.options;

    this.view = new Container();
    this.view.eventMode = "none"; // until shown
    this.view.cursor = "pointer";
    this.view.visible = false;
    // The hexagon itself - a little bigger than drawn, easy to hit.
    this.view.hitArea = {
      contains: (x, y) => Math.hypot(x, y) <= radius * 1.05,
    };

    // Rings rippling out, behind everything - a fixed set, reused (see
    // addRipple): never destroyed mid-frame, while the renderer may still
    // hold them.
    this.ripples = new Container();
    for (let i = 0; i < this.options.maxRipples; i += 1) {
      const ring = new Graphics();
      ring.visible = false;
      ring.age = null; // null while free
      this.ripples.addChild(ring);
    }
    // A soft light halo round the button.
    this.glow = new Graphics();
    // Everything that grows, squashes and spins together.
    this.body = new Container();
    this.view.addChild(this.ripples, this.glow, this.body);
    this.buildBody(Text);
    // The colors in use right now, between green and grey - see
    // applyPalette. Painted for the starting level (full) straight away.
    this.greenness = null;
    this.palette = null;
    this.applyPalette(1);

    // Pointer state, and how far each effect has followed it (0..1).
    this.isHovered = false;
    this.isPressed = false;
    this.hover = 0;
    this.press = 0;
    // The liquid's level (0 empty .. 1 full) as drawn and where it is
    // heading, and the empty vessel's wait before it fills up again - see
    // setLiquid. Null until the first setLiquid(): that one just sets it.
    this.level = 1;
    this.levelTarget = 1;
    this.levelSet = false;
    this.drainFirst = false;
    this.emptyFor = 0;
    // Whether it should be up, and how far it has popped in (0..1).
    this.isShown = false;
    this.appear = 0;
    this.time = 0;
    this.sinceRipple = 0;
    this.sinceShine = 0;
    this.shine = null; // elapsed ms of the running sweep, or null
    this.spin = null; // elapsed ms of the running spin, or null

    this.view.on("pointerover", () => (this.isHovered = true));
    this.view.on("pointerout", () => {
      this.isHovered = false;
      this.isPressed = false;
    });
    this.view.on("pointerdown", () => (this.isPressed = true));
    this.view.on("pointerup", () => (this.isPressed = false));
    this.view.on("pointerupoutside", () => (this.isPressed = false));
    this.view.on("pointertap", () => this.playClick());

    this.onTick = () => this.update(ticker.deltaMS);
    ticker.add(this.onTick);
  }

  // Layers of the hexagon, back to front: drop shadow, dark rim, green
  // face, a glossy lighter top half, the sweeping light band (masked to
  // the face) and the label.
  buildBody(Text) {
    const { Graphics } = this;
    const { radius, rimColor } = this.options;
    const shadow = new Graphics()
      .poly(hexagonPoints(radius))
      .fill({ color: 0x000000, alpha: 0.35 });
    shadow.position.set(0, radius * 0.1);
    // The rim and the empty vessel are repainted as the colors change.
    const rim = new Graphics();
    const face = new Graphics();
    this.rimGfx = rim;
    this.faceGfx = face;
    // The liquid: redrawn every frame (see drawLiquid) and cut to the face.
    this.liquid = new Graphics();
    const liquidMask = new Graphics()
      .poly(hexagonPoints(radius * 0.88))
      .fill({ color: 0xffffff });
    this.liquid.mask = liquidMask;
    // The gloss: the face's upper half, lighter, fading out downward in
    // three bands.
    const gloss = new Graphics();
    this.glossGfx = gloss;
    const faceMask = new Graphics()
      .poly(hexagonPoints(radius * 0.88))
      .fill({ color: 0xffffff });
    gloss.mask = faceMask;
    // The light band: a slanted stripe slid across the face by update().
    this.shineBand = new Graphics()
      .poly([
        -radius * 0.18,
        -radius * 1.2,
        radius * 0.18,
        -radius * 1.2,
        radius * 0.02,
        radius * 1.2,
        -radius * 0.34,
        radius * 1.2,
      ])
      .fill({ color: 0xffffff, alpha: 0.45 });
    this.shineBand.visible = false;
    const shineMask = new Graphics()
      .poly(hexagonPoints(radius * 0.88))
      .fill({ color: 0xffffff });
    this.shineBand.mask = shineMask;

    this.label = new Text({
      text: tr("field.next"),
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
    this.label.anchor.set(0.5);
    this.body.addChild(
      shadow,
      rim,
      face,
      this.liquid,
      liquidMask,
      gloss,
      faceMask,
      this.shineBand,
      shineMask,
      this.label,
    );
  }

  // Pops the button in, or shrinks it away (after any spin it's in the
  // middle of). Can't be pressed while it's going.
  setShown(shown) {
    if (this.isShown === shown) return;
    this.isShown = shown;
    this.view.eventMode = shown ? "static" : "none";
    if (shown) {
      this.view.visible = true;
      // Fresh, so a ring and the shine come right away with it.
      this.sinceRipple = this.options.rippleEveryMs;
      this.sinceShine = this.options.shineEveryMs * 0.6;
    } else {
      this.isHovered = false;
      this.isPressed = false;
    }
  }

  // The liquid should end up `level` full (0..1). With `drainFirst` it
  // drains all the way out first, waits a moment and then fills up to
  // `level` - for a new phase. Like everything here it plays while the
  // button is up: when it comes back it glides from where it was.
  setLiquid(level, { drainFirst = false } = {}) {
    this.levelTarget = level;
    this.drainFirst = drainFirst;
    this.emptyFor = 0;
    if (!this.levelSet) {
      this.levelSet = true;
      this.level = level;
      this.drainFirst = false;
      this.applyPalette(level);
      this.drawLiquid();
    }
  }

  // Whether screen point (x, y) is over the button - for things that must
  // leave it alone, like the camera's edge scrolling.
  containsPoint(x, y) {
    if (!this.view.visible) return false;
    const center = this.view.getGlobalPosition();
    const scale = this.view.worldTransform.a;
    return (
      Math.hypot(x - center.x, y - center.y) <=
      this.options.radius * 1.2 * scale
    );
  }

  // A coin-flip spin, and a burst of rings.
  playClick() {
    this.spin = 0;
    this.addRipple(1.3);
    this.addRipple(1.7);
  }

  // A hexagon ring growing out from the rim and fading - `strength`
  // scales how far it gets. Takes a free ring of the set, or the oldest
  // one if they're all out.
  addRipple(strength = 1) {
    const rings = this.ripples.children;
    const ring =
      rings.find((candidate) => candidate.age === null) ??
      rings.reduce((oldest, candidate) =>
        candidate.age > oldest.age ? candidate : oldest,
      );
    ring.age = 0;
    ring.strength = strength;
    ring.visible = true;
  }

  update(deltaMS) {
    if (!this.view.visible) return;
    const o = this.options;
    this.time += deltaMS;

    // Popping in or shrinking away - not until a click's spin is over.
    const appearTarget = this.isShown || this.spin !== null ? 1 : 0;
    const appearStep = deltaMS / o.appearMs;
    this.appear += Math.max(
      -appearStep,
      Math.min(appearStep, appearTarget - this.appear),
    );
    if (this.appear <= 0 && !this.isShown) {
      this.view.visible = false;
      return;
    }
    // Overshoots a little before settling - a pop rather than a slide.
    const t = this.appear - 1;
    this.view.scale.set(1 + 2.7 * t * t * t + 1.7 * t * t);

    // Hover and press ease toward the pointer's state, frame-rate
    // independently (1 - e^(-rate * dt)), instead of snapping.
    const follow = 1 - Math.exp((-o.followRate * deltaMS) / 1000);
    this.hover += ((this.isHovered ? 1 : 0) - this.hover) * follow;
    this.press += ((this.isPressed ? 1 : 0) - this.press) * follow;

    const breathe = Math.sin((this.time / o.breatheMs) * Math.PI * 2);
    const scale =
      (1 + breathe * 0.04) * (1 + 0.1 * this.hover - 0.1 * this.press);
    // The spin: squashed flat and opened out again, twice over - from
    // the front, to the back (mirrored), to the front.
    let spinX = 1;
    if (this.spin !== null) {
      this.spin += deltaMS;
      const t = Math.min(this.spin / o.spinMs, 1);
      spinX = Math.cos(t * Math.PI * 2);
      if (t >= 1) this.spin = null;
    }
    this.body.scale.set(scale * spinX, scale);
    // A little hop every breath, up and down.
    this.body.y = -Math.max(0, breathe) * o.radius * 0.1;

    this.glow.alpha = 0.2 + 0.1 * (breathe + 1) + 0.25 * this.hover;
    this.glow.scale.set(scale * (1 + 0.04 * (breathe + 1)));

    this.updateLiquid(deltaMS);

    this.sinceRipple += deltaMS;
    if (this.sinceRipple >= o.rippleEveryMs) {
      this.sinceRipple = 0;
      this.addRipple(1.2);
    }
    this.ripples.children.forEach((ring) => {
      if (ring.age === null) return;
      ring.age += deltaMS;
      const t = ring.age / o.rippleMs;
      if (t >= 1) {
        ring.age = null;
        ring.visible = false;
        return;
      }
      ring.scale.set(1 + t * 0.6 * ring.strength);
      ring.alpha = (1 - t) * 0.8;
    });

    // The light band slides across from left to right, then waits.
    this.sinceShine += deltaMS;
    if (this.shine === null && this.sinceShine >= o.shineEveryMs) {
      this.sinceShine = 0;
      this.shine = 0;
    }
    if (this.shine !== null) {
      this.shine += deltaMS;
      const sweep = Math.min(this.shine / o.shineMs, 1);
      this.shineBand.visible = true;
      this.shineBand.x = (sweep * 2 - 1) * o.radius * 1.3;
      if (sweep >= 1) {
        this.shine = null;
        this.shineBand.visible = false;
      }
    }
  }

  // The button's colors for how full it is (`greenness` 0 = empty and
  // grey .. 1 = full and green): the rim, the empty vessel, the glow, the
  // ripples, the label's outline - repainted only when they have really
  // changed (in 1/24ths), the liquid itself reads them every frame
  // (drawLiquid).
  applyPalette(greenness) {
    const o = this.options;
    const t = Math.round(Math.min(Math.max(greenness, 0), 1) * 24) / 24;
    if (t === this.greenness) return;
    this.greenness = t;
    const mix = (grey, green) => mixColors(grey, green, t);
    this.palette = {
      rim: mix(o.greyRimColor, o.rimColor),
      base: mix(o.greyBaseColor, o.baseColor),
      light: mix(o.greyLightColor, o.lightColor),
      empty: mix(o.greyEmptyColor, o.emptyColor),
    };
    const { rim, light, empty } = this.palette;
    const { radius } = o;
    this.rimGfx.clear().poly(hexagonPoints(radius)).fill({ color: rim });
    this.faceGfx
      .clear()
      .poly(hexagonPoints(radius * 0.88))
      .fill({ color: empty });
    this.glow
      .clear()
      .poly(hexagonPoints(radius * 1.18))
      .fill({ color: light });
    this.ripples.children.forEach((ring) => {
      ring
        .clear()
        .poly(hexagonPoints(radius))
        .stroke({ width: 3, color: light });
    });
    this.label.style.stroke = { color: rim, width: 4, join: "round" };
    // The gloss: the face's upper half, lighter, fading out downward in
    // three bands.
    this.glossGfx.clear();
    [0.5, 0.32, 0.16].forEach((alpha, band) => {
      this.glossGfx
        .rect(-radius, -radius, radius * 2, radius * (0.55 + band * 0.25))
        .fill({ color: light, alpha: alpha * 0.45 });
    });
  }

  // The level glides toward its target (through empty first, if asked).
  updateLiquid(deltaMS) {
    const o = this.options;
    let goal = this.levelTarget;
    if (this.drainFirst) {
      goal = 0;
      if (this.level < 0.02) {
        this.emptyFor += deltaMS;
        if (this.emptyFor >= o.refillWaitMs) this.drainFirst = false;
      }
    }
    const follow = 1 - Math.exp((-o.liquidRate * deltaMS) / 1000);
    // Draining takes the time it takes; filling up is quicker.
    const rate = goal > this.level ? follow * 2.2 : follow;
    this.level += (goal - this.level) * Math.min(rate, 1);
    if (Math.abs(goal - this.level) < 0.002) this.level = goal;
    this.applyPalette(this.level);
    this.drawLiquid();
  }

  // The liquid in the face: a sloshing surface at the current level over a
  // lighter wave behind it, a bright line along the top and bubbles
  // rising - all cut to the face by its mask.
  drawLiquid() {
    const o = this.options;
    const R = o.radius * 0.88;
    const g = this.liquid;
    g.clear();
    const level = this.level;
    if (level <= 0.003) return;
    const top = R - level * 2 * R;
    // Waves flatten out toward empty and full - nothing to slosh against.
    const calm = Math.min(1, level * 6, (1 - level) * 6 + 0.35);
    const amp = R * 0.07 * calm;
    const phase = (this.time / o.sloshMs) * Math.PI * 2;
    const step = (R * 2) / 16;
    const wave = (offset, k, scale) => {
      const points = [];
      for (let x = -R; x <= R + 0.1; x += step) {
        points.push(
          x,
          top + Math.sin((x / R) * k + phase + offset) * amp * scale,
        );
      }
      return points;
    };
    const fillWave = (points, color, alpha) => {
      g.poly([...points, R, R + 2, -R, R + 2]).fill({ color, alpha });
    };
    // A lighter wave behind, sloshing the other way.
    const { palette } = this;
    fillWave(wave(Math.PI, 2.4, 0.8), palette.light, 0.5);
    fillWave(wave(0, 2.0, 1), palette.base, 1);
    // A darker body toward the bottom, for depth.
    g.rect(-R, Math.max(top, 0), R * 2, R + 2 - Math.max(top, 0)).fill({
      color: palette.rim,
      alpha: 0.28,
    });
    g.poly(wave(0, 2.0, 1), false).stroke({
      width: 1.6,
      color: palette.light,
      alpha: 0.7,
    });
    // Bubbles, each rising from the bottom to the surface at its own pace.
    for (let i = 0; i < o.bubbles; i += 1) {
      const rise = (this.time / 2600 + i / o.bubbles) % 1;
      const y = R - rise * (R - top);
      if (y <= top + 2) continue;
      const x = Math.sin(i * 2.7 + this.time / 900) * R * 0.45;
      g.circle(x, y, 1.6 + (i % 2)).stroke({
        width: 1,
        color: palette.light,
        alpha: 0.6 * (1 - rise),
      });
    }
  }

  destroy() {
    this.options.ticker.remove(this.onTick);
  }
}
