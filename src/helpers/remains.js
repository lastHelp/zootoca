import { Terrain } from "./terrain.js";
import { REMAINS_ODDS, REMAINS_FOOD, REMAINS_FEATURES } from "../settings.js";
export { REMAINS_FOOD };

// The features a carcass can have had - a random few of them, drawn on the
// body it lies there as (see RemainsMarkers). Never both venom and
// camouflage, the two coats that can't be on one lizard.
const REMAINS_FEATURE_IDS = [
  "legs",
  "tail",
  "sharpSight",
  "swimming",
  "climbing",
  "shell",
  "sniffing",
  "burrowing",
  "camouflage",
  "predator",
  "venom",
  "scavenger",
];

// What a tile of `terrain` holds: null, or { featureIds } - what the dead
// lizard had. random: a 0..1 PRNG (see createRandom), so a seed always
// rolls the same carcasses.
export const rollRemains = (terrain, random) => {
  if (!(random() < (REMAINS_ODDS[terrain] ?? 0))) return null;
  return pickRemains(random);
};

// Remains a burrower has dug up (see rollDigFind) - a fresh carcass (see
// pickRemains).
export const digUpRemains = (random = Math.random) => pickRemains(random);

// A carcass: { featureIds } - a random few features of what the dead lizard
// had.
const pickRemains = (random) => {
  const pool = [...REMAINS_FEATURE_IDS];
  const [min, max] = REMAINS_FEATURES;
  const count = min + Math.floor(random() * (max - min + 1));
  const featureIds = [];
  while (featureIds.length < count && pool.length > 0) {
    const [id] = pool.splice(Math.floor(random() * pool.length), 1);
    const clash =
      (id === "venom" && featureIds.includes("camouflage")) ||
      (id === "camouflage" && featureIds.includes("venom"));
    if (!clash) featureIds.push(id);
  }
  return { featureIds };
};
