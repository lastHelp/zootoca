import { drawTick } from "../helpers/icons.js";
import {
  edgePointToward,
  findStartTiles,
  isInView,
  isOverView,
  pickStartTile,
  stepReveal,
} from "../helpers/arrival.js";

// Where a tile's tick sits, as fractions of the tile radius - on the left,
// across from the food's column (see FoodMarkers).
const TICK_X = -0.5;
const TICK_Y = 0.1;
const ICON_RADIUS = 0.36; // icon size, see drawTick
// A tile can have several ticks (one a shedder left there, see
// ShedScenario): the 2nd, 3rd... sit this far (tile radii) off the first,
// round it - and the same again past the last.
const TICK_OFFSETS = [
  [0, 0],
  [0.22, -0.2],
  [0.02, 0.26],
  [0.26, 0.1],
  [-0.2, -0.22],
  [-0.16, 0.3],
];
const tickOffset = (index) => TICK_OFFSETS[index % TICK_OFFSETS.length];
// A new tick on a tile in view hops in (see hopIn): HOP_MS a hop, about
// one every HOP_LENGTH tile radii of the way (HOPS at least and at most),
// HOP_HEIGHT tile radii high; it may wait up to HOP_DELAY_MS before
// setting off, so a few new ones don't all move as one. Each landing
// squashes it a little; the last one, LAND_MS long, settles it.
const HOP_MS = 260;
const HOP_LENGTH = 0.9;
const HOPS = [2, 7];
const HOP_HEIGHT = 0.35;
const HOP_DELAY_MS = 350;
const LAND_MS = 220;
// Jumping onto a lizard (see attach): how long, and how high the hop goes,
// in tile radii.
const JUMP_MS = 550;
const JUMP_HEIGHT = 0.6;

// Killed by its lizard's venom (see die): it shivers for SHIVER_MS, going
// venom-violet (POISON_TINT) and then dead gray (DEAD_TINT), then rolls
// onto its back and drops off, DROP of the lizard's size (Lizard.scale)
// down, fading out - DIE_MS in all.
const DIE_MS = 1300;
const SHIVER_MS = 500;
const SHIVER_ANGLE = 0.35;
const POISON_TINT = 0xb06cff;
const DEAD_TINT = 0x6f6a66;
const DROP = 1.2;

const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOutBack = (t) =>
  1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

// Ticks on the tiles that have any (figure.tick - how many, see
// TickScenario) - the bad bug, drawn like the food (a pale sticker edge,
// see drawTick), side by side (TICK_OFFSETS).
//
// Like FoodMarkers, each follows its tile's on-screen transform, so
// update() has to run every frame after SceneCamera.update(), and shows only
// while a lizard sees the tile, fading in and out with it.
//
// A new one on a tile in view hops in from what no lizard sees (see
// helpers/arrival.js): a run of little jumps, out of the fog or off an
// inactive tile - or in from the screen's edge.
export class TickMarkers {
  // figures: every tile of the field - where ticks can hop in from.
  // screen: the screen's rectangle (app.screen), for hops from its edge.
  constructor(Container, Graphics, { figures = [], screen = null } = {}) {
    this.Graphics = Graphics;
    this.figures = figures;
    this.screen = screen;
    this.view = new Container();
    // Ticks jumping onto lizards - a layer of their own, over the lizards
    // (the tiles' ticks are under them).
    this.jumpView = new Container();
    // The tick's shared context, by tile radius.
    this.contexts = new Map();
    // Each tile's ticks, by Figure: { graphics (one a tick), hop, landing }
    // - `hop` while the first is on its way (see hopIn), `landing` (ms into
    // it) while it settles.
    this.markers = new Map();
    // Ticks jumping onto lizards right now (see attach).
    this.jumps = [];
    // Ticks dying on lizards right now (see die).
    this.deaths = [];
  }

  getContext(radius) {
    let context = this.contexts.get(radius);
    if (!context) {
      const builder = new this.Graphics();
      drawTick(builder, ICON_RADIUS * radius);
      context = builder.context;
      this.contexts.set(radius, context);
    }
    return context;
  }

