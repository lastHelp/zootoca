import { tr } from "../core/i18n.js";
import { createRandom } from "../helpers/random.js";
import { mixColors } from "../helpers/color.js";
import {
  STONE_COLOR,
  STONE_EDGE_COLOR,
  createCarving,
  drawStoneHexagon,
  getStoneTone,
} from "../helpers/stone.js";

// Default look of a TokenSlot - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  radius: 32, // the slot is 2 * radius square - the panel's itemSize
  // The stone every face is cut from (see helpers/stone.js) - a face's own
  // `color` overrides it - and its outline.
  color: STONE_COLOR,
  strokeColor: STONE_EDGE_COLOR,
  // Seed for the stones' mottling and cracks; random by default, so every
  // slot gets stones of its own.
  stoneSeed: null,
  // Outline marking a slot that can take the token being dragged - see
  // setHighlighted().
  highlightColor: 0xffeb3b,
  // Size of a face attached to a side (see attach()), relative to `radius`.
  attachmentScale: 0.36,
  // The spot a dragged token can be put back on to shed what's attached to
  // it - see setDropZone().
  dropZoneColor: 0xe53935,
  // Ticker driving the flip animation (app.ticker). Without one the token
  // switches faces instantly.
  ticker: null,
  flipDurationMs: 300,
  // How far (in px) the pointer has to move while pressed before a press
  // counts as a drag rather than a click (which flips the token).
  dragThreshold: 6,
  // A second click this soon after the first is a double click - see a
  // face's onDoubleTap.
  doubleTapMs: 250,
  // Called with (slot, event) once the pressed token is moved - the caller
  // takes it from there (dragging, dropping) and then either restore()s it
  // or consume()s it.
  onDragStart: () => {},
  // Called with (slot) once the token has turned over to its next face.
  onFlip: () => {},
  // Called with (slot) whenever the slot has just lost its token (consume,
  // crush) or got one back (refill) - see isEmpty.
  onEmptyChange: () => {},
};

// A crushed token (see crush) shakes until CRUSH_BREAK_AT of the way, then
// breaks into CRUSH_SHARD_COUNT shards - along cracks CRACK_STEPS segments
// long - and DUST_PUFFS puffs of dust.
const CRUSH_DURATION_MS = 1000;
const CRUSH_BREAK_AT = 0.45;
const CRUSH_SHARD_COUNT = 7;
const CRACK_STEPS = 4;
const DUST_PUFFS = 8;

// A hexagon has 6 sides - so a face holds at most 6 attached faces.
const SIDES = 6;
// Where each attached face sits: the middle of a side, as an angle from the
// token's center - the upper-right side first, then on clockwise.
const SIDE_ANGLES = Array.from(
  { length: SIDES },
  (_, side) => ((side - 1) * Math.PI) / 3,
);

