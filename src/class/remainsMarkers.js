import { destroyTree } from "../helpers/destroyTree.js";
// How long a carcass takes to vanish once it's eaten, ms - and to come up
// out of the sand when it's dug up (see reveal).
const EATEN_MS = 700;
const REVEAL_MS = 700;

// Bites out of a carcass, the way a scavenger eats one: it opens one flank
// of the trunk - the soft side - bite after bite from a spot outward, until
// as much of the trunk (its area) is gone as it was hungry for - BITE_TARGET,
// a share picked at random for each carcass - and if that flank is eaten
// away first, it goes on into the other; the head and tail it leaves. Each
// bite's size is a share of the lizard's scale (BITE_RADIUS, at most),
// reaching BITE_REACH of BITE_DEPTH of the body's width there: they take the
// flank, nearly to the spine. The spot sits BITE_ALONG of the way down the
// body (0 neck .. 1 rear end); each next bite BITE_STRIDE of the last one's
// radius on from it. How much is gone is counted on a SAMPLE_GRID by
// SAMPLE_GRID grid of points.
const BITE_TARGET = [0.3, 0.7];
const BITE_RADIUS = 0.45;
const BITE_REACH = [0.8, 1];
const BITE_ALONG = [0.15, 0.88];
const BITE_STRIDE = 0.9;
const BITE_DEPTH = 0.95;
const MAX_BITES = 40;
const SAMPLE_GRID = 40;
// How far out of the body's outline a bite's middle is, of its radius.
const BITE_OFFSET = 0.2;
// A carcass is dull and dried out: its colors dulled by this tint.
const CARCASS_TINT = 0xd9d0c2;
// Inside the opened flank: torn meat still hanging along the cut edge - a
// band MEAT_BAND (of each bite's radius) wide on the inside of it, its depth
// ragged (MEAT_RAGGED) - and the ribs sticking out of it, bare: a rib out of each side of every other
// vertebra (SPINE_GAP apart, of the lizard's scale), reaching RIB_REACH of
// the way to the body's edge - some broken short (RIB_BROKEN, how much of
// it can be gone).
const MEAT_COLOR = 0x6e2420;
const MEAT_BAND = 0.34;
const MEAT_RAGGED = 0.35;
const MEAT_SHREDS = 7;
const BONE_COLOR = 0xeee6d2;
const BONE_EDGE_COLOR = 0x3d2c1c;
// The bones are drawn twice: first dark and this much (of the lizard's scale)
// fatter all round, then pale on top - an outline, so they show on any ground.
const BONE_OUTLINE = 0.016;
const SPINE_GAP = 0.065;
const RIB_REACH = 0.95;
const RIB_BROKEN = 0.45;
// A leg the bites reach is torn off whole - none left hanging in bits - but
// for its bone: the upper one, and with LOWER_BONE_ODDS the lower one too.
// How wide (of the lizard's scale) the strip it's erased with is, and how big
// the circle that takes its hand.
const LEG_ERASE_WIDTH = 0.16;
const HAND_ERASE_RADIUS = 0.2;
const LOWER_BONE_ODDS = 0.4;
// A carcass is baked into a picture this sharp.
const BAKE_RESOLUTION = 2;
// A lizard that starved (see addCorpse) lies a little over on its side: its
// body CORPSE_ROLL as wide across, nudged CORPSE_SHIFT (of the tile's
// radius) toward the side it rolled to and turned CORPSE_TILT (radians)
// that way, over a shadow of itself CORPSE_SHADOW (of the radius) off on
// the other side.
const CORPSE_ROLL = 0.78;
const CORPSE_SHIFT = 0.06;
const CORPSE_TILT = 0.22;
const CORPSE_SHADOW = 0.05;
const CORPSE_SHADOW_ALPHA = 0.3;
// A bite's wound: the dark rim and the paler flesh inside it.
const WOUND_COLOR = 0x8c2f2a;
const FLESH_COLOR = 0xe2877a;

