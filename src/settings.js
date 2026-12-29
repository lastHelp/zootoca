// Every rule and balance value of the game in one place - phases, bots,
// food, ticks, fights, score, the features and what they cost. Drawing and
// animation details stay with the classes that draw them.
//
// Change a number here and the game plays by it; each value's comment says
// what it does and where it's used.
import { Terrain } from "./helpers/terrain.js";

// --- Game options ---

// Fog of war over the tiles no lizard has seen yet - switch it off to see
// the whole generated map, e.g. while tuning the terrain.
export const FOG_OF_WAR = true;
// Light and shadows over the field ("L" toggles it) - see Lighting.
export const LIGHTING = true;
// The "field is round" bulge effect ("G" toggles it).
export const SPHERICAL_EFFECT = true;

// --- Phases and turns ---

// How many turns (clicks on "Next") make a phase - the stretch between two
// famines (see TurnScenario). Things that take "phases" (a torn-off tail
// growing back, see Lizard.tickTail) count in these.
export const TURNS_PER_PHASE = 4;

// Every FOOD_REGROW_EVERY_TURNS-th "Next" the food grows back on the tiles
// eaten bare (see MapScenario).
export const FOOD_REGROW_EVERY_TURNS = 8;

// --- Lizards and features ---

// Food a plain lizard needs to be full (see Lizard.hunger / Lizard.eat).
export const DEFAULT_HUNGER = 2;

// A tail torn off by a predator: how many phases (TURNS_PER_PHASE turns
// each) it's gone for before it starts growing back (see Lizard.tickTail).
export const TAIL_REGROW_PHASES = 2;