// A slot holding one hexagon token that can be picked up. The token has one
// or more faces and shows one of them at a time; clicking it turns it over
// to the next one (in order, wrapping around). Each face is a slab of stone
// with either a text label (face.label, e.g. "+1") or a picture drawn by
// face.drawIcon(graphics, radius, color) carved into it, and may override
// the stone's `color`. Each face keeps its own stone (mottling, cracks)
// wherever it's drawn - flipped, dragged, or attached to another token. What a face
// does is up to the caller's callbacks on it:
//   canDropOn(target, slot) - whether the token may be put on `target`
//     (e.g. a tile); a face without it can't be put anywhere.
//   onDrop(target, slot) - what happens once it has been put there.
//   accepts(face, slot) - whether another token's `face` may be attached to
//     this face (see attach()); a face without it takes none.
//   onDoubleTap(slot) - what a double click on the token does while it
//     shows this face; it doesn't turn over then. On such a face a click
//     turns the token over only doubleTapMs later, once no second click
//     came; a face without it turns over at once.
// Attached faces sit on the sides of the hexagon, each one at most once and
// at most one per side; they belong to the face they were attached to and
// show (and are dragged along) only with it. Each one remembers the slot it
// came from, so detachAll() can tell the caller where to refill() it.
// The face object itself is kept as-is, so the caller can put anything else
// it needs there too. Its `view` is what goes into a Panel. A used-up token
// leaves the slot empty.
export class TokenSlot {
  constructor(Container, Graphics, Text, faces, options = {}) {
    this.Container = Container;
    this.Graphics = Graphics;
    this.Text = Text;
    this.faces = Array.isArray(faces) ? faces : [faces];
    this.faceIndex = 0;
    // What's attached to each of this.faces, by index - { face, source }
    // entries, see attach().
    this.attached = this.faces.map(() => []);
    this.isFlipping = false;
    // Cancels the turn over waiting to see if a click is a double click
    // (see deferFlip), or null.
    this.pendingFlip = null;
    // While locked the token can be neither flipped nor picked up.
    this.isLocked = false;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.stoneSeed =
      this.options.stoneSeed ?? Math.floor(Math.random() * 0x100000000);

    this.view = new Container();
    this.highlight = new Graphics();
    this.drawHexagon(this.highlight, this.options.radius + 4).stroke({
      width: 3,
      color: this.options.highlightColor,
    });
    this.highlight.position.set(this.options.radius);
    this.highlight.visible = false;
    this.dropZone = this.createDropZone();
    this.view.addChild(this.highlight, this.dropZone);
    this.token = null;
    this.placeToken();
  }

  // Puts a fresh token showing the current face into the slot.
  placeToken() {
    this.token = this.createToken();
    this.token.eventMode = "static";
    this.token.cursor = "grab";
    this.listenForPress();
    // Centered in the slot, whose origin is its top-left corner.
    this.token.position.set(this.options.radius);
    this.view.addChild(this.token);
    this.options.onEmptyChange(this);
  }

  // A red hexagon marked "Drop" filling the slot, under the token - shown
  // while the token is dragged away (see setDropZone).
  createDropZone() {
    const { radius, dropZoneColor } = this.options;
    const zone = new this.Container();
    const shape = new this.Graphics();
    this.drawHexagon(shape, radius)
      .fill({ color: dropZoneColor, alpha: 0.35 })
      .stroke({ width: 2, color: dropZoneColor });
    const label = new this.Text({
      text: tr("field.drop"),
      style: {
        fill: dropZoneColor,
        fontFamily: "Arial",
        fontWeight: "bold",
        fontSize: radius * 0.45,
      },
    });
    label.anchor.set(0.5);
    zone.addChild(shape, label);
    zone.position.set(radius);
    zone.visible = false;
    return zone;
  }

  get isEmpty() {
    return this.token === null;
  }

  // The face currently showing.
  get face() {
    return this.faces[this.faceIndex];
  }

  // The faces attached to the face showing right now.
  get attachments() {
    return this.attachmentsOf(this.face);
  }

  // Whether any of this slot's faces carries something attached - what a
  // crush() would take down with the token.
  get hasAttachments() {
    return this.attached.some((entries) => entries.length > 0);
  }

  attachmentsOf(face) {
    return this.entriesOf(face).map((entry) => entry.face);
  }

  // `face`'s { face, source } entries, in side order.
  entriesOf(face) {
    return this.attached[this.faces.indexOf(face)] ?? [];
  }

