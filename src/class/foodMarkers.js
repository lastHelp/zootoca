import { drawLeafhopper } from "../helpers/icons.js";
import { MAX_FOOD } from "../helpers/food.js";
import {
  edgePointToward,
  findStartTiles,
  isInView,
  isOverView,
  pickStartTile,
  stepReveal,
} from "../helpers/arrival.js";

// Where the leafhoppers go, as fractions of the tile radius: a column down
// the right-hand side, filled from the top - one per unit of food.
const COLUMN_X = 0.5;
const ICON_SPACING = 0.56;
const ICON_RADIUS = 0.34; // icon size, see drawLeafhopper

// A new bug flying in (see setFood): how long the flight takes (ms, a
// random amount in between), how long it may wait before taking off - so a
// few new bugs don't all fly as one - and how big it is up in the air.
const FLIGHT_MS = [900, 1400];
const TAKEOFF_DELAY_MS = 450;
const FLIGHT_SCALE = 1.35;
// How far the path bows out to one side, and how much it zigzags, as
// fractions of the flight's length.
const FLIGHT_BOW = 0.25;
const FLIGHT_ZIGZAG = 0.05;
const FLIGHT_ZIGZAGS = 3;
// Wings beating: the bug's width flutters this much, this many times a
// second.
const FLUTTER = 0.25;
const FLUTTER_HZ = 14;
// Landing: a squash back to its size.
const LAND_MS = 220;

const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOutBack = (t) =>
  1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
const randomIn = ([min, max]) => min + Math.random() * (max - min);

// Leafhoppers (Cicadellidae) on every tile with food on it (figure.food,
// see rollFood). Each bug gets one Graphics of its own, but all of them
// share ONE GraphicsContext per tile size - the same trick Figure.draw
// uses.
//
// Like FogOfWar, the icons follow each tile's current on-screen transform
// (camera pan, globe squash, a flip or pulse in progress), so update() has
// to run every frame after SceneCamera.update(). Only tiles SceneCamera
// currently renders show theirs.
//
// A lizard only sees food on the tiles in its view zone - the active ones
// (see Figure.activeAmount / disabledAmount). Icons on a tile it has never
// seen, or has seen but that has dropped out of view since, stay hidden;
// they fade in and out along with the tile.
//
// New food (see setFood - e.g. regrowing, MapScenario.regrowFood) on a
// tile in view flies in: each new bug takes off from one of the nearest
// tiles on screen that no lizard sees (out of the fog, or off an inactive
// tile) - or, if every tile on screen is in view, from the screen's edge -
// and flies over on a bowed, zigzagging path, wings beating, to land in its
// place. Anywhere else nobody would see it, so it's just there.
export class FoodMarkers {
  // figures: every tile of the field - where bugs can fly in from.
  // screen: the screen's rectangle (app.screen), for flights from its edge.
  constructor(Container, Graphics, { figures = [], screen = null } = {}) {
    this.Container = Container;
    this.Graphics = Graphics;
    this.figures = figures;
    this.screen = screen;
    this.view = new Container();
    // The bug's shared context, by tile radius.
    this.contexts = new Map();
    // Each tile's marker, by Figure: { view, bugs: [{ graphics, flight,
    // landing }] } - `flight` while the bug is on its way (see takeOff),
    // `landing` (ms into it) while it settles.
    this.markers = new Map();
  }

  getContext(radius) {
    let context = this.contexts.get(radius);
    if (!context) {
      const builder = new this.Graphics();
      drawLeafhopper(builder, ICON_RADIUS * radius);
      context = builder.context;
      this.contexts.set(radius, context);
    }
    return context;
  }

  // Call again whenever the food changes (e.g. a new map was rolled).
  // Bugs added on a tile in view fly in unless `animate` is false; bugs
  // taken away (eaten) just go. `from`: the tile they fly over from (see
  // MapScenario.driftFood) - otherwise one out of view nearby.
  setFood(figures, { animate = true, from = null } = {}) {
    // Where bugs can take off from: tiles on screen out of view - found
    // once for the whole call.
    let starts = null;
    figures.forEach((fig) => {
      const food = fig.food ?? 0;
      let marker = this.markers.get(fig);
      if (food <= 0) {
        if (!marker) return;
        marker.bugs.forEach((bug) => bug.flight?.flyer.destroy());
        marker.view.destroy({ children: true });
        this.markers.delete(fig);
        return;
      }
      if (!marker) {
        marker = { view: new this.Container(), bugs: [] };
        this.markers.set(fig, marker);
        this.view.addChild(marker.view);
      }
      const fliesIn =
        animate && (isInView(fig) || Boolean(from && isInView(from)));
      const top = (-(MAX_FOOD - 1) / 2) * ICON_SPACING * fig.radius;
      while (marker.bugs.length < food) {
        const graphics = new this.Graphics(this.getContext(fig.radius));
        const slotX = COLUMN_X * fig.radius;
        const slotY = top + marker.bugs.length * ICON_SPACING * fig.radius;
        graphics.position.set(slotX, slotY);
        marker.view.addChild(graphics);
        const bug = { graphics, flight: null, landing: null };
        if (fliesIn) {
          starts ??= findStartTiles(this.figures);
          this.takeOff(bug, fig, slotX, slotY, starts, from);
        }
        marker.bugs.push(bug);
      }
      while (marker.bugs.length > food) {
        const bug = marker.bugs.pop();
        bug.flight?.flyer.destroy();
        bug.graphics.destroy();
      }
    });
  }

