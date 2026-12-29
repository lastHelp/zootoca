// What the player is told about each lizard feature (see FEATURES in
// class/lizard.js) - its name, the icon carved into its token (the same
// one TokenScenario uses), what it does, in the game's own rules, and what
// it does in a fight (its kind - see FIGHT_KINDS - and what that gives, see
// describeFight - both from FEATURE_FIGHT). Keyed by the feature's id. Used by the lizard property
// screen (see LizardPropertyScreen, PropertyScenario).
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
  attack: { label: "Attack", color: 0xe53935 },
  defense: { label: "Defense", color: 0x43a047 },
  passive: { label: "Passive", color: 0x9e9e9e },
};

// `share` (0..1) as "50%".
const percent = (share) => `${Math.round(share * 100)}%`;

// What a feature does in a fight, in lines - from its entry in
// FEATURE_FIGHT (`fight`). A feature that does nothing there says so.
export const describeFight = (fight) => {
  if (!fight) return [];
  const lines = [];
  if (fight.attackChance) {
    lines.push(`${percent(fight.attackChance)} chance to land an attack`);
  }
  if (fight.escapeChance) {
    lines.push(`${percent(fight.escapeChance)} chance to escape an attack`);
  }
  if (fight.enemyCamouflageCut) {
    lines.push(
      `Cuts an enemy's camouflage by ${percent(fight.enemyCamouflageCut)}`,
    );
  }
  if (fight.enemyShellCut) {
    lines.push(`Cuts an enemy's shell by ${percent(fight.enemyShellCut)}`);
  }
  if (fight.attackBonus) {
    lines.push(`Every attack ${percent(fight.attackBonus)} stronger`);
  }
  if (fight.defenseBonus) {
    lines.push(`Every defense ${percent(fight.defenseBonus)} stronger`);
  }
  if (fight.rule) lines.push(fight.rule);
  return lines.length > 0 ? lines : ["No effect in a fight"];
};

