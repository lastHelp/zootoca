import { tr } from "../core/i18n.js";
import { BodySpine } from "./bodySpine.js";
import { ScaleBackground } from "./scaleBackground.js";
import { FeatureInfoCard } from "./featureInfoCard.js";
import { createLabel, fillIconRow } from "../helpers/labels.js";
import { createRandom } from "../helpers/random.js";
import {
  createCarving,
  drawStoneHexagon,
  getStoneTone,
} from "../helpers/stone.js";

// Default look of a LizardPropertyScreen - anything passed to the
// constructor's `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  // A dark layer over the lizard-skin background (the score screen's, see
  // ScaleBackground): clear, darker while a token is focused.
  backdropColor: 0x000000,
  backdropAlpha: 0,
  focusBackdropAlpha: 0.6,
  // Feature tokens round the lizard, and the passive features' table.
  tokenRadius: 30,
  tokenGap: 12,
  // Extra room between neighbors on the ring: they follow different
  // spots on the moving body (see follow), so they shift a little apart
  // or together.
  tokenMotionRoom: 10,
  // Gap between the lizard's picture and the ring of tokens round it.
  ringGap: 36,
  // How much bigger a clicked (focused) token gets in the middle.
  focusScale: 2.6,
  // What isn't focused fades down to this.
  dimAlpha: 0.12,
  // Same stone as TokenSlot's tokens.
  stoneColor: 0x8f8a83,
  strokeColor: 0x2f2c29,
  highlightColor: 0xffeb3b,
  // Every token's border - its line to the body starts from it.
  tokenBorderColor: 0xffffff,
  tokenBorderWidth: 3,
  lineColor: 0xffffff,
  lineWidth: 2,
  // Lines stop this far (px) short of the spot on the body.
  lineGap: 10,
  textColor: 0xffffff,
  // The food line in a focused feature's description - the food leaves'
  // green (see drawLeaf).
  foodColor: 0x7bd13f,
  // Rings spreading round a lizard floating in the sea (see calm.ripples
  // in open): each lives rippleLifeMs, out to the tile's edge.
  rippleColor: 0xeaf7ff,
  rippleLifeMs: 2400,
  // How fast the lizard moves on its tile (see open's `motion`), of the
  // speed it moves at on the field - slow, to be watched; it speeds up to
  // that gently over moveRampMs after the screen opens.
  moveSpeed: 0.2,
  moveRampMs: 1200,
  // The tile's corners, rounded off this much (a share of its radius).
  tileCornerRadius: 0.2,
  // Room left at the top for the title, and round the edges.
  headerHeight: 90,
  margin: 20,
  // Largest a lizard's local unit is blown up to.
  maxLizardScale: 6,
  tweenMs: 320,
  // A second click this soon after the one that focused a token is the end
  // of a double click - it doesn't put the token back again.
  doubleTapMs: 350,
  // The red slot a feature is dragged into to remove it (see open's
  // `removal`): its color, how much bigger than a token it is, how far a
  // token must be dragged before it's picked up (a shorter press is a
  // click), and how long the word that it's gone stays up before the
  // screen closes.
  removeColor: 0xe53935,
  removeSlotScale: 1.25,
  dragThreshold: 6,
  messageMs: 1400,
  // Ticker driving the focus animation (app.ticker) - without one it jumps.
  ticker: null,
  onClose: () => {},
};

// Corners of a pointy-top hexagon of `radius` (the tokens' shape).
const hexPoints = (radius) =>
  Array.from({ length: 6 }, (_, corner) => {
    const angle = Math.PI / 6 + (corner * Math.PI) / 3;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  }).flat();

// A steady seed for a feature's stone - the same feature always gets the
// same stone here.
const seedOf = (text) =>
  [...text].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);