  // Call again whenever ticks come or go. A new one on a tile in view comes
  // up out of the ground unless `animate` is false.
  // `from`: the tile a new one hops over from (see TickScenario.spread) -
  // otherwise one out of view nearby.
  setTicks(figures, { animate = true, from = null } = {}) {
    // Where ticks can hop in from - found once for the whole call.
    let starts = null;
    figures.forEach((fig) => {
      const marker = this.markers.get(fig);
      const count = fig.tick || 0;
      if (!count) {
        if (!marker) return;
        this.drop(fig);
        return;
      }
      if (marker) {
        // As many as the tile has now.
        while (marker.graphics.length < count) {
          marker.graphics.push(this.addTickGraphics(fig));
        }
        while (marker.graphics.length > count) marker.graphics.pop().destroy();
        return;
      }
      const graphics = Array.from({ length: count }, () =>
        this.addTickGraphics(fig),
      );
      const added = { graphics, hop: null, landing: null };
      if (animate && (isInView(fig) || Boolean(from && isInView(from)))) {
        starts ??= findStartTiles(this.figures);
        this.hopIn(added, fig, starts, from);
      }
      this.markers.set(fig, added);
    });
  }

  addTickGraphics(fig) {
    const graphics = new this.Graphics(this.getContext(fig.radius));
    this.view.addChild(graphics);
    return graphics;
  }

  // Every tick of `fig`'s marker gone.
  drop(fig) {
    const marker = this.markers.get(fig);
    if (!marker) return;
    marker.graphics.forEach((graphics) => graphics.destroy());
    marker.hop?.hopper.destroy();
    this.markers.delete(fig);
  }

  // Sends the tick of `marker` hopping to its place on `fig`: from one of
  // the nearest of `starts` (tiles out of view), or from the screen's edge.
  // Its place stays empty until it gets there.
  hopIn(marker, fig, starts, origin = null) {
    const from = origin ?? pickStartTile(starts, fig);
    const hopper = new this.Graphics(this.getContext(fig.radius));
    hopper.visible = false;
    // Over the tiles' ticks, so it passes over them.
    this.view.addChild(hopper);
    marker.graphics.forEach((graphics) => (graphics.visible = false));
    marker.hop = {
      hopper,
      fromFig: from,
      fromX: (Math.random() - 0.5) * fig.radius,
      fromY: (Math.random() - 0.5) * fig.radius,
      fromEdge: from ? null : edgePointToward(this.screen, fig),
      age: -Math.random() * HOP_DELAY_MS,
      hops: null, // counted on its first frame, from how far it has to go
      shown: 0, // see stepReveal
    };
  }

  // A tick on `fig` (its last one) jumps onto `lizard` (which stands
  // there), to its `spot` (see Lizard.getTickPoint) - and is gone from the
  // tile. Resolves once it's landed, for the lizard to take it on (see
  // Lizard.addTick).
  attach(fig, lizard, spot) {
    const marker = this.markers.get(fig);
    // Out of sight (the fog, an inactive tile): no jump - it's just on.
    if (!isInView(fig)) {
      if (marker) {
        marker.graphics.pop()?.destroy();
        if (marker.graphics.length === 0) this.drop(fig);
      }
      return Promise.resolve();
    }
    const flyer = new this.Graphics(this.getContext(fig.radius));
    const tile = fig.figure;
    const [offsetX, offsetY] = tickOffset(
      Math.max(0, (marker?.graphics.length ?? 1) - 1),
    );
    const fromX =
      tile.position.x + (TICK_X + offsetX) * fig.radius * tile.scale.x;
    const fromY =
      tile.position.y + (TICK_Y + offsetY) * fig.radius * tile.scale.y;
    if (marker) {
      marker.graphics.pop()?.destroy();
      if (marker.graphics.length === 0) this.drop(fig);
    }
    this.jumpView.addChild(flyer);
    return new Promise((resolve) => {
      this.jumps.push({
        flyer,
        fig,
        lizard,
        spot,
        // Where it set off from, relative to its tile - so it moves with
        // the camera.
        offsetX: fromX - tile.position.x,
        offsetY: fromY - tile.position.y,
        age: 0,
        resolve,
      });
    });
  }

