import { dropCachedLook } from "./lizardCache.js";

// How many joints the spine has, from the snout's tip to the tail's tip.
// More joints bend more smoothly; the rope's cost grows with them linearly.
const JOINT_COUNT = 24;
// Room left round the body in the snapshot (local units), so antialiased
// edges and the outline aren't cut off at the texture's border.
const SNAPSHOT_PADDING = 4;
// The snapshot is taken sharper than the screen - the camera's globe effect
// scales the lizard up a little, and a bent rope stretches its texture on
// the outer side of each bend.
const SNAPSHOT_RESOLUTION_BOOST = 1.5;

// A flexible spine for a drawing that's otherwise rigid: a chain of joints
// running head to tail, with the drawing (snapshotted into a texture)
// stretched along it by a MeshRope - every joint moved bends the body,
// legs and scales with it, like one piece of skin.
//
// The joints are in the same local units the body is drawn in, relative to
// the body's own origin (its local (0, 0) - where it sits on its tile), and
// the parent container is expected to have no rotation while the rope is
// shown: the joints carry the facing themselves. See bend() / followTrack()
// for the two ways to pose it.
//
// Pixi classes come from the caller, same as everywhere else here.
export class BodySpine {
  constructor(MeshRope, Rectangle, Container) {
    this.MeshRope = MeshRope;
    this.Rectangle = Rectangle;
    this.Container = Container;
    this.rope = null;
    this.body = null;
    this.joints = Array.from({ length: JOINT_COUNT }, () => ({ x: 0, y: 0 }));
    this.segment = 0; // joint-to-joint distance
    this.originArc = 0; // how far along the spine, from the head, (0, 0) is
  }

  // Head-to-tail length of the spine.
  get length() {
    return this.segment * (this.joints.length - 1);
  }

  // Snapshots `body` (drawn head up, toward -y) into a texture, puts a rope
  // showing it next to `body` in its parent, and hides `body` until
  // release(). Taken fresh every time, so whatever the body has gained
  // since (legs, new eyes) is in it.
  //
  // The rope lays its texture's x along the chain and its y across it, so
  // the body is rendered turned head-left (rotated -90deg, which maps local
  // (x, y) to (y, -x) - a turn, not a mirror), with the spine (local x = 0)
  // on the texture's horizontal midline, where the rope's own center runs.
  capture(renderer, body) {
    // Drawn as it is now - its legs or fin just hidden for the snapshot,
    // say - not as a picture cached of it while it stood still.
    dropCachedLook(body);
    const parent = body.parent;
    const index = parent.getChildIndex(body);
    const bounds = body.getLocalBounds();
    // Whole numbers: generateTexture() truncates the frame's size to them,
    // and the joints below must span exactly what ends up in the texture.
    const headY = Math.floor(bounds.minY - SNAPSHOT_PADDING);
    const tailY = Math.ceil(bounds.maxY + SNAPSHOT_PADDING);
    const halfWidth = Math.ceil(
      Math.max(-bounds.minX, bounds.maxX) + SNAPSHOT_PADDING,
    );

    // Rendered from a bare wrapper, not from `parent`: the snapshot has to
    // be in the body's own units, untouched by where the lizard currently
    // is, how it's turned or how the camera scales it.
    const wrapper = new this.Container();
    wrapper.addChild(body);
    body.rotation = -Math.PI / 2;
    body.visible = true;
    const texture = renderer.generateTexture({
      target: wrapper,
      frame: new this.Rectangle(
        headY,
        -halfWidth,
        tailY - headY,
        halfWidth * 2,
      ),
      resolution: renderer.resolution * SNAPSHOT_RESOLUTION_BOOST,
      antialias: true,
    });
    body.rotation = 0;
    parent.addChildAt(body, index);
    wrapper.destroy();

    this.fit(headY, tailY);

    // One rope per spine, reused - only its texture is swapped. The old
    // texture has been off screen since the last release(), so nothing
    // still renders it.
    if (this.rope) {
      const previous = this.rope.texture;
      this.rope.texture = texture;
      previous.destroy(true);
    } else {
      this.rope = new this.MeshRope({ texture, points: this.joints });
    }
    parent.addChildAt(this.rope, index + 1);
    this.rope.visible = true;
    body.visible = false;
    this.body = body;
  }

