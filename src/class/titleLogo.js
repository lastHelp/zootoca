import { CAP, layoutTitle, placePolys } from "../helpers/titleGlyphs.js";
import { createRandom } from "../helpers/random.js";
import { TITLE_STYLE } from "../helpers/titleStyles.js";

// How far the lettering's own paint (shadow, outline) reaches past the
// glyphs' edge.
const OUTLINE = 5;
// A light band sweeps over the letters every SHINE_EVERY_S, for SHINE_S.
const SHINE_EVERY_S = 5.5;
const SHINE_S = 1.2;

// The game's title, "Zootoca", as living lettering (see helpers/titleGlyphs.js
// for the letters, helpers/titleStyles.js for its look).
//
// Layers, bottom to top: the drop shadow; `back` (what sits behind the
// letters - eyes in the O's, tails...); the letters' body with a dark
// outline; the skin (scales, bone, stone...) and a gloss, both cut to the
// letters' shape by a mask; the traveling shine; `front` (teeth, claws,
// eyelids, fins...). Everything but `back` and `front` is painted once per
// style; those two are redrawn every frame by the style, from the time.
//
// Its `view` has its origin at the middle of the letters. `width` and the
// extent (how far the style's extras reach past the letters) are in the
// title's own units - the caller scales the view to fit the screen.
export class TitleLogo {
  constructor(Container, Graphics, FillGradient, options = {}) {
    this.Graphics = Graphics;
    this.FillGradient = FillGradient;
    this.ticker = options.ticker;
    this.layout = layoutTitle();
    this.width = this.layout.width;
    this.height = CAP;
    this.pointer = null;
    this.time = 0;
    this.style = TITLE_STYLE;
    this.state = null;

    this.view = new Container();
    this.stage = new Container();
    this.stage.position.set(-this.width / 2, -CAP / 2);
    this.view.addChild(this.stage);

    this.shadow = new Graphics();
    this.back = new Graphics();
    this.body = new Graphics();
    this.skinLayer = new Container();
    this.sheen = new Graphics();
    this.skin = new Graphics();
    this.shine = new Graphics();
    this.mask = new Graphics();
    this.front = new Graphics();
    this.skinLayer.addChild(this.skin, this.sheen, this.shine);
    this.skinLayer.mask = this.mask;
    this.stage.addChild(
      this.shadow,
      this.back,
      this.body,
      this.skinLayer,
      this.mask,
      this.front,
    );

    this.polys = this.layout.letters.flatMap((letter) => placePolys(letter));
    this.context = {
      width: this.width,
      pos: this.layout.letters.map((letter) => letter.x),
      pointer: null,
      dt: 0,
    };
    this.state = this.style.create?.(this.context) ?? {};
    this.paint();
    if (this.ticker) {
      this.onTick = () => this.update(this.ticker.deltaMS);
      this.ticker.add(this.onTick);
    }
  }

  // How far the style's extras reach beyond the letters' box.
  get extent() {
    return this.style.extent;
  }

  // The pointer's place on the screen (global), for styles that look at it;
  // null when there's none.
  setPointer(x, y) {
    this.pointer = x === null ? null : { x, y };
  }

  // Everything that doesn't move: shadow, outline, body, skin, gloss.
  paint() {
    const { palette, skin } = this.style;
    const { shadow, body, mask, sheen } = this;
    const reach = this.width + 20;

    shadow.clear();
    this.polys.forEach((poly) => shadow.poly(poly).fill({ color: 0x000000 }));
    shadow.position.set(4, 7);
    shadow.alpha = 0.45;

    body.clear();
    // A pale rim round the dark outline lifts the lettering off the
    // green backdrop.
    this.polys.forEach((poly) => {
      body
        .poly(poly)
        .fill({ color: palette.rim })
        .stroke({ width: OUTLINE + 5, color: palette.rim, join: "round" });
    });
    this.polys.forEach((poly) => {
      body
        .poly(poly)
        .fill({ color: palette.outline })
        .stroke({ width: OUTLINE, color: palette.outline, join: "round" });
    });
    this.polys.forEach((poly) => body.poly(poly).fill({ color: palette.fill }));

    mask.clear();
    this.polys.forEach((poly) => mask.poly(poly).fill({ color: 0xffffff }));

    this.skin.clear();
    skin(this.skin, { width: this.width, height: CAP }, createRandom(7), palette);

    // Light from above: bright on top, darker toward the baseline.
    sheen.clear();
    sheen.rect(-10, -10, reach, CAP + 20).fill(
      new this.FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
          { offset: 0, color: "rgba(255,255,255,0.42)" },
          { offset: 0.35, color: "rgba(255,255,255,0.05)" },
          { offset: 0.7, color: "rgba(0,0,0,0.05)" },
          { offset: 1, color: "rgba(0,0,0,0.38)" },
        ],
        textureSpace: "local",
      }),
    );

    this.shine.clear();
    this.shine
      .poly([-14, -10, 8, -10, -6, CAP + 10, -28, CAP + 10])
      .fill({ color: 0xffffff, alpha: 0.4 });
  }

  update(deltaMS) {
    const dt = Math.min(deltaMS, 100) / 1000;
    this.time += dt;
    const t = this.time;
    const context = this.context;
    context.dt = dt;
    context.pointer = this.pointer
      ? this.stage.toLocal(this.pointer)
      : null;

    const cycle = t % SHINE_EVERY_S;
    const sweep = cycle / SHINE_S;
    this.shine.visible = sweep < 1;
    this.shine.x = -30 + sweep * (this.width + 60);

    this.back.clear();
    this.front.clear();
    this.style.back?.(this.back, t, context, this.state);
    this.style.front?.(this.front, t, context, this.state);
  }

  destroy() {
    if (this.ticker) this.ticker.remove(this.onTick);
    this.view.destroy({ children: true });
  }
}
