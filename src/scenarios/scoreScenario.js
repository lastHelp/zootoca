import { tr } from "../core/i18n.js";
import { trimTail } from "../helpers/pack.js";
import { loadHistory, newGameId, recordGame } from "../helpers/stats.js";
import { Rectangle } from "pixi.js";
import { Scenario } from "../core/scenario.js";
import {
  BEST_SCORE_KEY,
  RANKS,
  SCORE,
  SCORE_PHASE,
  STAR_SCORES,
  scoreLizard,
} from "../helpers/score.js";

// The best game so far: { score, phases } - its total and how many phases
// it had been played for (zeros if none, or if the browser keeps nothing).
// Kept as "[score,phases]"; a plain number is a best from before the
// phases were kept.
const loadBest = () => {
  try {
    const [score = 0, phases = 0] = [].concat(
      JSON.parse(localStorage.getItem(BEST_SCORE_KEY)) ?? [],
    );
    return { score: Number(score) || 0, phases: Number(phases) || 0 };
  } catch {
    return { score: 0, phases: 0 };
  }
};
const saveBest = (score, phases) => {
  try {
    localStorage.setItem(BEST_SCORE_KEY, JSON.stringify([score, phases]));
  } catch {
    // Nothing to keep it in - it's only the badge.
  }
};

// Texture pixels per local unit for the small pictures on the score cards,
// on top of the renderer's own resolution.
const SNAPSHOT_SCALE = 2;
// Let a death or a phase's end play out before the screen covers it.
const SHOW_DELAY_MS = 1500;