  update(ticker) {
    this.markers.forEach((marker, fig) => {
      const tile = fig.figure;
      if (marker.hop) this.hop(marker, fig, ticker.deltaMS);
      const alpha = fig.activeAmount * (1 - fig.disabledAmount);
      const visible = !marker.hop && tile.renderable && alpha > 0;
      // Settling after the last hop: squashed flat, springing back.
      let squash = 1;
      if (marker.landing !== null) {
        marker.landing += ticker.deltaMS;
        const t = Math.min(marker.landing / LAND_MS, 1);
        squash = 0.75 + 0.25 * easeOutBack(t);
        if (t >= 1) marker.landing = null;
      }
      marker.graphics.forEach((graphics, index) => {
        graphics.alpha = alpha;
        graphics.visible = visible;
        graphics.scale.set(tile.scale.x * (2 - squash), tile.scale.y * squash);
        if (!visible) return;
        const [offsetX, offsetY] = tickOffset(index);
        graphics.position.set(
          tile.position.x + (TICK_X + offsetX) * fig.radius * tile.scale.x,
          tile.position.y + (TICK_Y + offsetY) * fig.radius * tile.scale.y,
        );
        graphics.skew.copyFrom(tile.skew);
      });
    });
    this.jumps = this.jumps.filter((jump) => this.jump(jump, ticker.deltaMS));
    this.deaths = this.deaths.filter((death) =>
      this.dying(death, ticker.deltaMS),
    );
  }

  // A tick at `spot` on `lizard` killed by its venom - already off the
  // lizard itself (see Lizard.removeTick): drawn here instead, where it
  // was, shivering, then rolling over and dropping off. Resolves once it's
  // gone.
  die(lizard, spot) {
    const corpse = new this.Graphics();
    drawTick(corpse, lizard.tickRadius, { halo: false });
    this.jumpView.addChild(corpse);
    return new Promise((resolve) => {
      this.deaths.push({ corpse, lizard, spot, age: 0, resolve });
    });
  }

  // One frame of a dying tick - false once it's gone.
  dying(death, deltaMS) {
    const { corpse, lizard, spot } = death;
    death.age += deltaMS;
    const t = Math.min(death.age / DIE_MS, 1);
    if (lizard.figure.destroyed) {
      corpse.destroy();
      death.resolve();
      return false;
    }
    const at = this.jumpView.toLocal(
      lizard.body.toGlobal(lizard.getTickPoint(spot)),
    );
    const scale = lizard.figure.scale.x;
    const shiver = Math.min(death.age / SHIVER_MS, 1);
    const fall = clamp01((death.age - SHIVER_MS) / (DIE_MS - SHIVER_MS));
    // Shivers harder and harder, then lies still.
    const wobble =
      shiver < 1
        ? Math.sin(death.age * 0.09) * SHIVER_ANGLE * shiver
        : 0;
    corpse.rotation = spot.angle + lizard.figure.rotation + wobble;
    corpse.tint =
      shiver < 0.5
        ? mixTint(0xffffff, POISON_TINT, shiver * 2)
        : mixTint(POISON_TINT, DEAD_TINT, (shiver - 0.5) * 2);
    // Rolls onto its back (squashed through flat to mirrored) as it drops.
    const roll = Math.cos(Math.PI * easeInOutSine(fall));
    corpse.scale.set(scale * roll, scale);
    const drop = fall * fall * DROP * lizard.scale * scale;
    corpse.position.set(at.x, at.y + drop);
    corpse.alpha = 1 - fall * fall;
    if (t < 1) return true;
    corpse.destroy();
    death.resolve();
    return false;
  }

