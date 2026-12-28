import { EventBus } from "./eventBus.js";
import { getAnimator } from "../helpers/animator.js";
import { isOverBurrow } from "../helpers/routes.js";

// The `game` every scenario works with (Scenario.game) - the one contract
// between them and the rest: the Scene makes it out of the world it built,
// the simulator and the tests out of stand-ins. No Pixi in here, so a
// scenario runs without a screen as long as it's handed what it uses.
//
// Always there:
// - app, ticker - the Pixi app (or { ticker }) and its ticker;
// - state - shared by every scene: fogOfWar, seed, saves... and
//   state.field, the tiles something is happening on (see below);
// - events - the bus, on(event, handler) / emit(event, ...args) on it;
// - animator - tweens, waits and per-frame callbacks;
// - figures - the tiles, [] on a scene without a field;
// - figureOf(lizard), isClaimed / isCrawled / isFree(figure),
//   canCross(figure), claim / release(figure), startCrawl / endCrawl(route).
// Set by a scenario, for the others:
// - memento - the saved progress, or null (SaveScenario);
// - lizardAvatars - which avatar is where (AvatarScenario).
//
// Everything else is the scene's own (see FieldScene.build and
// MainScene.build): foodMarkers, sceneCamera, spawnPanel... A scenario takes
// from it just what it needs, so a test stands in for only that.
export class ScenarioGame {
  constructor({ app, state = {}, events = new EventBus(), ...world } = {}) {
    this.app = app;
    this.ticker = app?.ticker;
    this.state = state;
    this.events = events;
    this.figures = [];
    this.memento = null;
    this.lizardAvatars = null;
    // How many claims there are on each claimed tile - see claim().
    this.claimCounts = new Map();
    Object.assign(this, world);
  }

  // Returns a function that unsubscribes again.
  on(event, handler) {
    return this.events.on(event, handler);
  }

  emit(event, ...args) {
    this.events.emit(event, ...args);
  }

  get animator() {
    return getAnimator(this.app);
  }

  // The tile `lizard` is on - mid-crawl its destination already (see
  // MovementScenario) - or undefined.
  figureOf(lizard) {
    return this.figures.find((figure) => figure.lizard === lizard);
  }

  // Something is about to happen on `figure`: a token is falling onto it,
  // its lizard is hatching, digging... - nothing else may start there.
  isClaimed(figure) {
    return this.state.field.claimedFigures.has(figure);
  }

  // A lizard is crawling over `figure` right now.
  isCrawled(figure) {
    return this.state.field.crawledFigures.has(figure);
  }

  // A lizard setting off along `route` - and done with it.
  startCrawl(route) {
    route.forEach((figure) => this.state.field.crawledFigures.add(figure));
  }

  endCrawl(route) {
    route.forEach((figure) => this.state.field.crawledFigures.delete(figure));
  }

  // No lizard on `figure`, and nothing happening there.
  isFree(figure) {
    return (
      !figure.lizard && !this.isClaimed(figure) && !this.isCrawled(figure)
    );
  }

  // A lizard down its burrow there (see isOverBurrow) can be crossed - if
  // nothing else is happening on its tile, nobody else crawling over it.
  canCross(figure) {
    return (
      isOverBurrow(figure) && !this.isClaimed(figure) && !this.isCrawled(figure)
    );
  }

  // Whoever claims or releases tells the others itself ("field:changed").
  // Several may hold the same tile at once (its lizard growing a feature
  // while it climbs out of its burrow, say): it's free only once every one
  // of them has let go - so each claim() needs a release() of its own.
  claim(figure) {
    this.claimCounts.set(figure, (this.claimCounts.get(figure) ?? 0) + 1);
    this.state.field.claimedFigures.add(figure);
  }

  release(figure) {
    const left = (this.claimCounts.get(figure) ?? 0) - 1;
    if (left > 0) {
      this.claimCounts.set(figure, left);
      return;
    }
    this.claimCounts.delete(figure);
    this.state.field.claimedFigures.delete(figure);
  }
}
