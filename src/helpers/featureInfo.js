// What the player is told about each lizard feature (see FEATURES in
// class/lizard.js) - the icon carved into its token (the same one
// TokenScenario uses) here, its name and what it does, in the game's own
// rules, under features in locales/*.json - and what
// it does in a fight (its kind - see FIGHT_KINDS - and what that gives, see
// describeFight - both from FEATURE_FIGHT). Keyed by the feature's id. Used by the lizard property
// screen (see LizardPropertyScreen, PropertyScenario).
import { tr } from "../core/i18n.js";
import { FEATURE_FIGHT } from "./featureFight.js";
import {
  drawBurrowing,
  drawCamouflage,
  drawClimbing,
  drawEye,
  drawFly,
  drawLizardFoot,
  drawPredator,
  drawScavenger,
  drawFatReserve,
  drawShedding,
  drawSeaSwimming,
  drawShell,
  drawSniffing,
  drawSwimming,
  drawTail,
  drawVenom,
  drawReduction,
} from "./icons.js";

// The three kinds of feature in a fight, each with its own color - the
// border of its token and its line to the body on the property screen (and,
// later, the fight screen).
export const FIGHT_KINDS = {
  attack: { color: 0xe53935 },
  defense: { color: 0x43a047 },
  passive: { color: 0x9e9e9e },
};

// `share` (0..1) as "50%".
const percent = (share) => `${Math.round(share * 100)}%`;

// What a feature's entry in FEATURE_FIGHT may give, in the order it's told -
// each under its own name in fight in locales/*.json.
const FIGHT_EFFECTS = [
  "attackChance",
  "escapeChance",
  "enemyCamouflageCut",
  "enemyShellCut",
  "attackBonus",
  "defenseBonus",
];

// What the feature `id` does in a fight, in lines - from its entry in
// FEATURE_FIGHT. A feature that does nothing there says so.
export const describeFight = (id) => {
  const fight = FEATURE_FIGHT[id];
  if (!fight) return [];
  const lines = FIGHT_EFFECTS.filter((effect) => fight[effect]).map((effect) =>
    tr(`fight.${effect}`, { percent: percent(fight[effect]) }),
  );
  if (fight.hasRule) lines.push(tr(`fight.rules.${id}`));
  return lines.length > 0 ? lines : [tr("fight.noEffect")];
};

export const FEATURE_INFO = {
  legs: { drawIcon: drawLizardFoot },
  sharpSight: { drawIcon: drawEye },
  tail: { drawIcon: drawTail },
  swimming: { drawIcon: drawSwimming },
  seaSwimming: { drawIcon: drawSeaSwimming },
  fly: { drawIcon: drawFly },
  climbing: { drawIcon: drawClimbing },
  shell: { drawIcon: drawShell },
  sniffing: { drawIcon: drawSniffing },
  burrowing: { drawIcon: drawBurrowing },
  camouflage: { drawIcon: drawCamouflage },
  predator: { drawIcon: drawPredator },
  venom: { drawIcon: drawVenom },
  scavenger: { drawIcon: drawScavenger },
  shedding: { drawIcon: drawShedding },
  // A service token (see SERVICE_TOKENS), not a feature - told about the
  // same way, its own kind (kindText below) in place of a fight kind.
  reduction: {
    drawIcon: drawReduction,
    isService: true,
    fightColor: 0xe53935,
  },
  fatReserve: { drawIcon: drawFatReserve },
};

// FEATURE_INFO's entry for `feature` with its `title` and `description` in
// the current language - its id as the name for one that has none yet - and
// what it is in a fight: `fightKind` (see FIGHT_KINDS), `fightLabel` and
// `fightColor` of it, and `fightLines`, what it does there (see
// describeFight).
export const getFeatureInfo = ({ id }) => {
  const info = FEATURE_INFO[id];
  const fightKind = FEATURE_FIGHT[id]?.kind ?? "passive";
  return {
    title: info ? tr(`features.${id}.title`) : id,
    description: info ? tr(`features.${id}.description`) : "",
    drawIcon: info?.drawIcon ?? null,
    // Not a feature: its own kind, and nothing to tell about fights.
    ...(info?.isService && { kindText: tr("card.serviceToken") }),
    fightKind,
    fightLabel: tr(`fight.kinds.${fightKind}`),
    fightColor: info?.fightColor ?? FIGHT_KINDS[fightKind].color,
    fightLines: info?.isService ? [] : describeFight(id),
  };
};