// What sets a lizard apart from a plain one - each one sits in its
// `features` list and may change its stats. A plain lizard (no features)
// moves 1 tile over land and sees 1 ring of tiles; see landRange,
// waterRange and visionRange. Every feature also makes it hungrier by its
// `hunger` - see Lizard.hunger. Sea and mountains take a feature marked
// `swims` or `climbs` (see canSwim, canClimb).
//
// Everything a feature does is told here, on its entry, and read through
// the lizard's getters (Lizard.hasTrait, canSwim...) - the scenarios never
// ask for a feature by name. Besides its stats:
//   a trait flag (legs, sharpEyes, tail, shell, sniffs, burrows,
//     camouflages, hunts, eatsRemains, venomous, storesFat, sheds) - what
//     it gives the lizard, asked through the getters (hasLegs, hasShell...);
//   who may take it up (Lizard.canTakeUp - a token, a bot growing it):
//     excludes - ids of features a lizard that has any of them can't take
//       this one up with;
//     landLife - not for a lizard that has given up the land (isSeaBound);
//     growsOn - only on a "sea" tile, or only on a "land" one;
//   what a lizard may be born with (see helpers/features.js):
//     clashes - ids of features never on one lizard with this one;
//     notAtBirth - no lizard hatches with it;
//     enablesBirth - the very first lizard may be born with it, to stand
//       on its tile;
//   who may give it up (Lizard.canLose - a reduction token):
//     inUseWhile - not while the lizard is in this state of its own (in
//       its shell, down its burrow, up in the air) - nor, whatever the
//       feature, while it stands on its tile by it (see canLand).
export const FEATURES = {
  // Legs carry it 2 tiles over land per move instead of 1 - not through
  // water, where it swims (see waterRange).
  legs: { id: "legs", legs: true, landLife: true, landRange: 2, hunger: 2 },
  // Sharp sight lets it see 2 rings of tiles instead of 1.
  sharpSight: { id: "sharpSight", sharpEyes: true, visionRange: 2, hunger: 1 },
  // A tail - a predator bites it off instead of killing the lizard (see
  // canDropTail, loseTail); it grows back in TAIL_REGROW_PHASES phases (tickTail).
  tail: { id: "tail", tail: true, hunger: 1 },
  // Swimming lets it into the sea (see canSwim), 2 tiles of it per move.
  // On legs it has webbed feet; without, a paddle tail - see WEB_REACH,
  // PADDLE_START.
  swimming: {
    id: "swimming",
    swims: true,
    waterRange: 2,
    hunger: 1,
    excludes: ["seaSwimming"],
    enablesBirth: true,
  },
  // Sea swimming: out into the deep sea too (see canDive), 3 tiles of
  // water per move - but never onto land again (isSeaBound). A lizard on
  // legs loses them for it (see addSeaSwimming). Shows as a big fin along
  // its back (see buildFin).
  // Flying: gliding over any tile, 3 a move (see flyRange, flyAlong), but
  // landing on land only - over water it stays up in the air, and eats
  // only once it's down. Shows as wings out of its flanks (see buildWings).
  // Climbing lets it up mountains (see canClimb) - on sharp claws, or
  // without legs on gripping belly scales (see CLAW_LENGTH).
  climbing: {
    id: "climbing",
    climbs: true,
    hunger: 2,
    landLife: true,
    enablesBirth: true,
  },
  // A shell: a tortoise's carapace over its back (see buildShell, addShell).
  // Each tick about to jump on it bounces off it this likely (shakesTicks,
  // see Lizard.tickShakeChance) - over to a tile next to it instead.
  shell: {
    id: "shell",
    shell: true,
    hunger: 2,
    shakesTicks: 0.5,
    excludes: ["fly"],
    inUseWhile: "inShell",
  },
  // Sniffing: a forked tongue that smells out food - see sniff and
  // SniffScenario.
  sniffing: { id: "sniffing", sniffs: true, hunger: 2 },
  // Burrowing: a tube of a body, shielded eyes, digging claws (see
  // getBodySides, drawEyeShields, drawToe); digging for food in sand and
  // steppe and down a burrow once full - see BurrowScenario.
  burrowing: {
    id: "burrowing",
    burrows: true,
    hunger: 2,
    landLife: true,
    growsOn: "land",
    inUseWhile: "inBurrow",
  },
  // Camouflage: the body takes on the colors of the ground it stands on,
  // every time it changes - and is more see-through, once, from getting it
  // - see camouflageTo and CamouflageScenario.
  camouflage: {
    id: "camouflage",
    camouflages: true,
    hunger: 2,
    excludes: ["venom"],
  },
  // Predator: the look of a hunter's jaws - sharp, recurved teeth and
  // powerful jaw muscles (see drawTeeth, drawJawMuscles); for now just its
  // look.
  predator: { id: "predator", hunts: true, hunger: 2 },
  // Venom: a warning coat - coal black with a vivid pink, orange or yellow
  // pattern of dots all over it (and on its shell and avatar), a
  // short, blunt, banded tail, a violet fin if it swims the deep sea - see
  // addVenom. For now just its look.
  // As every phase ends it kills one of the ticks on it this likely
  // (killsTicks, see Lizard.tickKillChance).
  // A lizard has the coat that hides it or the one that warns, never both.
  venom: {
    id: "venom",
    venomous: true,
    hunger: 2,
    killsTicks: 0.4,
    excludes: ["camouflage"],
    clashes: ["camouflage"],
  },
  // Scavenger: a big, heavy-bodied lizard with a massive head and powerful
  // jaw muscles (see HEFT_WIDEN, HEAD_TYPES.scavenger) - it eats lizard
  // remains (see FeedingScenario). A big body takes more to fill.
  scavenger: { id: "scavenger", eatsRemains: true, hunger: 2 },
  // Hard work: it takes 3 food more to be full. Wings or a shell, never
  // both; taken up on land only, and never at birth.
  fly: {
    id: "fly",
    flies: true,
    flyRange: 3,
    hunger: 3,
    excludes: ["seaSwimming", "shell"],
    clashes: ["shell"],
    growsOn: "land",
    notAtBirth: true,
    inUseWhile: "isAirborne",
  },
  // A sea swimmer gives up the land for good - no legs, paddles, wings,
  // claws or burrow with it; taken up in the water only.
  seaSwimming: {
    id: "seaSwimming",
    swims: true,
    dives: true,
    seaBound: true,
    waterRange: 3,
    hunger: 3,
    excludes: ["fly", "climbing", "burrowing"],
    clashes: ["legs", "swimming", "fly", "climbing", "burrowing"],
    growsOn: "sea",
    notAtBirth: true,
    enablesBirth: true,
  },
  // Fat reserve: once full it goes on eating into a store of fat - as
  // much as it needs to be full, at most - and lives on that when its
  // phase is over (see eat, burnFat). Passive; no look of its own yet.
  fatReserve: { id: "fatReserve", storesFat: true, hunger: 1 },
  // Shedding: every SHED_EVERY_PHASES of its phases it sheds its skin as it
  // sets off - a new one in the colors of the ground it shed on, its ticks
  // gone with the old one (see shedSkin, ShedScenario). Passive.
  shedding: { id: "shedding", sheds: true, hunger: 1 },
};

// A shedder sheds its skin once every this many of its phases (see
// ShedScenario).
export const SHED_EVERY_PHASES = 2;

// --- Tokens and stones ---

export const TOKEN_COUNT = 3;

