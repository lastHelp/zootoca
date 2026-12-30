import {
  FEATURES,
  SCORE_PHASE,
  TICK_HUNGER,
  TURNS_PER_PHASE,
} from "../settings.js";

// The tutorial's script, step by step - just data, played by
// TutorialScenario, which every callback gets as `t`. The game's words for
// it all: a step's title stays within eight words or so, the rest goes under
// it, smaller.
//
// A step is:
//   id - its name in a save;
//   part - which of the PARTS of the tutorial it belongs to;
//   title, body - what the prompt says; a string, or (t) => string;
//   spots(t) - what the prompt points at, the first one with its bubble (see
//     TutorialScenario's ...Spot methods); null entries are left out;
//   path(t) - [from, to] spots, for a drag shown by a little hand;
//   done(t) - whether the player has done it: asked every frame, of the game
//     as it is, so it holds for a tutorial brought back from a save too. A
//     step without it has a "Got it" button instead;
//   back - { when(t), to }: undone again (the token turned back, the screen
//     closed) - the tutorial goes back to step `to`;
//   allows(t, thing) - whether the player may press `thing` (see
//     TutorialScenario.identify); nothing on the board by default;
//   drops(t, kind, slot, figure) - whether a token may be dropped on a tile:
//     kind "hatch" (a "+1") or "grow" (a feature); never by default;
//   enter(t) - sets the board up for it - once, never for a saved step: what
//     it did is in the save already;
//   onScreen - it's about the lizard property screen: shown over it only;
//   wake(t) - done on entering it and on coming back to it from a save;
//   inFight - it's told over the fight screen, while there's a fight only;
//   isUnsettled(t) - what it's waiting for is on its way: no saving yet;
//   resumeAt - the step a save keeps in its place: one that opens the window
//     this one is about.

// The tokens the tutorial deals, in the panel's order. The first one is
// there to be the first "+1", the last one to be read about, then the second
// "+1".
export const TUTORIAL_TOKENS = ["tail", "legs", "sharpSight", "shell"];
const [FIRST, PAW, EYE, LAST] = TUTORIAL_TOKENS;

// The token the first lizard earns for its four turns.
export const TUTORIAL_REWARD = "predator";

export const PARTS = 8;

const isToken = (t, thing, id) =>
  thing.kind === "token" && thing.slot === t.slotOf(id);

// `text` while the token `id` shows its feature - how to turn it back if the
// player has turned it to its "+1".
const facing = (id, text) => (t) =>
  t.isPlusOne(id) ? "Click the token to turn it back." : text;

// A game left here before the token had to be earned first has none to show:
// back to earning it.
const unearned = {
  when: (t) => !t.hasToken(TUTORIAL_REWARD),
  to: "survive",
};

