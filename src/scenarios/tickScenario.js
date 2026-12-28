import { Scenario } from "../core/scenario.js";
import { createRandom } from "../helpers/random.js";
import { isInView } from "../helpers/arrival.js";
import { pickTickSpot, rollTick, TICK_FROM_PHASE } from "../helpers/ticks.js";
import { TICK_JUMP } from "../settings.js";

// Ticks - the bad bug (see helpers/ticks.js):
// - from the end of the game's TICK_FROM_PHASE-th phase on, as every phase
//   ends ("turn:phase"), each tile without a tick (and with no lizard on it)
//   may get one, by its terrain's odds (rollTick) - coming up out of the
//   ground where a lizard sees it (see TickMarkers);
// - a lizard that stops on a tile with ticks ("lizard:arrived" - not a
//   flyer still up in the air) gets every one of them (figure.tick - how
//   many; a shedder can leave several, see ShedScenario): each jumps onto a random place on its
//   body (see TickMarkers.attach) and stays there for good (Lizard.addTick)
//   - one more food it needs (see Lizard.hunger), SCORE.tick more points
//   (see scoreLizard). Its tile is claimed while they jump. Each one may
//   bounce off it instead, as likely as its features make it
//   (Lizard.tickShakeChance) - over to a tile next to it (see bounceOff);
// - "for good" unless its features kill ticks: as every phase ends, a
//   lizard kills one of its ticks as likely as they make it
//   (Lizard.tickKillChance, see poisonTicks).
//
// Saved as "x": [the spawn PRNG's state, the tiles with ticks - each once
// for every tick on it] - the
// lizards' own ticks go with them (see LizardScenario).
//
// Listens to: "turn:phase" (phase), "lizard:arrived" (figure),
// "memento:save".
// Emits: "lizard:hunger" (lizard), "field:changed".

