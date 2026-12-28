import { Scenario } from "../core/scenario.js";
import { pickNearestRemains, pickScentTiles } from "../helpers/scent.js";
import { SNIFF_NOTICE_RINGS as NOTICE_RINGS, SNIFF_REMAINS_TILES as REMAINS_TILES } from "../settings.js";

// Fewer steps than this left counts as none (step costs can be fractions,
// see Lizard.stepCost).
const STEPS_EPSILON = 1e-9;
const MARK_MS = 4000;
// The outlines ease in over MARK_FADE_IN_MS and out over MARK_FADE_OUT_MS
// - both within MARK_MS.
const MARK_FADE_IN_MS = 400;
const MARK_FADE_OUT_MS = 600;
// A calm sniffer flicks its tongue about every IDLE_SNIFF_MS (give or take
// IDLE_SNIFF_JITTER_MS, so they don't all go at once).
const IDLE_SNIFF_MS = 10000;
const IDLE_SNIFF_JITTER_MS = 1500;

// Lizards that sniff (Lizard.canSniff): selected with all their steps left
// (a new turn), they sniff the air (Lizard.sniff - tongue out, in, scent
// waves) and then what it smells shows up outlined for a moment: the
// nearest food-rich tiles in green (game.scentOutline), predators near in
// red (predatorOutline), other lizards near in yellow (lizardOutline) and,
// if it's a scavenger, remains in brown (remainsOutline), ticks near in
// violet (tickOutline); calm the rest of
// the time - sitting still, not hiding in a shell - they flick the tongue
// now and then.
//
// Listens to: "selection:changed" (lizard | null).
export class SniffScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // Each sniffer's time to its next calm flick, by lizard - weak, so the
    // dead aren't kept in memory for it.
    this.idleClocks = new WeakMap();
    // What's marked right now: how long it's been showing, or null.
    this.mark = null;
    this.on("selection:changed", (lizard) => this.sniffOnFocus(lizard));
    const onTick = (ticker) => {
      this.idleSniffs(ticker.deltaMS);
      this.fadeMark(ticker.deltaMS);
    };
    this.animator.add(onTick);
    this.onRevert(() => {
      this.animator.remove(onTick);
      this.getOutlines().forEach((outline) => {
        outline.setTiles([]);
        outline.view.alpha = 1;
      });
    });
  }

  async sniffOnFocus(lizard) {
    if (!lizard?.canSniff || lizard.isMoving || lizard.isSniffing) return;
    if (lizard.inBurrow || lizard.isDigging) return;
    if (lizard.stepsLeft < lizard.maxSteps - STEPS_EPSILON) return;
    await lizard.sniff(this.game.app);
    // Left meanwhile (see HomeScenario).
    if (this.game) this.markSmells(lizard);
  }

  // Every outline a sniff draws.
  getOutlines() {
    const {
      scentOutline,
      predatorOutline,
      lizardOutline,
      remainsOutline,
      tickOutline,
    } = this.game;
    return [
      scentOutline,
      predatorOutline,
      lizardOutline,
      remainsOutline,
      tickOutline,
    ].filter(Boolean);
  }

  // Everything the lizard smells, outlined - fading in together, and out.
  markSmells(lizard) {
    const {
      predatorOutline,
      lizardOutline,
      remainsOutline,
      tickOutline,
    } = this.game;
    const home = this.game.figureOf(lizard);
    if (!home) return;
    this.markFood(home);
    const near = this.getNearby(home);
    const withLizard = near.filter((tile) => tile.lizard);
    predatorOutline.setTiles(
      withLizard.filter((tile) => tile.lizard.isPredator),
    );
    lizardOutline.setTiles(
      withLizard.filter((tile) => !tile.lizard.isPredator),
    );
    tickOutline?.setTiles(near.filter((tile) => tile.tick > 0));
    remainsOutline.setTiles(lizard.isScavenger ? this.getRemains(home) : []);
    // Faded in from nothing - a new mark starts over (see fadeMark).
    this.getOutlines().forEach((outline) => {
      outline.view.alpha = 0;
    });
    this.mark = { elapsed: 0 };
  }

  // Every tile within NOTICE_RINGS rings of tiles round `home`, but it.
  getNearby(home) {
    const { figures } = this.game;
    const near = new Set([home]);
    let ring = [home];
    for (let step = 0; step < NOTICE_RINGS; step += 1) {
      const nextRing = [];
      ring.forEach((tile) =>
        tile.getNeighbors(figures).forEach((neighbor) => {
          if (near.has(neighbor)) return;
          near.add(neighbor);
          nextRing.push(neighbor);
        }),
      );
      ring = nextRing;
    }
    near.delete(home);
    return [...near];
  }

  // The REMAINS_TILES nearest tiles with lizard remains on them (see
  // rollRemains) - anywhere, seen yet or not, like food.
  getRemains(home) {
    return pickNearestRemains(home, this.game.figures, REMAINS_TILES);
  }

  // Tiles with the most food there is, outlined green for a while (see
  // pickScentTiles).
  markFood(home) {
    const { figures, scentOutline } = this.game;
    const tiles = pickScentTiles(home, figures);
    if (tiles.length > 0) scentOutline.setTiles(tiles);
  }

  // The marked tiles' outlines easing in, showing, easing out, and gone
  // after MARK_MS.
  fadeMark(deltaMS) {
    if (!this.mark) return;
    const outlines = this.getOutlines();
    this.mark.elapsed += deltaMS;
    const { elapsed } = this.mark;
    if (elapsed >= MARK_MS) {
      outlines.forEach((outline) => {
        outline.setTiles([]);
        outline.view.alpha = 1;
      });
      this.mark = null;
      return;
    }
    const easeIn = Math.min(elapsed / MARK_FADE_IN_MS, 1);
    const easeOut = Math.min((MARK_MS - elapsed) / MARK_FADE_OUT_MS, 1);
    // Smooth at both ends.
    const smooth = (t) => t * t * (3 - 2 * t);
    outlines.forEach((outline) => {
      outline.view.alpha = smooth(Math.min(easeIn, easeOut));
    });
  }

  // Calm sniffers - on their tile, not mid-sniff, not hidden in a shell -
  // flick their tongue now and then (a short sniff, no scent waves).
  idleSniffs(deltaMS) {
    this.game.figures.forEach((figure) => {
      const { lizard } = figure;
      if (!lizard?.canSniff) return;
      if (lizard.isMoving || lizard.inShell || lizard.isSniffing) return;
      if (lizard.inBurrow || lizard.isDigging) return;
      const left = (this.idleClocks.get(lizard) ?? this.nextIdle()) - deltaMS;
      if (left > 0) {
        this.idleClocks.set(lizard, left);
        return;
      }
      this.idleClocks.set(lizard, this.nextIdle());
      lizard.sniff(this.game.app, true);
    });
  }

  nextIdle() {
    return IDLE_SNIFF_MS + (Math.random() * 2 - 1) * IDLE_SNIFF_JITTER_MS;
  }
}