// The lizards' remains on the tiles that hold them (figure.remains, see
// rollRemains): a dead lizard lying at a random angle - its features the
// ones the tile rolled - with bites out of its body. Like FoodMarkers,
// every marker follows its tile's current on-screen transform, so update()
// runs every frame after SceneCamera.update(), and shows only on tiles in
// the lizard's view zone. The lizard is only built once its tile first
// shows - most never do.
//
// Each carcass - the lizard, with its bites erased and its wounds drawn - is
// baked into one Sprite (with `renderer`), so it costs next to nothing to
// draw after.
//
// makeLizard(figure) builds the Lizard for a tile's remains (it needs
// Pixi's classes, which this one doesn't import).
export class RemainsMarkers {
  constructor({
    Container,
    Graphics,
    Sprite,
    Rectangle,
    renderer,
    makeLizard,
  }) {
    this.Container = Container;
    this.Graphics = Graphics;
    this.Sprite = Sprite;
    this.Rectangle = Rectangle;
    this.renderer = renderer;
    this.makeLizard = makeLizard;
    this.view = new Container();
    // Each tile's marker, by Figure: { holder, built, eatenAt }.
    this.markers = new Map();
  }

  // Call again whenever the remains change (e.g. a new map was rolled).
  setRemains(figures) {
    figures.forEach((fig) => {
      const marker = this.markers.get(fig);
      if (fig.remains && !marker) {
        const holder = new this.Container();
        this.view.addChild(holder);
        this.markers.set(fig, {
          holder,
          built: false,
          eatenAt: null,
          revealedAt: null,
        });
      } else if (!fig.remains && marker && marker.eatenAt === null) {
        this.drop(fig);
      }
    });
  }

  // Every marker gone - a new map's coming.
  clear() {
    [...this.markers.keys()].forEach((fig) => this.drop(fig));
  }

  // Remains just dug up on `fig` (its figure.remains set): they come into
  // view out of the sand, the way others fade in with their tile.
  reveal(fig) {
    this.setRemains([fig]);
    this.markers.get(fig).revealedAt = performance.now();
  }

  // The remains on `fig` have been eaten: they shrink and fade away. Ones
  // never drawn yet (eaten out of the player's sight - by a bot, say) just
  // go: there's nothing to fade, and nothing left to build them from.
  eat(fig) {
    const marker = this.markers.get(fig);
    fig.remains = null;
    if (!marker) return;
    if (marker.built) marker.eatenAt = performance.now();
    else this.drop(fig);
  }

  // A lizard that has just starved on `fig` (see StarvationScenario): its
  // own body - as it looked, features and all - eyes shut, lying a little
  // over on its side (see CORPSE_ROLL), no bites out of it yet. Baked into
  // a Sprite like any carcass; `lizard` itself is taken off the field.
  // Remains already on the tile give way to it.
  addCorpse(fig, lizard) {
    this.drop(fig);
    const holder = new this.Container();
    this.view.addChild(holder);
    this.markers.set(fig, {
      holder,
      built: true,
      eatenAt: null,
      revealedAt: null,
    });

    const node = lizard.figure;
    const facing = this.takeOffField(lizard);
    const whole = new this.Container();
    whole.addChild(node);
    this.closeEyes(lizard, whole);
    const reach = fig.radius * 1.25;
    const texture = this.renderer.generateTexture({
      target: whole,
      frame: new this.Rectangle(-reach, -reach, reach * 2, reach * 2),
      resolution: BAKE_RESOLUTION,
    });
    // The lizard's own animations may still be running on it - it's left
    // whole, just off the field.
    whole.removeChild(node);
    destroyTree(whole);

    const side = Math.random() < 0.5 ? -1 : 1;
    const lying = new this.Container();
    lying.rotation = facing + side * CORPSE_TILT;
    const shadow = new this.Sprite(texture);
    shadow.anchor.set(0.5);
    shadow.tint = 0x000000;
    shadow.alpha = CORPSE_SHADOW_ALPHA;
    shadow.scale.set(CORPSE_ROLL, 1);
    shadow.x = -side * fig.radius * CORPSE_SHADOW;
    const body = new this.Sprite(texture);
    body.anchor.set(0.5);
    body.tint = CARCASS_TINT;
    body.scale.set(CORPSE_ROLL, 1);
    body.x = side * fig.radius * CORPSE_SHIFT;
    lying.addChild(shadow, body);
    holder.addChild(lying);
  }

