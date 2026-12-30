import { Container, Graphics, Text } from "pixi.js";
import { Scenario } from "../core/scenario.js";
import { FEATURES } from "../class/lizard.js";
import { Terrain, getTerrainRules } from "../helpers/terrain.js";
import { TokenSlot } from "../class/tokenSlot.js";
import { clashesWith, moverWith } from "../helpers/features.js";
import { featureCode, featureOfCode } from "../helpers/pack.js";
import {
  drawBurrowing,
  drawVenom,
  drawPredator,
  drawScavenger,
  drawFatReserve,
  drawShedding,
  drawCamouflage,
  drawClimbing,
  drawEye,
  drawFly,
  drawLizardFoot,
  drawSeaSwimming,
  drawShell,
  drawSniffing,
  drawSwimming,
  drawTail,
  drawReduction,
} from "../helpers/icons.js";
import { SERVICE_TOKENS, SPAWN_NEAR_RINGS, TOKEN_COUNT } from "../settings.js";

// Tokens out of the broken rock (see addTokens): they fly to the middle of
// the field, grown to SHOW_SCALE, wait there a moment, then fly on into
// their slots one after another.
const SHOW_SCALE = 1.6;
const TO_CENTER_MS = 750;
const SHOW_MS = 450;
const TO_SLOT_MS = 650;
const TO_SLOT_STAGGER_MS = 120;
// Where they come from, they start as big as a piece of the rock and fade
// in over the pieces fading out.
const START_SCALE = 0.7;
const FADE_IN_AT = 0.3;

const easeInOut = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// What the very first lizard may be born with to stand on its tile (see
// getBirthFeatures): paddles for the shallows, a fin for the deep sea,
// sharp claws for a mountain.
const BIRTH_ENABLERS = Object.values(FEATURES).filter(
  ({ enablesBirth }) => enablesBirth,
);

// What a face's token is - its feature, or its service token (see
// SERVICE_TOKENS) - for saving it and for the tokens out of a rock.
const tokenOf = (face) => face.feature ?? face.service;