// A "+1" dropped on a bot's tile hatches its lizard on the nearest tile it
// may hatch on instead - no farther than this many rings away.
export const SPAWN_NEAR_RINGS = 2;

// Service tokens - not features, they do something to a lizard's features
// instead; each one turns up in the token panel as often as any one
// feature does (see TokenScenario). `code` - its letter in a save, apart
// from the features' (see pack.js).
//   reduction - dropped on one of the player's lizards with a feature it
//     can give up (see Lizard.canLose), it opens its property screen with
//     a red slot: a feature dragged into it is gone, the token used up;
//     the screen closed without, the token goes back (see
//     ReductionScenario).
export const SERVICE_TOKENS = {
  reduction: { id: "reduction", code: "R" },
};

// How many tokens a stone breaks into.
export const ROCK_PIECES = 3;

// How many stones lie on the map at the start.
export const STONES_ON_MAP = 3;

// The chance a dig turns up a feature stone as well as what it finds (see
// RockScenario).
export const STONE_DIG_ODDS = 0.05;

// --- Food ---

// Organic food - the resource lizards find on the field. Every tile holds
// a whole number of it, rolled once per map by its kind's odds: how likely
// each amount is, from 0 up (relative weights - they needn't add up to 1).
// Sea is split in two: the shallows (0 or 1, most often 1) and the deep sea
// out of a swimmer's reach (most often 2) - see isDeepSea.
export const FOOD_ODDS = {
  [Terrain.MOUNTAIN]: [0, 1, 1],
  [Terrain.FOREST]: [1, 1, 1],
  [Terrain.STEPPE]: [1, 1],
  [Terrain.DESERT]: [1],
  shallowSea: [0.25, 0.75],
  deepSea: [0, 0.45, 0.55],
};

// What a burrower turns up digging (see BurrowScenario) - one find per dig,
// picked by its odds: `food` to eat, or `remains` (lizard remains buried
// there, see digUpRemains). In the desert: 1 food 40%, 2 food 30%, remains
// 25%, nothing the last 5%; in the steppe 0 or 1 food, half and half. Only
// these terrains can be dug at all (see canDigIn).
export const DIG_FINDS = {
  [Terrain.DESERT]: [
    { odds: 0.5, food: 1 },
    { odds: 0.4, food: 2 },
    { odds: 0.25, remains: true },
    { odds: 0.05 },
  ],
  [Terrain.STEPPE]: [{ odds: 0.5, food: 1 }, { odds: 0.5 }],
};

// Terrain and food for every tile (see generateTerrain). The same seed
// always rolls the same map: the seed is logged to the console (and kept in
// state.seed), and ?seed=123 in the URL brings that map back. "M" rolls a
// new one.
//
// Food grows back: every 8th "Next" ("turn:regrow", see TurnScenario)
// each tile with no food left rolls its food anew, by the
// same odds as when the map was made (rollFood) - off a PRNG of its own
// from the same seed, so a seed still plays out the same.
//
// Listens to: "turn:regrow".
// How likely each bug of food is to fly over to a tile next to its own as
// a phase ends (see driftFood).
export const FOOD_DRIFT = 0.2;

// FOOD_TILES tiles holding the most food there is, each the way of a
// different smell - at least SPREAD_ANGLES[0] (radians) round from the
// others' directions if it can, less if it can't (see pickScentTiles).
export const SCENT_FOOD_TILES = 2;

// What a sniff picks up, outlined for MARK_MS:
// - the tiles holding the most food there is (green, see pickScentTiles);
// - the predators and the other lizards within NOTICE_RINGS rings of tiles
//   (red and yellow, see markNearby);
// - a scavenger's: the REMAINS_TILES nearest remains there are (brown, see
//   markRemains);
// - the tiles with ticks on them within NOTICE_RINGS rings (violet, see
//   getNearby).
export const SNIFF_NOTICE_RINGS = 2;

export const SNIFF_REMAINS_TILES = 2;

// --- Remains and predation ---

// Lizard remains - what a scavenger eats (see FeedingScenario). Some tiles
// hold them from the start, rolled once per map: each tile of a terrain in
// REMAINS_ODDS has that chance of a carcass on it.
export const REMAINS_ODDS = {
  [Terrain.DESERT]: 0.1,
};

// The food a scavenger gets out of a carcass.
export const REMAINS_FOOD = 2;

export const REMAINS_FEATURES = [1, 4];

// A kill gives the predator this much food, and FOOD_PER_FEATURE more for
// each feature its prey had.
export const KILL_FOOD = 2;

export const FOOD_PER_FEATURE = 1;

// --- Ticks ---

