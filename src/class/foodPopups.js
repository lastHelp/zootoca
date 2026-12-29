// "+N" in green over a tile whenever a lizard eats there (see
// FoodPopupScenario) - in yellow for what it puts by as fat (a fat reserve,
// see Lizard.eat): it shows up on the tile, floats up and fades out.
//
// Each popup sits on a tile (a Figure) and follows that tile's current
// on-screen position (camera pan, globe squash, wrapping round the endless
// field) - like WaterEffects, so update() has to run every frame after
// SceneCamera.update(). The text itself stays upright and unsquashed, so it
// reads the same anywhere on the globe.
const DEFAULT_OPTIONS = {
  durationMs: 2000,
  // How far it floats up over its life, in tile radii.
  rise: 0.9,
  // Fully visible until this far into its life, then fades out.
  fadeFrom: 0.6,
  fontSize: 18,
  color: 0x5cf05a,
  outline: 0x123312,
  fatColor: 0xf2c230,
  fatOutline: 0x3a2c06,
};

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

export class FoodPopups {
  constructor(Container, Text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.Text = Text;
    this.view = new Container();
    this.popups = [];
  }

  // A "+amount" popup on `fig`'s tile - yellow if it's `fat`, `delayMs`
  // after now.
  add(fig, amount, { fat = false, delayMs = 0 } = {}) {
    const { fontSize } = this.options;
    const color = fat ? this.options.fatColor : this.options.color;
    const outline = fat ? this.options.fatOutline : this.options.outline;
    const label = new this.Text({
      text: `+${amount}`,
      style: {
        fontFamily: "Arial",
        fontWeight: "bold",
        fontSize,
        fill: color,
        stroke: { color: outline, width: 4, join: "round" },
      },
    });
    label.anchor.set(0.5);
    label.visible = false;
    this.view.addChild(label);
    this.popups.push({ label, fig, age: -delayMs });
  }

  update(ticker) {
    const { durationMs, rise, fadeFrom } = this.options;
    this.popups = this.popups.filter((popup) => {
      popup.age += ticker.deltaMS;
      if (popup.age >= durationMs) {
        popup.label.destroy();
        return false;
      }
      const { label, fig } = popup;
      const tile = fig.figure;
      label.visible = tile.renderable && popup.age >= 0;
      if (!label.visible) return true;
      const t = popup.age / durationMs;
      label.position.set(
        tile.position.x,
        tile.position.y - fig.radius * rise * easeOutCubic(t),
      );
      label.alpha = t < fadeFrom ? 1 : 1 - (t - fadeFrom) / (1 - fadeFrom);
      return true;
    });
  }

  // Whether a popup over `fig` is still on its way (or yet to start).
  isShowingOn(fig) {
    return this.popups.some((popup) => popup.fig === fig);
  }

  clear() {
    this.popups.forEach((popup) => popup.label.destroy());
    this.popups = [];
  }
}