// A column of hexagon tokens in spawnPanel, dragged onto the field (see
// DragScenario). Every token is two-sided and a click turns it over: its
// front is a feature picked at random for each token (the foot gives a
// legless lizard its legs, the eye gives a lizard sharp sight, the tail a
// tail, the waves swimming, the fin sea swimming, the wings flying, the
// claws in the rock climbing, the shell a shell, the forked tongue
// sniffing, the snake digging down its tunnel burrowing, the lizard
// fading into a dashed outline camouflage, the open jaws predator, the
// skull in a drop of poison venom, the jaws shut on a bone scavenger, the drop of fat fat reserve), its back is
// the "+1" that hatches a new lizard on the tile it lands on. Each face
// brings its own callbacks: canDropOn(figure) picks the tiles it may go on,
// onDrop(figure) is what happens there - the face showing when the token is
// picked up decides. More features are just more entries in featureFaces. A feature can also be dropped onto another token's "+1"
// instead (see DragScenario.attachToken): it moves onto one of that
// hexagon's sides, and the lizard the "+1" hatches is born with every
// feature on it - each feature once, 6 sides at most
// (TokenSlot.canAttach), and only features (spawnFace.accepts) that a
// lizard may hatch with - not sea swimming, taken up in the water only, nor
// flying, never taken up there.
//
// "token:query" (reply) tells whether the first lizard has been hatched.
//
// More tokens come from the rock (see RockScenario): "token:pickFeatures"
// (count, reply) picks the features it shows, "token:add" ({ features,
// from }) turns its pieces into tokens - see addTokens.
//
// Emits: "token:dragStart" ({ slot, event, slots }), "lizard:spawn"
// (figure, features), "lizard:growLegs" (figure), "lizard:growSharpSight"
// (figure), "lizard:growTail" (figure), "lizard:growSwimming" (figure),
// "lizard:growSeaSwimming" (figure), "lizard:growFly" (figure),
// "lizard:growClimbing" (figure), "lizard:growShell" (figure),
// "lizard:growSniffing" (figure), "lizard:growBurrowing" (figure),
// "lizard:growCamouflage" (figure), "lizard:growPredator" (figure),
// "lizard:growVenom" (figure), "lizard:growScavenger" (figure),
// "token:inspect" ({ feature, slot }), "token:reduce" ({ figure, slot,
// face }).
//
// Besides the features, a service token (see SERVICE_TOKENS) turns up as
// often as any one of them: the reduction token - the DNA strand with a
// minus - dropped onto one of the player's lizards with a feature it may
// give up, it hands the lizard over to ReductionScenario ("token:reduce").
// It's never attached to a "+1" (it isn't a feature).
export class TokenScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { spawnPanel } = game;
    // Whether the first lizard has been dropped yet (see spawnLizard).
    this.firstLizardDropped = false;
    this.featureFaces = [
      {
        feature: FEATURES.legs,
        drawIcon: drawLizardFoot,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.legs),
        onDrop: (figure) => this.emit("lizard:growLegs", figure),
      },
      {
        feature: FEATURES.sharpSight,
        drawIcon: drawEye,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.sharpSight),
        onDrop: (figure) => this.emit("lizard:growSharpSight", figure),
      },
      {
        feature: FEATURES.tail,
        drawIcon: drawTail,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.tail),
        onDrop: (figure) => this.emit("lizard:growTail", figure),
      },
      {
        feature: FEATURES.swimming,
        drawIcon: drawSwimming,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.swimming),
        onDrop: (figure) => this.emit("lizard:growSwimming", figure),
      },
      {
        feature: FEATURES.seaSwimming,
        drawIcon: drawSeaSwimming,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.seaSwimming),
        onDrop: (figure) => this.emit("lizard:growSeaSwimming", figure),
        // Taken up in the water only - never hatched with.
        atBirth: false,
      },
      {
        feature: FEATURES.climbing,
        drawIcon: drawClimbing,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.climbing),
        onDrop: (figure) => this.emit("lizard:growClimbing", figure),
      },
      {
        feature: FEATURES.sniffing,
        drawIcon: drawSniffing,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.sniffing),
        onDrop: (figure) => this.emit("lizard:growSniffing", figure),
      },
      {
        feature: FEATURES.burrowing,
        drawIcon: drawBurrowing,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.burrowing),
        onDrop: (figure) => this.emit("lizard:growBurrowing", figure),
      },
      {
        feature: FEATURES.camouflage,
        drawIcon: drawCamouflage,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.camouflage),
        onDrop: (figure) => this.emit("lizard:growCamouflage", figure),
      },
      {
        feature: FEATURES.venom,
        drawIcon: drawVenom,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.venom),
        onDrop: (figure) => this.emit("lizard:growVenom", figure),
      },
      {
        feature: FEATURES.predator,
        drawIcon: drawPredator,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.predator),
        onDrop: (figure) => this.emit("lizard:growPredator", figure),
      },
      {
        feature: FEATURES.scavenger,
        drawIcon: drawScavenger,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.scavenger),
        onDrop: (figure) => this.emit("lizard:growScavenger", figure),
      },
      {
        feature: FEATURES.fatReserve,
        drawIcon: drawFatReserve,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.fatReserve),
        onDrop: (figure) => this.emit("lizard:growFatReserve", figure),
      },
      {
        feature: FEATURES.shedding,
        drawIcon: drawShedding,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.shedding),
        onDrop: (figure) => this.emit("lizard:growShedding", figure),
      },
      {
        feature: FEATURES.shell,
        drawIcon: drawShell,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.shell),
        onDrop: (figure) => this.emit("lizard:growShell", figure),
      },
      {
        feature: FEATURES.fly,
        drawIcon: drawFly,
        canDropOn: (figure) => this.canGrowOn(figure, FEATURES.fly),
        onDrop: (figure) => this.emit("lizard:growFly", figure),
        // Never taken up in the water - and a "+1" may hatch it there.
        atBirth: false,
      },
    ];
    const reductionFace = {
      service: SERVICE_TOKENS.reduction,
      drawIcon: drawReduction,
      canDropOn: (figure) => this.canReduceOn(figure),
      onDrop: (figure, slot) =>
        this.emit("token:reduce", { figure, slot, face: reductionFace }),
    };
    this.featureFaces.push(reductionFace);
    // A double click on a feature token tells what the feature does (see
    // FeatureInfoScenario) - the token stays as it is.
    this.featureFaces.forEach((face) => {
      face.onDoubleTap = (slot) =>
        this.emit("token:inspect", { feature: tokenOf(face), slot });
    });
    this.spawnFace = {
      label: "+1",
      accepts: (face, slot) =>
        Boolean(face.feature) &&
        face.atBirth !== false &&
        !clashesWith(
          face.feature,
          slot.attachments.map(({ feature }) => feature),
        ),
      canDropOn: (figure, slot) => this.canSpawnOn(figure, slot),
      // The features attached to this "+1" go into the new lizard.
      onDrop: (figure, slot) => this.dropSpawn(figure, slot),
    };
    // Every token in spawnPanel - candidates for a feature dropped on a "+1".
    this.slots = [];
    // Tokens flying in from the rock right now - see addTokens.
    this.flights = new Set();
    // Originator (see SaveScenario): "k" = [first lizard dropped, ...each
    // slot] - see save().
    const saved = game.memento?.get("k");
    if (saved) {
      this.restore(saved);
    } else {
      this.dealFaces().forEach((face) => this.createSlot(face));
    }
    this.on("memento:save", ({ put, busy }) => put("k", this.save(busy)));
    this.onRevert(() => {
      this.flights.forEach((stop) => stop());
      this.flights.clear();
      this.slots.forEach((slot) => spawnPanel.remove(slot.view));
      this.slots = [];
    });

    // { started } - whether the first lizard has been dropped yet. See
    // ScoreScenario.
    this.on("token:query", (reply) =>
      reply({ started: this.firstLizardDropped }),
    );
    this.on("token:pickFeatures", (count, reply) =>
      reply(
        Array.from({ length: count }, () => tokenOf(this.pickFeatureFace())),
      ),
    );
    this.on("token:add", ({ features, from }) =>
      this.addTokens(features, from),
    );
  }

  // A slot packed: just its feature's code while it shows that face with
  // nothing on the "+1" - otherwise [code, 0 its feature / 1 its "+1" /
  // 2 empty, then for each feature attached to its "+1": that feature's
  // code and the slot it came from (-1 none)]. Busy while a token flies,
  // flips or crumbles.
  save(busy) {
    if (this.flights.size > 0) busy();
    const { slots } = this;
    return [
      this.firstLizardDropped ? 1 : 0,
      ...slots.map((slot) => {
        if (slot.isFlipping || slot.isLocked) busy();
        const code = featureCode(tokenOf(slot.faces[0]));
        const shows = slot.isEmpty ? 2 : slot.faceIndex;
        const attached = slot.entriesOf(this.spawnFace);
        if (shows === 0 && attached.length === 0) return code;
        return [
          code,
          shows,
          ...attached.flatMap(({ face, source }) => [
            featureCode(face.feature),
            slots.indexOf(source),
          ]),
        ];
      }),
    ];
  }

  restore([first, ...saved]) {
    this.firstLizardDropped = first === 1;
    const faceOf = (code) =>
      this.featureFaces.find((face) => tokenOf(face) === featureOfCode(code)) ??
      this.pickFeatureFace();
    const records = saved.map((record) =>
      Array.isArray(record) ? record : [record, 0],
    );
    // All the slots first - an attachment may come from a later one.
    records.forEach(([code]) => this.createSlot(faceOf(code)));
    records.forEach(([, shows, ...attached], index) => {
      const slot = this.slots[index];
      const entries = [];
      for (let i = 0; i < attached.length; i += 2) {
        entries.push({
          face: faceOf(attached[i]),
          source: this.slots[attached[i + 1]] ?? null,
        });
      }
      slot.attached[slot.faces.indexOf(this.spawnFace)] = entries;
      if (shows === 2) {
        slot.consume();
        return;
      }
      slot.faceIndex = shows;
      slot.drawFace(slot.token, slot.options.radius, slot.face);
    });
  }

  // The features on the tokens a new game starts with.
  dealFaces() {
    return Array.from({ length: TOKEN_COUNT }, () => this.pickFeatureFace());
  }

  pickFeatureFace() {
    const { featureFaces } = this;
    return featureFaces[Math.floor(Math.random() * featureFaces.length)];
  }

  // A new two-sided token at the end of spawnPanel: `front` on one side,
  // the "+1" on the other.
  createSlot(front) {
    const { spawnPanel, ticker, tokenRadius } = this.game;
    const slot = new TokenSlot(
      Container,
      Graphics,
      Text,
      [front, this.spawnFace],
      {
        radius: tokenRadius,
        ticker,
        // A used-up token's slot gives up its room, so the ones below it
        // slide up; it takes it back when a token returns to it.
        onEmptyChange: (changed) =>
          spawnPanel.setPresent(changed.view, !changed.isEmpty),
        onDragStart: (pressed, event) =>
          this.emit("token:dragStart", {
            slot: pressed,
            event,
            slots: this.slots,
          }),
      },
    );
    // After the last token, ahead of anything else in the panel (the rock
    // stays last, see RockScenario).
    spawnPanel.add(slot.view, { index: this.slots.length });
    this.slots.push(slot);
    return slot;
  }

  // A new token for each of `features`, appearing at the matching global
  // point in `from` (where a piece of the rock ended up): all of them fly to
  // the middle of the field and line up there, grown, then go on into their
  // own new slots at the end of spawnPanel. A slot is empty-looking and
  // locked (nothing can crush or grab it) until its token arrives.
  addTokens(features, from) {
    const { view, app, spawnPanel, lizardPanel, tokenRadius } = this.game;
    const middleX =
      (spawnPanel.occupiedSize + app.screen.width - lizardPanel.occupiedSize) /
      2;
    const middleY = app.screen.height / 2;
    const spacing = tokenRadius * 2 * SHOW_SCALE * 1.15;

    features.forEach((feature, index) => {
      const front =
        this.featureFaces.find((face) => tokenOf(face) === feature) ??
        this.pickFeatureFace();
      const slot = this.createSlot(front);
      slot.hide();
      slot.setLocked(true);

      const token = slot.createToken(tokenRadius);
      token.eventMode = "none";
      token.position.copyFrom(from[index]);
      token.scale.set(START_SCALE);
      token.alpha = 0;
      view.addChild(token);

      const start = { x: from[index].x, y: from[index].y };
      const show = {
        x: middleX + (index - (features.length - 1) / 2) * spacing,
        y: middleY,
      };
      const toSlotAt = TO_CENTER_MS + SHOW_MS + index * TO_SLOT_STAGGER_MS;
      this.animate(TO_SLOT_MS + toSlotAt, (elapsed) => {
        if (elapsed < TO_CENTER_MS) {
          const t = elapsed / TO_CENTER_MS;
          const eased = easeInOut(t);
          token.alpha = Math.min(1, t / FADE_IN_AT);
          token.position.set(
            start.x + (show.x - start.x) * eased,
            start.y + (show.y - start.y) * eased,
          );
          token.scale.set(START_SCALE + (SHOW_SCALE - START_SCALE) * eased);
          return;
        }
        token.alpha = 1;
        if (elapsed < toSlotAt) {
          token.position.set(show.x, show.y);
          token.scale.set(SHOW_SCALE);
          return;
        }
        // Read every frame: the slot moves up as the rock leaves the panel.
        const home = slot.getGlobalCenter();
        const eased = easeInOut(Math.min(1, (elapsed - toSlotAt) / TO_SLOT_MS));
        token.position.set(
          show.x + (home.x - show.x) * eased,
          show.y + (home.y - show.y) * eased,
        );
        token.scale.set(SHOW_SCALE + (1 - SHOW_SCALE) * eased);
      }).then(() => {
        token.destroy({ children: true });
        if (slot.isEmpty) return;
        slot.restore();
        slot.setLocked(false);
      });
    });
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

  // New lizards hatch on tiles nobody is on or about to land on. The first
  // one can go anywhere (it is born with what it needs there, see
  // getBirthFeatures); after that only onto tiles out from under the fog
  // of war - active or inactive, in view right now or not - that the
  // features attached to the "+1" in `slot` let the lizard stand on: water
  // takes swimming, a mountain climbing. A bot's tile takes it too, as long
  // as there's such a tile within SPAWN_NEAR_RINGS of it: the lizard hatches
  // there instead (see findSpawnTile).
  canSpawnOn(figure, slot) {
    if (this.game.isClaimed(figure)) return false;
    if (figure.lizard) {
      if (!figure.lizard.isBot) return false;
      if (this.firstLizardDropped && !figure.isExplored) return false;
      return Boolean(this.findSpawnTile(figure, slot, SPAWN_NEAR_RINGS));
    }
    return this.canHatchOn(figure, slot);
  }

  // Whether a lizard with the features on `slot` may hatch right on the
  // free tile `figure` (see canSpawnOn).
  canHatchOn(figure, slot) {
    if (figure.lizard || this.game.isClaimed(figure)) return false;
    if (!this.firstLizardDropped) return true;
    const features = slot.attachments.map(({ feature }) => feature);
    return (
      figure.isExplored &&
      getTerrainRules(figure.terrain).canEnter(figure, moverWith(features))
    );
  }

  // The tile nearest to `figure` (ring by ring, a random one of the nearest
  // ring) a lizard with the features on `slot` may hatch on - `figure`
  // itself if it may - no farther than `maxRings` away; null if none.
  findSpawnTile(figure, slot, maxRings = Infinity) {
    const { figures } = this.game;
    const seen = new Set([figure]);
    let ring = [figure];
    for (let rings = 0; ring.length > 0 && rings <= maxRings; rings += 1) {
      const fits = ring.filter((tile) => this.canHatchOn(tile, slot));
      if (fits.length > 0) {
        return fits[Math.floor(Math.random() * fits.length)];
      }
      ring = ring.flatMap((tile) =>
        tile.getNeighbors(figures).filter((next) => {
          if (seen.has(next)) return false;
          seen.add(next);
          return true;
        }),
      );
    }
    return null;
  }

  // The "+1" in `slot` has landed on `figure` (held by DragScenario): its
  // lizard hatches there - or, with a bot there, on the nearest tile it may
  // (see findSpawnTile), which takes over the hold.
  dropSpawn(figure, slot) {
    const features = slot.attachments.map(({ feature }) => feature);
    if (!figure.lizard) {
      this.spawnLizard(figure, features);
      return;
    }
    this.game.release(figure);
    const tile = this.findSpawnTile(figure, slot);
    if (!tile) {
      this.emit("field:changed");
      return;
    }
    this.game.claim(tile);
    this.emit("field:changed");
    this.spawnLizard(tile, features);
  }

  // Hatches a lizard with `features` on `figure`. The first one of the game
  // also gets what it needs to stand there, paid for with crushed tokens.
  spawnLizard(figure, features) {
    const born = [...features];
    if (!this.firstLizardDropped) {
      this.firstLizardDropped = true;
      const granted = this.getBirthFeatures(figure, features);
      born.push(...granted);
      this.crushTokens(granted.length);
    }
    this.emit("lizard:spawn", figure, born);
  }

  // The features the first lizard needs on top of `features` to stand on
  // `figure`: none if it could already, otherwise one picked at random of
  // those that would do - swimming or sea swimming on a shallow, sea
  // swimming alone in the deep, climbing on a mountain.
  getBirthFeatures(figure, features) {
    const { canEnter } = getTerrainRules(figure.terrain);
    if (canEnter(figure, moverWith(features))) return [];
    const options = BIRTH_ENABLERS.filter((feature) =>
      canEnter(figure, moverWith([...features, feature])),
    );
    if (options.length === 0) return [];
    return [options[Math.floor(Math.random() * options.length)]];
  }

  // Crushes `count` tokens picked at random in the spawn bar (fewer if
  // there aren't that many) - never one that is busy or carries features,
  // which would be lost with it.
  crushTokens(count) {
    const candidates = this.slots.filter(
      (slot) =>
        !slot.isEmpty &&
        !slot.isLocked &&
        !slot.isFlipping &&
        !slot.hasAttachments,
    );
    for (
      let crushed = 0;
      crushed < count && candidates.length > 0;
      crushed += 1
    ) {
      const [slot] = candidates.splice(
        Math.floor(Math.random() * candidates.length),
        1,
      );
      slot.crush();
    }
  }

  // One of the player's lizards sitting still on its tile (as for a
  // feature, see canGrowOn) - not down its burrow or digging - with a
  // feature it may give up there (see Lizard.canLose): the reduction
  // token's tiles.
  canReduceOn(figure) {
    const { lizard } = figure;
    return (
      Boolean(lizard) &&
      !lizard.isBot &&
      !lizard.isMoving &&
      !lizard.inBurrow &&
      !lizard.isDigging &&
      !this.game.isClaimed(figure) &&
      lizard.features.some((feature) => lizard.canLose(feature, figure))
    );
  }

  // A lizard sitting still on its tile - not mid-crawl, and not already
  // hatching or about to be hit by another token - that can take up
  // `feature` there (see Lizard.canTakeUp - the feature's own rules).
  canGrowOn(figure, feature) {
    const { lizard } = figure;
    return (
      Boolean(lizard) &&
      !lizard.isBot &&
      !lizard.isMoving &&
      !this.game.isClaimed(figure) &&
      lizard.canTakeUp(feature, figure.terrain)
    );
  }
}