  // Sends `bug` flying to its slot (slotX, slotY) on `fig`: from one of the
  // nearest of `starts` (tiles out of view), or from the screen's edge if
  // there are none. Its place on the tile stays empty until it lands.
  takeOff(bug, fig, slotX, slotY, starts, origin = null) {
    const from = origin ?? pickStartTile(starts, fig);
    const flight = {
      flyer: new this.Graphics(this.getContext(fig.radius)),
      fig,
      slotX,
      slotY,
      // A tile out of view to take off from, at a random spot on it...
      fromFig: from,
      fromX: (Math.random() - 0.5) * fig.radius,
      fromY: (Math.random() - 0.5) * fig.radius,
      // ...or a point off the screen's edge (screen coordinates).
      fromEdge: from ? null : edgePointToward(this.screen, fig),
      age: -Math.random() * TAKEOFF_DELAY_MS,
      durationMs: randomIn(FLIGHT_MS),
      side: Math.random() < 0.5 ? -1 : 1,
      lastX: null,
      lastY: null,
      shown: 0, // see stepReveal
    };
    flight.flyer.visible = false;
    this.view.addChild(flight.flyer);
    bug.graphics.visible = false;
    bug.flight = flight;
  }

  update(ticker) {
    this.markers.forEach(({ view, bugs }, fig) => {
      const tile = fig.figure;
      view.alpha = fig.activeAmount * (1 - fig.disabledAmount);
      view.visible = tile.renderable && view.alpha > 0;
      if (view.visible) {
        view.position.copyFrom(tile.position);
        view.scale.copyFrom(tile.scale);
        view.skew.copyFrom(tile.skew);
      }
      bugs.forEach((bug) => {
        if (bug.flight) this.fly(bug, ticker.deltaMS);
        else if (bug.landing !== null) this.land(bug, ticker.deltaMS);
      });
    });
  }

  // One frame of `bug`'s flight - it lands once it gets there.
  fly(bug, deltaMS) {
    const flight = bug.flight;
    flight.age += deltaMS;
    const { flyer, fig } = flight;
    if (flight.age < 0) return;
    const t = Math.min(flight.age / flight.durationMs, 1);

    const tile = fig.figure;
    const toX = tile.position.x + flight.slotX * tile.scale.x;
    const toY = tile.position.y + flight.slotY * tile.scale.y;
    let fromX;
    let fromY;
    if (flight.fromFig) {
      fromX = flight.fromFig.figure.position.x + flight.fromX;
      fromY = flight.fromFig.figure.position.y + flight.fromY;
    } else {
      const from = this.view.toLocal(flight.fromEdge);
      fromX = from.x;
      fromY = from.y;
    }

    // A quadratic curve bowed out to one side, with a zigzag on top that
    // dies down as it comes in to land.
    const dx = toX - fromX;
    const dy = toY - fromY;
    const length = Math.hypot(dx, dy) || 1;
    const normalX = (-dy / length) * flight.side;
    const normalY = (dx / length) * flight.side;
    const controlX = (fromX + toX) / 2 + normalX * length * FLIGHT_BOW;
    const controlY = (fromY + toY) / 2 + normalY * length * FLIGHT_BOW;
    const u = easeInOutSine(t);
    const zigzag =
      Math.sin(u * Math.PI * 2 * FLIGHT_ZIGZAGS) *
      length *
      FLIGHT_ZIGZAG *
      (1 - u);
    const x =
      (1 - u) * (1 - u) * fromX +
      2 * (1 - u) * u * controlX +
      u * u * toX +
      normalX * zigzag;
    const y =
      (1 - u) * (1 - u) * fromY +
      2 * (1 - u) * u * controlY +
      u * u * toY +
      normalY * zigzag;

    // Only over the tiles a lizard sees (see isOverView).
    flight.shown = stepReveal(
      flight.shown,
      isOverView(this.figures, x, y),
      deltaMS,
    );
    flyer.visible = flight.shown > 0;
    flyer.position.set(x, y);
    // Head first (it's drawn head up), lifted bigger mid-air, wings
    // beating.
    if (
      flight.lastX !== null &&
      Math.hypot(x - flight.lastX, y - flight.lastY) > 0.5
    ) {
      flyer.rotation =
        Math.atan2(y - flight.lastY, x - flight.lastX) + Math.PI / 2;
    }
    flight.lastX = x;
    flight.lastY = y;
    const lift = 1 + (FLIGHT_SCALE - 1) * Math.sin(Math.PI * t);
    const flutter =
      1 -
      FLUTTER * Math.abs(Math.sin((flight.age / 1000) * Math.PI * FLUTTER_HZ));
    flyer.scale.set(lift * tile.scale.x * flutter, lift * tile.scale.y);
    // Fades in as it comes out over a tile in view.
    flyer.alpha = flight.shown;

    if (t < 1) return;
    flyer.destroy();
    bug.flight = null;
    bug.graphics.visible = true;
    bug.landing = 0;
  }

  // One frame of `bug` settling into its place after landing.
  land(bug, deltaMS) {
    bug.landing += deltaMS;
    const t = Math.min(bug.landing / LAND_MS, 1);
    bug.graphics.scale.set(1.2 - 0.2 * easeOutBack(t));
    if (t >= 1) {
      bug.graphics.scale.set(1);
      bug.landing = null;
    }
  }
}
