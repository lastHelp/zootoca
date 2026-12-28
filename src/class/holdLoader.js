// Default look of a HoldLoader - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  radius: 10,
  width: 3.5,
  color: 0xffffff,
  trackColor: 0x000000,
  trackAlpha: 0.35,
  // Where it sits relative to the pointer - below-right, clear of the
  // cursor's own arrow.
  offsetX: 18,
  offsetY: 18,
};

// A small ring next to the pointer filling up clockwise from the top - how
// far along a press-and-hold is. Hidden until show() is called. Its `view`
// goes on top of everything and never takes the pointer.
export class HoldLoader {
  constructor(Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.view = new Graphics();
    this.view.eventMode = "none";
    this.view.visible = false;
  }

  // Shows the ring `progress` (0..1) full, next to global point (x, y).
  show(progress, x, y) {
    const { radius, width, color, trackColor, trackAlpha, offsetX, offsetY } =
      this.options;
    this.view.visible = true;
    this.view.position.set(x + offsetX, y + offsetY);
    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * progress;
    this.view
      .clear()
      .circle(0, 0, radius)
      .stroke({ width, color: trackColor, alpha: trackAlpha });
    if (progress > 0) {
      this.view
        .moveTo(Math.cos(start) * radius, Math.sin(start) * radius)
        .arc(0, 0, radius, start, end)
        .stroke({ width, color, cap: "round" });
    }
  }

  hide() {
    this.view.visible = false;
  }

  destroy() {
    this.view.destroy();
  }
}
