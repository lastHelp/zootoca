import { packBits, unpackBits } from "../helpers/pack.js";
import { Scenario } from "../core/scenario.js";
import { getTilesInView } from "../helpers/vision.js";

// Field of view: every tile any of the player's lizards (not a bot - see
// BotScenario) has seen so far is revealed from
// under the fog of war. The ones no lizard sees right now are disabled; one
// coming back into view is enabled again. Everything a lizard sees turns
// active. All of it fades smoothly (Figure.reveal/setDisabled/activate).
// The fog clears as a show (see FogOfWar): in a ripple spreading out from
// the lizard, tile by tile - the nearer ones first - with puffs of fog blown
// away from the lizard. The tiles that go out of view dim, and those coming
// back brighten, in the same ripple.
// Recomputed from scratch on every "vision:update" - whenever a lizard
// appears, sees farther, or - as it crawls - gets to the next tile of its
// route (see MovementScenario), so the fog clears ahead of a lizard and
// the tiles behind it dim while it's still on the move, not once it has
// stopped.
// How long the ripple waits between one ring of tiles around the lizard and
// the next, and how many rings out it counts at most (farther tiles that go
// dim don't wait any longer).
const RIPPLE_MS = 150;
const RIPPLE_MAX_RINGS = 5;

// How many tiles apart (in rings) two tiles are.
const ringsBetween = (from, to) =>
  Math.round(
    Math.hypot(to.x - from.x, to.y - from.y) / from.getNeighborDistance(),
  );

export class VisionScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.seenFigures = new Set();
    this.on("vision:update", () => this.updateVision());
    // Originator (see SaveScenario): "f" = the tiles ever seen, as a
    // bitmap (packBits). They come back seen but out of sight - the lizards
    // hatching back right after bring their view.
    this.on("memento:save", ({ put }) => put("f", this.save()));
    this.on("memento:restore", (memento) => this.restore(memento.get("f")));
  }

  save() {
    const { figures } = this.game;
    return packBits(
      (index) => this.seenFigures.has(figures[index]),
      figures.length,
    );
  }

  restore(saved) {
    const { figures } = this.game;
    unpackBits(saved).forEach((index) => {
      const figure = figures[index];
      if (!figure) return;
      figure.restoreSeen();
      this.seenFigures.add(figure);
    });
  }

  // A lizard mid-crawl sees from the route tile it has got to (see
  // Lizard.visionTile).
  updateVision() {
    const { figures, app, fogOfWar } = this.game;
    const viewers = [];
    figures.forEach((figure) => {
      // Bots see for themselves (see BotScenario) - not for the player.
      if (!figure.lizard || figure.lizard.isBot) return;
      const at = figure.lizard.visionTile ?? figure;
      viewers.push({
        at,
        tiles: getTilesInView(at, figures, figure.lizard),
      });
    });

    // For every tile in view, the lizard nearest to it - the one whose
    // ripple reaches it first, and that its fog is blown away from.
    const nearest = new Map();
    viewers.forEach((viewer) =>
      viewer.tiles.forEach((tile) => {
        const rings = ringsBetween(viewer.at, tile);
        if (!nearest.has(tile) || rings < nearest.get(tile).rings) {
          nearest.set(tile, { viewer, rings });
        }
      }),
    );

    nearest.forEach(({ viewer, rings }, tile) => {
      this.seenFigures.add(tile);
      const delayMs = rings * RIPPLE_MS;
      // A tile coming out of the fog turns active at once, under it.
      const isFresh = tile.reveal(app, { delayMs });
      if (isFresh) fogOfWar?.burst(tile, viewer.at, delayMs);
      tile.activate(app, { delayMs, instant: isFresh });
      tile.setDisabled(false, app, { delayMs });
    });

    // The ones that went out of view, rippling out from the nearest lizard.
    this.seenFigures.forEach((tile) => {
      if (nearest.has(tile)) return;
      const rings = Math.min(
        RIPPLE_MAX_RINGS,
        ...viewers.map((viewer) => ringsBetween(viewer.at, tile)),
      );
      tile.setDisabled(true, app, { delayMs: rings * RIPPLE_MS });
    });
  }
}