  // `lizard` off the field, set up to be baked as it looks: at the origin,
  // its own size, unturned, no wet tint, out of its shell. Returns which way
  // it was facing (its figure's rotation).
  takeOffField(lizard) {
    const node = lizard.figure;
    const facing = node.rotation;
    node.removeFromParent();
    // A bot out of the player's sight is hidden (see BotScenario) - baked
    // as it is all the same.
    node.visible = true;
    // Off screen it may have been culled (see SceneCamera) - drawn for the
    // picture all the same; and drawn as it is now, not as a picture of it
    // cached earlier (see LizardCache) - its eyes close for it, say.
    lizard.setOnScreen(true);
    lizard.body.renderGroup?.updateCacheTexture();
    node.alpha = 1;
    node.position.set(0, 0);
    node.scale.set(1);
    node.rotation = 0;
    node.tint = 0xffffff;
    lizard.body.scale.set(1);
    lizard.body.rotation = 0;
    lizard.body.position.set(0, 0);
    // Hidden in its shell: drawn back out for it.
    if (lizard.inShell) {
      lizard.inShellNodes().forEach((part) => {
        part.scale.set(1);
        part.position.set(0, 0);
      });
    }
    return facing;
  }

  // A lizard just killed on `fig` by a predator (see PredationScenario):
  // its own body - as it looked, features and all - eyes shut, with the
  // predator's bites out of it, as any carcass (see bakeEaten), lying the
  // way it faced. Coming into view as dug-up remains do (see reveal);
  // `lizard` itself is taken off the field. Remains already on the tile
  // give way to it.
  addKill(fig, lizard) {
    this.drop(fig);
    const holder = new this.Container();
    this.view.addChild(holder);
    this.markers.set(fig, {
      holder,
      built: true,
      eatenAt: null,
      revealedAt: performance.now(),
    });
    const facing = this.takeOffField(lizard);
    holder.addChild(this.bakeEaten(lizard, fig, facing, true));
  }

  // The marker of `fig` gone, and the picture baked for it (see bakeEaten,
  // addCorpse) with it: nobody else shows that one, and Pixi never lets go
  // of a baked texture by itself.
  drop(fig) {
    const marker = this.markers.get(fig);
    if (!marker) return;
    this.markers.delete(fig);
    const textures = new Set();
    const collect = (node) => {
      if (node.texture) textures.add(node.texture);
      node.children?.forEach(collect);
    };
    collect(marker.holder);
    marker.holder.destroy({ children: true });
    textures.forEach((texture) => texture.destroy(true));
  }

  // The dead lizard of `fig`: built by makeLizard, the bites out of it,
  // turned a random way (see bakeEaten).
  build(fig, marker) {
    const lizard = this.makeLizard(fig);
    marker.holder.addChild(
      this.bakeEaten(lizard, fig, Math.random() * Math.PI * 2),
    );
    marker.built = true;
  }

  // `lizard` (at the origin, see takeOffField) eyes shut, with the bites
  // taken out of it (see addBites), baked into a Sprite turned `rotation`.
  // `keepLizard`: it's a real one, its own animations may still be running
  // on it - left whole, just taken out again, not destroyed with the rest.
  bakeEaten(lizard, fig, rotation, keepLizard = false) {
    const reach = fig.radius * 1.25;
    const frame = new this.Rectangle(-reach, -reach, reach * 2, reach * 2);
    // First the whole lizard, eyes shut, as a picture of its own...
    const whole = new this.Container();
    whole.addChild(lizard.figure);
    this.closeEyes(lizard, whole);
    const bake = (target) => {
      const texture = this.renderer.generateTexture({
        target,
        frame,
        resolution: BAKE_RESOLUTION,
      });
      destroyTree(target);
      return texture;
    };
    const centered = (texture) => {
      const sprite = new this.Sprite(texture);
      sprite.anchor.set(0.5);
      return sprite;
    };
    const picture = this.renderer.generateTexture({
      target: whole,
      frame,
      resolution: BAKE_RESOLUTION,
    });
    if (keepLizard) whole.removeChild(lizard.figure);
    destroyTree(whole);
    // ...then that with the bites taken out of it - and what's under the
    // body showing where it's gone (see addBites)...
    const stage = new this.Container();
    stage.addChild(centered(picture));
    const stubs = this.addBites(lizard, stage, picture);
    const eaten = bake(stage);
    // ...and that over the bones of its torn-off legs, so they come out
    // from under what's left of it.
    const carcass = new this.Container();
    carcass.addChild(stubs, centered(eaten));
    const texture = bake(carcass);
    eaten.destroy(true);
    picture.destroy(true);
    const sprite = new this.Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.tint = CARCASS_TINT;
    sprite.rotation = rotation;
    return sprite;
  }