export class TickScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { figures, state, tickMarkers } = game;
    const [randomState, tiles = []] = game.memento?.get("x") ?? [];
    this.random = createRandom(randomState ?? (state.seed ?? 1) ^ 0x71c5);
    // How many ticks each tile has - a tile listed twice has two.
    figures.forEach((figure) => (figure.tick = 0));
    tiles.forEach((index) => {
      if (figures[index]) figures[index].tick += 1;
    });
    tickMarkers.setTicks(figures, { animate: false });
    this.jumping = 0;

    this.on("memento:save", ({ put, busy }) => {
      if (this.jumping > 0) busy();
      put("x", this.save());
    });
    this.on("turn:phase", (phase) => this.endPhase(phase));
    this.on("lizard:arrived", (figure) => this.attach(figure));
    this.onRevert(() => tickMarkers.clear());
  }

  // The `phase`-th phase of the game is over.
  endPhase(phase) {
    this.poisonTicks();
    this.spread();
    if (phase >= TICK_FROM_PHASE) this.spawn();
  }

  save() {
    const { figures } = this.game;
    const tiles = [];
    figures.forEach((figure, index) => {
      for (let tick = 0; tick < (figure.tick || 0); tick += 1)
        tiles.push(index);
    });
    return [this.random.getState(), tiles];
  }

  // As every phase ends, a lizard whose features kill ticks kills one of
  // the ticks on it as likely as they make it (Lizard.tickKillChance) - off
  // its body, and the food it cost with it (see Lizard.hunger).
  poisonTicks() {
    this.game.figures.forEach(({ lizard }) => {
      if (!lizard || lizard.tickKillChance <= 0) return;
      if (lizard.ticks.length === 0) return;
      if (this.random() >= lizard.tickKillChance) return;
      const index = Math.floor(this.random() * lizard.ticks.length);
      const spot = lizard.ticks[index];
      lizard.removeTick(index);
      // Seen dying only on a tile a lizard sees (see isInView).
      const home = this.game.figureOf(lizard);
      if (home && isInView(home) && lizard.figure.visible) {
        this.game.tickMarkers.die(lizard, spot);
      }
      this.emit("lizard:hunger", lizard);
    });
  }

  // As every phase ends, each tick on a tile jumps over to a tile next to
  // it with TICK_JUMP likelihood - one with no tick and no lizard on it, and
  // nothing about to happen there.
  spread() {
    const { game } = this;
    const { figures, tickMarkers } = game;
    const isOpen = (tile) =>
      !tile.tick && !tile.lizard && !game.isClaimed(tile);
    // Decided for every tile before any tick moves, so none moves twice.
    const leaving = figures
      .filter((tile) => tile.tick > 0 && !tile.tickDormant && !tile.lizard)
      .flatMap((tile) =>
        Array.from({ length: tile.tick }, () => tile).filter(
          () => this.random() < TICK_JUMP,
        ),
      );
    leaving.forEach((from) => {
      if (!from.tick) return;
      const options = from.getNeighbors(figures).filter(isOpen);
      if (options.length === 0) return;
      const to = options[Math.floor(this.random() * options.length)];
      from.tick -= 1;
      to.tick = 1;
      tickMarkers.setTicks([from]);
      tickMarkers.setTicks([to], { from });
    });
  }

  spawn() {
    const { game } = this;
    const { figures, tickMarkers } = game;
    const spawned = figures.filter(
      (figure) =>
        !figure.tick &&
        !figure.lizard &&
        !game.isClaimed(figure) &&
        rollTick(figure, this.random),
    );
    spawned.forEach((figure) => (figure.tick = 1));
    tickMarkers.setTicks(spawned);
  }

  // The lizard on `figure` shaking ticks off: each one there bounces off
  // it as likely as its features make it (Lizard.tickShakeChance) and hops
  // over to a tile next to it - one
  // with no lizard on it and nothing about to happen there, one without
  // ticks if there is one. Returns how many went.
  bounceOff(figure) {
    const chance = figure.lizard.tickShakeChance;
    if (chance <= 0) return 0;
    const { game } = this;
    const { figures, tickMarkers } = game;
    let bounced = 0;
    for (let tick = figure.tick; tick > 0; tick -= 1) {
      if (this.random() >= chance) continue;
      const free = figure
        .getNeighbors(figures)
        .filter((tile) => !tile.lizard && !game.isClaimed(tile));
      const bare = free.filter((tile) => !tile.tick);
      const options = bare.length > 0 ? bare : free;
      if (options.length === 0) break;
      const to = options[Math.floor(this.random() * options.length)];
      figure.tick -= 1;
      to.tick = (to.tick || 0) + 1;
      tickMarkers.setTicks([figure]);
      tickMarkers.setTicks([to], { from: figure });
      bounced += 1;
    }
    return bounced;
  }

  async attach(figure) {
    const { lizard } = figure;
    // Ticks a shedder has just left there lie low till it's gone (see
    // ShedScenario).
    if (!figure.tick || figure.tickDormant || !lizard || lizard.isAirborne) {
      return;
    }
    const { game } = this;
    const { tickMarkers } = game;
    const count = figure.tick - this.bounceOff(figure);
    if (count === 0) {
      this.emit("field:changed");
      return;
    }
    // Every tick still there - each to a spot of its own, all at once.
    figure.tick = 0;
    // Claimed while the ticks jump, so the lizard can't move off under them.
    game.claim(figure);
    this.emit("field:changed");
    this.jumping += 1;
    const spots = Array.from({ length: count }, () => pickTickSpot());
    await Promise.all(
      spots.map((spot) => tickMarkers.attach(figure, lizard, spot)),
    );
    if (!this.game) return;
    this.jumping -= 1;
    game.release(figure);
    if (lizard.figure.destroyed) return;
    spots.forEach((spot) => lizard.addTick(spot));
    // Hungrier now: fat put by turns into food at once (see
    // Lizard.burnFat), as much as it now needs.
    lizard.burnFat();
    this.emit("lizard:hunger", lizard);
    this.emit("field:changed");
  }
}