  // Spreads the joints over a body running from local y `headY` (its
  // snout) to `tailY`, for a snapshot taken that way (see capture) - also
  // for posing a rope someone else made, with bend() and toPosed() alone.
  fit(headY, tailY) {
    this.segment = (tailY - headY) / (this.joints.length - 1);
    this.originArc = -headY;
  }

  // Back to the rigid body; the rope stays around (hidden) for next time.
  release() {
    if (!this.rope) return;
    this.rope.visible = false;
    this.body.visible = true;
  }

  // Where the body's own local point (0, y) - on its midline - is with the
  // spine posed as it is now, and how the body is turned there: `head` is
  // the way the body faces (toward the head), `right` its right-hand side
  // (local +x), both unit length. See toPosed() / turnAt().
  frameAt(y) {
    const { joints, segment } = this;
    const last = joints.length - 1;
    const arc = Math.min(Math.max((y + this.originArc) / segment, 0), last);
    const k = Math.min(Math.floor(arc), last - 1);
    const t = arc - k;
    const a = joints[k];
    const b = joints[k + 1];
    const length = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const head = { x: (a.x - b.x) / length, y: (a.y - b.y) / length };
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      head,
      // Same turn the snapshot was taken with (see capture), so the
      // drawing's right side stays its right side.
      right: { x: -head.y, y: head.x },
    };
  }

  // Where a point fixed to the body (in its own local units, as drawn) is
  // with the spine posed as it is now - for things attached to the body
  // but drawn apart from it, e.g. the legs while walking. Sideways (x) it
  // keeps its distance from the midline, square to the spine at its y.
  toPosed(point) {
    const frame = this.frameAt(point.y);
    return {
      x: frame.x + frame.right.x * point.x,
      y: frame.y + frame.right.y * point.x,
    };
  }

  // A direction in the body's own local units (e.g. which way a hand
  // points) turned the way the body is turned at `y`. Local -y is the way
  // the body faces, local +x its right side.
  turnAt(direction, y) {
    const { head, right } = this.frameAt(y);
    return {
      x: right.x * direction.x - head.x * direction.y,
      y: right.y * direction.x - head.y * direction.y,
    };
  }

  // Poses the spine from the direction each segment faces (toward the
  // head): `facingAt(position)` gets a segment's place along the body,
  // 0 at the head up to 1 at the tail, and returns its facing angle. The
  // chain is built tail to head, then shifted so the body's origin sits at
  // (0, 0) - the lizard turns around its middle, not around its tail.
  bend(facingAt) {
    const { joints, segment } = this;
    const last = joints.length - 1;
    joints[last].x = 0;
    joints[last].y = 0;
    for (let k = last - 1; k >= 0; k -= 1) {
      const facing = facingAt(k / (last - 1));
      joints[k].x = joints[k + 1].x + Math.cos(facing) * segment;
      joints[k].y = joints[k + 1].y + Math.sin(facing) * segment;
    }

    const arc = this.originArc / segment;
    const k = Math.min(Math.floor(arc), last - 1);
    const t = arc - k;
    const originX = joints[k].x + (joints[k + 1].x - joints[k].x) * t;
    const originY = joints[k].y + (joints[k + 1].y - joints[k].y) * t;
    joints.forEach((joint) => {
      joint.x -= originX;
      joint.y -= originY;
    });
  }

  // Lays the whole body on one track - the follow-the-leader way a snake
  // moves: every joint sits on it at its own distance from the body's
  // origin, so each one passes the exact spots the head passed before it.
  // Both callbacks get that distance, `u` (positive ahead of the origin,
  // toward the head; negative behind it):
  // - track(u) - the spot on the track, { x, y, dirX, dirY } (the track's
  //   direction there, unit length), in the spine's local units
  // - lateral(u) - how far the body swerves off it there, sideways
  followTrack(track, lateral) {
    this.joints.forEach((joint, i) => {
      const u = this.originArc - i * this.segment;
      const { x, y, dirX, dirY } = track(u);
      const side = lateral(u);
      joint.x = x - dirY * side;
      joint.y = y + dirX * side;
    });
  }
}
