import { Scenario } from "../core/scenario.js";

// Crawls a lizard along a route on "lizard:move" (a route from
// SelectionScenario: its own tile first, its destination last). The
// destination is claimed right away (toFigure.lizard), so nothing else can
// spawn on or move into it mid-crawl, and the rest of the route is off
// limits to other lizards' routes until it arrives (ScenarioGame.startCrawl). What
// the lizard sees follows it along the way (followSight): the fog clears
// ahead of it and the tiles behind it dim while it's still crawling. The steps the route costs (Lizard.stepCost of every tile
// it enters) are spent as it sets off.
//
// With `instant` (a move nobody sees - a bot in the fog, see BotScenario)
// the lizard is just there (Lizard.jumpAlong), arriving right away.
//
// Listens to: "lizard:move" (route, { instant, free }) - `free`: no steps
// spent on it.
// Emits: "lizard:beforeMove" (route, { instant, wait(promise) }) - what's
// given to wait() is waited for before it sets off, "lizard:steps"
// (lizard), "field:changed", "lizard:arrived" (figure), "vision:update".

// How far along the way from one route tile to the next (0 - on the first,
// 1 - on the second) a crawling lizard has to be for it to see from the
// next one. Under half, so it looks ahead rather than behind.
const SEE_FROM_NEXT_AT = 0.3;

export class MovementScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.on("lizard:move", (route, options) => this.moveLizard(route, options));
  }

  async moveLizard(route, { instant = false, free = false } = {}) {
    const { game } = this;
    const { app } = game;
    const fromFigure = route[0];
    const toFigure = route[route.length - 1];
    const { lizard } = fromFigure;
    // Anything it does before it sets off (a shedder shedding its skin, see
    // ShedScenario) - waited for.
    const waits = [];
    this.emit("lizard:beforeMove", route, {
      instant,
      wait: (promise) => waits.push(promise),
    });
    if (waits.length > 0) await Promise.all(waits);
    // A predator taking its kill's tile has paid for it with the kill (see
    // PredationScenario) - no steps.
    if (!free) {
      lizard.spendSteps(
        route
          .slice(1)
          .reduce((steps, tile) => steps + lizard.stepCost(tile), 0),
      );
    }
    fromFigure.lizard = null;
    toFigure.lizard = lizard;
    // After the move to toFigure: the badge counts steps in tiles like the
    // one it ends up on (see AvatarScenario.updateSteps).
    this.emit("lizard:steps", lizard);
    game.startCrawl(route);
    this.emit("field:changed");
    // A flyer comes down at the end only where it can land (see
    // Figure.canLand) - over water it stays up in the air, unless it swims.
    const nodes = route.map((figure) => figure.figure);
    const land = toFigure.canLand(lizard);
    if (instant) {
      lizard.jumpAlong(app, nodes, { land });
    } else {
      const stopFollowing = this.followSight(route, lizard);
      try {
        await lizard.crawlAlong(app, nodes, { land });
      } finally {
        stopFollowing();
      }
      // The map closed while it crawled.
      if (!this.game) return;
    }
    game.endCrawl(route);
    // Killed while it crawled (a predator got it - one may stand on its
    // tile now): it never arrived.
    if (toFigure.lizard !== lizard) {
      this.emit("field:changed");
      return;
    }
    this.emit("lizard:arrived", toFigure);
    // What it sees from here first - the fog it clears may open up tiles
    // to go on to (see SelectionScenario.isKnown).
    this.emit("vision:update");
    this.emit("field:changed");
  }

  // While `lizard` crawls along `route`, what it sees moves with it: every
  // frame, once it is SEE_FROM_NEXT_AT of the way to the next route tile, it
  // sees from that one (Lizard.visionTile) and "vision:update" clears the
  // fog there and dims what it left behind. Returns a function that stops
  // this - its view is then back to the tile it sits on.
  followSight(route, lizard) {
    const { animator } = this;
    let reached = 0;
    lizard.visionTile = route[0];

    const onTick = () => {
      const start = reached;
      while (reached < route.length - 1) {
        const from = route[reached].figure.position;
        const to = route[reached + 1].figure.position;
        const legX = to.x - from.x;
        const legY = to.y - from.y;
        // How far along the leg the lizard is: its position projected onto it.
        const along =
          ((lizard.figure.position.x - from.x) * legX +
            (lizard.figure.position.y - from.y) * legY) /
          (legX * legX + legY * legY);
        if (along < SEE_FROM_NEXT_AT) break;
        reached += 1;
      }
      if (reached === start) return;
      lizard.visionTile = route[reached];
      this.emit("vision:update");
    };
    animator.add(onTick);

    return () => {
      animator.remove(onTick);
      lizard.visionTile = null;
    };
  }
}