// Ticks - a bad bug (see TickScenario). From the end of the game's
// TICK_FROM_PHASE-th phase on, at the end of every phase, each tile without
// one may get a tick, this likely by its terrain (shallow and deep sea told
// apart - see isDeepSea); one tick at most on a tile. A lizard stopping on
// it gets it on its body for good: each tick it carries makes it need
// TICK_HUNGER more food, but is worth SCORE.tick points (see scoreLizard).
export const TICK_FROM_PHASE = 3;

export const TICK_HUNGER = 1;

export const TICK_ODDS = {
  [Terrain.DESERT]: 0,
  [Terrain.STEPPE]: 0.05,
  shallowSea: 0.05,
  deepSea: 0.2,
  [Terrain.MOUNTAIN]: 0.2,
  [Terrain.FOREST]: 0.2,
};

// How likely each tick on a tile is to jump to a tile next to it as a phase
// ends (see spread).
export const TICK_JUMP = 0.4;

// --- Fights ---

// No try is ever sure, nor hopeless: never more than 90%, however many
// bonuses a lizard has.
export const FIGHT_MIN_CHANCE = 0.02;

export const FIGHT_MAX_CHANCE = 0.9;

// A fight is called off after this many tries without a success - nobody
// gets hurt. (With every chance at least MIN_CHANCE it hardly ever comes to
// that.)
export const MAX_FIGHT_TRIES = 30;

// What every lizard feature (see FEATURES in class/lizard.js) does in a
// fight - for now only shown on the lizard property screen (see
// helpers/featureInfo.js), nothing in the game reads it yet. Keyed by the
// feature's id; each entry is:
//   kind - "attack" (red), "defense" (green) or "passive" (grey);
//   attackChance - the share of attacks it lands (a predator's);
//   escapeChance - the share of attacks it lets the lizard escape (a
//     defense's);
//   enemyCamouflageCut, enemyShellCut - how much less of an enemy's
//     camouflage or shell counts against this lizard (the share cut);
//   attackBonus, defenseBonus - the share every attack, defense of the
//     lizard is stronger by;
//   rule - what it does by a rule of its own, in words (the tail's, see
//     savesWithTail in helpers/fightSuccess.js);
//   needsDiggable - a defense only on a tile that can be dug (desert or
//     steppe, see canDigIn): the burrow's.
// The shares are 0..1.
export const FEATURE_FIGHT_KINDS = {
  attack: "attack",
  defense: "defense",
  passive: "passive",
};

export const FEATURE_FIGHT = {
  legs: { kind: FEATURE_FIGHT_KINDS.defense, escapeChance: 0.5 },
  sharpSight: { kind: FEATURE_FIGHT_KINDS.passive, enemyCamouflageCut: 0.15 },
  tail: {
    kind: FEATURE_FIGHT_KINDS.passive,
    rule: "A predator's kill only bites the tail off (1 food for it) - it grows back in 2 phases (8 turns)",
  },
  swimming: { kind: FEATURE_FIGHT_KINDS.passive },
  seaSwimming: { kind: FEATURE_FIGHT_KINDS.defense, escapeChance: 0.6 },
  fly: { kind: FEATURE_FIGHT_KINDS.defense, escapeChance: 0.6 },
  climbing: { kind: FEATURE_FIGHT_KINDS.passive, enemyShellCut: 0.2 },
  shell: { kind: FEATURE_FIGHT_KINDS.defense, escapeChance: 0.7 },
  sniffing: { kind: FEATURE_FIGHT_KINDS.passive, enemyCamouflageCut: 0.3 },
  burrowing: {
    kind: FEATURE_FIGHT_KINDS.defense,
    escapeChance: 0.6,
    needsDiggable: true,
    rule: "Only on desert or steppe: digs in and stays down there until hungry",
  },
  camouflage: { kind: FEATURE_FIGHT_KINDS.defense, escapeChance: 0.7 },
  predator: { kind: FEATURE_FIGHT_KINDS.attack, attackChance: 0.5 },
  venom: {
    kind: FEATURE_FIGHT_KINDS.passive,
    attackBonus: 0.2,
    defenseBonus: 0.2,
  },
  scavenger: {
    kind: FEATURE_FIGHT_KINDS.passive,
    attackBonus: 0.05,
    defenseBonus: 0.05,
  },
  fatReserve: {
    kind: FEATURE_FIGHT_KINDS.passive,
  },
  shedding: {
    kind: FEATURE_FIGHT_KINDS.passive,
  },
};

