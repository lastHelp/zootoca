// The odds of a fight between a predator and its prey (see
// PredationScenario.fight), from what each feature does there (see
// FEATURE_FIGHT): which features a side can use, how likely each one is to
// succeed, and which one a bot goes for.
import { FEATURE_FIGHT } from "./featureFight.js";
import { canDigIn } from "./food.js";
import { FIGHT_MIN_CHANCE as MIN_CHANCE, FIGHT_MAX_CHANCE as MAX_CHANCE, MAX_FIGHT_TRIES } from "../settings.js";
export { MAX_FIGHT_TRIES };

// `feature`'s entry in FEATURE_FIGHT - passive, doing nothing, if it has
// none.
const fightOf = (feature) => FEATURE_FIGHT[feature.id] ?? { kind: "passive" };

// All of `lizard`'s features' `key` added up (see FEATURE_FIGHT).
const total = (lizard, key) =>
  lizard.features.reduce(
    (sum, feature) => sum + (fightOf(feature)[key] ?? 0),
    0,
  );

// The features `lizard` fights with - every attack and defense it has, the
// same for both lizards in a fight (there are no roles: the one that
// started it can flee, the other can bite back). Passive ones only change
// the odds (see getSuccessChance). `terrain` is the one of the tile it
// stands on: a burrow (needsDiggable) can't be dug just anywhere.
export const getFightOptions = (lizard, terrain) =>
  lizard.features.filter((feature) => {
    const { kind, needsDiggable } = fightOf(feature);
    if (needsDiggable && !canDigIn(terrain)) return false;
    return kind === "attack" || kind === "defense";
  });

// What a fight's success does: an attack's is the kill, a defense's the
// escape - the fight over, nobody hurt.
export const isKillingFeature = (feature) => fightOf(feature).kind === "attack";

// How likely `feature` of `user` is to succeed against `enemy` (0..1): an
// attack its attackChance, every attackBonus of the user's adding its share
// to that; a defense its escapeChance, the user's defenseBonuses adding to
// it - and an enemy that sees or smells through camouflage
// (enemyCamouflageCut) or claws through a shell (enemyShellCut) cutting
// that much off one. Never below MIN_CHANCE or above MAX_CHANCE.
export const getSuccessChance = (feature, user, enemy) => {
  const fight = fightOf(feature);
  let chance;
  if (fight.kind === "attack") {
    chance = (fight.attackChance ?? 0) * (1 + total(user, "attackBonus"));
  } else {
    chance = (fight.escapeChance ?? 0) * (1 + total(user, "defenseBonus"));
    if (feature.id === "camouflage") {
      chance *= 1 - Math.min(1, total(enemy, "enemyCamouflageCut"));
    }
    if (feature.id === "shell") {
      chance *= 1 - Math.min(1, total(enemy, "enemyShellCut"));
    }
  }
  return Math.min(MAX_CHANCE, Math.max(MIN_CHANCE, chance));
};

// What a bot goes for - and any lizard that isn't the player's to steer
// (see PredationScenario.fight): the feature with the best chance of all it
// has, attack or defense (see getFightOptions) - or null with none.
// A predator that started the fight (`attacking`) always goes for its
// jaws - it came to kill.
export const pickBestFeature = (lizard, enemy, terrain, attacking = false) => {
  const options = getFightOptions(lizard, terrain);
  const jaws = options.find((feature) => feature.id === "predator");
  if (attacking && jaws) return jaws;
  return options.reduce(
    (best, feature) =>
      !best ||
      getSuccessChance(feature, lizard, enemy) >
        getSuccessChance(best, lizard, enemy)
        ? feature
        : best,
    null,
  );
};

// A fight nobody sees (a bot's, out of the player's sight - see
// PredationScenario.attack), played out at once by the odds: who goes first
// half and half, then turn by turn each side's best feature (see
// pickBestFeature) until one succeeds. Returns { winner: "starter" |
// "other" | null (called off), feature (the one that succeeded, or null),
// kill (whether it was an attack - the loser dies) }. `terrains` are the
// ones of their tiles, { starter, other }.
export const simulateFight = (
  starter,
  other,
  random = Math.random,
  terrains = {},
) => {
  let side = random() < 0.5 ? "starter" : "other";
  for (let attempt = 0; attempt < MAX_FIGHT_TRIES; attempt += 1) {
    const [user, enemy] =
      side === "starter" ? [starter, other] : [other, starter];
    const feature = pickBestFeature(
      user,
      enemy,
      terrains[side],
      side === "starter",
    );
    if (feature && random() < getSuccessChance(feature, user, enemy)) {
      return { winner: side, feature, kill: isKillingFeature(feature) };
    }
    side = side === "starter" ? "other" : "starter";
  }
  return { winner: null, feature: null, kill: false };
};