const easeInOutCubic = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// A full-screen screen over the scene showing one lizard and its features
// (see PropertyScenario, which fills it): the score screen's lizard-skin
// background (see ScaleBackground),
// the lizard on its tile in the middle - half under see-through water if
// it's in the sea - slowly slithering the whole time, and doing what a calm
// lizard does on the field (bobbing, swaying, flicking its tongue) (its
// picture bent along a BodySpine), and round it a white-bordered stone
// token per feature, a white line from each token to the part of the body
// showing it; the tokens and lines follow the body as it moves. Features with
// nothing to see on the body go into a "Passive features" table at the
// bottom instead (hidden when there are none). Clicking a token brings it
// into focus: it glides to the middle, bigger, everything else fades and
// what the feature does is told on the left; a click anywhere then puts it
// all back. The close button (top right) closes the screen.
//
// Knows nothing about lizards themselves - it gets a picture, spots on it
// and texts (see open). Its `view` goes on top of the scene and swallows
// every pointer event while it's open.
export class LizardPropertyScreen {
  constructor(Container, Graphics, Text, Sprite, MeshRope, options = {}) {
    this.Container = Container;
    this.Graphics = Graphics;
    this.Text = Text;
    this.Sprite = Sprite;
    this.MeshRope = MeshRope;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.width = 0;
    this.height = 0;
    // What open() was given, or null while closed.
    this.data = null;
    this.tokens = [];
    this.focused = null;
    this.focusedAt = 0;
    this.tween = null;
    // The token the running tween moves - it doesn't follow the body
    // meanwhile (see follow).
    this.tweenToken = null;
    // The lizard's picture bent along it (see wiggle) - only its joints
    // and posing are used, the rope is our own.
    this.spine = new BodySpine(MeshRope, null, Container);
    this.rope = null;
    // The water over its body, on a rope of its own on the same joints.
    this.waterRope = null;
    this.wiggleTick = null;
    // Its calm moves (see open) - how far along each one is.
    this.calmElapsed = 0;
    this.sniffClock = 0;
    this.sniffElapsed = -1;
    this.rippleClock = 0;
    this.rippleAges = [];
    // Lizard's local units to the screen - see layoutLizard.
    this.scale = 1;
    // How far everything but a focused token is faded (see setDimmed).
    this.dim = 0;

    this.view = new Container();
    this.view.visible = false;
    this.view.eventMode = "static";
    // Over the whole screen, wherever it is - nothing gets through to the
    // scene underneath.
    this.view.hitArea = { contains: () => true };
    this.view.on("pointertap", () => this.tapAway());

    // The score screen's lizard-skin background, covering the field.
    this.background = new ScaleBackground(Graphics);
    this.backdrop = new Graphics();
    this.title = this.createText(tr("properties.title"), 26, true);
    // The lizard's numbers under the title, each an icon and its value
    // (see open's `stats`), centered as a row.
    this.subtitle = new Container();
    // The tile, the lizard (its rope goes in between, see open), the water
    // over them - all in the lizard's local units, scaled up - and the
    // lines on top.
    this.content = new Container();
    this.stage = new Container();
    // The tile itself, drawn live (see open) - not a picture of it, so its
    // edges stay smooth however far it's blown up.
    this.tileView = null;
    // Its rounded-off shape, clipping it (see open).
    this.tileMask = null;
    this.ripples = new Graphics();
    // The lizard itself: its tongue under its rope, the water over it -
    // bobbing and swaying as one (see calm).
    this.lizardLayer = new Container();
    this.tongue = new Graphics();
    this.lizardLayer.addChild(this.tongue);
    this.stage.addChild(this.ripples, this.lizardLayer);
    this.lines = new Graphics();
    this.content.addChild(this.stage, this.lines);
    this.passiveTable = new Container();
    this.passiveBackground = new Graphics();
    this.passiveLabel = this.createText(tr("properties.passive"), 15, true);
    this.passiveTable.addChild(this.passiveBackground, this.passiveLabel);
    // Every token, active and passive - over the rest so a focused one
    // stays bright.
    this.tokenLayer = new Container();
    // What a focused token's feature does (see focus).
    this.descriptionCard = new FeatureInfoCard(Container, Graphics, Text, {
      textColor: this.options.textColor,
      plainColor: this.options.lineColor,
      foodColor: this.options.foodColor,
    });
    this.description = this.descriptionCard.view;
    this.description.visible = false;
    this.description.alpha = 0;
    this.closeButton = this.createCloseButton();
    // The red slot features are dragged into to be removed, hidden unless
    // there's a removal (see open), and the token being dragged meanwhile
    // (see startDrag): { token, pointerId, from, dragging }.
    this.removeSlot = this.createRemoveSlot();
    this.removeSlot.view.visible = false;
    this.press = null;
    // What's said once a feature is gone, over everything (see
    // showMessage).
    this.message = new Container();
    this.messageBackground = new Graphics();
    this.messageText = this.createText("", 24, true);
    this.message.addChild(this.messageBackground, this.messageText);
    this.message.visible = false;
    this.messageTick = null;
    this.view.on("globalpointermove", (event) => this.dragTo(event.global));
    this.view.on("pointerup", (event) => this.endDrag(event.global));
    this.view.on("pointerupoutside", (event) => this.endDrag(event.global));
    this.view.addChild(
      this.background.view,
      this.backdrop,
      this.title,
      this.subtitle,
      this.content,
      this.passiveTable,
      this.description,
      this.removeSlot.view,
      this.tokenLayer,
      this.closeButton,
      this.message,
    );
  }

  get isOpen() {
    return this.data !== null;
  }

  // Shows the screen for one lizard:
  //   lizard - its picture, as Lizard.snapshotBody gives it ({ texture,
  //     headY, tailY, halfWidth });
  //   tile - its tile: { getContext() } giving the tile's drawing as it
  //     is now (Figure.figure.context) - drawn live, in the lizard's local
  //     units (the lizard sits on its middle), and picked up anew whenever
  //     the tile is redrawn (see syncTile);
  //   features - [{ id, title, description, drawIcon, anchor, fixed }],
  //     anchor the spot it shows on (the lizard's local units) or null for
  //     a passive one; fixed - it's never dragged (see removal);
  //   waterCover - a texture laid over the lizard's picture, bent along
  //     with it (the water over a swimmer's body), or null;
  //   motion - the lizard moving its own way on the spot, or null (it
  //     then lies still): { update(spine, deltaMS), view (drawn apart from
  //     its body, in the lizard's local units, under it - a walker's legs),
  //     destroy() } - see createInPlaceMotion in movementStyles.js;
  //   calm - what it does on its own while it's shown, the way a calm
  //     lizard does on the field (each one optional):
  //       bob { amount, periodMs } - swelling and shrinking a little;
  //       sway { amount, periodMs } - turning a little (radians) to and fro;
  //       ripplesEveryMs - a ring spreading on the water that often;
  //       sniff { everyMs, durationMs, tip, draw(graphics, elapsed) } - a
  //         tongue flick that often, drawn by draw() `elapsed` ms into it
  //         in the lizard's local units, out of its snout's tip (`tip`);
  //   isOnBody(x, y) - whether a spot (local units) is on the lizard's
  //     body; the lines stop where they reach it (see findLineEnd);
  //   stats - [{ drawIcon(graphics, radius), text }]: a row under the
  //     title, each value after its icon (food, steps);
  //   foodIcon(graphics, radius) - the icon of food, before what a focused
  //     feature adds to the food the lizard needs (see FeatureInfoCard);
  //   removal - a feature may be taken off (a reduction token, see
  //     ReductionScenario), or null: a red slot shows on the right, and any
  //     token can be dragged - into the slot it's gone. { canRemove(id) -
  //     true, or why not (a short text, said when it's dropped there);
  //     onRemove(id) - it's in the slot: the screen says it's gone
  //     (showMessage) and closes; onClose(removed) - the screen's closed,
  //     `removed` whether one went (it may be closed before, with none) }.
  // A screen already open is closed first. The textures are the screen's
  // from now on - it destroys them on close (not the tile's drawing, which
  // is only borrowed).
  open({
    lizard,
    tile,
    waterCover = null,
    isOnBody = () => false,
    features,
    calm = {},
    motion = null,
    stats = [],
    foodIcon = null,
    removal = null,
  }) {
    if (this.isOpen) this.close();
    this.data = {
      lizard,
      tile,
      waterCover,
      isOnBody,
      features,
      calm,
      motion,
      foodIcon,
      removal,
      // A feature has gone into the red slot (see dropInSlot).
      removed: false,
    };
    this.title.text = tr(
      removal ? "properties.removeTitle" : "properties.title",
    );
    this.removeSlot.view.visible = Boolean(removal);
    this.tileView = new this.Graphics(tile.getContext());
    this.stage.addChildAt(this.tileView, 0);
    const local = this.tileView.getLocalBounds();
    this.data.tile = {
      ...tile,
      bounds: {
        x: local.minX,
        y: local.minY,
        width: local.maxX - local.minX,
        height: local.maxY - local.minY,
      },
    };
    this.roundTileCorners(this.data.tile.bounds);
    this.spine.fit(lizard.headY, lizard.tailY);
    this.spine.bend(() => -Math.PI / 2);
    this.rope = new this.MeshRope({
      texture: lizard.texture,
      points: this.spine.joints,
    });
    // What it draws apart from its body as it moves (a walker's legs),
    // under the body - see open's `motion`.
    if (motion?.view) {
      this.lizardLayer.addChild(motion.view);
      // Under water, like its legs on the field.
      if (waterCover) motion.view.alpha = 0.5;
    }
    this.lizardLayer.addChild(this.rope);
    if (waterCover) {
      this.waterRope = new this.MeshRope({
        texture: waterCover,
        points: this.spine.joints,
      });
      this.lizardLayer.addChild(this.waterRope);
    }
    this.resetCalm();
    this.fillStats(stats);
    this.tokens = features.map((feature) => this.createToken(feature));
    this.view.visible = true;
    this.layout(this.width, this.height);
    this.startWiggle();
  }