// The score screen (game.scoreScreen): comes up by itself once the game
// has been through SCORE_PHASE phases, or when the player has no lizard
// left. Every lizard of the player's is remembered for it from the moment it
// hatches - with a picture of it taken then and again at each turn's start
// and growth (the dead one's body is gone from the field by the time it's
// needed) - a living one is shown on the tile it stands on, a dead one on
// the tile it died on, worth nothing. Points: see helpers/score.js.
//
// "New game" starts the scene over (state.restart, see Game.restart);
// "Continue" just closes the screen. With no lizard left (once the first one
// was hatched - "token:query") the game is over: no "Continue", and its
// saved progress is wiped ("game:new"), so the main screen doesn't offer to
// continue it. A game saved like that before shows the screen as it's
// opened.
//
// Before StarvationScenario and PredationScenario - the pictures are taken
// at "turn:started", before anyone dies of it.
//
// Listens to: "lizard:ready" (figure), "turn:started", "turn:phase" (phase),
// "lizard:died" (lizard, figure), "update".
// Emits: "rock:query" (reply) - how many whole feature stones the player
// holds; "token:query" (reply) - whether the first lizard was hatched;
// "game:new" - the game is over.
export class ScoreScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { scoreScreen } = game;
    // Every lizard of the player's so far: { lizard (null once dead), figure
    // (where it died, once it has), picture, alive }.
    this.entries = [];
    // How many of the game's phases are over.
    this.phases = 0;
    // The screen has come up for having no lizard - not again until one
    // hatches.
    this.shownForEmpty = false;
    this.shownForPhase = false;
    this.timer = null;
    // Originator (see SaveScenario): "s" = [phases, shownForPhase], "g" =
    // this game's id - its row in the stats (see helpers/stats.js).
    const saved = game.memento?.get("s");
    if (saved) {
      this.phases = saved[0] ?? 0;
      this.shownForPhase = Boolean(saved[1]);
    }
    this.gameId = game.memento?.get("g") ?? newGameId();
    this.on("memento:save", ({ put }) => {
      put("s", trimTail([this.phases, this.shownForPhase ? 1 : 0]));
      put("g", this.gameId);
    });
    this.on("lizard:ready", (figure) => this.remember(figure));
    this.on("turn:started", () => this.refreshPictures());
    this.on("turn:phase", (phase) => this.endPhase(phase));
    this.on("lizard:died", (lizard, figure) => this.onDied(lizard, figure));
    // Opened on a game that's over already - once the saved lizards (if
    // any) are back on the field.
    this.on("scene:ready", () => {
      clearTimeout(this.readyTimer);
      this.readyTimer = setTimeout(() => {
        if (this.game && this.isGameOver()) this.show("noLizards");
      }, SHOW_DELAY_MS);
    });
    this.on("update", (ticker) => scoreScreen.update(ticker.deltaMS));
    this.onRevert(() => {
      clearTimeout(this.timer);
      clearTimeout(this.readyTimer);
      scoreScreen.close();
      this.entries.forEach((entry) => entry.picture?.texture.destroy(true));
      this.entries = [];
    });
    this.listen(window, "keydown", (event) => {
      if (event.key === "Escape" && scoreScreen.isOpen) this.close();
      // (close() ignores it when there is no game to go on with)
    });
  }

  // The `phase`-th phase of the game is over.
  endPhase(phase) {
    this.phases = phase;
    // Only as the SCORE_PHASE-th phase ends.
    if (phase === SCORE_PHASE && !this.shownForPhase) {
      this.shownForPhase = true;
      this.showLater("phaseOver");
    }
    this.record();
  }

  // The lizard on `figure` - kept for the score from now on, its picture
  // taken.
  remember(figure) {
    const { lizard } = figure;
    if (!lizard || lizard.isBot) return;
    let entry = this.entryOf(lizard);
    if (!entry) {
      entry = { lizard, figure, picture: null, alive: true };
      this.entries.push(entry);
    }
    // A lizard is back on the field - the "no lizard" screen may come again.
    this.shownForEmpty = false;
    this.takePicture(entry);
  }

  // A fresh picture of a living lizard, the old one thrown away.
  takePicture(entry) {
    const { app } = this.game;
    const resolution = app.renderer.resolution * SNAPSHOT_SCALE;
    const picture = entry.lizard.snapshotBody(
      app.renderer,
      Rectangle,
      resolution,
    );
    entry.picture?.texture.destroy(true);
    entry.picture = picture;
  }

  refreshPictures() {
    this.entries.forEach((entry) => {
      if (entry.alive) this.takePicture(entry);
    });
  }

  onDied(lizard, figure) {
    const entry = this.entryOf(lizard);
    if (!entry) return;
    entry.alive = false;
    // Worth nothing now, and its picture is taken - the lizard itself isn't
    // kept in memory for it.
    entry.lizard = null;
    entry.figure = figure;
    if (this.getAliveCount() === 0 && !this.shownForEmpty) {
      this.shownForEmpty = true;
      this.showLater("noLizards");
    }
  }

  // The entry of a living `lizard` - or undefined.
  entryOf(lizard) {
    return this.entries.find((entry) => entry.lizard === lizard);
  }

  // Whether the first lizard of the game has been hatched - see
  // "token:query".
  hasStarted() {
    let started = false;
    this.emit("token:query", (reply) => {
      started = reply.started;
    });
    return started;
  }

  // No lizard of the player's on the field - after the first one was.
  isGameOver() {
    const anyAlive = this.game.figures.some(
      ({ lizard }) => lizard && !lizard.isBot,
    );
    return this.hasStarted() && !anyAlive;
  }

  getAliveCount() {
    return this.entries.filter((entry) => entry.alive).length;
  }

  // `reason` - why the screen comes up: "noLizards" or "phaseOver" (see score
  // in locales/*.json).
  showLater(reason) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.game) return;
      // A lizard hatched meanwhile - the game goes on.
      if (reason === "noLizards" && this.getAliveCount() > 0) {
        this.shownForEmpty = false;
        return;
      }
      this.show(reason);
    }, SHOW_DELAY_MS);
  }

  // This game's row in the stats, as it stands: the living lizards' points
  // and the stones kept (see show).
  record() {
    let stones = 0;
    this.emit("rock:query", (count) => {
      stones = count;
    });
    const total =
      this.entries.reduce(
        (sum, { lizard, alive }) => sum + scoreLizard(lizard, alive).total,
        0,
      ) +
      stones * SCORE.stone;
    recordGame(this.gameId, total, this.phases);
  }

  show(reason) {
    const { game } = this;
    const { scoreScreen, propertyScreen, state } = game;
    propertyScreen.close();
    const entries = this.entries.map((entry) => {
      const { lizard } = entry;
      // Mid-crawl it's already on its destination tile (see MovementScenario).
      const figure = entry.alive
        ? (game.figureOf(lizard) ?? entry.figure)
        : entry.figure;
      if (entry.alive) this.takePicture(entry);
      const { total, parts } = scoreLizard(lizard, entry.alive);
      return {
        picture: entry.picture,
        tile: { getContext: () => figure.figure.context },
        score: total,
        text: tr(parts.ticks ? "score.partsWithTicks" : "score.parts", parts),
        lost: !entry.alive,
      };
    });
    let stones = 0;
    this.emit("rock:query", (count) => {
      stones = count;
    });
    const alive = this.getAliveCount();
    // No lizard left: the game is over.
    const canContinue = alive > 0;
    const total =
      entries.reduce((sum, { score }) => sum + score, 0) + stones * SCORE.stone;
    const best = loadBest();
    if (total > best.score) saveBest(total, this.phases);
    recordGame(this.gameId, total, this.phases);
    scoreScreen.open({
      entries,
      thresholds: STAR_SCORES,
      ranks: RANKS.map((rank) => tr(`score.ranks.${rank}`)),
      best: best.score,
      bestPhases: best.phases,
      history: loadHistory().map(([id, score, phases]) => ({
        score,
        phases,
        current: id === this.gameId,
      })),
      alive,
      lizards: entries.length,
      // Nothing to go on with when every lizard is dead.
      canContinue,
      bonus:
        stones > 0
          ? {
              label: tr("score.stonesKept", { count: stones }),
              points: stones * SCORE.stone,
            }
          : null,
      phases: this.phases,
      reason: tr(`score.${reason}`, { phase: SCORE_PHASE }),
      onNew: () => {
        scoreScreen.close();
        // The saved progress goes with this game (see SaveScenario).
        this.emit("game:new");
        state.restart?.();
      },
      onContinue: () => this.close(),
    });
    // Over for good: nothing saved to come back to (see SaveScenario).
    if (!canContinue) this.emit("game:new");
  }

  close() {
    const screen = this.game?.scoreScreen;
    if (screen?.data?.canContinue) screen.close();
  }
}