// The features whose success also takes the lizard off, once the fight
// screen has closed - how many tiles away, to a random tile that far, for
// free (see PredationScenario.flee): running on legs, swimming off on a fin,
// flying off on wings. The same for a fight the player doesn't see (see
// simulateFight).
export const FLEE_DISTANCES = { legs: 2, seaSwimming: 3, fly: 3 };

// A lizard with a tail (see Lizard.canDropTail) is never killed: a kill
// (`feature` an attack that succeeded) against it only bites its tail off -
// the winner's jaws close on the tail instead (see
// PredationScenario.chompTail), it gets TAIL_FOOD for it, and the lizard
// lives on, its tail growing back in 2 phases (see TailScenario). A
// predator's attack on prey with a tail does that straight away, no fight
// at all; in a fight it's the predator that has the tail, bitten by prey
// that bit back. The same for a fight the player doesn't see.
export const TAIL_FOOD = 1;

// --- Score ---

// How the game is scored (see ScoreScenario): points for every living
// lizard of the player's, and one more bonus for the whole game.
export const SCORE = {
  // For being alive.
  lizard: 10,
  // For each feature of a living lizard (they die with it).
  feature: 5,
  // For each phase a living lizard has lived out (Lizard.phaseCount).
  phase: 5,
  // For each feature stone (rock) the player holds, unbroken, at the end.
  stone: 50,
  // For each tick on a living lizard (see TickScenario).
  tick: 5,
};

// The game's phase after which the score screen comes up by itself.
export const SCORE_PHASE = 12;

// Score needed to reach each rank after the first, and the rank titles -
// RANKS[n] is the rank once n of the scores are passed.
export const STAR_SCORES = [60, 150, 300];

export const RANKS = ["Hatchling", "Gecko", "Skink", "Monitor"];

// --- Bots ---

// How many bots hatch every time a phase has ended.
export const BOTS_PER_PHASE = 15;

// How many random features a bot hatching after phase N gets ([fewest,
// most]): the first row whose `through` is at least N counts.
export const WAVE_FEATURES = [
  { through: 1, count: [0, 1] },
  { through: 4, count: [2, 3] },
  { through: 5, count: [2, 4] },
  { through: Infinity, count: [3, 4] },
];

// Every bot alive when a phase ends takes one more feature with this
// likelihood.
export const BOT_GROW_CHANCE = 0.5;

// A bot makes at most this many moves a turn - a safety net, its steps
// run out long before.
export const BOT_MAX_MOVES = 8;

// The scent of a remains meal - how many remains tiles a scavenger smells.
export const BOT_REMAINS_TILES = 2;

// A bot crawls (animated) only on a route within this many tiles of a tile
// the player sees (see isNearSeen) - farther off it is just there.
export const BOT_ANIMATE_RANGE = 3;

// How a bot weighs a tile it could move to (see feedScore, hideScore) -
// the best one wins, if it beats staying put by MIN_GAIN.
export const BOT_MIN_GAIN = 0.05;

// Hungry: food it would eat there (each one)...
export const MEAL_WEIGHT = 1;

// ...what a burrower expects to dig up there at the end of its turn
// (times the food a dig there is worth on average, see expectedDigFood)...
export const DIG_WEIGHT = 1.2;

// ...each tile closer to the food it's after...
export const GOAL_PULL = 0.4;

// ...with nothing to go after: each unknown tile next to it, and each tile
// further along its wandering heading...
export const EXPLORE_WEIGHT = 0.08;

export const WANDER_PULL = 0.15;

// ...a tile it can't come down on (a flyer over water - it eats nothing)
// or next to a predator (not one itself)...
export const NO_LANDING = 0.3;

export const PREDATOR_FEAR = 0.8;

// Full: the danger of every lizard it knows of (sees, or saw within
// THREAT_MEMORY_TURNS turns) - nothing beyond HIDE_RANGE tiles, growing
// toward it, HIDE_WEIGHT at most each - outweighs cover (a forest or
// mountain cuts the view short) and a burrow to go down.
export const HIDE_RANGE = 5;

export const HIDE_WEIGHT = 3;

export const THREAT_MEMORY_TURNS = 2;

export const COVER_WEIGHT = 0.3;

export const BURROW_COVER = 1;

// ...and a tile next to a predator it sees is worse than any cover makes
// up for.
export const HIDE_PREDATOR_FEAR = 2;

// Always: each step the move costs...
export const COST_WEIGHT = 0.05;

// ...and each tick it sees on a tile it would stop on (one more food it
// needs for good, see TickScenario) - less than a meal, so with no other
// food about it still takes the tile with ticks over going hungry.
export const TICK_PENALTY = 0.7;
