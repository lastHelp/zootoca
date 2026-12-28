import { Graphics } from "pixi.js";
import { Scenario } from "../core/scenario.js";

// Pointer distance (in tile radii) within which the shadow snaps to a tile.
const SNAP_DISTANCE = 1.5;
// Size of the dragged token relative to a tile - a bit bigger, as if
// lifted above the field.
const LIFT_SCALE = 1.25;
const DROP_DURATION_MS = 350;
const VANISH_DURATION_MS = 200;
const RETURN_DURATION_MS = 250;
// Shedding features (see stripToken): one full turn of the "+1".
const SPIN_DURATION_MS = 900;
const SHADOW_ALPHA = 0.3;
const SHADOW_LANDED_ALPHA = 0.6;

const easeInOut = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// Dragging tokens from the spawn bar ("token:dragStart" from TokenScenario)
// onto the field, onto a lizard's avatar in the lizard panel (the same as
// onto its tile - see game.lizardAvatars), onto another token, onto
// their own "Drop" spot, or back.
//
// Emits: "drag:start", "drag:end", "field:changed".
export class DragScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { view, app } = game;
    // The token being dragged right now, or null:
    // { slot, slots, token, shadow, pointerX, pointerY, target, targetSlot } -
    // `slots` every token in the spawn bar, `target` the tile it would land
    // on, `targetSlot` the token it would be attached to (see attachToken);
    // at most one of the last two set. `onAvatar`: `target` is a lizard's
    // tile, reached through its avatar - the token goes onto that. `onDropZone`: over its own slot's
    // red "Drop" spot (see stripToken) instead - then neither is set.
    this.drag = null;
    // Never saved mid-drag (see SaveScenario).
    this.on("memento:save", ({ busy }) => {
      if (this.drag) busy();
    });

    this.on("token:dragStart", ({ slot, event, slots }) =>
      this.startDrag(slot, event.global, slots),
    );
    this.on("update", () => this.updateDrag());

    // The scene's view covers the whole canvas so the drag keeps following
    // the pointer over the field and both panels alike.
    view.eventMode = "static";
    view.hitArea = app.screen;
    this.listen(view, "globalpointermove", ({ global }) =>
      this.movePointer(global),
    );
    const endDrag = () => this.endDrag();
    this.listen(view, "pointerup", endDrag);
    this.listen(view, "pointerupoutside", endDrag);
    // Released outside the canvas altogether.
    this.listen(window, "pointerup", endDrag);
  }

  // The pointer is at screen point `at` ({ x, y }) now.
  movePointer(at) {
    if (!this.drag) return;
    this.drag.pointerX = at.x;
    this.drag.pointerY = at.y;
  }

  // Runs onUpdate(t) every frame with t going 0 -> 1 over durationMs.
  tween(durationMs, onUpdate) {
    return this.animator.tween(durationMs, onUpdate);
  }

  // The tile `slot`'s token dropped at screen point (x, y) would land
  // on - the nearest one its face allows within SNAP_DISTANCE, so the
  // shadow is pulled toward tiles rather than following the pointer freely.
  findDropTarget(slot, x, y) {
    const { figures, sceneCamera } = this.game;
    const { viewportLeft, viewportWidth } = sceneCamera;
    if (x < viewportLeft || x > viewportLeft + viewportWidth) {
      return null; // over one of the panels
    }
    let best = null;
    let bestDistanceSq = Infinity;
    figures.forEach((figure) => {
      if (!slot.canDropOn(figure)) return;
      // Culled (off-screen) tiles keep a stale screenX/screenY.
      if (!figure.figure.renderable) return;
      const dx = x - figure.screenX;
      const dy = y - figure.screenY;
      const distanceSq = dx * dx + dy * dy;
      const snapRadius = figure.screenRadius * SNAP_DISTANCE;
      if (
        distanceSq < bestDistanceSq &&
        distanceSq <= snapRadius * snapRadius
      ) {
        best = figure;
        bestDistanceSq = distanceSq;
      }
    });
    return best;
  }

  // The tile of the lizard whose avatar is at screen point (x, y), if
  // `slot`'s token may be dropped there - or null.
  findAvatarTarget(slot, x, y) {
    const lizard = this.game.lizardAvatars?.lizardAt(x, y);
    if (!lizard) return null;
    const figure = this.game.figureOf(lizard);
    return figure && slot.canDropOn(figure) ? figure : null;
  }

  // The tokens in the spawn bar the dragged `slot`'s face can be attached
  // to right now - never the dragged token itself.
  getAttachTargets(slot, slots) {
    return slots.filter(
      (candidate) => candidate !== slot && candidate.canAttach(slot.face),
    );
  }

  // The one of `candidates` whose center is within SNAP_DISTANCE token
  // radii of screen point (x, y), the nearest if several are.
  findSlotTarget(candidates, x, y) {
    const snapRadius = this.game.tokenRadius * SNAP_DISTANCE;
    let best = null;
    let bestDistanceSq = snapRadius * snapRadius;
    candidates.forEach((candidate) => {
      const center = candidate.getGlobalCenter();
      const dx = x - center.x;
      const dy = y - center.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq <= bestDistanceSq) {
        best = candidate;
        bestDistanceSq = distanceSq;
      }
    });
    return best;
  }

  // A dark tile-shaped silhouette inside figureContainer, so it sits right
  // on the field (and follows the globe effect) under the dragged token.
  createShadow() {
    const shadow = new Graphics();
    this.game.figureTemplate.drawShape(shadow);
    shadow.fill({ color: 0x000000 });
    shadow.alpha = SHADOW_ALPHA;
    // Above the tiles (highlighted ones are 1, pulsing 2), below lizards.
    shadow.zIndex = 5;
    shadow.visible = false;
    this.game.figureContainer.addChild(shadow);
    return shadow;
  }

  placeShadowOn(shadow, figure) {
    shadow.visible = true;
    shadow.position.copyFrom(figure.figure.position);
    // Same globe squash as the tile it marks.
    shadow.scale.copyFrom(figure.figure.scale);
    shadow.skew.copyFrom(figure.figure.skew);
  }

  // Picks up `slot`'s token (one of `slots`) at screen point `at` ({ x, y }).
  startDrag(slot, at, slots) {
    if (this.drag) return;
    slot.hide();

    const token = slot.createToken(this.game.figureTemplate.radius);
    token.eventMode = "none"; // the field underneath still gets the pointer
    token.scale.set(LIFT_SCALE);
    token.position.copyFrom(at);
    this.game.view.addChild(token);

    this.drag = {
      slot,
      slots,
      token,
      shadow: this.createShadow(),
      pointerX: at.x,
      pointerY: at.y,
      target: null,
      targetSlot: null,
      onDropZone: false,
    };
    // Only a token with features attached has anything to shed.
    if (slot.attachments.length > 0) slot.setDropZone(true);
    this.emit("drag:start");
  }

  // Every tile the dragged token could land on right now, outlined in
  // yellow as one region - the same outline a selected lizard's reachable
  // tiles get - and every token it could be attached to, outlined too.
  // Pass a null slot to clear them all once the drag is over. Returns those
  // tokens.
  updateDropCandidates(slot, slots, avatarTarget = null) {
    const { figures, dropOutline, lizardAvatars } = this.game;
    const tiles = slot
      ? figures.filter((figure) => slot.canDropOn(figure))
      : [];
    dropOutline.setTiles(tiles);
    // Their lizards' avatars too, where there's a lizard.
    lizardAvatars?.setDropCandidates(
      tiles.flatMap((figure) => (figure.lizard ? [figure.lizard] : [])),
      avatarTarget,
    );
    const attachTargets = slot ? this.getAttachTargets(slot, slots) : [];
    slots.forEach((candidate) =>
      candidate.setHighlighted(attachTargets.includes(candidate)),
    );
    return attachTargets;
  }

  // The shadow and the outlined tiles are refreshed every frame, not just
  // on pointer moves: the camera keeps edge-scrolling (and tiles keep
  // fading, lizards keep hatching and crawling) while the pointer holds
  // still.
  updateDrag() {
    const { drag } = this;
    if (!drag) return;
    drag.token.position.set(drag.pointerX, drag.pointerY);
    // Its own "Drop" spot first, then a token it can be attached to, then
    // the field - the first two sit on the panel, so never over the field.
    const { slot } = drag;
    const canStrip = slot.attachments.length > 0;
    drag.onDropZone =
      canStrip &&
      this.findSlotTarget([slot], drag.pointerX, drag.pointerY) === slot;
    if (canStrip) slot.setDropZone(true, drag.onDropZone);
    const attachTargets = this.getAttachTargets(slot, drag.slots);
    drag.targetSlot = drag.onDropZone
      ? null
      : this.findSlotTarget(attachTargets, drag.pointerX, drag.pointerY);
    // Over a lizard's avatar - its tile, if the token may go there.
    const avatarFigure =
      drag.onDropZone || drag.targetSlot
        ? null
        : this.findAvatarTarget(slot, drag.pointerX, drag.pointerY);
    drag.onAvatar = Boolean(avatarFigure);
    drag.target =
      avatarFigure ??
      (drag.onDropZone || drag.targetSlot
        ? null
        : this.findDropTarget(slot, drag.pointerX, drag.pointerY));
    this.updateDropCandidates(slot, drag.slots, avatarFigure?.lizard ?? null);
    if (drag.target && !drag.onAvatar) {
      this.placeShadowOn(drag.shadow, drag.target);
    } else {
      drag.shadow.visible = false;
    }
  }

  // Falls from where it was released onto `target`: shrinking down to tile
  // size (accelerating, like a real fall) while the shadow darkens under
  // it, then fades out and the face's onDrop takes effect on that tile.
  //
  // Dropped onto the lizard's avatar instead (`onAvatar`), it falls into
  // the avatar - down to the avatar's size - with no shadow on the field;
  // what follows is the same.
  async dropToken({ slot, token, shadow, onAvatar }, target) {
    this.game.claim(target);
    // The selected lizard may have been about to move there.
    this.emit("field:changed");
    const fromX = token.x;
    const fromY = token.y;
    // Where it lands and how big it is there - the tile, or the avatar.
    const landing = () => {
      if (!onAvatar) {
        return {
          x: target.screenX,
          y: target.screenY,
          scale: target.screenRadius / target.radius,
        };
      }
      const spot = this.game.lizardAvatars.getAvatarSpot(target.lizard);
      return {
        x: spot.x,
        y: spot.y,
        scale: spot.size / 2 / this.game.figureTemplate.radius,
      };
    };
    if (onAvatar) shadow.visible = false;
    await this.tween(DROP_DURATION_MS, (t) => {
      const fall = t * t;
      const { x, y, scale } = landing();
      token.position.set(
        fromX + (x - fromX) * fall,
        fromY + (y - fromY) * fall,
      );
      token.scale.set(LIFT_SCALE + (scale - LIFT_SCALE) * fall);
      if (onAvatar) return;
      this.placeShadowOn(shadow, target);
      shadow.alpha = SHADOW_ALPHA + (SHADOW_LANDED_ALPHA - SHADOW_ALPHA) * fall;
    });
    shadow.destroy();

    const landedScale = token.scale.x;
    await this.tween(VANISH_DURATION_MS, (t) => {
      const { x, y } = landing();
      token.position.set(x, y);
      token.alpha = 1 - t;
      token.scale.set(landedScale * (1 + 0.15 * t));
    });
    token.destroy({ children: true });

    slot.consume();
    // Whoever handles the drop releases the claim on `target` once it's
    // done animating (see LizardScenario).
    slot.drop(target);
  }

  // Released over a token it can be attached to: shrinks onto that token's
  // next free side, then shows up there for good (TokenSlot.attach) and
  // its own slot is left empty. The receiving token is locked meanwhile, so
  // it can't be flipped, dragged off or given another feature halfway.
  async attachToken({ slot, token, shadow }, targetSlot) {
    shadow.destroy();
    targetSlot.setLocked(true);
    const fromX = token.x;
    const fromY = token.y;
    const fromScale = token.scale.x;
    const toScale =
      targetSlot.attachmentRadius / this.game.figureTemplate.radius;
    await this.tween(DROP_DURATION_MS, (t) => {
      const eased = 1 - Math.pow(1 - t, 3);
      const side = targetSlot.getGlobalAttachmentCenter();
      token.position.set(
        fromX + (side.x - fromX) * eased,
        fromY + (side.y - fromY) * eased,
      );
      token.scale.set(fromScale + (toScale - fromScale) * eased);
    });
    token.destroy({ children: true });
    slot.consume();
    targetSlot.setLocked(false);
    // Its slot goes along, so stripToken can send it back there.
    targetSlot.attach(slot.face, slot);
  }

  // Released on its own red "Drop" spot: lands back in its slot covering
  // the spot, then makes one full turn - each feature flies out the moment
  // its side comes round to face the slot it came from (see launchFeature).
  // The token stays in its slot, bare; it's locked until the turn is over.
  async stripToken({ slot, token, shadow }) {
    shadow.destroy();
    slot.setLocked(true);
    const fromX = token.x;
    const fromY = token.y;
    const fromScale = token.scale.x;
    const toScale =
      this.game.tokenRadius / this.game.figureTemplate.radius;
    await this.tween(DROP_DURATION_MS, (t) => {
      const fall = t * t;
      const home = slot.getGlobalCenter();
      token.position.set(
        fromX + (home.x - fromX) * fall,
        fromY + (home.y - fromY) * fall,
      );
      token.scale.set(fromScale + (toScale - fromScale) * fall);
    });
    slot.setDropZone(false);

    // The slot's own token loses its features now (it's hidden till the
    // end); the copy keeps showing them until each one flies out.
    const entries = slot.detachAll();
    const views = slot.getAttachmentViews(token);
    // Turn (clockwise, 0..2PI) at which side `side` points toward the slot
    // its feature came from - straight down if it has none.
    const fullTurn = Math.PI * 2;
    const center = slot.getGlobalCenter();
    const launchAt = entries.map(({ source }, side) => {
      const home = source?.getGlobalCenter();
      const direction = home
        ? Math.atan2(home.y - center.y, home.x - center.x)
        : Math.PI / 2;
      const turn = direction - slot.getSideAngle(side);
      return ((turn % fullTurn) + fullTurn) % fullTurn;
    });
    const launched = entries.map(() => false);
    await this.tween(SPIN_DURATION_MS, (t) => {
      token.rotation = easeInOut(t) * fullTurn;
      token.position.copyFrom(slot.getGlobalCenter());
      entries.forEach((entry, side) => {
        if (launched[side] || token.rotation < launchAt[side]) return;
        launched[side] = true;
        this.launchFeature(views[side], entry, token.rotation);
      });
    });
    token.destroy({ children: true });
    slot.restore();
    slot.setLocked(false);
  }

  // One feature coming off a turning "+1": `view` (its small hexagon on the
  // token, by now facing the slot it came from) is replaced by a full token
  // picture that shoots straight off toward that slot (entry.source) -
  // fast at first, slowing down as it lands - growing back to full size
  // and turning upright on the way. That slot then gets its token back.
  async launchFeature(view, { face, source }, rotation) {
    const start = view.getGlobalPosition();
    view.destroy({ children: true });
    if (!source) return;

    const { tokenRadius } = this.game;
    const piece = source.createToken(tokenRadius, face);
    piece.eventMode = "none";
    piece.position.copyFrom(start);
    const fromScale = source.attachmentRadius / tokenRadius;
    piece.scale.set(fromScale);
    // The shortest way back upright - never more than half a turn.
    const fromRotation = Math.atan2(Math.sin(rotation), Math.cos(rotation));
    piece.rotation = fromRotation;
    this.game.view.addChild(piece);

    const fromX = start.x;
    const fromY = start.y;
    await this.tween(RETURN_DURATION_MS * 2, (t) => {
      const eased = 1 - Math.pow(1 - t, 3);
      const home = source.getGlobalCenter();
      piece.position.set(
        fromX + (home.x - fromX) * eased,
        fromY + (home.y - fromY) * eased,
      );
      piece.scale.set(fromScale + (1 - fromScale) * eased);
      piece.rotation = fromRotation * (1 - eased);
    });
    piece.destroy({ children: true });
    source.refill(face);
  }

  // Released away from any tile it can go on: flies back into its slot.
  async returnToken({ slot, token, shadow }) {
    shadow.destroy();
    const fromX = token.x;
    const fromY = token.y;
    const fromScale = token.scale.x;
    const toScale =
      this.game.tokenRadius / this.game.figureTemplate.radius;
    await this.tween(RETURN_DURATION_MS, (t) => {
      const eased = 1 - Math.pow(1 - t, 3);
      const home = slot.getGlobalCenter();
      token.position.set(
        fromX + (home.x - fromX) * eased,
        fromY + (home.y - fromY) * eased,
      );
      token.scale.set(fromScale + (toScale - fromScale) * eased);
    });
    token.destroy({ children: true });
    slot.restore();
  }

  endDrag() {
    if (!this.drag) return;
    const finished = this.drag;
    this.drag = null;
    this.updateDropCandidates(null, finished.slots);
    this.emit("drag:end");
    if (finished.onDropZone) {
      this.stripToken(finished);
      return;
    }
    finished.slot.setDropZone(false);
    if (finished.targetSlot) {
      this.attachToken(finished, finished.targetSlot);
    } else if (finished.target) {
      this.dropToken(finished, finished.target);
    } else {
      this.returnToken(finished);
    }
  }
}