  close() {
    if (!this.isOpen) return;
    this.stopTween();
    this.stopWiggle();
    this.stopMessage();
    this.press = null;
    this.focused = null;
    this.tokens.forEach(({ view }) => view.destroy({ children: true }));
    this.tokens = [];
    this.data.motion?.destroy?.();
    this.rope.destroy();
    this.rope = null;
    this.waterRope?.destroy();
    this.waterRope = null;
    this.tongue.clear();
    this.ripples.clear();
    const { lizard, waterCover } = this.data;
    // Its drawing is the tile's own - only this view of it goes.
    this.tileView.mask = null;
    this.tileView.destroy();
    this.tileView = null;
    this.tileMask.destroy();
    this.tileMask = null;
    lizard.texture.destroy(true);
    waterCover?.destroy(true);
    const { removal, removed } = this.data;
    this.data = null;
    this.view.visible = false;
    this.removeSlot.view.visible = false;
    this.options.onClose();
    removal?.onClose(removed);
  }

  destroy() {
    this.close();
    this.view.destroy({ children: true });
  }

  // Fits everything to a screen of `width` x `height` - on open and on
  // every resize. A focused token just goes back where it was.
  layout(width, height) {
    this.width = width;
    this.height = height;
    this.background.layout(width, height);
    this.backdrop
      .clear()
      .rect(0, 0, width, height)
      .fill({ color: this.options.backdropColor });
    this.title.position.set(width / 2, 34);
    // Under the title, clear of it.
    this.subtitle.position.set(width / 2, 64);
    this.closeButton.position.set(width - 34, 34);
    this.layoutRemoveSlot(width, height);
    this.layoutMessage(width, height);
    this.setDimmed(0);
    if (!this.isOpen) return;
    this.stopTween();
    // A token being dragged goes back home with the rest.
    this.press = null;
    this.focused = null;
    this.description.alpha = 0;
    this.description.visible = false;

    const { tokenRadius, headerHeight, margin } = this.options;
    const active = this.tokens.filter(({ feature }) => feature.anchor);
    const passive = this.tokens.filter(({ feature }) => !feature.anchor);
    const tableHeight = passive.length > 0 ? tokenRadius * 2 + 56 : 0;
    const top = headerHeight;
    const bottom = height - margin - (tableHeight ? tableHeight + margin : 0);
    this.layoutLizard(active, width, top, bottom);
    this.layoutPassive(passive, width, height - margin - tableHeight);
    this.tokens.forEach((token) => {
      token.view.position.set(token.home.x, token.home.y);
      token.view.scale.set(1);
      token.view.alpha = 1;
    });
    this.follow();
  }

  // The lizard on its tile in the middle of top..bottom, as big as fits
  // with a ring of tokens round it, the `active` tokens on that ring -
  // each as near the way to its spot on the body as the others leave room
  // for.
  layoutLizard(active, width, top, bottom) {
    const { lizard, tile } = this.data;
    const { tokenRadius, ringGap, maxLizardScale } = this.options;
    // What's on the stage, in local units: the tile and the lizard at rest.
    const minX = Math.min(tile.bounds.x, -lizard.halfWidth);
    const maxX = Math.max(tile.bounds.x + tile.bounds.width, lizard.halfWidth);
    const minY = Math.min(tile.bounds.y, lizard.headY);
    const maxY = Math.max(tile.bounds.y + tile.bounds.height, lizard.tailY);
    const ring = tokenRadius * 2 + ringGap;
    const scale = Math.max(
      0.1,
      Math.min(
        (bottom - top - ring * 2) / (maxY - minY),
        (width * 0.6 - ring * 2) / (maxX - minX),
        maxLizardScale,
      ),
    );
    this.scale = scale;
    const centerX = width / 2;
    const centerY = (top + bottom) / 2;
    this.stage.scale.set(scale);
    this.stage.position.set(
      centerX - ((minX + maxX) / 2) * scale,
      centerY - ((minY + maxY) / 2) * scale,
    );

    // Too many tokens for the ring to hold apart: a bigger ring, until
    // they fit.
    for (let grow = 1; ; grow *= 1.12) {
      const radiusX =
        (((maxX - minX) * scale) / 2 + ringGap / 2 + tokenRadius) * grow;
      const radiusY =
        (((maxY - minY) * scale) / 2 + ringGap / 2 + tokenRadius) * grow;
      const onRing = (angle) => ({
        x: centerX + Math.cos(angle) * radiusX,
        y: centerY + Math.sin(angle) * radiusY,
      });
      active.forEach((token) => {
        const target = this.toScreen(token.feature.anchor);
        token.angle = this.findClearAngle(
          token,
          onRing,
          Math.atan2(
            target.y - centerY,
            (target.x - centerX) * (radiusY / radiusX),
          ),
        );
      });
      const fits = this.spreadOnRing(active, onRing);
      active.forEach((token) => {
        token.home = onRing(token.angle);
      });
      if (fits || grow > 2) break;
    }
    active.forEach((token) => {
      token.lineEnd = this.findLineEnd(token);
    });
  }