  // The lizard's eyes shut: its open eyes (and a burrower's shields) hidden,
  // a curved lid line drawn at each one instead, into `stage`.
  closeEyes(lizard, stage) {
    const { scale, outline } = lizard;
    [lizard.eyeWhites, lizard.eyePupils, lizard.eyeShields].forEach((part) => {
      if (part) part.visible = false;
    });
    const { eyeY, eyeSize, eyeXs } = lizard.hasSharpSight
      ? lizard.getSharpEyeLayout()
      : lizard.getEyeLayout();
    const lids = new this.Graphics();
    [-1, 1].forEach((side) => {
      const x = eyeXs[side];
      lids
        .moveTo(x - eyeSize * 1.4, eyeY)
        .quadraticCurveTo(x, eyeY + eyeSize * 1.3, x + eyeSize * 1.4, eyeY)
        .stroke({
          width: Math.max(scale * 0.02, eyeSize * 0.45),
          color: outline.color,
          cap: "round",
        });
    });
    stage.addChild(lids);
  }

  // Bites out of the lizard: circles erased from it along one flank (then
  // the other, if need be), each with a wound's arc on the cut's inner side,
  // until its share of the trunk (see BITE_TARGET) is gone - and what a
  // scavenger leaves showing there: torn meat along the cuts, the bare ribs;
  // the legs it reached torn off. Into `stage`, over the lizard - returns the
  // torn legs' bones, to go under it all (see build).
  addBites(lizard, stage, picture) {
    const { scale } = lizard;
    const { leftSide, rightSide } = lizard.getBodySides();
    const last = leftSide.length - 1;
    const bites = [];
    // A bite `along` the body (0..1) on `side` (1 right, -1 left): as big
    // as reaches BITE_DEPTH of the way in there, give or take (BITE_REACH),
    // but never over BITE_RADIUS's biggest.
    const addBite = (side, along) => {
      const points = side === 1 ? rightSide : leftSide;
      const at = Math.min(Math.max(along, 0), 1) * last;
      const index = Math.min(Math.floor(at), last - 1);
      const k = at - index;
      const edge = (axis) =>
        points[index][axis] +
        (points[index + 1][axis] - points[index][axis]) * k;
      const width = Math.abs(
        edge("x") - (leftSide[index].x + rightSide[index].x) / 2,
      );
      const [minReach, maxReach] = BITE_REACH;
      const radius = Math.min(
        scale * BITE_RADIUS,
        ((width * BITE_DEPTH) / (1 - BITE_OFFSET)) *
          (minReach + Math.random() * (maxReach - minReach)),
      );
      bites.push({
        x: edge("x") + side * radius * BITE_OFFSET,
        y: edge("y"),
        radius,
        // The wound faces the body's middle.
        inward: side === 1 ? Math.PI : 0,
      });
      return radius;
    };
    // How much of the body is gone so far: of a grid of points inside its
    // outline, the share that's in a bite.
    const outline = [...leftSide, ...[...rightSide].reverse()];
    const xs = outline.map(({ x }) => x);
    const ys = outline.map(({ y }) => y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const inBody = (x, y) => {
      let inside = false;
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const a = outline[i];
        const b = outline[j];
        if (
          a.y > y !== b.y > y &&
          x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
        ) {
          inside = !inside;
        }
      }
      return inside;
    };
    const samples = [];
    for (let row = 0; row < SAMPLE_GRID; row += 1) {
      for (let column = 0; column < SAMPLE_GRID; column += 1) {
        const x =
          minX + ((column + 0.5) / SAMPLE_GRID) * (Math.max(...xs) - minX);
        const y = minY + ((row + 0.5) / SAMPLE_GRID) * (Math.max(...ys) - minY);
        if (inBody(x, y)) samples.push({ x, y });
      }
    }
    const inBite = (x, y) =>
      bites.some((bite) => Math.hypot(x - bite.x, y - bite.y) < bite.radius);
    const eaten = () =>
      samples.filter(({ x, y }) => inBite(x, y)).length / samples.length;
    // Feeding on one flank from a spot outward both ways, a bite at a time
    // (each one as far on as the last one's width), until its share of the
    // trunk (BITE_TARGET) is gone - on into the other flank if this one's
    // eaten away first.
    const [minTarget, maxTarget] = BITE_TARGET;
    const target = minTarget + Math.random() * (maxTarget - minTarget);
    const [from, to] = BITE_ALONG;
    const bodyHeight = Math.abs(leftSide[last].y - leftSide[0].y);
    let flank = Math.random() < 0.5 ? -1 : 1;
    for (let turn = 0; turn < 2 && eaten() < target; turn += 1) {
      const feeding = from + (0.3 + Math.random() * 0.4) * (to - from);
      const cursor = { [-1]: feeding, 1: feeding };
      let direction = 1;
      for (let bite = 0; bite < MAX_BITES && eaten() < target; bite += 1) {
        if (cursor[direction] < from || cursor[direction] > to) {
          direction = -direction;
          // Both ends done: the flank is as eaten as it goes.
          if (cursor[direction] < from || cursor[direction] > to) break;
        }
        const taken = addBite(flank, cursor[direction]);
        cursor[direction] += (direction * taken * BITE_STRIDE) / bodyHeight;
        direction = -direction;
      }
      flank = -flank;
    }
    const holes = new this.Graphics();
    const wounds = new this.Graphics();
    bites.forEach(({ x, y, radius, inward }) => {
      holes.circle(x, y, radius).fill(0xffffff);
      [
        [1, WOUND_COLOR, 0.06, 1],
        [1.04, FLESH_COLOR, 0.018, 0.9],
      ].forEach(([size, color, width, alpha]) => {
        wounds
          .arc(x, y, radius * size, inward - 1.25, inward + 1.25)
          .stroke({ width: scale * width, color, alpha, cap: "round" });
      });
    });
    holes.blendMode = "erase";
    // The bites as a mask, and the lizard's own shape as one - a new one
    // each time, a mask can only be used once.
    const circles = () => {
      const mask = new this.Graphics();
      bites.forEach(({ x, y, radius }) =>
        mask.circle(x, y, radius).fill(0xffffff),
      );
      return mask;
    };
    const silhouette = () => {
      const sprite = new this.Sprite(picture);
      sprite.anchor.set(0.5);
      return sprite;
    };
    // What's left inside the opened flank - the meat on the spine, the bare
    // ribs - shows only in the bites, and only where the lizard was.
    const insides = new this.Container();
    insides.addChild(this.drawInsides(lizard, bites));
    const insidesMask = circles();
    insides.mask = insidesMask;
    const clipped = new this.Container();
    clipped.addChild(insides);
    const clippedMask = silhouette();
    clipped.mask = clippedMask;
    // The wounds' rims only where there's lizard: none out in the air.
    const woundsMask = silhouette();
    wounds.mask = woundsMask;
    // The legs the bites reached, torn off whole - erased over everything
    // drawn so far - and then their bones, left lying.
    const torn = (lizard.limbs ?? []).filter(({ rest }) =>
      [rest.root, rest.joint, rest.wrist].some(({ x, y }) => inBite(x, y)),
    );
    const legHoles = new this.Graphics();
    torn.forEach(({ rest }) => {
      const { root, joint, wrist } = rest;
      // From halfway to the elbow - its root's under the body anyway.
      legHoles
        .moveTo((root.x + joint.x) / 2, (root.y + joint.y) / 2)
        .lineTo(joint.x, joint.y)
        .lineTo(wrist.x, wrist.y)
        .stroke({
          width: scale * LEG_ERASE_WIDTH,
          color: 0xffffff,
          cap: "round",
          join: "round",
        })
        .circle(wrist.x, wrist.y, scale * HAND_ERASE_RADIUS)
        .circle(
          wrist.x + rest.handDir.x * scale * 0.1,
          wrist.y + rest.handDir.y * scale * 0.1,
          scale * HAND_ERASE_RADIUS,
        )
        .fill(0xffffff);
    });
    legHoles.blendMode = "erase";
    // The rims first, then the bites erased over them: only the half of
    // each on the skin that's left stays - a raw edge, nothing across the
    // hole. Then the insides in the hole, and the torn legs gone.
    stage.addChild(
      wounds,
      woundsMask,
      holes,
      insidesMask,
      clipped,
      clippedMask,
      legHoles,
    );
    // The torn legs' bones - for under what's left (see build).
    return this.drawTornLegBones(lizard, torn);
  }