  // Seed for the stone of `face` (one of this slot's own) - the same one
  // every time, so the face looks the same wherever it's drawn.
  stoneSeedOf(face) {
    const index = this.faces.indexOf(face);
    return (this.stoneSeed + Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  }

  // Radius of an attached face's hexagon, in this slot's own units.
  get attachmentRadius() {
    return this.options.radius * this.options.attachmentScale;
  }

  // Whether another token's `face` may be attached to the face showing:
  // the face accepts it, it isn't attached already and a side is free.
  canAttach(face) {
    if (this.isEmpty || this.isFlipping || this.isLocked) return false;
    const { attachments } = this;
    return (
      attachments.length < SIDES &&
      !attachments.includes(face) &&
      Boolean(this.face.accepts?.(face, this))
    );
  }

  // Puts `face` on the next free side of the face showing. `source` is the
  // slot it was taken from - handed back by detachAll().
  attach(face, source = null) {
    if (!this.canAttach(face)) return;
    this.entriesOf(this.face).push({ face, source });
    this.drawFace(this.token, this.options.radius, this.face);
  }

  // Takes everything off the face showing; returns the { face, source }
  // entries, in side order - entry i sat on side i.
  detachAll() {
    const entries = this.attached[this.faceIndex];
    this.attached[this.faceIndex] = [];
    if (!this.isEmpty) {
      this.drawFace(this.token, this.options.radius, this.face);
    }
    return entries;
  }

  // The attached faces' views inside a token made by createToken(), in side
  // order - e.g. to animate them coming off.
  getAttachmentViews(token) {
    return token.children.slice(1);
  }

  // Angle from the token's center to the middle of side `side`.
  getSideAngle(side) {
    return SIDE_ANGLES[side];
  }

  // Global (screen) position of side `side`'s attached face - by default
  // the next free side, where the next attach() puts one.
  getGlobalAttachmentCenter(side = this.attachments.length) {
    const { radius } = this.options;
    const { x, y } = this.getSideCenter(side, radius);
    return this.view.toGlobal({ x: radius + x, y: radius + y });
  }

  // Middle of side `side`, relative to the token's center.
  getSideCenter(side, radius) {
    const angle = SIDE_ANGLES[side];
    const distance = radius * Math.cos(Math.PI / 6);
    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
  }

  // Outlines the slot, e.g. as a place the dragged token can go.
  setHighlighted(highlighted) {
    this.highlight.visible = highlighted && !this.isEmpty;
  }

  setLocked(locked) {
    this.isLocked = locked;
    if (locked) this.cancelPendingFlip();
  }

  // Shows the red "Drop" spot in the slot, brighter while `hovered`.
  setDropZone(visible, hovered = false) {
    this.dropZone.visible = visible;
    this.dropZone.alpha = hovered ? 1 : 0.6;
  }

  // Whether the face showing right now may be put on `target` - asked of
  // the face's own canDropOn callback.
  canDropOn(target) {
    return Boolean(this.face.canDropOn?.(target, this));
  }

  // Hands `target` to the face's onDrop callback. Call it before or after
  // consume() - the faces outlive the token.
  drop(target, face = this.face) {
    face.onDrop?.(target, this);
  }

  // A press turns into a drag once the pointer moves past dragThreshold;
  // released before that, it's a click and flips the token.
  // On a face with onDoubleTap, a click only turns the token over once no
  // second one has come (see deferFlip): a second press calls that off and
  // then decides - released where it was, it's a double click; moved,
  // it's a drag of the face showing.
  listenForPress() {
    let pressedAt = null;
    let isSecondPress = false;
    this.token.on("pointerdown", (event) => {
      if (this.isLocked) return;
      isSecondPress = Boolean(this.pendingFlip);
      this.cancelPendingFlip();
      if (this.isFlipping) return;
      pressedAt = event.global.clone();
    });
    this.token.on("globalpointermove", (event) => {
      if (!pressedAt) return;
      const dx = event.global.x - pressedAt.x;
      const dy = event.global.y - pressedAt.y;
      const { dragThreshold } = this.options;
      if (dx * dx + dy * dy < dragThreshold * dragThreshold) return;
      pressedAt = null;
      this.options.onDragStart(this, event);
    });
    this.token.on("pointerup", () => {
      if (!pressedAt) return;
      pressedAt = null;
      const { face } = this;
      if (isSecondPress) {
        isSecondPress = false;
        face.onDoubleTap?.(this);
        return;
      }
      if (face.onDoubleTap) this.deferFlip();
      else this.flip();
    });
    this.token.on("pointerupoutside", () => {
      pressedAt = null;
    });
  }

  // Turns the token over doubleTapMs from now - unless a second click
  // comes first (see listenForPress), or by then the token isn't there to
  // turn (used up, picked up, locked).
  deferFlip() {
    const { ticker, doubleTapMs } = this.options;
    const { token } = this;
    const turn = () => {
      this.cancelPendingFlip();
      if (this.token !== token || this.isLocked || !token.visible) return;
      this.flip();
    };
    if (!ticker) {
      const timer = setTimeout(turn, doubleTapMs);
      this.pendingFlip = () => clearTimeout(timer);
      return;
    }
    let elapsed = 0;
    const onTick = (tick) => {
      elapsed += tick.deltaMS;
      if (elapsed >= doubleTapMs) turn();
    };
    ticker.add(onTick);
    this.pendingFlip = () => ticker.remove(onTick);
  }

  cancelPendingFlip() {
    this.pendingFlip?.();
    this.pendingFlip = null;
  }

  // A standalone hexagon showing `face` (this slot's current one by
  // default) with whatever is attached to it, drawn around its own origin
  // - also what the caller drags around in place of the slot's own token.
  createToken(radius = this.options.radius, face = this.face) {
    const token = new this.Container();
    this.drawFace(token, radius, face);
    return token;
  }

  // Replaces whatever `token` shows with `face` and its attached faces, each
  // a small hexagon centered on a side - the face's own hexagon first, then
  // one per side in side order (see getAttachmentViews).
  drawFace(token, radius, face) {
    token
      .removeChildren()
      .forEach((child) => child.destroy({ children: true }));
    token.addChild(this.createBadge(radius, face, this.stoneSeedOf(face)));
    const attachmentRadius = radius * this.options.attachmentScale;
    this.entriesOf(face).forEach(({ face: attached, source }, side) => {
      // An attached face keeps the stone it had in its own slot.
      const seed =
        source?.stoneSeedOf(attached) ?? this.stoneSeedOf(face) + side + 1;
      const badge = this.createBadge(attachmentRadius, attached, seed);
      const { x, y } = this.getSideCenter(side, radius);
      badge.position.set(x, y);
      token.addChild(badge);
    });
  }

  // A stone hexagon of `radius` (its look from `seed`) with `face`'s icon
  // or label carved into it, without anything attached to it.
  createBadge(radius, face, seed) {
    const random = createRandom(seed);
    const tone = getStoneTone(face.color ?? this.options.color, random);
    const stone = new this.Graphics();
    drawStoneHexagon(stone, radius, random, {
      tone,
      edgeColor: this.options.strokeColor,
    });

    const carving = this.createCarving(radius, tone, (color) => {
      if (face.drawIcon) {
        const icon = new this.Graphics();
        face.drawIcon(icon, radius, color);
        return icon;
      }
      const label = new this.Text({
        text: face.label,
        style: {
          fill: color,
          fontFamily: "Georgia, serif",
          fontWeight: "bold",
          fontSize: radius * 0.75,
        },
      });
      label.anchor.set(0.5);
      return label;
    });

    const badge = new this.Container();
    badge.addChild(stone, carving);
    return badge;
  }

  // Makes whatever `makeView(color)` draws look cut into stone of `tone` -
  // see createCarving in helpers/stone.js.
  createCarving(radius, tone, makeView) {
    return createCarving(this.Container, radius, tone, makeView);
  }

  // Traces a pointy-top hexagon of `radius` around the origin - fill or
  // stroke it after.
  drawHexagon(graphics, radius) {
    for (let side = 0; side < SIDES; side += 1) {
      const angle = Math.PI / 6 + (side * Math.PI) / 3;
      const pointX = Math.cos(angle) * radius;
      const pointY = Math.sin(angle) * radius;
      if (side === 0) graphics.moveTo(pointX, pointY);
      else graphics.lineTo(pointX, pointY);
    }
    return graphics.closePath();
  }

  // Turns the token over to its next face: it narrows to an edge, swaps
  // faces halfway and widens back out.
  flip() {
    if (this.isEmpty || this.isFlipping || this.faces.length < 2) return;
    const { ticker, flipDurationMs, radius } = this.options;
    const nextIndex = (this.faceIndex + 1) % this.faces.length;
    const showNextFace = () => {
      this.faceIndex = nextIndex;
      this.drawFace(this.token, radius, this.face);
    };

    if (!ticker) {
      showNextFace();
      this.options.onFlip(this);
      return;
    }

    this.isFlipping = true;
    const { token } = this;
    let elapsed = 0;
    let swapped = false;
    const onTick = () => {
      elapsed += ticker.deltaMS;
      const t = Math.min(elapsed / flipDurationMs, 1);
      if (!swapped && t >= 0.5) {
        swapped = true;
        showNextFace();
      }
      token.scale.x = Math.abs(Math.cos(t * Math.PI));
      if (t < 1) return;
      ticker.remove(onTick);
      token.scale.x = 1;
      this.isFlipping = false;
      this.options.onFlip(this);
    };
    ticker.add(onTick);
  }

  // Hides the token while the caller drags a copy of it around.
  hide() {
    this.cancelPendingFlip();
    this.token.visible = false;
  }

  // The drag was cancelled - the token shows up again.
  restore() {
    this.token.visible = true;
  }

  // An empty slot gets a token again, showing `face` (one of its own faces;
  // the first one otherwise) - e.g. a feature coming back off a "+1".
  refill(face = this.faces[0]) {
    if (!this.isEmpty) return;
    this.faceIndex = Math.max(0, this.faces.indexOf(face));
    this.placeToken();
  }

  // The token was used up for good - the slot stays empty until refill().
  consume() {
    this.cancelPendingFlip();
    this.highlight.visible = false;
    this.token.destroy({ children: true });
    this.token = null;
    this.options.onEmptyChange(this);
  }

  // The token cracks, shakes and falls apart into stone shards that fly out
  // and fade - then it is gone for good, like consume(), and the slot stays
  // empty. The slot is locked meanwhile. Resolves once the last shard is
  // gone. Without a ticker the token just vanishes.
  crush(durationMs = CRUSH_DURATION_MS) {
    if (this.isEmpty) return Promise.resolve();
    const { ticker, radius, color, strokeColor } = this.options;
    if (!ticker) {
      this.consume();
      return Promise.resolve();
    }
    this.isLocked = true;
    this.cancelPendingFlip();
    this.highlight.visible = false;
    const { token } = this;
    const center = { x: radius, y: radius };

    // The token breaks along its cracks: wedges between SHARD_COUNT
    // boundary angles, each crack running out to the rim along one of them.
    const start = Math.random() * Math.PI * 2;
    const angles = Array.from(
      { length: CRUSH_SHARD_COUNT },
      (_, index) =>
        start +
        ((index + (Math.random() - 0.5) * 0.5) * Math.PI * 2) /
          CRUSH_SHARD_COUNT,
    );
    const rimRadius = radius * 0.95;
    const cracks = angles.map((angle) => {
      const points = [{ x: 0, y: 0 }];
      for (let step = 1; step <= CRACK_STEPS; step += 1) {
        const distance = (rimRadius * step) / CRACK_STEPS;
        const wobble = (Math.random() - 0.5) * radius * 0.18;
        points.push({
          x: Math.cos(angle) * distance - Math.sin(angle) * wobble,
          y: Math.sin(angle) * distance + Math.cos(angle) * wobble,
        });
      }
      return points;
    });
    const crackLines = new this.Graphics();
    crackLines.position.set(center.x, center.y);
    this.view.addChild(crackLines);

    const shards = angles.map((angle, index) => {
      const nextAngle = angles[(index + 1) % angles.length];
      const sweep = (nextAngle - angle + Math.PI * 2) % (Math.PI * 2);
      const corners = [
        { x: 0, y: 0 },
        {
          x: Math.cos(angle) * rimRadius,
          y: Math.sin(angle) * rimRadius,
        },
        {
          x: Math.cos(angle + sweep) * rimRadius,
          y: Math.sin(angle + sweep) * rimRadius,
        },
      ];
      // Drawn around its own middle, so it can turn on the spot while it
      // flies.
      const middle = {
        x: (corners[0].x + corners[1].x + corners[2].x) / 3,
        y: (corners[0].y + corners[1].y + corners[2].y) / 3,
      };
      const shard = new this.Graphics();
      shard
        .poly(
          corners.flatMap(({ x, y }) => [x - middle.x, y - middle.y]),
          true,
        )
        .fill({ color: mixColors(color, 0x000000, Math.random() * 0.3) })
        .stroke({ width: Math.max(1, radius * 0.04), color: strokeColor });
      shard.position.set(center.x + middle.x, center.y + middle.y);
      shard.visible = false;
      this.view.addChild(shard);
      // Flies off the way it sat in the token, a little way, and falls.
      const direction = Math.atan2(middle.y, middle.x);
      return {
        shard,
        from: { x: shard.x, y: shard.y },
        reach: radius * (0.7 + Math.random() * 0.7),
        direction,
        spin: (Math.random() - 0.5) * 5,
      };
    });

    const dust = new this.Graphics();
    dust.position.set(center.x, center.y);
    dust.visible = false;
    this.view.addChild(dust);

    return new Promise((resolve) => {
      let elapsed = 0;
      let broken = false;
      const onTick = () => {
        elapsed += ticker.deltaMS;
        const t = Math.min(elapsed / durationMs, 1);
        if (t < CRUSH_BREAK_AT) {
          // Shaking harder and harder, the cracks creeping out to the rim.
          const cracking = t / CRUSH_BREAK_AT;
          const shake = radius * 0.07 * cracking;
          token.position.set(
            center.x + (Math.random() - 0.5) * 2 * shake,
            center.y + (Math.random() - 0.5) * 2 * shake,
          );
          crackLines.clear();
          cracks.forEach((points) => {
            const reach = cracking * CRACK_STEPS;
            crackLines.moveTo(0, 0);
            for (let step = 1; step <= Math.ceil(reach); step += 1) {
              const from = points[step - 1];
              const to = points[step];
              const part = Math.min(1, reach - (step - 1));
              crackLines.lineTo(
                from.x + (to.x - from.x) * part,
                from.y + (to.y - from.y) * part,
              );
            }
          });
          crackLines.stroke({
            width: Math.max(1.5, radius * 0.05),
            color: 0x1a1816,
            cap: "round",
            join: "round",
          });
          return;
        }

        if (!broken) {
          broken = true;
          token.visible = false;
          crackLines.destroy();
          dust.visible = true;
          shards.forEach(({ shard }) => {
            shard.visible = true;
          });
        }
        const fall = (t - CRUSH_BREAK_AT) / (1 - CRUSH_BREAK_AT);
        const flight = 1 - Math.pow(1 - fall, 3);
        shards.forEach(({ shard, from, reach, direction, spin }) => {
          shard.position.set(
            from.x + Math.cos(direction) * reach * flight,
            from.y +
              Math.sin(direction) * reach * flight +
              radius * fall * fall,
          );
          shard.rotation = spin * flight;
          shard.alpha = 1 - fall * fall;
        });
        // A puff of dust where it broke, spreading and thinning out.
        dust.clear();
        for (let puff = 0; puff < DUST_PUFFS; puff += 1) {
          const angle = (puff * Math.PI * 2) / DUST_PUFFS;
          dust.circle(
            Math.cos(angle) * radius * 0.7 * flight,
            Math.sin(angle) * radius * 0.7 * flight,
            radius * (0.1 + 0.12 * flight),
          );
        }
        dust.fill({ color: 0xcfc9bf, alpha: 0.5 * (1 - fall) });

        if (t < 1) return;
        ticker.remove(onTick);
        shards.forEach(({ shard }) => shard.destroy());
        dust.destroy();
        this.consume();
        this.isLocked = false;
        resolve();
      };
      ticker.add(onTick);
    });
  }

  // Global (screen) position of the slot's center - where a cancelled drag
  // flies back to.
  getGlobalCenter() {
    const { radius } = this.options;
    return this.view.toGlobal({ x: radius, y: radius });
  }
}
