import { Terrain } from "./terrain.js";
import { REMAINS_FOOD } from "./remains.js";
import { STONE_DIG_ODDS, FOOD_ODDS, DIG_FINDS } from "../settings.js";
export { STONE_DIG_ODDS };

// Most food any tile can hold - FoodMarkers lays out this many leaves.
export const MAX_FOOD = Math.max(
  ...Object.values(FOOD_ODDS).map((odds) => odds.length - 1),
);

// random: a 0..1 PRNG (see createRandom), so a seed always rolls the same
// food. isDeep only matters for sea.
export const rollFood = (terrain, isDeep, random) => {
  const kind =
    terrain === Terrain.SEA ? (isDeep ? "deepSea" : "shallowSea") : terrain;
  return rollAmount(FOOD_ODDS[kind] ?? [1], random);
};

// The most food a tile of `terrain` can hold (see FOOD_ODDS) - none in the
// desert.
export const foodCapacity = (terrain, isDeep) => {
  const kind =
    terrain === Terrain.SEA ? (isDeep ? "deepSea" : "shallowSea") : terrain;
  return (FOOD_ODDS[kind] ?? [1]).length - 1;
};

// An amount picked by `odds` (see FOOD_ODDS).
const rollAmount = (odds, random) => {
  const total = odds.reduce((sum, weight) => sum + weight, 0);
  let roll = random() * total;
  const amount = odds.findIndex((weight) => (roll -= weight) < 0);
  // Only if rounding left the roll a hair over - the last amount.
  return amount === -1 ? odds.length - 1 : amount;
};

const NOTHING = { food: 0, remains: false };

export const canDigIn = (terrain) => terrain in DIG_FINDS;

// { food, remains } - what one dig in `terrain` turns up.
export const rollDigFind = (terrain, random = Math.random) => {
  const finds = DIG_FINDS[terrain];
  if (!finds) return NOTHING;
  const find =
    finds[
      rollAmount(
        finds.map(({ odds }) => odds),
        random,
      )
    ];
  return { ...NOTHING, ...find };
};

// The food a dig in `terrain` is worth on average - remains only count for
// a scavenger, the only one that eats them (see BotScenario).
export const expectedDigFood = (terrain, isScavenger) =>
  (DIG_FINDS[terrain] ?? []).reduce(
    (sum, { odds, food = 0, remains }) =>
      sum + odds * (food + (remains && isScavenger ? REMAINS_FOOD : 0)),
    0,
  );
