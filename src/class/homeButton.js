// Default look of a HomeButton - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  // Height of the house, roof included.
  size: 34,
  color: 0xffffff,
  // The plate under it: a rounded square of see-through black, `padding`
  // round the house on every side.
  plateColor: 0x000000,
  plateAlpha: 0.45,
  padding: 10,
  plateRadius: 10,
  // Ticker driving the animations (app.ticker). Required.
  ticker: null,
  followRate: 16,
  onTap: () => {},
};

// A plain little house icon - the way back to the main screen (see
// HomeScenario): a white house on a see-through black plate, growing under
// the pointer. Its `view` has its origin at the house's center.
export class HomeButton {
  constructor(Container, Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { size, ticker } = this.options;
    this.view = new Container();
    this.view.eventMode = "static";
    this.view.cursor = "pointer";
    // The whole plate.
    const reach = this.halfSize;
    this.view.hitArea = {
      contains: (x, y) => Math.abs(x) <= reach && Math.abs(y) <= reach,
    };
    this.plate = new Graphics();
    this.body = new Graphics();
    this.view.addChild(this.plate, this.body);

    this.isHovered = false;
    this.hover = 0;
    this.draw();

    this.view.on("pointerover", () => (this.isHovered = true));
    this.view.on("pointerout", () => (this.isHovered = false));
    this.view.on("pointertap", (event) => {
      event.stopPropagation();
      this.options.onTap();
    });
    this.onTick = () => this.update(ticker.deltaMS);
    ticker.add(this.onTick);
  }

  // Half the plate's side - the button's reach from its center.
  get halfSize() {
    return this.options.size / 2 + this.options.padding;
  }

  // Whether `x, y` (in its parent's space) is on the button.
  containsPoint(x, y) {
    const reach = this.halfSize;
    return (
      this.view.visible &&
      Math.abs(x - this.view.x) <= reach &&
      Math.abs(y - this.view.y) <= reach
    );
  }

  // A plain white house: the roof with its chimney over the walls, the
  // door cut out of them.
  draw() {
    const { size, color } = this.options;
    const wallHalf = size * 0.34;
    const wallTop = -size * 0.08;
    const bottom = size * 0.5;
    const peak = -size * 0.5;
    const eave = size * 0.5;
    const doorHalf = size * 0.11;
    const doorTop = bottom - size * 0.34;
    const { plateColor, plateAlpha, plateRadius } = this.options;
    const half = this.halfSize;
    this.plate
      .clear()
      .roundRect(-half, -half, half * 2, half * 2, plateRadius)
      .fill({ color: plateColor, alpha: plateAlpha });
    this.body
      .clear()
      .rect(size * 0.16, peak + size * 0.06, size * 0.14, size * 0.26)
      .fill({ color })
      .poly([-eave, wallTop + size * 0.04, 0, peak, eave, wallTop + size * 0.04])
      .fill({ color })
      .poly([
        -wallHalf, wallTop,
        wallHalf, wallTop,
        wallHalf, bottom,
        doorHalf, bottom,
        doorHalf, doorTop,
        -doorHalf, doorTop,
        -doorHalf, bottom,
        -wallHalf, bottom,
      ])
      .fill({ color });
  }

  update(deltaMS) {
    const follow = 1 - Math.exp((-this.options.followRate * deltaMS) / 1000);
    this.hover += ((this.isHovered ? 1 : 0) - this.hover) * follow;
    this.view.scale.set(1 + 0.15 * this.hover);
  }

  destroy() {
    this.options.ticker.remove(this.onTick);
    this.view.destroy({ children: true });
  }
}