  // Each bone drawn the way all of them are: dark and fat first, then pale on
  // top - `draw(look)` called with each.
  eachBoneLook(scale, draw) {
    [
      { color: BONE_EDGE_COLOR, grow: scale * BONE_OUTLINE },
      { color: BONE_COLOR, grow: 0 },
    ].forEach(draw);
  }

  // The bones of the legs torn off (`torn`, of lizard.limbs): the upper bone
  // out of the shoulder or hip to the elbow, a knob at each end - and maybe
  // the lower one on to the wrist, bare.
  drawTornLegBones(lizard, torn) {
    const { scale } = lizard;
    const bones = new this.Graphics();
    const plans = torn.map(({ rest }) => ({
      rest,
      lower: Math.random() < LOWER_BONE_ODDS,
    }));
    this.eachBoneLook(scale, (look) => {
      plans.forEach(({ rest, lower }) => {
        const { root, joint, wrist } = rest;
        bones.moveTo(root.x, root.y).lineTo(joint.x, joint.y);
        if (lower) bones.lineTo(wrist.x, wrist.y);
        bones.stroke({
          width: scale * 0.03 + look.grow,
          color: look.color,
          cap: "round",
          join: "round",
        });
        [joint, ...(lower ? [wrist] : [])].forEach(({ x, y }) =>
          bones
            .circle(x, y, scale * 0.024 + look.grow / 2)
            .fill({ color: look.color }),
        );
      });
    });
    return bones;
  }

