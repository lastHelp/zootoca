import { FEATURES } from "../class/lizard.js";

// Features that can't be on one lizard - for a "+1" and for bots alike -
// each one's `clashes` (see FEATURES), either way round.
export const clashesWith = (feature, others) =>
  others.some(
    (other) =>
      (feature.clashes ?? []).includes(other.id) ||
      (other.clashes ?? []).includes(feature.id),
  );

// Features no lizard hatches with - a "+1" doesn't take them (see
// TokenScenario's atBirth), and no bot is born with them (`notAtBirth`,
// see FEATURES). (The one a lizard needs to stand where it hatches is
// still granted - see `enablesBirth`.)
export const NOT_AT_BIRTH = Object.values(FEATURES).filter(
  ({ notAtBirth }) => notAtBirth,
);

// A stand-in for a lizard with `features` - just what the terrain rules
// (see getTerrainRules) ask of one.
export const moverWith = (features) => ({
  canSwim: features.some((feature) => feature.swims),
  canDive: features.some((feature) => feature.dives),
  canClimb: features.some((feature) => feature.climbs),
  canFly: features.some((feature) => feature.flies),
  isSeaBound: features.some((feature) => feature.seaBound),
});
