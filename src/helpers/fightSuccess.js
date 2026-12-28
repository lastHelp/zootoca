// What happens on screen when a feature wins a fight (see
// PredationScenario.fight) - one callback per attack and defense feature,
// called with the fight once its try has succeeded, before the fight screen
// closes. Each returns a promise that resolves once its animation is done.
//
// `fight` is { winner, loser (the lizards - there are no attacker and
// defender: either one may win with an attack or a defense), which ("left"
// or "right" - the winner's side on the fight screen), feature (the one
// that succeeded), screen (the FightScreen), bite() (the winner's chomp, see
// PredationScenario.chomp), fadeFace() (the winner's face going see-through,
// see PredationScenario.fadeFace), burrowIn() (the winner going down a
// burrow of its own, see PredationScenario.burrowDown) }.
//
// The predator's, the legs', the fin's, the wings', the shell's, the
// burrow's and the camouflage's have an animation; the other defenses' are
// to come. The tail is no try of its own - see savesWithTail.
import { isKillingFeature } from "./fightOdds.js";
import { FLEE_DISTANCES, TAIL_FOOD } from "../settings.js";
export { FLEE_DISTANCES, TAIL_FOOD };

const later = () => Promise.resolve();

export const FIGHT_SUCCESS = {
  // The kill: the winner's jaws snapping shut.
  predator: (fight) => fight.bite(),
  // Turning round on its tile and running off it.
  legs: (fight) => fight.screen.runAway(fight.which),
  // Pulling into the shell, the lizard safe inside.
  shell: (fight) => fight.screen.hideInShell(fight.which),
  // Digging in on its tile and going down the burrow - the lizard itself,
  // as it does on the map (see PredationScenario.burrowDown).
  burrowing: (fight) => fight.burrowIn(),
  // Its face in the middle of the screen, jaws shut, fading to a fifth of
  // itself - blending into the ground.
  camouflage: (fight) => fight.fadeFace(),
  // Crouching, taking off and flying out of reach.
  fly: (fight) => fight.screen.flyAway(fight.which),
  // Diving in and swimming off, a wake behind it.
  seaSwimming: (fight) => fight.screen.swimAway(fight.which),
};

// Runs `feature`'s success callback for `fight` - none for a feature
// without one.
export const playFightSuccess = (feature, fight) =>
  (FIGHT_SUCCESS[feature.id] ?? later)(fight);

// The features whose success also leaves the lizard hiding, once the fight
// screen has closed - pulled into its shell on the field too (see
// PredationScenario.hide). The same for a fight the player doesn't see.
export const HIDES_AFTER = new Set(["shell"]);

// The features whose success also leaves the lizard down its burrow on the
// field (see PredationScenario.burrow, BurrowScenario): it came down on the
// fight screen (see FIGHT_SUCCESS) - or, in a fight nobody sees, goes down
// there on the field.
export const BURROWS_AFTER = new Set(["burrowing"]);

export const savesWithTail = (feature, loser) =>
  Boolean(feature) && isKillingFeature(feature) && loser.canDropTail;
