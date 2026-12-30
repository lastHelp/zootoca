import { tr } from "../core/i18n.js";
import {
  FEATURES,
  SCORE_PHASE,
  TICK_HUNGER,
  TURNS_PER_PHASE,
} from "../settings.js";

// The tutorial's script, step by step - just data, played by
// TutorialScenario, which every callback gets as `t`. The game's words for
// it all are under tutorial in locales/*.json, by the step's id: a title stays
// within eight words or so, the rest goes under it, smaller.
//
// A step is:
//   id - its name in a save;
//   part - which of the PARTS of the tutorial it belongs to;
//   title, body - what the prompt says; (t) => string (see say);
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

// The words under tutorial.`key`, in the language it is when they're shown.
const say = (key, params) => () => tr(`tutorial.${key}`, params);

// `text()` while the token `id` shows its feature - how to turn it back if the
// player has turned it to its "+1".
const facing = (id, text) => (t) =>
  t.isPlusOne(id) ? tr("tutorial.turnBack") : text();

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
    title: say("flip.title"),
    spots: (t) => [t.tokenSpot(FIRST)],
    allows: (t, thing) => isToken(t, thing, FIRST),
    done: (t) => t.isPlusOne(FIRST),
  },
  {
    id: "hatch",
    part: 1,
    title: say("hatch.title"),
    body: say("hatch.body"),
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
    title: say("food.title"),
    body: say("food.body", { count: TURNS_PER_PHASE }),
    enter: (t) => t.putInsect(),
    spots: (t) => [t.gaugeSpot("food"), t.tileSpot(t.insectTile)],
  },
  {
    id: "steps",
    part: 2,
    title: say("steps.title"),
    body: say("steps.body"),
    spots: (t) => [t.gaugeSpot("steps")],
  },
  {
    id: "eat",
    part: 2,
    title: say("eat.title"),
    spots: (t) => [t.tileSpot(t.insectTile)],
    allows: (t, thing) =>
      thing.kind === "tile" && thing.figure === t.insectTile,
    done: (t) => t.lizards[0].eaten > 0 && t.isSettled(t.lizards[0]),
  },
  {
    id: "next",
    part: 2,
    title: say("next.title"),
    body: say("next.body"),
    spots: (t) => [t.nextSpot()],
    allows: (t, thing) => thing.kind === "next",
    done: (t) => t.lizards[0].stepsLeft > 0,
  },

  // 3. Traits.
  {
    id: "grow",
    part: 3,
    title: facing(PAW, say("grow.title")),
    body: say("grow.body", { count: FEATURES.legs.landRange }),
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
    title: facing(LAST, say("inspect.title")),
    spots: (t) => [t.tokenSpot(LAST)],
    allows: (t, thing) => isToken(t, thing, LAST),
    done: (t) => t.game.featureInfoWindow.isOpen,
  },
  {
    id: "cost",
    part: 3,
    title: say("cost.title"),
    body: say("cost.body", { food: FEATURES[LAST].hunger }),
    spots: (t) => [t.infoFoodSpot()],
    done: (t) => !t.game.featureInfoWindow.isOpen,
    resumeAt: "inspect",
  },

  // 4. Ticks.
  {
    id: "tick",
    part: 4,
    title: say("tick.title"),
    body: say("tick.body", { hunger: TICK_HUNGER }),
    enter: (t) => t.putTick(),
    spots: (t) => [t.tileSpot(t.tickTile)],
  },
  {
    id: "tickCure",
    part: 4,
    title: say("tickCure.title"),
    body: say("tickCure.body"),
    spots: (t) => [t.tileSpot(t.tickTile)],
  },

  // 5. The property screen.
  {
    id: "open",
    part: 5,
    title: say("open.title"),
    spots: (t) => [t.gaugeSpot("avatar")],
    allows: (t, thing) => thing.kind === "avatar",
    done: (t) => t.game.propertyScreen.isOpen,
  },
  {
    id: "look",
    part: 5,
    title: say("look.title"),
    body: say("look.body"),
    onScreen: true,
    spots: (t) => [t.screenStatsSpot()],
    back: { when: (t) => !t.game.propertyScreen.isOpen, to: "open" },
    resumeAt: "open",
  },
  {
    id: "read",
    part: 5,
    title: say("read.title"),
    onScreen: true,
    spots: (t) => [t.screenTokenSpot()],
    back: { when: (t) => !t.game.propertyScreen.isOpen, to: "open" },
    done: (t) => Boolean(t.game.propertyScreen.focused),
    resumeAt: "open",
  },
  {
    id: "close",
    part: 5,
    title: say("close.title"),
    onScreen: true,
    spots: (t) => [t.screenCloseSpot()],
    done: (t) => !t.game.propertyScreen.isOpen,
    resumeAt: "open",
  },

  // 6. A lizard born with a trait.
  {
    id: "flipAgain",
    part: 6,
    title: say("flipAgain.title"),
    body: say("flipAgain.body"),
    spots: (t) => [t.tokenSpot(LAST)],
    allows: (t, thing) => isToken(t, thing, LAST),
    done: (t) => t.isPlusOne(LAST),
  },
  {
    id: "attach",
    part: 6,
    title: facing(EYE, say("attach.title")),
    body: say("attach.body"),
    spots: (t) => [t.tokenSpot(EYE), t.tokenSpot(LAST)],
    path: (t) =>
      t.isPlusOne(EYE) ? null : [t.tokenSpot(EYE), t.tokenSpot(LAST)],
    allows: (t, thing) => isToken(t, thing, EYE),
    done: (t) => t.carries(LAST, EYE),
  },
  {
    id: "hatchAgain",
    part: 6,
    title: say("hatchAgain.title"),
    body: say("hatchAgain.body"),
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
    title: say("collect.title"),
    body: say("collect.body"),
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
    title: say("nextAgain.title"),
    spots: (t) => [t.nextSpot()],
    allows: (t, thing) => thing.kind === "next",
    done: (t) => t.lizardsWithSteps.length > 0,
  },
  {
    id: "survive",
    part: 7,
    title: (t) => {
      if (t.game.nextButton.isShown) return tr("tutorial.survive.clickNext");
      return tr(
        t.lizards[0].isFull ? "tutorial.survive.full" : "tutorial.survive.hungry",
      );
    },
    body: (t) =>
      tr("tutorial.survive.body", {
        turns: TURNS_PER_PHASE - t.lizards[0].phaseTurn,
      }),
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
    title: say("reward.title"),
    back: unearned,
    body: (t) =>
      tr("tutorial.reward.body", { count: TURNS_PER_PHASE }) +
      (t.wasSpared ? ` ${tr("tutorial.reward.spared")}` : ""),
    spots: (t) => [t.tokenSpot(TUTORIAL_REWARD), t.gaugeSpot("token")],
  },
  {
    id: "phases",
    part: 7,
    title: say("phases.title", { phases: SCORE_PHASE }),
    back: unearned,
    body: say("phases.body", { count: TURNS_PER_PHASE }),
    spots: (t) => [t.phaseSpot()],
  },

  // 8. Fights.
  {
    id: "hunter",
    part: 8,
    title: facing(TUTORIAL_REWARD, say("hunter.title")),
    body: say("hunter.body"),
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
    title: say("enemy.title"),
    body: say("enemy.body"),
    enter: (t) => t.hatchEnemy(),
    spots: (t) => [t.tileSpot(t.enemyTile)],
  },
  {
    id: "attack",
    part: 8,
    title: say("attack.title"),
    body: say("attack.body"),
    wake: (t) => t.pickFirstLizard(),
    spots: (t) => [t.tileSpot(t.enemyTile)],
    allows: (t, thing) =>
      thing.kind === "tile" && thing.figure === t.enemyTile,
    done: (t) => Boolean(t.fight),
  },
  {
    id: "fightScale",
    part: 8,
    title: say("fightScale.title"),
    body: say("fightScale.body"),
    inFight: true,
    spots: (t) => [t.fightScaleSpot()],
    resumeAt: "attack",
  },
  {
    id: "fightChance",
    part: 8,
    title: say("fightChance.title"),
    body: say("fightChance.body"),
    inFight: true,
    spots: (t) => [t.fightScaleSpot()],
    resumeAt: "attack",
  },
  {
    id: "fightTurns",
    part: 8,
    title: (t) =>
      tr(
        t.fight?.isPlayers
          ? "tutorial.fightTurns.yourTitle"
          : "tutorial.fightTurns.itsTitle",
      ),
    body: (t) =>
      tr(
        t.fight?.isPlayers
          ? "tutorial.fightTurns.yourBody"
          : "tutorial.fightTurns.itsBody",
      ),
    inFight: true,
    enter: (t) => t.startFight(),
    spots: (t) => t.fightTurnSpots(),
    done: (t) => !t.fight,
    resumeAt: "attack",
  },
  {
    id: "fightEnd",
    part: 8,
    // "won", "ran" or "lost".
    title: (t) => tr(`tutorial.fightEnd.${t.outcome ?? "over"}`),
    body: say("fightEnd.body"),
    spots: (t) => [t.lizardSpot()],
  },
  {
    id: "defend",
    part: 8,
    title: say("defend.title"),
    body: say("defend.body"),
    spots: (t) => t.lizards.map((lizard) => t.gaugeSpot("avatar", lizard)),
  },
];
