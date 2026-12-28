import { Container, Graphics, Matrix } from "pixi.js";
import { packFeatures, unpackFeatures } from "../helpers/pack.js";
import { createRandom } from "../helpers/random.js";
import { Terrain } from "../helpers/terrain.js";
import { Scenario } from "../core/scenario.js";
import { RockItem } from "../class/rockItem.js";
import { HoldLoader } from "../class/holdLoader.js";
import { FEATURE_INFO } from "../helpers/featureInfo.js";
import { ROCK_PIECES, STONES_ON_MAP } from "../settings.js";

const HOLD_DURATION_MS = 3500;
// A stone's slot, as a multiple of the token panel's usual thickness - the
// panel widens to fit it while there's a stone in it.
const ROCK_SCALE = 1.5;
// A stone picked up: it glides to the screen's middle, growing to SHOW_SCALE
// times its panel size, stays there a moment, then goes on to the panel.
const TO_CENTER_MS = 800;
const SHOW_MS = 450;
const TO_PANEL_MS = 700;
const SHOW_SCALE = 1.35;

const easeInOut = (t) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

// Feature stones. STONES_ON_MAP of them lie on random land tiles from the
// start, each a shape of its own, with ROCK_PIECES random feature icons
// carved into it; a dig turns up another now and then ("rock:found").
// Whenever one of the player's lizards stops on a tile with a stone, it's
// picked up: the stone glides to the middle of the screen, grows a little,
// and goes on into the end of spawnPanel. Held down there for
// HOLD_DURATION_MS - a small ring next to the pointer showing how long is
// left - it breaks into ROCK_PIECES pieces, one per icon, and each piece
// becomes a new token with that feature (see TokenScenario.addTokens). A
// bot's lizard leaves the stones alone.
//
// After TokenScenario - it picks the features ("token:pickFeatures") and
// makes the tokens.
//
// Listens to: "lizard:arrived" (figure), "lizard:ready" (figure),
// "rock:found" (figure), "rock:query" (reply).
// Emits: "token:pickFeatures" (count, reply), "token:add" ({ features,
// from }).
export class RockScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { view } = game;

    // Every stone there is: { features, seed, item (its RockItem), figure
    // (the tile it lies on), state: "map" | "flying" | "panel" }.
    this.stones = [];
    this.flights = new Set();
    this.breaking = 0;
    this.size = game.spawnPanel.options.thickness * ROCK_SCALE;

    // Over everything, so the break's flash and flying pieces aren't cut off
    // at the panel's edge - and the stone on its way to the panel is seen
    // over the field and the panels.
    this.flightLayer = new Container();
    this.flightLayer.eventMode = "none";
    this.effects = new Container();
    this.effects.eventMode = "none";
    view.addChild(this.flightLayer, this.effects);
    // Big enough to see at a glance next to the pointer.
    this.loader = new HoldLoader(Graphics, {
      radius: 22,
      width: 6,
      trackAlpha: 0.5,
      offsetX: 34,
      offsetY: 34,
    });
    view.addChild(this.loader.view);

    // How many whole stones are in hand (the score screen asks, see
    // ScoreScenario).
    this.on("rock:query", (reply) => reply(this.countHeld()));
    // Originator (see SaveScenario): "r" - see save().
    this.on("memento:save", ({ put, busy }) => put("r", this.save(busy)));
    this.on("lizard:arrived", (figure) => this.pickUp(figure));
    this.on("lizard:ready", (figure) => this.pickUp(figure));
    this.on("rock:found", (figure) => this.turnUp(figure));

    const saved = game.memento?.get("r");
    if (saved == null) this.scatter();
    else this.restore(saved);

    this.onRevert(() => {
      this.flights.forEach((stop) => stop());
      [...this.stones].forEach((stone) => this.removeStone(stone));
      game.rockMarkers.clear();
      this.loader.destroy();
      this.flightLayer.destroy({ children: true });
      this.effects.destroy({ children: true });
    });
  }

  // How many whole stones are in hand.
  countHeld() {
    return this.stones.filter(
      ({ state }) => state === "panel" || state === "flying",
    ).length;
  }

  // Busy while a stone breaks or flies.
  save(busy) {
    const { figures, rockMarkers } = this.game;
    if (this.breaking > 0 || this.stones.some((s) => s.state === "flying")) {
      busy();
    }
    return {
      // Every stone as [seed, tile index (-1 in the panel), features].
      s: this.stones.map(({ seed, figure, state, features }) => [
        seed,
        state === "map" ? figures.indexOf(figure) : -1,
        packFeatures(features),
      ]),
      // Every crater as [tile index, its outline's coordinates].
      p: [...rockMarkers.pits].map(([figure, { outline }]) => [
        figures.indexOf(figure),
        outline.flat().map((v) => Math.round(v * 1000) / 1000),
      ]),
    };
  }

  restore(saved) {
    // How it used to be saved: one stone, in the panel - "" once broken.
    if (typeof saved === "string") {
      if (saved) {
        this.putInPanel(this.createStone(unpackFeatures(saved), null));
      }
      return;
    }
    const { figures } = this.game;
    const stones = Array.isArray(saved) ? saved : saved.s;
    if (!stones) {
      this.scatter();
      return;
    }
    stones.forEach(([seed, index, packed]) => {
      const stone = this.createStone(unpackFeatures(packed), seed);
      if (index >= 0) this.lay(stone, figures[index]);
      else this.putInPanel(stone);
    });
    (saved.p ?? []).forEach((pit) => this.restorePit(pit));
  }

  // Saved before craters took their stone's shape - just the tile's index:
  // a round one.
  restorePit(pit) {
    const { figures, rockMarkers } = this.game;
    const [index, flat] = Array.isArray(pit) ? pit : [pit, null];
    const outline = flat
      ? flat.flatMap((v, i) => (i % 2 ? [] : [[v, flat[i + 1]]]))
      : Array.from({ length: 24 }, (_, i) => {
          const angle = (i / 24) * Math.PI * 2;
          return [Math.cos(angle) * 0.32, Math.sin(angle) * 0.28];
        });
    const figure = figures[index];
    rockMarkers.addPit(figure, outline, Graphics, !rockMarkers.has(figure));
  }

  // A dig on `figure` has turned up a stone.
  async turnUp(figure) {
    // Only on land.
    if (figure.terrain === Terrain.SEA) return;
    if (this.stones.some((stone) => stone.figure === figure)) return;
    this.lay(this.createStone(this.pickFeatures(), null), figure);
    // A frame or two for it to be drawn on the tile first - it flies off
    // from where it's seen.
    await this.animate(50, () => {});
    this.pickUp(figure);
  }

  pickFeatures() {
    let features = [];
    this.emit("token:pickFeatures", ROCK_PIECES, (picked) => {
      features = picked;
    });
    return features;
  }

  // STONES_ON_MAP stones, each its own shape, on random tiles that aren't
  // sea - the same ones for the same map.
  scatter() {
    const { figures, state } = this.game;
    const random = createRandom((state.seed ?? 0) ^ 0x570e);
    // Land only.
    const land = figures.filter(({ terrain }) => terrain !== Terrain.SEA);
    const seeds = new Set();
    for (let i = 0; i < STONES_ON_MAP && land.length > 0; i += 1) {
      let seed;
      do seed = Math.floor(random() * 0x100000000);
      while (seeds.has(seed));
      seeds.add(seed);
      const [figure] = land.splice(Math.floor(random() * land.length), 1);
      this.lay(this.createStone(this.pickFeatures(), seed), figure);
    }
  }

  createStone(features, seed) {
    const { app, ticker } = this.game;
    const stone = {
      features,
      seed: seed ?? Math.floor(Math.random() * 0x100000000),
      figure: null,
      state: "map",
      item: null,
    };
    stone.item = new RockItem(
      Container,
      Graphics,
      Matrix,
      features.map((feature) => FEATURE_INFO[feature.id].drawIcon),
      {
        size: this.size,
        seed: stone.seed,
        ticker,
        effects: this.effects,
        bounds: app.screen,
        holdDurationMs: HOLD_DURATION_MS,
        onHoldProgress: (progress, pointer) => {
          if (pointer) this.loader.show(progress, pointer.x, pointer.y);
          else this.loader.hide();
        },
        onHoldComplete: () => this.breakStone(stone),
      },
    );
    this.stones.push(stone);
    return stone;
  }

  // `stone` lying on `figure`'s tile.
  lay(stone, figure) {
    stone.figure = figure;
    stone.state = "map";
    const { rockMarkers } = this.game;
    // The crater it dug coming down - its own shape; it stays when the
    // stone's taken.
    rockMarkers.addPit(
      figure,
      rockMarkers.pitOutline(figure, stone.item.getFootprint(), this.size),
      Graphics,
    );
    rockMarkers.add(figure, stone.item.view, this.size);
  }

  // Straight into the panel, as it is (a saved game).
  putInPanel(stone) {
    const { spawnPanel } = this.game;
    stone.state = "panel";
    stone.figure = null;
    stone.item.view.eventMode = "static";
    spawnPanel.add(stone.item.view, { size: this.size });
    this.fitPanel();
  }

  // The strip is as wide as a stone while there's one in it - narrow again
  // once they're all gone.
  fitPanel() {
    const { spawnPanel } = this.game;
    const held = this.stones.some(({ state }) => state !== "map");
    spawnPanel.setThickness(
      held ? this.size : spawnPanel.options.thickness,
      held ? { snap: true } : {},
    );
  }

  // A player's lizard that has stopped on `figure` takes the stone there.
  pickUp(figure) {
    const lizard = figure.lizard;
    if (!lizard || lizard.isBot) return;
    const stone = this.stones.find(
      (s) => s.figure === figure && s.state === "map",
    );
    if (stone) this.collect(stone);
  }

  // Calls onUpdate(elapsedMs) every frame for durationMs, the last time
  // with exactly durationMs. Resolves then - or right away if the scenario
  // is reverted meanwhile.
  animate(durationMs, onUpdate) {
    const { ticker } = this.game;
    const { animator } = this;
    return new Promise((resolve) => {
      let elapsed = 0;
      const stop = () => {
        animator.remove(onTick);
        this.flights.delete(stop);
        resolve();
      };
      const onTick = () => {
        elapsed = Math.min(elapsed + ticker.deltaMS, durationMs);
        onUpdate(elapsed);
        if (elapsed >= durationMs) stop();
      };
      this.flights.add(stop);
      animator.add(onTick);
    });
  }

  // The stone off its tile, over the field to the middle of the screen,
  // bigger as it goes, a moment there - then into a slot at the end of the
  // panel (held for it meanwhile by an empty item).
  async collect(stone) {
    const { app, spawnPanel, rockMarkers } = this.game;
    const { size } = this;
    const { view } = stone.item;
    const look = rockMarkers.getLook(stone.figure);
    rockMarkers.take(stone.figure);
    stone.state = "flying";
    stone.figure = null;

    const middle = { x: app.screen.width / 2, y: app.screen.height / 2 };
    view.pivot.set(size / 2, size / 2);
    view.position.copyFrom(look.center);
    view.scale.set(look.scale);
    this.flightLayer.addChild(view);
    const slot = new Container();
    spawnPanel.add(slot, { size });
    this.fitPanel();

    await this.animate(TO_CENTER_MS + SHOW_MS + TO_PANEL_MS, (elapsed) => {
      if (elapsed < TO_CENTER_MS) {
        const eased = easeInOut(elapsed / TO_CENTER_MS);
        view.position.set(
          look.center.x + (middle.x - look.center.x) * eased,
          look.center.y + (middle.y - look.center.y) * eased,
        );
        view.scale.set(look.scale + (SHOW_SCALE - look.scale) * eased);
        return;
      }
      if (elapsed < TO_CENTER_MS + SHOW_MS) {
        view.position.set(middle.x, middle.y);
        view.scale.set(SHOW_SCALE);
        return;
      }
      // Read every frame: the slot slides as the panel's items change.
      const home = slot.toGlobal({ x: size / 2, y: size / 2 });
      const eased = easeInOut((elapsed - TO_CENTER_MS - SHOW_MS) / TO_PANEL_MS);
      view.position.set(
        middle.x + (home.x - middle.x) * eased,
        middle.y + (home.y - middle.y) * eased,
      );
      view.scale.set(SHOW_SCALE + (1 - SHOW_SCALE) * eased);
    });
    // Closed meanwhile.
    if (view.destroyed) return;
    const index = spawnPanel.items.indexOf(slot);
    spawnPanel.remove(slot);
    slot.destroy();
    view.pivot.set(0, 0);
    view.scale.set(1);
    view.eventMode = "static";
    spawnPanel.add(view, { size, index });
    stone.state = "panel";
  }

  // The stone flies apart; where each piece ends up, a token with its
  // feature takes over (see TokenScenario.addTokens) as the pieces fade.
  async breakStone(stone) {
    this.loader.hide();
    const { item, features } = stone;
    stone.state = "broken";
    this.breaking += 1;
    const from = await item.break();
    // Closed meanwhile.
    if (!this.stones.includes(stone)) return;
    this.emit("token:add", { features, from });
    await item.vanish();
    this.breaking -= 1;
    if (!this.stones.includes(stone)) return;
    this.removeStone(stone);
  }

  removeStone(stone) {
    const index = this.stones.indexOf(stone);
    if (index === -1) return;
    this.stones.splice(index, 1);
    const { spawnPanel, rockMarkers } = this.game;
    if (stone.figure) rockMarkers.take(stone.figure);
    spawnPanel.remove(stone.item.view);
    stone.item.destroy();
    this.fitPanel();
  }
}
