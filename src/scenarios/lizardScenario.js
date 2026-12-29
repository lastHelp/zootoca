import {
  AlphaFilter,
  Container,
  FillGradient,
  Graphics,
  MeshRope,
  Rectangle,
  Sprite,
  Texture,
} from "pixi.js";
import { Scenario } from "../core/scenario.js";
import { BITES_PER_TURN, Lizard, SHED_EVERY_PHASES } from "../class/lizard.js";
import { packFeatures, trimTail, unpackFeatures } from "../helpers/pack.js";
import { animateDrawStages } from "../helpers/animateDraw.js";
import { createRecordingGraphics } from "../helpers/drawRecorder.js";
import { getDirtColor } from "./burrowScenario.js";
import { packTickSpots, unpackTickSpots } from "../helpers/ticks.js";

const RecordingGraphics = createRecordingGraphics(Graphics);

// Lizards (and their legs) are drawn 1.4x as fast as animateDrawStages'
// defaults (1000ms per stage, 500ms color fade).
const LIZARD_DRAW_SPEEDUP = 1.4;
const LIZARD_DRAW_TIMING = {
  duration: 1000 / LIZARD_DRAW_SPEEDUP,
  fadeDuration: 500 / LIZARD_DRAW_SPEEDUP,
};

// Lizards hatching and growing features on the tile a token was dropped on.
// Whoever asks keeps the tile in claimed (ScenarioGame.claim) until it's
// done; this scenario releases it and then hands the lizard over to be
// selected ("lizard:ready"), so it can't be selected or moved halfway
// through.
//
// Listens to: "lizard:spawn" (figure, features, { bot }), "lizard:growLegs" (figure),
// "lizard:growSharpSight" (figure), "lizard:growTail" (figure),
// "lizard:growSwimming" (figure), "lizard:growSeaSwimming" (figure),
// "lizard:growFly" (figure), "lizard:growClimbing" (figure),
// "lizard:growShell" (figure), "lizard:growSniffing" (figure),
// "lizard:growBurrowing" (figure), "lizard:growCamouflage" (figure),
// "lizard:growPredator" (figure), "lizard:growVenom" (figure),
// "lizard:growScavenger" (figure), "lizard:growFatReserve" (figure),
// "lizard:growShedding" (figure), "lizard:loseFeature" (figure, feature),
// "lizard:hunger" (lizard) - a fat reserve's belly follows its fat.
// Emits: "lizard:born" (lizard, portrait), "lizard:drawn" (lizard),
// "lizard:portrait" (lizard), "lizard:repainted" (lizard, portrait),
// "lizard:hunger" (lizard), "lizard:ready" (figure), "vision:update".
export class LizardScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // Each lizard's createPortrait() result - the picture inside its avatar,
    // kept so features that change the lizard's look can redraw it too.
    this.portraits = new Map();

    this.on("lizard:spawn", (figure, features, options) =>
      this.spawnLizard(figure, features, options),
    );
    this.on("lizard:growLegs", (figure) => this.growLegs(figure));
    this.on("lizard:growSharpSight", (figure) => this.growSharpSight(figure));
    this.on("lizard:growTail", (figure) => this.growTail(figure));
    this.on("lizard:growSwimming", (figure) => this.growSwimming(figure));
    this.on("lizard:growFly", (figure) => this.growFly(figure));
    this.on("lizard:growClimbing", (figure) => this.growClimbing(figure));
    this.on("lizard:growShell", (figure) => this.growShell(figure));
    this.on("lizard:growSniffing", (figure) => this.growSniffing(figure));
    this.on("lizard:growBurrowing", (figure) => this.growBurrowing(figure));
    this.on("lizard:growCamouflage", (figure) => this.growCamouflage(figure));
    this.on("lizard:growPredator", (figure) => this.growPredator(figure));
    this.on("lizard:growVenom", (figure) => this.growVenom(figure));
    this.on("lizard:growScavenger", (figure) => this.growScavenger(figure));
    this.on("lizard:growFatReserve", (figure) => this.growFatReserve(figure));
    this.on("lizard:growShedding", (figure) => this.growShedding(figure));
    // Whenever its food bar changes - a new feature or a tick making it
    // need more, say - fat put by turns into food at once, as much as it
    // now needs (see Lizard.burnFat), and the bar is told again. Its belly
    // follows its fat (see Lizard.fitPaunch).
    this.on("lizard:hunger", (lizard) => this.useFat(lizard));
    this.on("lizard:growSeaSwimming", (figure) => this.growSeaSwimming(figure));
    this.on("lizard:loseFeature", (figure, feature) =>
      this.loseFeature(figure, feature),
    );
    // Dead: its remains are a baked picture now (see RemainsMarkers) - the
    // lizard's own drawing goes (see Lizard.dispose).
    this.on("lizard:died", (lizard) => this.dispose(lizard));
    // Originator (see SaveScenario): "l" = every lizard, oldest first.
    this.on("memento:save", ({ put, busy }) => put("l", this.save(busy)));
    this.on("memento:restore", (memento, wait) =>
      wait(this.restore(memento.get("l"))),
    );
    // A new game closes the scene: a flyer's hover is on the ticker, and
    // would go on moving its destroyed body.
    this.onRevert(() =>
      game.figures.forEach(({ lizard }) => lizard?.stopHover(game.app)),
    );
  }

  useFat(lizard) {
    if (lizard.fat > 0 && !lizard.isFull && lizard.burnFat() > 0) {
      this.emit("lizard:hunger", lizard);
      return;
    }
    if (lizard.hasFatReserve) lizard.fitPaunch(this.game.app);
  }

  dispose(lizard) {
    this.portraits.delete(lizard);
    lizard.dispose(this.game.app);
  }

  // Lets go of `figure` and selects its lizard (unless another one is).
  release(figure) {
    this.game.release(figure);
    this.emit("lizard:ready", figure);
  }

  // Hatches a new lizard with `features` on `figure`, one animation after
  // another: the lizard and its panel avatar are drawn (together) while the
  // tiles it sees - its own one included - come out of the fog and fade
  // active, like any other tile coming into view. A bot (`bot`, see
  // BotScenario) is the game's: the player never controls it.
  async spawnLizard(figure, features = [], { bot = false } = {}) {
    const { app } = this.game;
    const { lizard, portrait } = this.hatch(figure, features, bot);
    const portraitStages = portrait
      ? lizard.getDrawStages(portrait.parts)
      : null;
    await animateDrawStages(
      app,
      lizard
        .getDrawStages()
        .map((entries, index) => [
          ...entries,
          ...(portraitStages?.[index] ?? []),
        ]),
      LIZARD_DRAW_TIMING,
    );
    if (!this.game) return;
    this.emit("lizard:drawn", lizard);
    this.release(figure);
  }

  // A new Lizard with `features` put on `figure`, its avatar in the panel
  // ("lizard:born") - already whole: spawnLizard draws it in afterwards.
  hatch(figure, features, bot) {
    const { figureContainer } = this.game;
    const lizard = new Lizard(
      RecordingGraphics,
      Container,
      FillGradient,
      MeshRope,
      Rectangle,
      Sprite,
      Texture,
      figure.radius / 1.2,
      features, // from the "+1" token's attached features
      figure.x,
      figure.y,
      figure.radius, // a long tail curls up inside the tile
      figure.terrain, // its skin takes after the ground it hatches on
      AlphaFilter, // for camouflage's see-through body
    );
    lizard.isBot = bot;
    figure.lizard = lizard;
    this.emit("vision:update");
    // Above every tile, highlighted ones included (zIndex 1), so a crawling
    // lizard never slips underneath the tile it's heading into.
    lizard.figure.zIndex = 10;
    // A child of figureContainer (not the scene's view) so it scrolls with
    // the field instead of staying fixed on screen while the camera pans -
    // figure.x/y are local to figureContainer.
    figureContainer.addChild(lizard.figure);
    // The avatar joins the panel right away and is drawn stroke by stroke
    // alongside the lizard: both stage lists line up stage for stage, so
    // merging them makes one animation run that draws the same part of
    // each at the same moment.
    // A bot has no avatar - no picture of it for one, then (a whole second
    // copy of its drawing, for nothing).
    const portrait = bot ? null : lizard.createPortrait();
    this.portraits.set(lizard, portrait);
    this.emit("lizard:born", lizard, portrait);
    return { lizard, portrait };
  }

  // Each lizard packed: [tile, features, bot, eaten, steps spent, phase
  // turn, phases lived, bites used, turns till its tail grows back, fat,
  // its ticks (see packTickSpots)] -
  // trailing zeros dropped. Mid-crawl or digging: busy() - not now.
  save(busy) {
    const { figures } = this.game;
    return [...this.portraits.keys()].flatMap((lizard) => {
      if (lizard.isMoving || lizard.isDigging) busy();
      const tile = figures.findIndex((figure) => figure.lizard === lizard);
      if (tile < 0) return [];
      return [
        trimTail([
          tile,
          packFeatures(lizard.features),
          lizard.isBot ? 1 : 0,
          lizard.eaten,
          lizard.stepsSpent,
          lizard.phaseTurn,
          lizard.phaseCount,
          BITES_PER_TURN - lizard.bitesLeft,
          lizard.tailLost ? lizard.tailTurnsLeft : 0,
          lizard.fat,
          lizard.ticks.length > 0 ? packTickSpots(lizard.ticks) : 0,
          lizard.canShed ? lizard.shedIn : 0,
        ]),
      ];
    });
  }

  // The saved lizards hatch back at once, whole (no drawing in), as they
  // were - every scenario hears them come as it would a new one. Resolves
  // once the camera is over the hungriest of them (see whenFocused) - the
  // loader covers it all till then.
  restore(saved = []) {
    const { figures } = this.game;
    saved.forEach(
      ([
        tile,
        codes,
        bot = 0,
        eaten = 0,
        stepsSpent = 0,
        phaseTurn = 0,
        phaseCount = 0,
        bitesUsed = 0,
        tailTurnsLeft = 0,
        fat = 0,
        ticks = 0,
        shedIn = SHED_EVERY_PHASES,
      ]) => {
        const figure = figures[tile];
        if (!figure || figure.lizard) return;
        const { lizard } = this.hatch(figure, unpackFeatures(codes), bot === 1);
        Object.assign(lizard, {
          eaten,
          stepsSpent,
          phaseTurn,
          phaseCount,
          bitesLeft: BITES_PER_TURN - bitesUsed,
          fat,
          shedIn,
        });
        if (tailTurnsLeft > 0) {
          lizard.loseTail();
          lizard.tailTurnsLeft = tailTurnsLeft;
        }
        if (ticks) {
          unpackTickSpots(ticks).forEach((spot) => lizard.addTick(spot));
        }
        this.emit("lizard:drawn", lizard);
        this.release(figure);
        this.emit("lizard:hunger", lizard);
        this.emit("lizard:steps", lizard);
      },
    );
    // The camera flies to the hungriest of the player's lizards (the least
    // full) - the oldest of them on a tie - and it's selected.
    const hungriest = [...this.portraits.keys()]
      .filter((lizard) => !lizard.isBot)
      .reduce(
        (best, lizard) =>
          !best || lizard.eaten / lizard.hunger < best.eaten / best.hunger
            ? lizard
            : best,
        null,
      );
    return hungriest ? this.whenFocused(hungriest) : Promise.resolve();
  }

  // Flies the camera to `lizard` ("lizard:focus") and resolves once it's
  // there. Asked after the first frame - the camera only learns the field's
  // grid (and that it wraps round) then; before that it would stop at the
  // edge.
  whenFocused(lizard) {
    const { game, animator } = this;
    const { sceneCamera } = game;
    // Both kept: the scenario may be reverted (and its game gone) meanwhile.
    return new Promise((resolve) => {
      let asked = false;
      const tick = () => {
        // Reverted meanwhile (a new game) - its camera is gone, and this
        // scenario may be applied to a new scene already.
        const open = this.game === game;
        if (open && !asked) {
          asked = true;
          this.emit("lizard:focus", lizard);
          return;
        }
        if (open && sceneCamera.focus) return;
        animator.remove(tick);
        resolve();
      };
      animator.add(tick);
    });
  }

  // The lizard on `figure` gives up `feature` (a reduction token, see
  // ReductionScenario): drawn again without it (see Lizard.loseFeature) -
  // its avatar gets a new picture of it ("lizard:repainted") - and its food
  // bar, steps and what it sees told anew.
  loseFeature(figure, feature) {
    const { lizard } = figure;
    lizard.loseFeature(this.game.app, feature, figure.terrain);
    if (!lizard.isBot) {
      const portrait = lizard.createPortrait();
      this.portraits.set(lizard, portrait);
      this.emit("lizard:repainted", lizard, portrait);
    }
    this.emit("lizard:portrait", lizard);
    this.emit("lizard:hunger", lizard);
    this.emit("lizard:steps", lizard);
    this.emit("vision:update");
    this.release(figure);
  }

  // Draws legs onto the lizard on `figure`.
  async growLegs(figure) {
    await animateDrawStages(
      this.game.app,
      figure.lizard.addLegs(),
      LIZARD_DRAW_TIMING,
    );
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Grows a tail out of the lizard on `figure`.
  async growTail(figure) {
    await figure.lizard.addTail(this.game.app);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Teaches the lizard on `figure` to swim - webs or a paddle tail grow on
  // it (see Lizard.addSwimming); from then on it may go into the sea.
  async growSwimming(figure) {
    await figure.lizard.addSwimming(this.game.app);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` a sniffing tongue (see Lizard.addSniffing).
  async growSniffing(figure) {
    await figure.lizard.addSniffing(this.game.app);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` venom: a coal-black coat with a bright
  // pattern, a short banded tail (see Lizard.addVenom).
  async growVenom(figure) {
    await figure.lizard.addVenom(this.game.app);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` a predator's jaws: its head turning into an
  // alligator's or an anaconda's, muscles swelling out behind its eyes,
  // teeth through its gums, a snap or two (see Lizard.addPredator).
  async growPredator(figure) {
    const { lizard } = figure;
    // Its avatar's crop follows its head as that changes shape.
    await lizard.addPredator(this.game.app, () =>
      this.emit("lizard:portrait", lizard),
    );
    this.emit("lizard:portrait", lizard);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` a scavenger's build: its body filling out,
  // its head broadening, its jaw muscles swelling (see Lizard.addScavenger).
  async growScavenger(figure) {
    const { lizard } = figure;
    // Its avatar's crop follows its head as that changes shape.
    await lizard.addScavenger(this.game.app, () =>
      this.emit("lizard:portrait", lizard),
    );
    this.emit("lizard:portrait", lizard);
    this.emit("lizard:hunger", lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` a fat reserve - nothing to see, it just
  // starts putting fat by (see Lizard.eat).
  growFatReserve(figure) {
    const { lizard } = figure;
    lizard.addFatReserve();
    this.emit("lizard:portrait", lizard);
    this.emit("lizard:hunger", lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` shedding - nothing to see till it first
  // sheds, SHED_EVERY_PHASES phases on (see ShedScenario).
  growShedding(figure) {
    const { lizard } = figure;
    lizard.addShedding();
    this.emit("lizard:portrait", lizard);
    this.emit("lizard:hunger", lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` camouflage: its body blends into the
  // ground it's on (see Lizard.addCamouflage).
  async growCamouflage(figure) {
    await figure.lizard.addCamouflage(this.game.app, figure.terrain);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` a burrower's look, and it tries digging
  // there (see Lizard.addBurrowing).
  async growBurrowing(figure) {
    await figure.lizard.addBurrowing(
      this.game.app,
      getDirtColor(figure.terrain),
    );
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Grows a shell over the back of the lizard on `figure` (see
  // Lizard.addShell).
  async growShell(figure) {
    await figure.lizard.addShell(this.game.app);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` sharp claws, or belly scales without legs
  // (see Lizard.addClimbing) - from then on it climbs mountains.
  async growClimbing(figure) {
    await figure.lizard.addClimbing(this.game.app);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Gives the lizard on `figure` wings (see Lizard.addFly) - from then on it
  // glides wherever it goes, 3 tiles a move.
  async growFly(figure) {
    await figure.lizard.addFly(this.game.app);
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // Makes the lizard on `figure` a sea swimmer - a fin rises along its
  // back (see Lizard.addSeaSwimming); from then on it swims out into the
  // deep sea, 3 tiles a move, but never comes back onto land.
  async growSeaSwimming(figure) {
    const { lizard } = figure;
    await lizard.addSeaSwimming(this.game.app, this.portraits.get(lizard));
    this.emit("lizard:hunger", figure.lizard);
    this.release(figure);
  }

  // The lizard on `figure` sees farther at once - the tiles it newly sees
  // come out of the fog and fade active - while it blinks and opens
  // sharp-sighted eyes (its avatar too). Its tile is held till the blink is
  // over.
  async growSharpSight(figure) {
    const { lizard } = figure;
    const blink = lizard.addSharpSight(
      this.game.app,
      this.portraits.get(lizard),
    );
    this.emit("lizard:hunger", lizard);
    this.emit("vision:update");
    await blink;
    this.release(figure);
  }
}
