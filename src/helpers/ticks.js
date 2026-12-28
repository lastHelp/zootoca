import { Terrain, isDeepSea } from "./terrain.js";
import { TICK_FROM_PHASE, TICK_HUNGER, TICK_ODDS } from "../settings.js";
export { TICK_FROM_PHASE, TICK_HUNGER };

// Whether a tick turns up on `figure` - random: a 0..1 PRNG.
export const rollTick = (figure, random) => {
  const kind =
    figure.terrain === Terrain.SEA
      ? isDeepSea(figure)
        ? "deepSea"
        : "shallowSea"
      : figure.terrain;
  return random() < (TICK_ODDS[kind] ?? 0);
};

// A tick's place on a lizard (see Lizard.addTick): `u` how far down it is
// (0 the snout's tip .. 1 the rear end), `v` how far out across it (-1 .. 1
// of its half-width there), `angle` which way it faces - packed as three
// whole numbers each for saving (see LizardScenario).
export const pickTickSpot = () => ({
  u: 0.12 + Math.random() * 0.84,
  v: (Math.random() * 2 - 1) * 0.7,
  angle: Math.random() * Math.PI * 2,
});

export const packTickSpots = (spots) =>
  spots.flatMap(({ u, v, angle }) => [
    Math.round(u * 100),
    Math.round((v + 1) * 100),
    Math.round(angle * 100),
  ]);

export const unpackTickSpots = (packed = []) => {
  const spots = [];
  for (let i = 0; i + 2 < packed.length; i += 3) {
    spots.push({
      u: packed[i] / 100,
      v: packed[i + 1] / 100 - 1,
      angle: packed[i + 2] / 100,
    });
  }
  return spots;
};
