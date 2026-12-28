import { Scenario } from "../core/scenario.js";
import { Terrain } from "../helpers/terrain.js";
import { mixColors } from "../helpers/color.js";
import { isInPlayerView } from "../helpers/vision.js";

// Swimming lizards in and out of the sea - see WaterEffects for the marks
// themselves:
// - jumping in: a splash where it crosses onto the first sea tile; it
//   sinks half under water (Lizard.setSubmerged - only its head and back
//   show) and turns blue-ish - the "wetness" tint;
// - swimming: a crescent wave behind it every WAKE_SPACING of the way;
// - floating on a sea tile: a slow ring around it every RIPPLE_EVERY_MS,
//   its body gently bobbing;
// - climbing out: a smaller splash, it comes up out of the water whole
//   again, then it drips wet spots onto the land
//   as it goes, drying (losing the tint) slowly.
// Distances are of the lizard's own size (Lizard.scale).
//
// Must run before MovementScenario: on "lizard:move" the bob is undone
// before crawlAlong snapshots the body (see BodySpine.capture).
//
// - hatching in the water: once drawn, a ring spreads around it and it
//   sinks in slowly (Lizard.sinkIn), soaking up the tint, then floats;
// - a flyer that swims, landing on the water (see Figure.canLand): a splash
//   as it touches down, then it sinks in and floats like any swimmer; taking
//   off again, a smaller splash as it comes up out of the water (see
//   Lizard.riseOut) and it dries off up in the air.
//
// A bot (see BotScenario) out of the player's view makes no splashes,
// ripples, wakes or drips - nobody's there to see them (see showsOn).
//
// Listens to: "lizard:drawn" (lizard), "lizard:move" (route),
// "lizard:arrived" (figure), "lizard:died" (lizard).
const WATER_TINT = 0x8fb4d6;
const SOAK_MS = 250;
const DRY_MS = 2500;
const WAKE_SPACING = 0.35;
const DRIP_SPACING = 0.3;
// Below this wetness it no longer drips.
const DRIP_WETNESS = 0.25;
export const RIPPLE_EVERY_MS = 3000;
export const BOB_SCALE = 0.025;
export const BOB_PERIOD_MS = 2200;

const isSea = (fig) => fig.terrain === Terrain.SEA;

