import { Scenario } from "../core/scenario.js";
import { SHED_EVERY_PHASES } from "../class/lizard.js";

// Shedding (FEATURES.shedding): every SHED_EVERY_PHASES of a shedder's own
// phases (counted down as each one ends, "lizard:phaseTurn" back to turn
// 0) it's due to shed - and as it next sets off ("lizard:beforeMove", see
// MovementScenario) it sheds its skin there first (Lizard.shedSkin): a new
// one in the colors of that tile's ground, its ticks gone with the old
// one - and what they cost it with them. The ticks stay behind on that tile
// (figure.tick) as any tick does, but lie low (figure.tickDormant - no
// lizard picks them up, see TickScenario) until the shedder is done with
// its move ("lizard:arrived") - or dead.
//
// Its tile and where it's going are claimed (ScenarioGame.claim)
// while it sheds.
//
// Listens to: "lizard:phaseTurn" (lizard), "lizard:beforeMove" (route, {
// instant, wait }), "lizard:arrived" (figure), "lizard:died" (lizard),
// "memento:save".
// Emits: "lizard:hunger" (lizard), "field:changed".
export class ShedScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // The tile each shedder left its ticks on, lying low till it arrives.
    this.dormant = new Map();
    this.shedding = 0;
    this.on("lizard:phaseTurn", (lizard) => this.countDown(lizard));
    this.on("lizard:beforeMove", (route, { instant, wait }) => {
      if (this.isDue(route[0].lizard)) wait(this.shed(route, instant));
    });
    this.on("lizard:arrived", (figure) => this.wake(figure.lizard));
    this.on("lizard:died", (lizard) => this.wake(lizard));
    this.on("memento:save", ({ busy }) => {
      if (this.shedding > 0) busy();
    });
  }

  // One of `lizard`'s own phases has just ended: that much nearer to
  // shedding.
  countDown(lizard) {
    if (!lizard.canShed || lizard.phaseTurn !== 0) return;
    lizard.shedIn = Math.max(0, lizard.shedIn - 1);
  }

  // Whether `lizard` sheds as it next sets off.
  isDue(lizard) {
    return Boolean(lizard?.canShed) && lizard.shedIn <= 0;
  }

  // The lizard setting off along `route` sheds where it is first.
  async shed(route, instant = false) {
    const figure = route[0];
    const destination = route[route.length - 1];
    const { lizard } = figure;
    const { game } = this;
    const { app, tickMarkers } = game;
    lizard.shedIn = SHED_EVERY_PHASES;
    const ticks = lizard.ticks.length;
    game.claim(figure);
    game.claim(destination);
    this.emit("field:changed");
    this.shedding += 1;
    await lizard.shedSkin(app, figure.terrain, { instant });
    this.shedding -= 1;
    if (!this.game) return;
    game.release(figure);
    game.release(destination);
    // Its ticks stay behind on the tile, every one.
    if (ticks > 0) {
      figure.tick = (figure.tick || 0) + ticks;
      figure.tickDormant = true;
      tickMarkers.setTicks([figure], { animate: false });
      this.dormant.set(lizard, figure);
    }
    this.emit("lizard:hunger", lizard);
    this.emit("field:changed");
  }

  // The ticks `lizard` shed come awake.
  wake(lizard) {
    const figure = this.dormant.get(lizard);
    if (!figure) return;
    figure.tickDormant = false;
    this.dormant.delete(lizard);
  }
}