export const FEATURE_INFO = {
  legs: {
    title: "Legs",
    drawIcon: drawLizardFoot,
    description:
      "Legs carry the lizard 2 tiles over land per move instead of 1. In the water it swims, so legs don't help there. A sea swimmer can't grow them.",
  },
  sharpSight: {
    title: "Sharp sight",
    drawIcon: drawEye,
    description:
      "Big sharp-sighted eyes: the lizard sees 2 rings of tiles around itself instead of 1, so more of the fog of war clears around it. In a fight it sees through some of an enemy's camouflage.",
  },
  tail: {
    title: "Tail",
    drawIcon: drawTail,
    description:
      "A long tail, curled up on the lizard's tile. When a predator's attack would kill the lizard, it bites off the tail instead and gets 1 food for it - the lizard lives. The tail grows back in 2 phases (8 turns); until then it can't save the lizard again.",
  },
  swimming: {
    title: "Swimming",
    drawIcon: drawSwimming,
    description:
      "The lizard may go into the shallow sea, 2 water tiles per move. A lizard with legs gets webbed feet, one without legs a paddle tail. Deep water is still out of reach - that takes sea swimming.",
  },
  seaSwimming: {
    title: "Sea swimming",
    drawIcon: drawSeaSwimming,
    description:
      "A big fin rises along the back: the lizard swims out into the deep sea too, 3 water tiles per move - but it can never come back onto land. It is taken up in the water only, and a lizard on legs loses them for it. Not for a lizard that flies, climbs or burrows.",
  },
  fly: {
    title: "Flying",
    drawIcon: drawFly,
    description:
      "Wings of skin out of its flanks: the lizard glides over any tile, 3 per move. It comes down on land only - over water it stays up in the air and eats only once it has landed. Hard work, so it makes the lizard need more food. Taken up on land only; wings or a shell, never both, and never with sea swimming.",
  },
  climbing: {
    title: "Climbing",
    drawIcon: drawClimbing,
    description:
      "The lizard climbs up mountains - on sharp claws if it has legs, otherwise on gripping belly scales. In a fight its claws cut into an enemy's shell. A sea swimmer can't grow it.",
  },
  shell: {
    title: "Shell",
    drawIcon: drawShell,
    description:
      "A tortoise's carapace over its back. It is heavy: every move is 1 tile shorter (never less than 1). A lizard that ends its turn with no steps left hides in it until the next turn. A tick about to jump on it bounces off half the time, over to a tile next to it. In a fight it is the best cover there is. A shell or wings, never both.",
  },
  sniffing: {
    title: "Sniffing",
    drawIcon: drawSniffing,
    description:
      "A forked tongue that smells out food. Selected at the start of a turn, the lizard sniffs the air: the 2 richest food tiles light up green; within 2 rings of tiles, predators red, other lizards yellow and ticks violet - and, for a scavenger, the 2 nearest remains brown. In a fight it smells out an enemy through some of its camouflage.",
  },
  burrowing: {
    title: "Burrowing",
    drawIcon: drawBurrowing,
    description:
      "A tube of a body, shielded eyes and digging claws. Ending its turn in the desert or steppe, the lizard digs for food (in the sand it may turn up buried remains, and now and then a feature stone). Once full, it digs a burrow and stays down there until it is hungry again. In a fight on desert or steppe it can dig in on the spot and get away: the lizard stays down its burrow until the next turn - and comes out then if it is hungry. Taken up on land only; a sea swimmer can't grow it.",
  },
  camouflage: {
    title: "Camouflage",
    drawIcon: drawCamouflage,
    description:
      "The body takes on the colors of the ground the lizard stops on, every time it's a new kind of ground, and is about a third see-through. In a fight it makes the lizard hard to hit. Can't be combined with venom.",
  },
  predator: {
    title: "Predator",
    drawIcon: drawPredator,
    description:
      "A hunter's jaws - an alligator's, an anaconda's or a monitor's head with sharp, recurved teeth and powerful jaw muscles. A hungry predator can kill a lizard on the next tile once a turn - a flyer up in the air only if it flies too, never one down its burrow - and eat it. It is the only attack feature.",
  },
  venom: {
    title: "Venom",
    drawIcon: drawVenom,
    description:
      "A warning coat: coal black with a bright pattern of dots, and a short banded tail. In a fight it makes every attack and every defense of the lizard stronger. As each phase ends it may kill one of the ticks on it (40%). Can't be combined with camouflage.",
  },
  scavenger: {
    title: "Scavenger",
    drawIcon: drawScavenger,
    description:
      "A big, heavy-bodied lizard with a massive head and strong jaws. It eats lizard remains on the tiles it comes to - even ones it dug up or killed itself. A big body takes more to fill, and a little more to fight with.",
  },
  shedding: {
    title: "Shedding",
    drawIcon: drawShedding,
    description:
      "Every 2 phases the lizard sheds its skin before it next moves: the old skin peels off from the snout back, and the new one takes the colors of the ground it shed on (a venomous or camouflaged lizard keeps its own). Every tick on it goes with the old skin - and what the ticks cost with them. The ticks stay on that tile and wake up once the lizard has moved on.",
  },
  // A service token (see SERVICE_TOKENS), not a feature - told about the
  // same way, its own kind (kindText) in place of a fight kind.
  reduction: {
    title: "Reduction",
    drawIcon: drawReduction,
    kindText: "Service token",
    fightColor: 0xe53935,
    description:
      "Drop it on one of your lizards that has a feature it can give up: its property screen opens with a red slot. Drag a feature into the slot and the lizard loses it - its look, its stats and the food it cost. Close the screen instead and the token comes back. A feature the lizard is using right now can't go (no swimming taken off it in the water, no climbing on a mountain, no shell while it hides in it).",
  },
  fatReserve: {
    title: "Fat reserve",
    drawIcon: drawFatReserve,
    description:
      "Once full, the lizard goes on eating and puts the extra food by as fat (yellow on its food bar and in its +N popup) - at most as much as it needs to be full. With more than 1 fat its belly fills out. When its phase is over and its food is gone, the fat becomes food again - and at once, if a tick makes it hungrier.",
  },
};

// FEATURE_INFO's entry for `feature` - a fallback with its id as the name
// for one that has none yet - with what it is in a fight: `fightKind` (see
// FIGHT_KINDS), `fightLabel` and `fightColor` of it, and `fightLines`, what
// it does there (see describeFight).
export const getFeatureInfo = (feature) => {
  const info = FEATURE_INFO[feature.id] ?? {
    title: feature.id,
    drawIcon: null,
    description: "",
  };
  const fight = FEATURE_FIGHT[feature.id];
  const kind = FIGHT_KINDS[fight?.kind] ?? FIGHT_KINDS.passive;
  return {
    ...info,
    fightKind: fight?.kind ?? "passive",
    fightLabel: kind.label,
    fightColor: info.fightColor ?? kind.color,
    // Not a feature (kindText): nothing to tell about fights.
    fightLines: info.kindText ? [] : describeFight(fight),
  };
};