  // The neck's vertebrae and a skull in the head, into `bones` - what shows
  // where the head or neck was bitten.
  drawHeadBones(bones, lizard, look) {
    const { scale, bodyTop, neckLength } = lizard;
    const { leftSide, rightSide } = lizard.getBodySides();
    const x = (leftSide[0].x + rightSide[0].x) / 2;
    const headPolygon = lizard.getHeadPolygon();
    const baseY = bodyTop - neckLength;
    const tipY = Math.min(...headPolygon.map(({ y }) => y));
    const halfWidth = Math.max(
      ...headPolygon.map((point) => Math.abs(point.x)),
    );
    // The neck's vertebrae, from the body's top to the skull.
    const gap = scale * SPINE_GAP;
    for (let y = bodyTop - gap * 0.5; y > baseY + gap * 0.5; y -= gap) {
      bones
        .ellipse(x, y, scale * 0.032, scale * 0.027)
        .fill({ color: look.color })
        .stroke({ width: scale * 0.006 + look.grow, color: BONE_EDGE_COLOR });
    }
    // The skull: a long rounded shape, eye sockets dark.
    const skullY = (baseY + tipY) / 2;
    const skullH = Math.abs(baseY - tipY) * 0.82;
    bones
      .ellipse(x, skullY, halfWidth * 0.6, skullH / 2)
      .fill({ color: look.color })
      .stroke({ width: scale * 0.01 + look.grow, color: BONE_EDGE_COLOR });
    [-1, 1].forEach((side) =>
      bones
        .circle(
          x + side * halfWidth * 0.3,
          skullY + skullH * 0.12,
          scale * 0.032,
        )
        .fill({ color: MEAT_COLOR }),
    );
  }