  // One frame of `marker`'s tick hopping in to `fig` - a straight run of
  // hops, each up and down again, squashing a little as it lands; it fades
  // in as it sets off. Once there, it settles (marker.landing).
  hop(marker, fig, deltaMS) {
    const hop = marker.hop;
    hop.age += deltaMS;
    const { hopper } = hop;
    if (hop.age < 0) return;
    const tile = fig.figure;
    const toX = tile.position.x + TICK_X * fig.radius * tile.scale.x;
    const toY = tile.position.y + TICK_Y * fig.radius * tile.scale.y;
    let fromX;
    let fromY;
    if (hop.fromFig) {
      fromX = hop.fromFig.figure.position.x + hop.fromX;
      fromY = hop.fromFig.figure.position.y + hop.fromY;
    } else {
      const from = this.view.toLocal(hop.fromEdge);
      fromX = from.x;
      fromY = from.y;
    }
    const dx = toX - fromX;
    const dy = toY - fromY;
    if (hop.hops === null) {
      const [fewest, most] = HOPS;
      const wanted = Math.ceil(Math.hypot(dx, dy) / (fig.radius * HOP_LENGTH));
      hop.hops = Math.min(Math.max(wanted, fewest), most);
    }
    const duration = hop.hops * HOP_MS;
    const t = Math.min(hop.age / duration, 1);
    // Which hop it's on, and how far into it.
    const along = t * hop.hops;
    const within = along - Math.min(Math.floor(along), hop.hops - 1);
    const lift =
      Math.sin(Math.PI * within) * HOP_HEIGHT * fig.radius * tile.scale.y;
    const x = fromX + dx * t;
    const y = fromY + dy * t - lift;
    // Only over the tiles a lizard sees (see isOverView).
    hop.shown = stepReveal(hop.shown, isOverView(this.figures, x, y), deltaMS);
    hopper.visible = hop.shown > 0;
    hopper.position.set(x, y);
    // Facing the way it goes (it's drawn head up), squashed at each landing
    // and stretched at the top of each hop.
    hopper.rotation = Math.atan2(dy, dx) + Math.PI / 2;
    const stretch = 1 + 0.18 * (Math.sin(Math.PI * within) - 0.5);
    hopper.scale.set(tile.scale.x / stretch, tile.scale.y * stretch);
    hopper.alpha = hop.shown;
    if (t < 1) return;
    hopper.destroy();
    marker.hop = null;
    marker.landing = 0;
  }

  // One frame of a tick's hop onto its lizard - false once it's landed.
  jump(jump, deltaMS) {
    const { flyer, fig, lizard, spot } = jump;
    jump.age += deltaMS;
    const t = Math.min(jump.age / JUMP_MS, 1);
    const tile = fig.figure;
    const fromX = tile.position.x + jump.offsetX;
    const fromY = tile.position.y + jump.offsetY;
    const to = this.jumpView.toLocal(
      lizard.body.toGlobal(lizard.getTickPoint(spot)),
    );
    const u = easeInOutSine(t);
    const hop = Math.sin(Math.PI * t) * JUMP_HEIGHT * fig.radius;
    flyer.position.set(
      fromX + (to.x - fromX) * u,
      fromY + (to.y - fromY) * u - hop,
    );
    // Shrinks from its size on the tile to its size on the lizard, bigger
    // at the top of the hop.
    const onTile = ICON_RADIUS * fig.radius;
    const onLizard = lizard.tickRadius * lizard.figure.scale.x;
    const size = onTile + (onLizard - onTile) * u;
    flyer.scale.set((size / onTile) * (1 + 0.25 * Math.sin(Math.PI * t)));
    flyer.rotation = spot.angle * u + lizard.figure.rotation * u;
    if (t < 1) return true;
    flyer.destroy();
    jump.resolve();
    return false;
  }

  clear() {
    [...this.markers.keys()].forEach((fig) => this.drop(fig));
    this.jumps.forEach(({ flyer, resolve }) => {
      flyer.destroy();
      resolve();
    });
    this.jumps = [];
    this.deaths.forEach(({ corpse, resolve }) => {
      corpse.destroy();
      resolve();
    });
    this.deaths = [];
  }
}

const clamp01 = (value) => Math.min(Math.max(value, 0), 1);

// `from` to `to` (0xRRGGBB tints), `t` of the way.
const mixTint = (from, to, t) => {
  const channel = (shift) => {
    const a = (from >> shift) & 0xff;
    const b = (to >> shift) & 0xff;
    return Math.round(a + (b - a) * t) << shift;
  };
  return channel(16) | channel(8) | channel(0);
};