export const TUTORIAL_STEPS = [
  // 1. The first lizard.
  {
    id: "flip",
    part: 1,
    title: "Click this trait token to flip it.",
    spots: (t) => [t.tokenSpot(FIRST)],
    allows: (t, thing) => isToken(t, thing, FIRST),
    done: (t) => t.isPlusOne(FIRST),
  },
  {
    id: "hatch",
    part: 1,
    title: "Drag the +1 onto any foggy tile.",
    body: "A new lizard will hatch there.",
    spots: (t) => [t.tokenSpot(FIRST)],
    path: (t) => [t.tokenSpot(FIRST), t.fieldSpot()],
    allows: (t, thing) => isToken(t, thing, FIRST),
    drops: (t, kind) => kind === "hatch",
    back: {
      when: (t) => t.lizards.length === 0 && !t.isPlusOne(FIRST),
      to: "flip",
    },
    done: (t) => t.isSettled(t.lizards[0]),
  },

  // 2. Food, steps and turns.
  {
    id: "food",
    part: 2,
    title: "Your main goal: keep your lizards fed.",
    body: `The bar shows how full a lizard is. One still hungry after its ${TURNS_PER_PHASE} turns starves.`,
    enter: (t) => t.putInsect(),
    spots: (t) => [t.gaugeSpot("food"), t.tileSpot(t.insectTile)],
  },
  {
    id: "steps",
    part: 2,
    title: "The boot counts steps left this turn.",
    body: "Moving to another tile uses them up.",
    spots: (t) => [t.gaugeSpot("steps")],
  },
  {
    id: "eat",
    part: 2,
    title: "Click the insect's tile to eat it.",
    spots: (t) => [t.tileSpot(t.insectTile)],
    allows: (t, thing) =>
      thing.kind === "tile" && thing.figure === t.insectTile,
    done: (t) => t.lizards[0].eaten > 0 && t.isSettled(t.lizards[0]),
  },
  {
    id: "next",
    part: 2,
    title: "No steps left? Click Next.",
    body: "A new turn starts, and your lizard gets its steps back.",
    spots: (t) => [t.nextSpot()],
    allows: (t, thing) => thing.kind === "next",
    done: (t) => t.lizards[0].stepsLeft > 0,
  },

  // 3. Traits.
  {
    id: "grow",
    part: 3,
    title: facing(PAW, "Drag the paw onto your lizard."),
    body: `It grows legs and walks ${FEATURES.legs.landRange} tiles a turn. Its icon on the right works too.`,
    spots: (t) => [t.tokenSpot(PAW)],
    path: (t) =>
      t.isPlusOne(PAW) ? null : [t.tokenSpot(PAW), t.lizardSpot()],
    allows: (t, thing) => isToken(t, thing, PAW),
    drops: (t, kind) => kind === "grow",
    done: (t) =>
      t.lizards[0].features.includes(FEATURES[PAW]) &&
      t.isSettled(t.lizards[0]),
  },
  {
    id: "inspect",
    part: 3,
    title: facing(LAST, "Double-click this token to read about it."),
    spots: (t) => [t.tokenSpot(LAST)],
    allows: (t, thing) => isToken(t, thing, LAST),
    done: (t) => t.game.featureInfoWindow.isOpen,
  },
  {
    id: "cost",
    part: 3,
    title: "Every trait makes a lizard hungrier.",
    body: `This one needs ${FEATURES[LAST].hunger} more food each time. Click anywhere to close.`,
    spots: (t) => [t.infoFoodSpot()],
    done: (t) => !t.game.featureInfoWindow.isOpen,
    resumeAt: "inspect",
  },

  // 4. Ticks.
  {
    id: "tick",
    part: 4,
    title: "Watch out: that's a tick!",
    body: `It clings to a lizard that stops there, for the rest of the game: +${TICK_HUNGER} hunger.`,
    enter: (t) => t.putTick(),
    spots: (t) => [t.tileSpot(t.tickTile)],
  },
  {
    id: "tickCure",
    part: 4,
    title: "Some traits protect against ticks.",
    body: "Venom can kill them, Shedding drops them with the old skin, a Shell may bounce them off.",
    spots: (t) => [t.tileSpot(t.tickTile)],
  },

  // 5. The property screen.
  {
    id: "open",
    part: 5,
    title: "Double-click your lizard's icon.",
    spots: (t) => [t.gaugeSpot("avatar")],
    allows: (t, thing) => thing.kind === "avatar",
    done: (t) => t.game.propertyScreen.isOpen,
  },
  {
    id: "look",
    part: 5,
    title: "Here are all of its traits.",
    body: "At the top: food eaten and steps left.",
    onScreen: true,
    spots: (t) => [t.screenStatsSpot()],
    back: { when: (t) => !t.game.propertyScreen.isOpen, to: "open" },
    resumeAt: "open",
  },
  {
    id: "read",
    part: 5,
    title: "Double-click the trait to read about it.",
    onScreen: true,
    spots: (t) => [t.screenTokenSpot()],
    back: { when: (t) => !t.game.propertyScreen.isOpen, to: "open" },
    done: (t) => Boolean(t.game.propertyScreen.focused),
    resumeAt: "open",
  },
  {
    id: "close",
    part: 5,
    title: "Done reading? Close this screen.",
    onScreen: true,
    spots: (t) => [t.screenCloseSpot()],
    done: (t) => !t.game.propertyScreen.isOpen,
    resumeAt: "open",
  },

  // 6. A lizard born with a trait.
  {
    id: "flipAgain",
    part: 6,
    title: "Lizards can hatch with traits too.",
    body: "Click this token to flip it to its +1.",
    spots: (t) => [t.tokenSpot(LAST)],
    allows: (t, thing) => isToken(t, thing, LAST),
    done: (t) => t.isPlusOne(LAST),
  },
  {
    id: "attach",
    part: 6,
    title: facing(EYE, "Drag the eye onto the +1."),
    body: "The lizard will hatch with Sharp sight.",
    spots: (t) => [t.tokenSpot(EYE), t.tokenSpot(LAST)],
    path: (t) =>
      t.isPlusOne(EYE) ? null : [t.tokenSpot(EYE), t.tokenSpot(LAST)],
    allows: (t, thing) => isToken(t, thing, EYE),
    done: (t) => t.carries(LAST, EYE),
  },
  {
    id: "hatchAgain",
    part: 6,
    title: "Now drag it onto a free tile.",
    body: "This time it has to be a tile out of the fog.",
    spots: (t) => [t.tokenSpot(LAST)],
    path: (t) => [t.tokenSpot(LAST), t.tileSpot(t.freeTile)],
    allows: (t, thing) => isToken(t, thing, LAST),
    drops: (t, kind, slot, figure) => kind === "hatch" && !figure.tick,
    back: {
      when: (t) => t.lizards.length < 2 && !t.carries(LAST, EYE),
      to: "flipAgain",
    },
    done: (t) => t.isSettled(t.lizards[1]),
  },

  // 7. On their own.
  {
    id: "collect",
    part: 7,
    title: "Insects everywhere! Move both lizards to eat.",
    body: "Click a lizard or its icon to pick it. Go on until both are out of steps.",
    enter: (t) => t.scatterInsects(),
    spots: (t) => t.lizardsWithSteps.map((lizard) =>
      t.gaugeSpot("steps", lizard),
    ),
    allows: (t, thing) => ["tile", "avatar"].includes(thing.kind),
    done: (t) => t.game.nextButton.isShown,
  },
  {
    id: "nextAgain",
    part: 7,
    title: "Everyone has moved. Click Next.",
    spots: (t) => [t.nextSpot()],
    allows: (t, thing) => thing.kind === "next",
    done: (t) => t.lizardsWithSteps.length > 0,
  },
  {
    id: "survive",
    part: 7,
    title: (t) => {
      if (t.game.nextButton.isShown) return "Click Next.";
      return t.lizards[0].isFull
        ? "It's full! Use up everyone's steps."
        : "Keep eating until the bar is full.";
    },
    body: (t) =>
      `Turns until your first lizard must be full: ${TURNS_PER_PHASE - t.lizards[0].phaseTurn}. In a real game it starves if it isn't.`,
    // Its four turns are over: nothing to say till the token is there.
    spots: (t) => {
      if (t.lizards[0].phaseCount > 0) return [];
      if (t.game.nextButton.isShown) return [t.nextSpot()];
      return [
        t.gaugeSpot("food"),
        ...t.lizardsWithSteps.map((lizard) => t.gaugeSpot("steps", lizard)),
      ];
    },
    allows: (t, thing) =>
      t.lizards[0].phaseCount === 0 &&
      ["tile", "avatar", "next"].includes(thing.kind),
    isUnsettled: (t) =>
      t.lizards[0].phaseCount > 0 && !t.hasToken(TUTORIAL_REWARD),
    done: (t) => t.hasToken(TUTORIAL_REWARD),
  },
  {
    id: "reward",
    part: 7,
    title: "Your lizard earned you a new token!",
    back: unearned,
    body: (t) =>
      `Its hexagon gains a piece every turn. Each lizard that survives ${TURNS_PER_PHASE} turns gives you one.` +
      (t.wasSpared
        ? " Yours was still hungry, though - in a real game it would have starved."
        : ""),
    spots: (t) => [t.tokenSpot(TUTORIAL_REWARD), t.gaugeSpot("token")],
  },
  {
    id: "phases",
    part: 7,
    title: `The game ends after ${SCORE_PHASE} phases.`,
    back: unearned,
    body: `A phase is ${TURNS_PER_PHASE} turns. This counter shows how many are over: the first one just ended.`,
    spots: (t) => [t.phaseSpot()],
  },

  // 8. Fights.
  {
    id: "hunter",
    part: 8,
    title: facing(TUTORIAL_REWARD, "Drag the jaws onto your first lizard."),
    body: "It becomes a predator: it can hunt other lizards.",
    spots: (t) => [t.tokenSpot(TUTORIAL_REWARD)],
    path: (t) =>
      t.isPlusOne(TUTORIAL_REWARD)
        ? null
        : [t.tokenSpot(TUTORIAL_REWARD), t.lizardSpot()],
    allows: (t, thing) => isToken(t, thing, TUTORIAL_REWARD),
    drops: (t, kind, slot, figure) =>
      kind === "grow" && figure.lizard === t.lizards[0],
    done: (t) => t.lizards[0].isPredator && t.isSettled(t.lizards[0]),
  },
  {
    id: "enemy",
    part: 8,
    title: "A wild lizard! More hatch every phase.",
    body: "A hungry predator can attack a lizard on the next tile, once a turn.",
    enter: (t) => t.hatchEnemy(),
    spots: (t) => [t.tileSpot(t.enemyTile)],
  },
  {
    id: "attack",
    part: 8,
    title: "Click the wild lizard to attack it.",
    body: "Red outlines mark the ones in reach.",
    wake: (t) => t.pickFirstLizard(),
    spots: (t) => [t.tileSpot(t.enemyTile)],
    allows: (t, thing) =>
      thing.kind === "tile" && thing.figure === t.enemyTile,
    done: (t) => Boolean(t.fight),
  },
  {
    id: "fightScale",
    part: 8,
    title: "A fight! Your lizard is on the left.",
    body: "The fang rolls along this scale. First it picks who goes first.",
    inFight: true,
    spots: (t) => [t.fightScaleSpot()],
    resumeAt: "attack",
  },
  {
    id: "fightChance",
    part: 8,
    title: "Then you take turns trying a trait.",
    body: "It works if the fang stops in the coloured part of the scale: the better the chance, the bigger the part.",
    inFight: true,
    spots: (t) => [t.fightScaleSpot()],
    resumeAt: "attack",
  },
  {
    id: "fightTurns",
    part: 8,
    title: (t) =>
      t.fight?.isPlayers
        ? "Your turn: double-click the jaws."
        : "Its turn: it tries to run away.",
    body: (t) =>
      t.fight?.isPlayers
        ? "Red traits kill, green ones get your lizard away. Under each is its chance."
        : "If that fails, it's your turn.",
    inFight: true,
    enter: (t) => t.startFight(),
    spots: (t) => t.fightTurnSpots(),
    done: (t) => !t.fight,
    resumeAt: "attack",
  },
  {
    id: "fightEnd",
    part: 8,
    title: (t) =>
      ({
        won: "You won! Your lizard ate its prey.",
        ran: "Your lizard got away safely.",
        lost: "It got away - better luck next time.",
      })[t.outcome] ?? "The fight is over.",
    body: "A kill feeds the winner. An escape ends the fight with nobody hurt.",
    spots: (t) => [t.lizardSpot()],
  },
  {
    id: "defend",
    part: 8,
    title: "Wild predators will hunt your lizards too!",
    body: "Legs, Shell or Camouflage help them escape, a predator can bite back, and a Tail is lost instead of a life. With nothing to fight with, they're simply eaten.",
    spots: (t) => t.lizards.map((lizard) => t.gaugeSpot("avatar", lizard)),
  },
];
