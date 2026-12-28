const DEFAULT_OPTIONS = {
  radius: 30,
  rimColor: 0x145c27,
  baseColor: 0x2fae4a,
  lightColor: 0x8be89a,
  iconColor: 0xffffff,
  mutedColor: 0xff6b5a,
  // Ticker driving the animations (app.ticker). Required.
  ticker: null,
  followRate: 18,
  onTap: () => {},
};

// A round sound switch in the look of the other buttons: a speaker whose
// sound waves pulse outward while the music plays, and a red cross beside
// it when muted. Grows under the pointer, squashes when pressed. Its `view`
// has its origin at its center.
export class SoundButton {
  constructor(Container, Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { radius, rimColor, baseColor, lightColor, ticker } = this.options;
    this.view = new Container();
    this.view.eventMode = "static";
    this.view.cursor = "pointer";
    this.view.hitArea = {
      contains: (x, y) => x * x + y * y <= (radius + 6) ** 2,
    };

    this.body = new Container();
    const shadow = new Graphics()
      .circle(0, radius * 0.1, radius)
      .fill({ color: 0x000000, alpha: 0.4 });
    const rim = new Graphics().circle(0, 0, radius).fill({ color: rimColor });
    const face = new Graphics()
      .circle(0, 0, radius - 5)
      .fill({ color: baseColor });
    const gloss = new Graphics()
      .ellipse(0, -radius * 0.38, radius * 0.62, radius * 0.36)
      .fill({ color: lightColor, alpha: 0.35 });
    this.icon = new Graphics();
    this.body.addChild(shadow, rim, face, gloss, this.icon);
    this.view.addChild(this.body);

    this.muted = false;
    this.isHovered = false;
    this.isPressed = false;
    this.hover = 0;
    this.press = 0;
    this.time = 0;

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
      this.options.onTap();
    });
    this.onTick = () => this.update(ticker.deltaMS);
    ticker.add(this.onTick);
    this.drawIcon();
  }

  setMuted(muted) {
    this.muted = muted;
    this.drawIcon();
  }

  drawIcon() {
    const { radius, iconColor, mutedColor } = this.options;
    const s = radius / 30;
    const g = this.icon.clear();
    // The speaker: a box and its cone, shifted left to leave room for the
    // waves / the cross.
    g.poly([
      -16 * s, -6 * s,
      -9 * s, -6 * s,
      0, -14 * s,
      0, 14 * s,
      -9 * s, 6 * s,
      -16 * s, 6 * s,
    ]).fill({ color: iconColor });

    if (this.muted) {
      const c = 9 * s;
      g.moveTo(5 * s, -c / 2 - 1)
        .lineTo(5 * s + c, c / 2 + 1)
        .moveTo(5 * s + c, -c / 2 - 1)
        .lineTo(5 * s, c / 2 + 1)
        .stroke({ width: 3.5 * s, color: mutedColor, cap: "round" });
      return;
    }
    // Three waves, each swelling in turn - the sound going out.
    for (let wave = 0; wave < 3; wave += 1) {
      const phase = (this.time / 900 - wave / 3) % 1;
      const pulse = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
      const r = (6 + wave * 5) * s;
      g.arc(2 * s, 0, r, -Math.PI / 4, Math.PI / 4).stroke({
        width: 2.6 * s,
        color: iconColor,
        alpha: 0.35 + 0.65 * pulse,
        cap: "round",
      });
    }
  }

  update(deltaMS) {
    const o = this.options;
    this.time += deltaMS;
    const follow = 1 - Math.exp((-o.followRate * deltaMS) / 1000);
    this.hover += ((this.isHovered ? 1 : 0) - this.hover) * follow;
    this.press += ((this.isPressed ? 1 : 0) - this.press) * follow;
    this.body.scale.set(1 + 0.1 * this.hover - 0.1 * this.press);
    if (!this.muted) this.drawIcon();
  }

  destroy() {
    this.options.ticker.remove(this.onTick);
    this.view.destroy({ children: true });
  }
}