export class SwimScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // What each lizard in (or still wet from) the water is doing - by
    // Lizard: { tile, route, inWater, wetness, last, wakeFrom, dripFrom,
    // rippleClock, bobClock }.
    this.swimmers = new Map();

    this.on("lizard:drawn", (lizard) => this.hatchInWater(lizard));
    this.on("lizard:move", (route) => this.startMove(route));
    this.on("lizard:arrived", (figure) => this.arrive(figure));
    // Its body lies there as remains now - nothing more to track.
    this.on("lizard:died", (lizard) => this.swimmers.delete(lizard));

    const onTick = (ticker) => this.update(ticker.deltaMS);
    this.animator.add(onTick);
    this.onRevert(() => {
      this.animator.remove(onTick);
      this.swimmers.forEach((swimmer, lizard) => this.dry(lizard));
    });
  }

  // Just drawn on its tile - if that's the sea, a ring spreads around it
  // and it sinks in, soaking up the water's tint as it goes. It floats
  // from then on, as if it had swum there. A flyer hatched over the water
  // stays above it.
  async hatchInWater(lizard) {
    const tile = this.game.figureOf(lizard);
    if (!tile || !isSea(tile) || lizard.canFly) return;
    const swimmer = { inWater: true, wetness: 0, route: null, tile: null };
    this.swimmers.set(lizard, swimmer);
    if (this.showsOn(lizard, tile)) {
      this.game.waterEffects.ripple(tile, 0, 0, lizard.scale);
    }
    await lizard.sinkIn(this.game.app);
    // Off swimming already (see startMove) - floating can wait.
    if (swimmer.route || this.swimmers.get(lizard) !== swimmer) return;
    Object.assign(swimmer, { tile, rippleClock: 0, bobClock: 0 });
  }

  // A flyer doesn't swim - it glides over the water (see Lizard.flyAlong);
  // one floating on it takes off out of it, splashing (see takeOff).
  startMove(route) {
    const { lizard } = route[0];
    // Still sinking in after hatching - all the way in before it sets off.
    lizard.finishSinking();
    if (lizard.canFly) {
      this.takeOff(lizard, route);
      return;
    }
    const swimmer = this.swimmers.get(lizard) ?? {
      inWater: isSea(route[0]),
      wetness: 0,
    };
    lizard.body.scale.set(1);
    const { x, y } = lizard.figure.position;
    Object.assign(swimmer, {
      route,
      tile: null,
      last: { x, y },
      wakeFrom: { x, y },
      dripFrom: { x, y },
    });
    this.swimmers.set(lizard, swimmer);
  }

  // A flyer floating on the water, setting off: a splash where it comes up
  // out of it (see Lizard.riseOut, as it takes off) - it dries off as it
  // flies.
  takeOff(lizard, route) {
    const swimmer = this.swimmers.get(lizard);
    if (!swimmer?.inWater) return;
    const [from, next] = route;
    const heading = Math.atan2(
      next.figure.position.y - from.figure.position.y,
      next.figure.position.x - from.figure.position.x,
    );
    if (this.showsOn(lizard, from)) {
      this.game.waterEffects.emerge(from, 0, 0, lizard.scale, heading);
    }
    Object.assign(swimmer, { inWater: false, tile: null, route: null });
  }

  // A flyer that swims, come down on the water (see Figure.canLand): a
  // splash as it touches down, then it sinks in and floats there.
  async landOnWater(figure) {
    const { lizard } = figure;
    if (lizard.isAirborne || !isSea(figure)) return;
    const swimmer = this.swimmers.get(lizard) ?? { wetness: 0 };
    Object.assign(swimmer, { inWater: true, route: null, tile: null });
    this.swimmers.set(lizard, swimmer);
    const heading = lizard.figure.rotation - Math.PI / 2;
    if (this.showsOn(lizard, figure)) {
      this.game.waterEffects.splash(figure, 0, 0, lizard.scale, heading);
    }
    await lizard.sinkIn(this.game.app);
    // Off again already (see takeOff) - no floating.
    if (this.swimmers.get(lizard) !== swimmer || !swimmer.inWater) return;
    Object.assign(swimmer, { tile: figure, rippleClock: 0, bobClock: 0 });
  }

  // Settled on `figure` - floats there if it's the sea.
  arrive(figure) {
    if (figure.lizard.canFly) {
      this.landOnWater(figure);
      return;
    }
    const swimmer = this.swimmers.get(figure.lizard);
    if (!swimmer) return;
    swimmer.route = null;
    swimmer.tile = figure;
    swimmer.inWater = isSea(figure);
    figure.lizard.setSubmerged(this.game.app, swimmer.inWater);
    swimmer.rippleClock = RIPPLE_EVERY_MS;
    swimmer.bobClock = 0;
  }

  update(deltaMS) {
    this.swimmers.forEach((swimmer, lizard) => {
      if (swimmer.route) this.followSwim(lizard, swimmer);
      // Not while it's still sinking in (no tile yet, see hatchInWater).
      else if (swimmer.inWater && swimmer.tile) {
        this.float(lizard, swimmer, deltaMS);
      }

      const target = swimmer.inWater ? 1 : 0;
      const step = deltaMS / (swimmer.inWater ? SOAK_MS : DRY_MS);
      swimmer.wetness += Math.max(
        -step,
        Math.min(step, target - swimmer.wetness),
      );
      lizard.figure.tint = mixColors(0xffffff, WATER_TINT, swimmer.wetness);

      // Dry, on land and done moving - nothing more to show. Not while it's
      // still on its way: a flyer that only just came down on the water
      // (hardly wet yet) and is taking off again is still coming up out of
      // it (see Lizard.riseOut) - its waterline mustn't go from under that.
      if (
        !swimmer.route &&
        !swimmer.inWater &&
        swimmer.wetness <= 0 &&
        !lizard.isMoving
      ) {
        this.dry(lizard);
      }
    });
  }

  // Mid-crawl: which tile of the route it's over decides whether it's in
  // the water - crossing onto or off the sea splashes.
  followSwim(lizard, swimmer) {
    const { waterEffects } = this.game;
    const { position } = lizard.figure;
    const tile = this.nearestTile(swimmer.route, position);
    const node = tile.figure;
    const size = lizard.scale;
    // Where the lizard is, in the tile's own units (see WaterEffects).
    const x = (position.x - node.position.x) / node.scale.x;
    const y = (position.y - node.position.y) / node.scale.y;
    const heading = Math.atan2(
      position.y - swimmer.last.y,
      position.x - swimmer.last.x,
    );
    const moved = Math.hypot(
      position.x - swimmer.last.x,
      position.y - swimmer.last.y,
    );
    const inWater = isSea(tile);
    const shows = this.showsOn(lizard, tile);
    if (inWater !== swimmer.inWater) {
      if (shows && inWater) waterEffects.splash(tile, x, y, size, heading);
      else if (shows) waterEffects.emerge(tile, x, y, size, heading);
      swimmer.inWater = inWater;
      lizard.setSubmerged(this.game.app, inWater);
      swimmer.wakeFrom = { x: position.x, y: position.y };
      swimmer.dripFrom = { x: position.x, y: position.y };
    }

    // Spacing in the field's units - the lizard is drawn node.scale times
    // its own size.
    const travelled = (from) =>
      Math.hypot(position.x - from.x, position.y - from.y) / node.scale.x;
    if (shows && moved > 0) {
      if (inWater && travelled(swimmer.wakeFrom) >= size * WAKE_SPACING) {
        waterEffects.wake(tile, x, y, size, heading);
        swimmer.wakeFrom = { x: position.x, y: position.y };
      }
      if (
        !inWater &&
        swimmer.wetness > DRIP_WETNESS &&
        travelled(swimmer.dripFrom) >= size * DRIP_SPACING
      ) {
        // Off the midline a little - from its sides, not along one line.
        const side = (Math.random() - 0.5) * size * 0.4;
        waterEffects.drip(
          tile,
          x - Math.sin(heading) * side,
          y + Math.cos(heading) * side,
          size,
        );
        swimmer.dripFrom = { x: position.x, y: position.y };
      }
    }
    swimmer.last = { x: position.x, y: position.y };
  }

  // Floating on its tile: rings now and then, and a slow bob.
  float(lizard, swimmer, deltaMS) {
    swimmer.rippleClock += deltaMS;
    if (swimmer.rippleClock >= RIPPLE_EVERY_MS) {
      swimmer.rippleClock -= RIPPLE_EVERY_MS;
      if (this.showsOn(lizard, swimmer.tile)) {
        this.game.waterEffects.ripple(swimmer.tile, 0, 0, lizard.scale);
      }
    }
    swimmer.bobClock += deltaMS;
    lizard.body.scale.set(
      1 +
        BOB_SCALE * Math.sin((swimmer.bobClock / BOB_PERIOD_MS) * Math.PI * 2),
    );
  }

  // Whether the water marks of `lizard` on `tile` are drawn: always for
  // the player's lizards, for a bot only on a tile the player sees.
  showsOn(lizard, tile) {
    return !lizard.isBot || isInPlayerView(tile, this.game.state.fogOfWar);
  }

  // The route tile whose center is nearest to `position` (all in the
  // field's units, as rendered right now).
  nearestTile(route, position) {
    let nearest = route[0];
    let nearestDistance = Infinity;
    route.forEach((fig) => {
      const { x, y } = fig.figure.position;
      const distance = (x - position.x) ** 2 + (y - position.y) ** 2;
      if (distance < nearestDistance) {
        nearest = fig;
        nearestDistance = distance;
      }
    });
    return nearest;
  }

  // Back to its plain look, and no longer tracked. Its body's size is left to
  // the flight while it's flying or up in the air (see Lizard.setAirborne).
  dry(lizard) {
    lizard.figure.tint = 0xffffff;
    if (!lizard.isMoving && !lizard.isAirborne) lizard.body.scale.set(1);
    lizard.setSubmerged(this.game.app, false);
    this.swimmers.delete(lizard);
  }
}