  // Where on the ring `token` should go: the angle whose line reaches the
  // body nearest its own spot (see findLineEnd) - not stopped short by
  // another part in the way (a head between a token and the foot it's
  // about) - and, of those as good, the nearest to `natural` (straight
  // out from the middle toward the spot).
  findClearAngle(token, onRing, natural) {
    const { anchor } = token.feature;
    const samples = 72;
    // Px of the line's end off the spot worth one radian round the ring.
    const turnCost = 30;
    let best = natural;
    let bestScore = Infinity;
    for (let i = 0; i < samples; i += 1) {
      const angle = natural + ((i / samples) * 2 - 1) * Math.PI;
      const end = this.findLineEnd(token, onRing(angle));
      const miss = Math.hypot(end.x - anchor.x, end.y - anchor.y) * this.scale;
      const score = miss + Math.abs(angle - natural) * turnCost;
      if (score < bestScore) {
        bestScore = score;
        best = angle;
      }
    }
    return best;
  }

  // Where `token`'s line meets the body on its way to the token's spot, in
  // the lizard's local units: the first spot on it (data.isOnBody) going
  // from the token at rest (or at `start`, on the screen) toward the spot
  // - the spot itself if it's reached first. Kept on the body (see
  // follow), so as the lizard moves the line ends at its edge and never
  // runs over it.
  findLineEnd(token, start = token.home) {
    const { anchor } = token.feature;
    const { isOnBody } = this.data;
    const from = {
      x: (start.x - this.stage.x) / this.scale,
      y: (start.y - this.stage.y) / this.scale,
    };
    const dx = anchor.x - from.x;
    const dy = anchor.y - from.y;
    const length = Math.hypot(dx, dy);
    // About two screen pixels a step.
    const steps = Math.max(1, Math.ceil((length * this.scale) / 2));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const point = { x: from.x + dx * t, y: from.y + dy * t };
      if (isOnBody(point.x, point.y)) return point;
    }
    return { ...anchor };
  }

  // A point in the lizard's local units, on the screen - bobbed and
  // swayed with it (see calm).
  toScreen({ x, y }) {
    const { scale: bob, rotation } = this.lizardLayer;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const localX = (x * cos - y * sin) * bob.x;
    const localY = (x * sin + y * cos) * bob.y;
    return {
      x: this.stage.x + localX * this.scale,
      y: this.stage.y + localY * this.scale,
    };
  }

  // Pushes the tokens round the ring apart until no two overlap: each
  // pair of neighbors (round the ring, the last one's neighbor the first)
  // that's too close is nudged apart, the short way round - again and
  // again until none is. Returns whether they all ended up apart.
  spreadOnRing(tokens, onRing) {
    if (tokens.length < 2) return true;
    const { tokenRadius, tokenGap, tokenMotionRoom } = this.options;
    const minDistance = tokenRadius * 2 + tokenGap + tokenMotionRoom;
    const distance = (a, b) => {
      const pointA = onRing(a.angle);
      const pointB = onRing(b.angle);
      return Math.hypot(pointB.x - pointA.x, pointB.y - pointA.y);
    };
    // Wrapped into (-PI, PI] - which way round is shorter.
    const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
    for (let round = 0; round < 600; round += 1) {
      tokens.forEach((token) => {
        token.angle = wrap(token.angle);
      });
      tokens.sort((a, b) => a.angle - b.angle);
      // Two tokens are one pair, not two - pushed both ways they'd
      // cancel out.
      const pairCount = tokens.length === 2 ? 1 : tokens.length;
      let moved = false;
      for (let index = 0; index < pairCount; index += 1) {
        const token = tokens[index];
        const next = tokens[(index + 1) % tokens.length];
        const gap = distance(token, next);
        if (gap >= minDistance) continue;
        moved = true;
        const way = wrap(next.angle - token.angle) < 0 ? -1 : 1;
        const push = 0.004 + ((minDistance - gap) / minDistance) * 0.04;
        token.angle -= way * push;
        next.angle += way * push;
      }
      if (!moved) break;
    }
    // Every pair, not just neighbors - on a tight bend two more apart
    // round the ring may still touch.
    return tokens.every((token, index) =>
      tokens
        .slice(index + 1)
        .every((other) => distance(token, other) >= minDistance - 0.5),
    );
  }

  // Starts the lizard slithering on its tile, for as long as the screen
  // is open - see wiggle.
  startWiggle() {
    this.stopWiggle();
    this.wiggle(0);
    const { ticker } = this.options;
    if (!ticker) return;
    this.wiggleTick = (tick) => this.wiggle(tick.deltaMS);
    ticker.add(this.wiggleTick);
  }

  stopWiggle() {
    if (!this.wiggleTick) return;
    this.options.ticker?.remove(this.wiggleTick);
    this.wiggleTick = null;
  }

  // One frame of the lizard moving its own way on the spot (data.motion),
  // `deltaMS` on from the last, moveSpeed as fast as on the field - the
  // spine (and the rope on it) posed by it - and the tokens and lines
  // following the body.
  wiggle(deltaMS) {
    const { motion } = this.data;
    const { moveSpeed, moveRampMs } = this.options;
    this.motionTime += deltaMS;
    const t = Math.min(this.motionTime / moveRampMs, 1);
    const ramp = t * t * (3 - 2 * t);
    if (motion) motion.update(this.spine, deltaMS * moveSpeed * ramp);
    else this.spine.bend(() => -Math.PI / 2);
    this.playCalm(deltaMS);
    this.syncTile();
    this.follow();
  }

  // Clips the tile (its `bounds`) to a pointy-top hexagon of its own
  // size with rounded-off corners (tileCornerRadius) - the field's tiles
  // meet in sharp corners, a tile on its own here looks better soft.
  roundTileCorners(bounds) {
    const radius = bounds.height / 2;
    this.tileMask = new this.Graphics()
      .roundPoly(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height / 2,
        radius,
        6,
        radius * this.options.tileCornerRadius,
      )
      .fill({ color: 0xffffff });
    this.stage.addChildAt(this.tileMask, 1);
    this.tileView.mask = this.tileMask;
  }

  // The tile's drawing changes when it's redrawn (a new look, or all of
  // them painted anew for another screen resolution - when the old ones
  // are destroyed): the view switches over to the new one.
  syncTile() {
    const context = this.data.tile.getContext();
    if (this.tileView.context !== context) this.tileView.context = context;
  }

  resetCalm() {
    // Since the screen opened - for moveRampMs (see wiggle).
    this.motionTime = 0;
    this.calmElapsed = 0;
    // The first flick comes soon, so it's seen.
    this.sniffClock = (this.data.calm.sniff?.everyMs ?? 0) * 0.3;
    this.sniffElapsed = -1;
    this.rippleClock = 0;
    this.rippleAges = [0];
    this.lizardLayer.scale.set(1);
    this.lizardLayer.rotation = 0;
    this.tongue.clear();
  }

  // One frame of the lizard's calm moves (see open's `calm`).
  playCalm(deltaMS) {
    const { bob, sway, ripplesEveryMs, sniff } = this.data.calm;
    this.calmElapsed += deltaMS;
    const wave = (periodMs) =>
      Math.sin((this.calmElapsed / periodMs) * Math.PI * 2);
    // Bobbing (calm), times how big its own motion makes it (a flyer's
    // rise and fall).
    const lift = this.data.motion?.scale ?? 1;
    this.lizardLayer.scale.set(
      (bob ? 1 + bob.amount * wave(bob.periodMs) : 1) * lift,
    );
    this.lizardLayer.rotation = sway ? sway.amount * wave(sway.periodMs) : 0;
    if (ripplesEveryMs) this.playRipples(deltaMS, ripplesEveryMs);
    if (sniff) this.playSniff(deltaMS, sniff);
  }

  // A ring every `everyMs`, each spreading from round the body out to the
  // tile's edge and fading as it goes.
  playRipples(deltaMS, everyMs) {
    const { rippleColor, rippleLifeMs } = this.options;
    this.rippleClock += deltaMS;
    if (this.rippleClock >= everyMs) {
      this.rippleClock -= everyMs;
      this.rippleAges.push(0);
    }
    this.rippleAges = this.rippleAges
      .map((age) => age + deltaMS)
      .filter((age) => age < rippleLifeMs);
    const { bounds } = this.data.tile;
    const radius = Math.min(bounds.width, bounds.height) / 2;
    const centerX = bounds.x + bounds.width / 2;
    const centerY = bounds.y + bounds.height / 2;
    this.ripples.clear();
    this.rippleAges.forEach((age) => {
      const t = age / rippleLifeMs;
      this.ripples
        .circle(centerX, centerY, radius * (0.35 + 0.6 * Math.sqrt(t)))
        .stroke({
          width: 2 / this.scale,
          color: rippleColor,
          alpha: 0.55 * (1 - t),
        });
    });
  }

  // A tongue flick every sniff.everyMs: drawn by sniff.draw, turned and
  // moved the way the snout is on the bent spine.
  playSniff(deltaMS, sniff) {
    if (this.sniffElapsed < 0) {
      this.sniffClock -= deltaMS;
      if (this.sniffClock > 0) return;
      this.sniffClock = sniff.everyMs;
      this.sniffElapsed = 0;
    }
    this.sniffElapsed += deltaMS;
    this.tongue.clear();
    if (this.sniffElapsed >= sniff.durationMs) {
      this.sniffElapsed = -1;
      return;
    }
    sniff.draw(this.tongue, this.sniffElapsed);
    const { tip } = sniff;
    const { head } = this.spine.frameAt(tip.y);
    const posed = this.spine.toPosed(tip);
    this.tongue.pivot.set(tip.x, tip.y);
    this.tongue.position.set(posed.x, posed.y);
    this.tongue.rotation = Math.atan2(head.y, head.x) + Math.PI / 2;
  }

  // Each token on the ring moved as far as its spot on the body has moved
  // off its resting place (unless it's focused or gliding), and its line
  // redrawn from its border to where it meets the body (see findLineEnd).
  follow() {
    const { scale } = this;
    this.lines.clear();
    this.tokens.forEach((token) => {
      const { anchor } = token.feature;
      if (!anchor) return;
      const posed = this.spine.toPosed(anchor);
      token.offset = {
        x: (posed.x - anchor.x) * scale,
        y: (posed.y - anchor.y) * scale,
      };
      // One being dragged follows the pointer, one in the red slot stays
      // there (see dragTo, dropInSlot).
      if (token === this.press?.token || token.removed) return;
      if (token !== this.focused && token !== this.tweenToken) {
        token.view.position.set(
          token.home.x + token.offset.x,
          token.home.y + token.offset.y,
        );
      }
      if (token !== this.focused) {
        const end = this.spine.toPosed(token.lineEnd ?? anchor);
        this.drawLine(
          token.view,
          this.toScreen(end),
          token.feature.fightColor ?? this.options.lineColor,
        );
      }
    });
  }

  // A line from the border of the token `view` (scaled or not) to `to`, in
  // `lineColor` - its feature's fight color.
  drawLine(view, to, lineColor = this.options.lineColor) {
    const { tokenRadius, tokenBorderWidth, lineWidth } = this.options;
    const from = view.position;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    // Out to the hexagon's border along the line: its apothem over how far
    // the line is off the nearest side's normal (sides face 0, 60, ...).
    const degrees = ((((Math.atan2(dy, dx) * 180) / Math.PI) % 60) + 60) % 60;
    const offNormal = (Math.min(degrees, 60 - degrees) * Math.PI) / 180;
    const border =
      (((tokenRadius + tokenBorderWidth / 2) * Math.cos(Math.PI / 6)) /
        Math.cos(offNormal)) *
      view.scale.x;
    const end = length - this.options.lineGap;
    if (end <= border) return;
    const start = {
      x: from.x + (dx / length) * border,
      y: from.y + (dy / length) * border,
    };
    to = { x: from.x + (dx / length) * end, y: from.y + (dy / length) * end };
    // A faint dark line under the white one, so it reads on pale ground.
    this.lines
      .moveTo(start.x, start.y)
      .lineTo(to.x, to.y)
      .stroke({
        width: lineWidth + 2,
        color: 0x000000,
        alpha: 0.3,
        cap: "round",
      })
      .moveTo(start.x, start.y)
      .lineTo(to.x, to.y)
      .stroke({ width: lineWidth, color: lineColor, cap: "round" });
  }

  // The `passive` tokens in a row in a table at the bottom, its top at
  // `top` - or no table at all.
  layoutPassive(passive, width, top) {
    this.passiveTable.visible = passive.length > 0;
    if (passive.length === 0) return;
    const { tokenRadius, tokenGap } = this.options;
    const step = tokenRadius * 2 + tokenGap;
    const rowWidth = passive.length * step - tokenGap;
    const tableWidth = Math.max(rowWidth, this.passiveLabel.width) + 32;
    const tableHeight = tokenRadius * 2 + 56;
    const left = (width - tableWidth) / 2;
    this.passiveBackground
      .clear()
      .roundRect(left, top, tableWidth, tableHeight, 12)
      .fill({ color: 0xffffff, alpha: 0.08 })
      .stroke({ width: 1.5, color: 0xffffff, alpha: 0.35 });
    this.passiveLabel.position.set(width / 2, top + 18);
    passive.forEach((token, index) => {
      token.home = {
        x: (width - rowWidth) / 2 + tokenRadius + index * step,
        y: top + 36 + tokenRadius,
      };
    });
  }

  // Brings `token` into focus: to the middle, bigger, with what it does
  // told on the left; the rest fades.
  focus(token) {
    this.focused = token;
    this.focusedAt = performance.now();
    this.tokenLayer.addChild(token.view);
    const { tokenRadius, focusScale } = this.options;
    const focusRadius = tokenRadius * focusScale;
    const textWidth = Math.min(360, this.width / 2 - focusRadius - 60);
    const panelWidth = Math.max(textWidth, 200);
    const x = Math.max(this.width / 2, 24 + panelWidth + 40 + focusRadius);
    this.descriptionCard.fill(token.feature, panelWidth, this.data.foodIcon);
    this.description.position.set(
      x - focusRadius - 40 - panelWidth,
      this.height / 2 - this.description.height / 2,
    );
    this.description.visible = true;
    this.animate(token, { x, y: this.height / 2, scale: focusScale }, 1);
  }

  // A click that puts the focused token back - unless it's only the second
  // half of the double click that brought it up.
  tapAway() {
    if (!this.focused) return;
    if (performance.now() - this.focusedAt <= this.options.doubleTapMs) return;
    this.unfocus();
  }

  // Puts the focused token back where it was, and the rest back in view.
  unfocus() {
    const token = this.focused;
    if (!token) return;
    this.focused = null;
    // Back to where the body has it by then.
    const home = () => ({
      x: token.home.x + (token.offset?.x ?? 0),
      y: token.home.y + (token.offset?.y ?? 0),
      scale: 1,
    });
    this.animate(token, home, 0, () => {
      this.description.visible = false;
    });
  }

  // Glides `token` to `to` ({ x, y, scale }, or a function giving it each
  // frame - for a spot that moves) while the rest dims toward
  // `dim` (0 none, 1 all the way) and the description follows suit.
  animate(token, to, dim, onDone = () => {}) {
    this.stopTween();
    const view = token.view;
    const from = { x: view.x, y: view.y, scale: view.scale.x };
    const fromDim = this.dim;
    this.tweenToken = token;
    const frame = (t) => {
      const k = easeInOutCubic(t);
      const target = typeof to === "function" ? to() : to;
      view.position.set(
        from.x + (target.x - from.x) * k,
        from.y + (target.y - from.y) * k,
      );
      view.scale.set(from.scale + (target.scale - from.scale) * k);
      this.setDimmed(fromDim + (dim - fromDim) * k, token);
    };
    const { ticker, tweenMs } = this.options;
    if (!ticker) {
      frame(1);
      this.tweenToken = null;
      onDone();
      return;
    }
    let elapsed = 0;
    this.tween = (tick) => {
      elapsed += tick.deltaMS;
      const t = Math.min(elapsed / tweenMs, 1);
      frame(t);
      if (t < 1) return;
      this.stopTween();
      onDone();
    };
    ticker.add(this.tween);
  }

  stopTween() {
    if (!this.tween) return;
    this.options.ticker?.remove(this.tween);
    this.tween = null;
    this.tweenToken = null;
  }

  // Fades everything but `keep` (a token) `dim` of the way down to
  // dimAlpha, and the description up as far.
  setDimmed(dim, keep = null) {
    this.dim = dim;
    const { backdropAlpha, focusBackdropAlpha } = this.options;
    this.backdrop.alpha =
      backdropAlpha + (focusBackdropAlpha - backdropAlpha) * dim;
    const alpha = 1 - (1 - this.options.dimAlpha) * dim;
    [this.title, this.subtitle, this.content, this.passiveTable].forEach(
      (node) => {
        node.alpha = alpha * (node === this.subtitle ? 0.85 : 1);
      },
    );
    this.tokens.forEach((token) => {
      token.view.alpha = token === keep ? 1 : alpha;
    });
    this.description.alpha = dim;
  }

  createText(text, size, bold, wrapWidth = 0) {
    return createLabel(this.Text, text, {
      size,
      bold,
      color: this.options.textColor,
      wrapWidth,
    });
  }

  // The stats row under the title (see open), centered on its origin.
  fillStats(stats) {
    this.fillIconRow(this.subtitle, stats, { size: 17, gap: 30 });
    this.subtitle.pivot.x = this.subtitle.width / 2;
  }

  // Fills `row` with `items` ({ drawIcon(graphics, radius), text }) left
  // to right from its origin, each icon before its text, the row's middle
  // on y = size / 2. `size` - the text's; `gap` - between items.
  fillIconRow(row, items, { size, gap = 20, color = this.options.textColor }) {
    fillIconRow(row, items, {
      Graphics: this.Graphics,
      Text: this.Text,
      size,
      gap,
      color,
    });
  }

  // A stone token for `feature` (TokenSlot's look, its icon carved in),
  // a border round it in its fight color (red an attack, green a defense,
  // grey a passive one), outlined in yellow while hovered; a click
  // focuses it - or, while one is focused,
  // puts that back.
  createToken(feature) {
    const {
      tokenRadius,
      stoneColor,
      strokeColor,
      highlightColor,
      tokenBorderColor,
      tokenBorderWidth,
    } = this.options;
    const view = new this.Container();
    view.eventMode = "static";
    view.cursor = "pointer";
    const random = createRandom(seedOf(feature.id));
    const tone = getStoneTone(stoneColor, random);
    const stone = new this.Graphics();
    drawStoneHexagon(stone, tokenRadius, random, {
      tone,
      edgeColor: strokeColor,
    });
    const carving = createCarving(
      this.Container,
      tokenRadius,
      tone,
      (color) => {
        if (feature.drawIcon) {
          const icon = new this.Graphics();
          feature.drawIcon(icon, tokenRadius, color);
          return icon;
        }
        const label = new this.Text({
          text: feature.title.slice(0, 2),
          style: {
            fill: color,
            fontFamily: "Georgia, serif",
            fontWeight: "bold",
            fontSize: tokenRadius * 0.6,
          },
        });
        label.anchor.set(0.5);
        return label;
      },
    );
    // Over the stone's own edge - the lines start from its outer side.
    // Rounded corners, so the borders read as smooth hexagons.
    const border = new this.Graphics().poly(hexPoints(tokenRadius)).stroke({
      width: tokenBorderWidth,
      color: feature.fightColor ?? tokenBorderColor,
      join: "round",
    });
    const highlight = new this.Graphics()
      .poly(hexPoints(tokenRadius + tokenBorderWidth + 2))
      .stroke({ width: 3, color: highlightColor, join: "round" });
    highlight.visible = false;
    view.addChild(highlight, stone, carving, border);
    const token = { view, feature, home: { x: 0, y: 0 } };
    view.on("pointerover", () => {
      highlight.visible = !this.focused;
    });
    view.on("pointerout", () => {
      highlight.visible = false;
    });
    view.on("pointertap", (event) => {
      event.stopPropagation();
      highlight.visible = false;
      // The end of a drag, not a click (see endDrag).
      if (token.wasDragged) {
        token.wasDragged = false;
        return;
      }
      if (this.focused) this.tapAway();
      else this.focus(token);
    });
    view.on("pointerdown", (event) => this.pressToken(token, event.global));
    this.tokenLayer.addChild(view);
    return token;
  }

  // --- Taking a feature off (see open's `removal`) ---

  // The red slot: a hexagon a little bigger than a token, outlined and
  // tinted red, a minus in it, what it's for under it - brighter while a
  // dragged token is over it (see setSlotHovered).
  createRemoveSlot() {
    const { tokenRadius, removeSlotScale, removeColor } = this.options;
    const radius = tokenRadius * removeSlotScale;
    const view = new this.Container();
    const glow = new this.Graphics();
    const frame = new this.Graphics();
    const draw = (hovered) => {
      glow
        .clear()
        .poly(hexPoints(radius + 8))
        .fill({ color: removeColor, alpha: hovered ? 0.35 : 0 });
      frame
        .clear()
        .poly(hexPoints(radius))
        .fill({ color: removeColor, alpha: hovered ? 0.45 : 0.22 })
        .stroke({ width: 4, color: removeColor, join: "round" });
    };
    draw(false);
    const minus = new this.Graphics()
      .roundRect(-radius * 0.4, -radius * 0.09, radius * 0.8, radius * 0.18, 4)
      .fill({ color: 0xffffff, alpha: 0.85 });
    const label = createLabel(this.Text, tr("properties.removeSlot"), {
      size: 15,
      bold: true,
      color: this.options.textColor,
    });
    label.style.align = "center";
    label.position.set(0, radius + 30);
    view.addChild(glow, frame, minus, label);
    return { view, radius, draw, hovered: false };
  }

  // On the right, halfway down - clear of the ring of tokens round the
  // lizard (which takes up the middle 60% at most, see layoutLizard).
  layoutRemoveSlot(width, height) {
    const { margin } = this.options;
    const { radius } = this.removeSlot;
    this.removeSlot.view.position.set(
      width - margin - Math.max(radius + 20, width * 0.1),
      height / 2,
    );
  }

  setSlotHovered(hovered) {
    if (this.removeSlot.hovered === hovered) return;
    this.removeSlot.hovered = hovered;
    this.removeSlot.draw(hovered);
  }

  // Whether screen point `at` is over the red slot.
  isOverSlot(at) {
    const { view, radius } = this.removeSlot;
    return Math.hypot(at.x - view.x, at.y - view.y) <= radius * 1.3;
  }

  // A press on `token` at screen point `at`: with a removal on and nothing
  // focused or gliding, it may turn into a drag (see dragTo).
  pressToken(token, at) {
    const { removal, removed } = this.data ?? {};
    if (!removal || removed || this.focused || this.tween) return;
    if (token.feature.fixed) return;
    this.press = { token, from: { x: at.x, y: at.y }, dragging: false };
  }

  // The pointer at screen point `at`: once it's gone dragThreshold from
  // where the token was pressed, the token is picked up and follows it.
  dragTo(at) {
    const { press } = this;
    if (!press) return;
    if (!press.dragging) {
      const moved = Math.hypot(at.x - press.from.x, at.y - press.from.y);
      if (moved < this.options.dragThreshold) return;
      press.dragging = true;
      press.token.wasDragged = true;
      this.tokenLayer.addChild(press.token.view);
    }
    press.token.view.position.set(at.x, at.y);
    this.setSlotHovered(this.isOverSlot(at));
    this.follow();
  }

  // Let go at screen point `at`: into the red slot it's removed (if it may
  // be - otherwise it's said why), anywhere else it glides back home.
  endDrag(at) {
    const { press } = this;
    this.press = null;
    if (!press?.dragging) return;
    this.setSlotHovered(false);
    const { token } = press;
    if (this.isOverSlot(at)) {
      const answer = this.data.removal.canRemove(token.feature.id);
      if (answer === true) {
        this.dropInSlot(token);
        return;
      }
      this.showMessage(answer, { closeAfter: false });
    }
    this.sendHome(token);
  }

  // `token` back to its place on the ring (or in the passive table).
  sendHome(token) {
    const home = () => ({
      x: token.home.x + (token.offset?.x ?? 0),
      y: token.home.y + (token.offset?.y ?? 0),
      scale: 1,
    });
    this.animate(token, home, 0);
  }

  // `token` settles into the red slot, its feature gone: told to
  // removal.onRemove, said on the screen, and the screen closes.
  dropInSlot(token) {
    const { view } = this.removeSlot;
    token.removed = true;
    this.data.removed = true;
    this.data.removal.onRemove(token.feature.id);
    this.animate(token, { x: view.x, y: view.y, scale: 0.85 }, 0, () => {
      token.view.alpha = 0.55;
    });
    this.follow();
    this.showMessage(tr("properties.removed", { feature: token.feature.title }));
  }

  // `text` in a dark plate in the middle of the screen, fading in and out
  // over messageMs - then the screen closes, unless `closeAfter` is false.
  showMessage(text, { closeAfter = true } = {}) {
    this.stopMessage();
    this.messageText.text = text;
    this.layoutMessage(this.width, this.height);
    this.message.visible = true;
    this.message.alpha = 0;
    const { ticker, messageMs } = this.options;
    const done = () => {
      this.stopMessage();
      if (closeAfter) this.close();
    };
    if (!ticker) {
      this.message.alpha = 1;
      done();
      return;
    }
    let elapsed = 0;
    this.messageTick = (tick) => {
      elapsed += tick.deltaMS;
      const t = elapsed / messageMs;
      // In over the first 15%, out over the last 15% - unless it closes,
      // then it stays up till the screen goes.
      const fadeOut = closeAfter ? 1 : Math.min(1, (1 - t) / 0.15);
      this.message.alpha = Math.max(0, Math.min(1, t / 0.15, fadeOut));
      if (t >= 1) done();
    };
    ticker.add(this.messageTick);
  }

  stopMessage() {
    if (this.messageTick) this.options.ticker?.remove(this.messageTick);
    this.messageTick = null;
    this.message.visible = false;
  }

  // The message's plate round its text, in the middle of the screen.
  layoutMessage(width, height) {
    const { messageText, messageBackground } = this;
    const padX = 28;
    const padY = 16;
    const plateWidth = messageText.width + padX * 2;
    const plateHeight = messageText.height + padY * 2;
    messageBackground
      .clear()
      .roundRect(-plateWidth / 2, -plateHeight / 2, plateWidth, plateHeight, 14)
      .fill({ color: 0x000000, alpha: 0.78 })
      .stroke({ width: 2, color: this.options.removeColor });
    messageText.position.set(0, 0);
    this.message.position.set(width / 2, height / 2);
  }

  createCloseButton() {
    const button = new this.Container();
    button.eventMode = "static";
    button.cursor = "pointer";
    const radius = 18;
    const background = new this.Graphics();
    const draw = (hovered) =>
      background
        .clear()
        .circle(0, 0, radius)
        .fill({ color: 0xffffff, alpha: hovered ? 0.32 : 0.16 })
        .stroke({ width: 1.5, color: 0xffffff, alpha: 0.6 });
    draw(false);
    const cross = radius * 0.4;
    const mark = new this.Graphics()
      .moveTo(-cross, -cross)
      .lineTo(cross, cross)
      .moveTo(cross, -cross)
      .lineTo(-cross, cross)
      .stroke({ width: 3, color: 0xffffff, cap: "round" });
    button.addChild(background, mark);
    button.on("pointerover", () => draw(true));
    button.on("pointerout", () => draw(false));
    button.on("pointertap", (event) => {
      event.stopPropagation();
      this.close();
    });
    return button;
  }
}
