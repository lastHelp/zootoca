// What a lizard does on its own while it's calm on the field, for the
// screens that show a picture of it to play too (the property screen, the
// fight screen): a swimmer floats - a slow bob, rings spreading round it
// (see SwimScenario.float); a flyer up over the water hovers (see
// Lizard.startHover); a sniffer flicks its tongue (see
// SniffScenario.idleSniffs).
import {
  FLY_HOVER_BOB,
  FLY_HOVER_MS,
  FLY_HOVER_SWAY,
  getTongueFlick,
  getTongueFlickMs,
} from "../class/lizard.js";
import {
  BOB_PERIOD_MS,
  BOB_SCALE,
  RIPPLE_EVERY_MS,
} from "../scenarios/swimScenario.js";
import { Terrain } from "./terrain.js";

// Whether `lizard` on `figure` is in the water - floating in it, or on a
// sea tile and not up over it.
export const isInWater = (lizard, figure) =>
  lizard.isSubmerged ||
  (figure.terrain === Terrain.SEA && !lizard.isAirborne);

// The tip of `lizard`'s snout, in its body's own units - where its tongue
// comes out.
export const getSnoutTip = (lizard) => {
  const [tip] = lizard
    .getHeadPolygon()
    .reduce(
      ([best], point) => [!best || point.y < best.y ? point : best],
      [null],
    );
  return { x: tip.x, y: tip.y };
};

// `lizard`'s calm moves (each one optional):
//   bob { amount, periodMs } - swelling and shrinking a little;
//   sway { amount, periodMs } - turning a little (radians) to and fro;
//   ripplesEveryMs - a ring spreading on the water that often;
//   sniff { everyMs, durationMs, tip, draw(graphics, elapsed) } - a tongue
//     flick every `sniffEveryMs`, drawn by draw() `elapsed` ms into it in
//     the lizard's body's units, out of its snout's tip (`tip`).
export const getCalm = (lizard, inWater, sniffEveryMs) => {
  const calm = {};
  if (inWater) {
    calm.bob = { amount: BOB_SCALE, periodMs: BOB_PERIOD_MS };
    calm.ripplesEveryMs = RIPPLE_EVERY_MS;
  }
  if (lizard.isAirborne) {
    calm.bob = { amount: FLY_HOVER_BOB, periodMs: FLY_HOVER_MS };
    calm.sway = { amount: FLY_HOVER_SWAY, periodMs: FLY_HOVER_MS / 0.6 };
  }
  if (lizard.canSniff) {
    calm.sniff = {
      everyMs: sniffEveryMs,
      durationMs: getTongueFlickMs(1),
      tip: getSnoutTip(lizard),
      draw: (graphics, elapsed) => {
        const { reach, wiggle, spread } = getTongueFlick(elapsed, 1);
        lizard.drawTongue(graphics, reach, wiggle, spread);
      },
    };
  }
  return calm;
};