  // What's inside the trunk, into one Graphics: the meat left hanging along
  // the inside of each of the `bites` - MEAT_SHREDS torn lumps of it a bite,
  // MEAT_BAND deep, give or take MEAT_RAGGED - and over it the
  // spine and its ribs, each reaching RIB_REACH of the way out to the body's
  // edge, some broken short (RIB_BROKEN); the neck's bones and the skull too
  // (see drawHeadBones).
  drawInsides(lizard, bites) {
    const { scale } = lizard;
    const { leftSide, rightSide } = lizard.getBodySides();
    const last = leftSide.length - 1;
    const insides = new this.Graphics();
    // The meat: lumps along each cut, round the side of it facing the
    // body's middle, each a random way deep.
    bites.forEach(({ x, y, radius, inward }) => {
      for (let shred = 0; shred < MEAT_SHREDS; shred += 1) {
        const angle = inward + ((shred + 0.5) / MEAT_SHREDS - 0.5) * 2.6;
        const depth =
          radius * MEAT_BAND * (1 + (Math.random() - 0.5) * 2 * MEAT_RAGGED);
        const out = radius - depth / 2;
        insides
          .circle(
            x + Math.cos(angle) * out,
            y + Math.sin(angle) * out,
            depth / 2 + radius * 0.06,
          )
          .fill({ color: MEAT_COLOR });
      }
    });
    // The spine and ribs, a vertebra at a time along the middle - each rib's
    // length picked once, so both passes draw the same one.
    const bodyLength = Math.abs(leftSide[last].y - leftSide[0].y);
    const vertebrae = Math.max(4, Math.round(bodyLength / (scale * SPINE_GAP)));
    const ribs = Array.from({ length: vertebrae + 1 }, () => ({
      [-1]: 1 - Math.random() * RIB_BROKEN,
      1: 1 - Math.random() * RIB_BROKEN,
    }));
    this.eachBoneLook(scale, (look) => {
      this.drawHeadBones(insides, lizard, look);
      for (let bone = 0; bone <= vertebrae; bone += 1) {
        const position = (bone / vertebrae) * last;
        const index = Math.min(Math.floor(position), last - 1);
        const k = position - index;
        const lerp = (points, axis) =>
          points[index][axis] +
          (points[index + 1][axis] - points[index][axis]) * k;
        const x = (lerp(leftSide, "x") + lerp(rightSide, "x")) / 2;
        const y = (lerp(leftSide, "y") + lerp(rightSide, "y")) / 2;
        const half = (lerp(rightSide, "x") - lerp(leftSide, "x")) / 2;
        if (bone % 2 === 0) {
          [-1, 1].forEach((side) => {
            const reach = half * RIB_REACH * ribs[bone][side];
            insides
              .moveTo(x, y)
              .quadraticCurveTo(
                x + side * reach * 0.7,
                y - scale * 0.02,
                x + side * reach,
                y + scale * 0.045 * ribs[bone][side],
              )
              .stroke({
                width: scale * 0.024 + look.grow,
                color: look.color,
                cap: "round",
              });
          });
        }
        insides
          .ellipse(x, y, scale * 0.036, scale * 0.03)
          .fill({ color: look.color })
          .stroke({
            width: scale * 0.006 + look.grow,
            color: BONE_EDGE_COLOR,
          });
      }
    });
    return insides;
  }

  update() {
    const now = performance.now();
    [...this.markers.entries()].forEach(([fig, marker]) => {
      const { holder } = marker;
      const tile = fig.figure;
      let alpha = fig.activeAmount * (1 - fig.disabledAmount);
      let shrink = 1;
      if (marker.eatenAt !== null) {
        const gone = Math.min(1, (now - marker.eatenAt) / EATEN_MS);
        if (gone >= 1) {
          this.drop(fig);
          return;
        }
        alpha = Math.max(alpha, 0.0001) * (1 - gone);
        shrink = 1 - 0.4 * gone;
      }
      if (marker.revealedAt !== null) {
        const risen = Math.min(1, (now - marker.revealedAt) / REVEAL_MS);
        alpha *= risen;
        if (risen >= 1) marker.revealedAt = null;
      }
      // Only remains still there can be built (see eat).
      if (alpha > 0 && !marker.built && fig.remains) this.build(fig, marker);
      holder.alpha = alpha;
      holder.visible = tile.renderable && alpha > 0 && marker.built;
      if (!holder.visible) return;
      holder.position.copyFrom(tile.position);
      holder.scale.set(tile.scale.x * shrink, tile.scale.y * shrink);
      holder.skew.copyFrom(tile.skew);
    });
  }
}
