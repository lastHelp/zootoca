// Short-lived water marks around a swimming lizard - the usual top-down 2D
// tricks (no water simulation): rings that grow and fade, droplets thrown
// out of a splash, crescent waves left behind a swimmer (its wake), and
// wet spots it drips onto the land after climbing out. SwimScenario decides
// when and where; this only draws them.
//
// Every mark sits on a tile (a Figure) at an offset in the tile's own,
// unscaled units, and follows that tile's current on-screen transform
// (camera pan, globe squash, wrapping round the endless field) - like
// FoodMarkers, so update() has to run every frame after SceneCamera.update().
// Marks on a tile SceneCamera doesn't render right now stay hidden.

const FOAM_COLOR = 0xeaf7ff;
const WET_COLOR = 0x2f4a63;

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

// One mark's look over its life - t runs 0..1. Sizes are in the tile's
// units; `size` is the lizard's own (Lizard.scale).
const DRAWERS = {
  // A ring growing from `from` to `to` (of size), thinning as it fades.
  ring: (graphics, t, { size, from, to, width, alpha }) => {
    const radius = size * (from + (to - from) * easeOutCubic(t));
    graphics.circle(0, 0, radius).stroke({
      width: size * width * (1 - t * 0.7),
      color: FOAM_COLOR,
      alpha: alpha * (1 - t),
    });
  },
  // Part of a ring, behind the swimmer (`heading` is the way it swims):
  // one after another, they spread out into a V behind it.
  crescent: (graphics, t, { size, heading, spread }) => {
    const radius = size * (0.15 + 0.45 * easeOutCubic(t));
    const back = heading + Math.PI;
    const start = back - spread;
    graphics
      .moveTo(Math.cos(start) * radius, Math.sin(start) * radius)
      .arc(0, 0, radius, start, back + spread)
      .stroke({
        width: size * 0.05 * (1 - t * 0.6),
        color: FOAM_COLOR,
        alpha: 0.75 * (1 - t),
        cap: "round",
      });
  },
  // A droplet thrown out along `angle` - it flies `reach` (of size) and,
  // seen from above, "hops": a lift toward the screen's top, mid-flight.
  droplet: (graphics, t, { size, angle, reach, radius }) => {
    const distance = size * reach * easeOutCubic(t);
    const lift = size * reach * 0.35 * Math.sin(Math.PI * t);
    graphics
      .circle(
        Math.cos(angle) * distance,
        Math.sin(angle) * distance - lift,
        size * radius * (1 - t * 0.5),
      )
      .fill({ color: FOAM_COLOR, alpha: 1 - t * t });
  },
  // A dark wet spot on the ground, drying up.
  wetSpot: (graphics, t, { size, radius }) => {
    graphics
      .circle(0, 0, size * radius)
      .fill({ color: WET_COLOR, alpha: 0.35 * (1 - t) });
  },
};

export class WaterEffects {
  constructor(Container, Graphics) {
    this.Graphics = Graphics;
    this.view = new Container();
    this.marks = [];
  }

  // A mark of `kind` (see DRAWERS) on `fig`'s tile at (x, y), lasting
  // `duration` ms (after `delay` ms) - `params` go to its drawer.
  add(kind, fig, x, y, duration, params, delay = 0) {
    const graphics = new this.Graphics();
    graphics.visible = false;
    this.view.addChild(graphics);
    this.marks.push({
      graphics,
      draw: DRAWERS[kind],
      fig,
      x,
      y,
      age: -delay,
      duration,
      params,
    });
  }

  // Jumping into the water: two rings, one after the other, and a spray
  // of droplets - most of them thrown forward, the way it jumped in.
  splash(fig, x, y, size, heading) {
    this.add("ring", fig, x, y, 700, {
      size,
      from: 0.2,
      to: 1.1,
      width: 0.09,
      alpha: 0.95,
    });
    this.add(
      "ring",
      fig,
      x,
      y,
      800,
      { size, from: 0.1, to: 0.8, width: 0.06, alpha: 0.7 },
      180,
    );
    this.spray(fig, x, y, size, heading, 12, 0.9);
  }

  // Climbing out: a small ring left on the water's edge and fewer, shorter
  // droplets shaken off.
  emerge(fig, x, y, size, heading) {
    this.add("ring", fig, x, y, 600, {
      size,
      from: 0.15,
      to: 0.7,
      width: 0.06,
      alpha: 0.8,
    });
    this.spray(fig, x, y, size, heading, 7, 0.55);
  }

  // `count` droplets around (x, y), packed toward `heading`.
  spray(fig, x, y, size, heading, count, reach) {
    for (let index = 0; index < count; index += 1) {
      // -1..1 skewed toward 0, so most fly the way the lizard was going.
      const side = (Math.random() * 2 - 1) ** 3;
      this.add("droplet", fig, x, y, 420 + Math.random() * 260, {
        size,
        angle: heading + side * Math.PI,
        reach: reach * (0.5 + Math.random() * 0.6),
        radius: 0.035 + Math.random() * 0.035,
      });
    }
  }

  // A swimmer's wake - one crescent behind it.
  wake(fig, x, y, size, heading) {
    this.add("crescent", fig, x, y, 900, { size, heading, spread: 0.9 });
  }

  // A swimmer floating on the spot - a slow ring around it.
  ripple(fig, x, y, size) {
    this.add("ring", fig, x, y, 1600, {
      size,
      from: 0.45,
      to: 1.05,
      width: 0.04,
      alpha: 0.55,
    });
  }

  // A drop of water left on the land by a wet lizard.
  drip(fig, x, y, size) {
    this.add("wetSpot", fig, x, y, 1800, {
      size,
      radius: 0.04 + Math.random() * 0.05,
    });
  }

  update(ticker) {
    this.marks = this.marks.filter((mark) => {
      mark.age += ticker.deltaMS;
      if (mark.age >= mark.duration) {
        mark.graphics.destroy();
        return false;
      }
      const { graphics, fig } = mark;
      const tile = fig.figure;
      graphics.visible = mark.age >= 0 && tile.renderable;
      if (!graphics.visible) return true;
      graphics.position.set(
        tile.position.x + mark.x * tile.scale.x,
        tile.position.y + mark.y * tile.scale.y,
      );
      graphics.scale.copyFrom(tile.scale);
      graphics.skew.copyFrom(tile.skew);
      graphics.clear();
      mark.draw(graphics, mark.age / mark.duration, mark.params);
      return true;
    });
  }

  clear() {
    this.marks.forEach((mark) => mark.graphics.destroy());
    this.marks = [];
  }
}
